import crypto from 'node:crypto';
import type { WebSocket } from 'ws';
import type { ClientMessage, ServerMessage } from '../../shared/protocol.js';
import { EspoCrmController } from '../browser/EspoCrmController.js';
import { config } from '../config.js';
import { GeminiLiveBridge } from '../voice/GeminiLiveBridge.js';

interface ActiveSession {
  id: string;
  ws: WebSocket;
  browser: EspoCrmController | null;
  voice: GeminiLiveBridge | null;
  idleTimer: NodeJS.Timeout | null;
  starting: boolean;
}

export class SessionManager {
  private sessions = new Map<string, ActiveSession>();

  get activeCount(): number {
    return this.sessions.size;
  }

  attach(ws: WebSocket): void {
    const id = crypto.randomUUID();
    const session: ActiveSession = {
      id,
      ws,
      browser: null,
      voice: null,
      idleTimer: null,
      starting: false
    };

    ws.on('message', (raw) => {
      this.bumpIdleTimer(session);
      try {
        const msg = JSON.parse(raw.toString()) as ClientMessage;
        void this.handleClientMessage(session, msg);
      } catch {
        this.send(ws, { type: 'error', message: 'Invalid WebSocket message format.' });
      }
    });

    ws.on('close', () => {
      void this.teardown(session);
    });

    ws.on('error', () => {
      void this.teardown(session);
    });
  }

  private async handleClientMessage(session: ActiveSession, msg: ClientMessage): Promise<void> {
    switch (msg.type) {
      case 'start_session':
        await this.startSession(session);
        break;

      case 'stop_session':
        await this.teardown(session);
        this.send(session.ws, { type: 'agent_state', state: 'idle', message: 'Session ended' });
        break;

      case 'audio_in':
        session.voice?.sendAudioChunk(msg.data);
        break;

      case 'text_in':
        session.voice?.sendTextMessage(msg.text);
        break;

      case 'pointer_click':
        await session.browser?.clickAt(msg.x, msg.y);
        if (session.browser) {
          const state = await session.browser.getScreenState().catch(() => null);
          if (state) {
            this.send(session.ws, {
              type: 'screen_state',
              state,
              steps: EspoCrmController.computeWorkflowSteps(state)
            });
          }
        }
        break;

      case 'pointer_scroll':
        await session.browser?.scrollBy(msg.deltaY);
        break;

      case 'reset_demo':
        if (session.browser) {
          this.send(session.ws, { type: 'agent_state', state: 'acting', message: 'Resetting EspoCRM...' });
          const state = await session.browser.resetToDashboard();
          this.send(session.ws, {
            type: 'screen_state',
            state,
            steps: EspoCrmController.computeWorkflowSteps(state)
          });
          this.send(session.ws, { type: 'agent_state', state: 'listening', message: 'EspoCRM reset to dashboard' });
        }
        break;
    }
  }

  private async startSession(session: ActiveSession): Promise<void> {
    if (session.starting || session.browser) return;

    if (this.sessions.size >= config.MAX_CONCURRENT_SESSIONS) {
      this.send(session.ws, {
        type: 'error',
        message: `All ${config.MAX_CONCURRENT_SESSIONS} live browser slots are currently in use. Please try again in a moment.`,
        fatal: true
      });
      return;
    }

    session.starting = true;
    this.sessions.set(session.id, session);
    this.bumpIdleTimer(session);

    this.send(session.ws, {
      type: 'agent_state',
      state: 'connecting',
      message: 'Launching EspoCRM browser session...'
    });

    try {
      const browser = new EspoCrmController((data, width, height) => {
        this.send(session.ws, { type: 'frame', data, width, height });
      });
      session.browser = browser;

      const initialScreen = await browser.launch();
      this.send(session.ws, {
        type: 'screen_state',
        state: initialScreen,
        steps: EspoCrmController.computeWorkflowSteps(initialScreen)
      });

      this.send(session.ws, {
        type: 'agent_state',
        state: 'connecting',
        message: 'Connecting real-time Gemini voice...'
      });

      const voice = new GeminiLiveBridge(browser, {
        onAudioOut: (data) => {
          this.send(session.ws, { type: 'audio_out', data, sampleRate: 24000 });
        },
        onBargeIn: () => {
          this.send(session.ws, { type: 'barge_in' });
        },
        onStateChange: (state, message) => {
          this.send(session.ws, { type: 'agent_state', state, message });
        },
        onTranscript: (entry) => {
          this.send(session.ws, { type: 'transcript', entry });
        },
        onToolEvent: (event) => {
          this.send(session.ws, { type: 'tool_event', event });
        },
        onScreenUpdate: (state) => {
          this.send(session.ws, {
            type: 'screen_state',
            state,
            steps: EspoCrmController.computeWorkflowSteps(state)
          });
        },
        onError: (message, fatal) => {
          this.send(session.ws, { type: 'error', message, fatal });
        }
      });
      session.voice = voice;

      await voice.connect(initialScreen);
      this.send(session.ws, {
        type: 'session_ready',
        viewport: { width: config.VIEWPORT_WIDTH, height: config.VIEWPORT_HEIGHT }
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.send(session.ws, {
        type: 'error',
        message: `Failed to start demo session: ${msg}`,
        fatal: true
      });
      await this.teardown(session);
    } finally {
      session.starting = false;
    }
  }

  private bumpIdleTimer(session: ActiveSession): void {
    if (session.idleTimer) clearTimeout(session.idleTimer);
    session.idleTimer = setTimeout(() => {
      this.send(session.ws, {
        type: 'error',
        message: 'Session timed out due to inactivity. Click Start Demo to launch a fresh session.',
        fatal: true
      });
      void this.teardown(session);
    }, config.SESSION_IDLE_TIMEOUT_MS);
  }

  private async teardown(session: ActiveSession): Promise<void> {
    if (session.idleTimer) {
      clearTimeout(session.idleTimer);
      session.idleTimer = null;
    }
    session.voice?.close();
    session.voice = null;
    if (session.browser) {
      await session.browser.close();
      session.browser = null;
    }
    this.sessions.delete(session.id);
  }

  async shutdownAll(): Promise<void> {
    await Promise.all(Array.from(this.sessions.values()).map((s) => this.teardown(s)));
  }

  private send(ws: WebSocket, payload: ServerMessage): void {
    if (ws.readyState === ws.OPEN) {
      ws.send(JSON.stringify(payload));
    }
  }
}
