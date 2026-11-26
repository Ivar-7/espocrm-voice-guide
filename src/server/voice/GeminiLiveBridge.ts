import { GoogleGenAI, Modality, type LiveServerMessage, type Session } from '@google/genai';
import crypto from 'node:crypto';
import type { AgentState, EspoScreenState, ToolEventPayload, TranscriptEntry } from '../../shared/protocol.js';
import type { EspoCrmController } from '../browser/EspoCrmController.js';
import { config } from '../config.js';
import { SYSTEM_INSTRUCTION } from './systemPrompt.js';
import { AGENT_TOOL_DECLARATIONS, TOOL_LABELS, executeAgentTool } from './tools.js';

export interface VoiceBridgeCallbacks {
  onAudioOut: (base64Pcm24k: string) => void;
  onBargeIn: () => void;
  onStateChange: (state: AgentState, message?: string) => void;
  onTranscript: (entry: TranscriptEntry) => void;
  onToolEvent: (event: ToolEventPayload) => void;
  onScreenUpdate: (screen: EspoScreenState) => void;
  onError: (message: string, fatal?: boolean) => void;
}

export class GeminiLiveBridge {
  private ai: GoogleGenAI;
  private session: Session | null = null;
  private controller: EspoCrmController;
  private callbacks: VoiceBridgeCallbacks;
  private closed = false;
  private cancelledCallIds = new Set<string>();
  private currentUserTurnId: string | null = null;
  private currentUserText = '';
  private currentAgentTurnId: string | null = null;
  private currentAgentText = '';

  constructor(controller: EspoCrmController, callbacks: VoiceBridgeCallbacks) {
    this.ai = new GoogleGenAI({ apiKey: config.GEMINI_API_KEY });
    this.controller = controller;
    this.callbacks = callbacks;
  }

  async connect(initialScreen: EspoScreenState): Promise<void> {
    if (this.closed) return;

    this.session = await this.ai.live.connect({
      model: config.GEMINI_LIVE_MODEL,
      config: {
        responseModalities: [Modality.AUDIO],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: {
              voiceName: 'Aoede'
            }
          }
        },
        systemInstruction: {
          parts: [{ text: SYSTEM_INSTRUCTION }]
        },
        inputAudioTranscription: {},
        outputAudioTranscription: {},
        tools: [{ functionDeclarations: AGENT_TOOL_DECLARATIONS }]
      },
      callbacks: {
        onopen: () => {
          this.callbacks.onStateChange('listening', 'Voice connected — speak anytime');
        },
        onmessage: (message: LiveServerMessage) => {
          void this.handleServerMessage(message);
        },
        onerror: (err: ErrorEvent) => {
          if (!this.closed) {
            this.callbacks.onError(
              `Gemini Live connection error: ${err.message || 'Unknown error'}`,
              false
            );
          }
        },
        onclose: () => {
          if (!this.closed) {
            this.finalizeUserTranscript();
            this.finalizeAgentTranscript();
            this.callbacks.onStateChange('idle', 'Voice session closed');
          }
        }
      }
    });

    // Give Gemini immediate awareness of the live EspoCRM screen and prompt a short warm greeting
    this.session.sendClientContent({
      turns: [
        {
          role: 'user',
          parts: [
            {
              text: `[System Context: The EspoCRM demo is now loaded and visible to the user on view "${initialScreen.view}" (${initialScreen.hash}). Greet the user briefly in 1-2 sentences and let them know you can walk them through creating a contact in EspoCRM.]`
            }
          ]
        }
      ],
      turnComplete: true
    });
  }

  sendAudioChunk(base64Pcm16k: string): void {
    if (!this.session || this.closed) return;
    try {
      this.session.sendRealtimeInput({
        audio: {
          data: base64Pcm16k,
          mimeType: 'audio/pcm;rate=16000'
        }
      });
    } catch {
      // Ignore transient send errors on shutdown
    }
  }

  sendTextMessage(text: string): void {
    if (!this.session || this.closed) return;
    const trimmed = text.trim();
    if (!trimmed) return;

    this.callbacks.onTranscript({
      id: crypto.randomUUID(),
      speaker: 'user',
      text: trimmed,
      timestamp: Date.now(),
      final: true
    });
    this.callbacks.onStateChange('thinking');

    this.session.sendClientContent({
      turns: [{ role: 'user', parts: [{ text: trimmed }] }],
      turnComplete: true
    });
  }

  private async handleServerMessage(message: LiveServerMessage): Promise<void> {
    if (this.closed) return;

    // 1. Handle tool call cancellations (user interrupted mid-tool)
    if (message.toolCallCancellation?.ids) {
      for (const id of message.toolCallCancellation.ids) {
        this.cancelledCallIds.add(id);
      }
    }

    // 2. Handle serverContent (audio, transcriptions, barge-in interruption, turn completion)
    const content = message.serverContent;
    if (content) {
      if (content.interrupted) {
        this.finalizeAgentTranscript();
        this.callbacks.onBargeIn();
        this.callbacks.onStateChange('listening', 'Interrupted — listening...');
      }

      if (content.inputTranscription?.text) {
        if (!this.currentUserTurnId) {
          this.currentUserTurnId = crypto.randomUUID();
          this.currentUserText = '';
        }
        this.currentUserText += content.inputTranscription.text;
        this.callbacks.onTranscript({
          id: this.currentUserTurnId,
          speaker: 'user',
          text: this.currentUserText.trim(),
          timestamp: Date.now(),
          final: false
        });
      }

      if (content.outputTranscription?.text) {
        this.finalizeUserTranscript();
        if (!this.currentAgentTurnId) {
          this.currentAgentTurnId = crypto.randomUUID();
          this.currentAgentText = '';
        }
        const chunk = content.outputTranscription.text;
        const needsSpace =
          this.currentAgentText.length > 0 &&
          /[.!?]$/.test(this.currentAgentText) &&
          /^[A-Za-z0-9]/.test(chunk);
        this.currentAgentText += (needsSpace ? ' ' : '') + chunk;
        this.callbacks.onTranscript({
          id: this.currentAgentTurnId,
          speaker: 'agent',
          text: this.currentAgentText.trim(),
          timestamp: Date.now(),
          final: false
        });
      }

      const parts = content.modelTurn?.parts ?? [];
      for (const part of parts) {
        const inlineData = part.inlineData;
        if (inlineData?.data && inlineData.mimeType?.startsWith('audio/pcm')) {
          this.finalizeUserTranscript();
          this.callbacks.onStateChange('speaking');
          this.callbacks.onAudioOut(inlineData.data);
        }
      }

      if (content.turnComplete) {
        this.finalizeUserTranscript();
        this.finalizeAgentTranscript();
        this.callbacks.onStateChange('listening');
      }
    }

    // 3. Handle tool calls -> execute on real EspoCRM Playwright browser
    const functionCalls = message.toolCall?.functionCalls;
    if (functionCalls && functionCalls.length > 0) {
      this.finalizeUserTranscript();
      this.callbacks.onStateChange('acting');

      const responses = [];
      for (const call of functionCalls) {
        const callId = call.id || crypto.randomUUID();
        const toolName = call.name || 'unknown';
        const label = TOOL_LABELS[toolName] || toolName;

        if (this.cancelledCallIds.has(callId)) {
          this.cancelledCallIds.delete(callId);
          continue;
        }

        const eventId = crypto.randomUUID();
        this.callbacks.onToolEvent({
          id: eventId,
          name: toolName,
          label,
          status: 'running',
          timestamp: Date.now()
        });

        try {
          const result = await executeAgentTool(
            toolName,
            call.args as Record<string, unknown> | undefined,
            this.controller
          );

          this.callbacks.onScreenUpdate(result.screen);
          this.callbacks.onToolEvent({
            id: eventId,
            name: toolName,
            label,
            status: result.ok ? 'success' : 'error',
            detail: result.summary,
            timestamp: Date.now()
          });

          responses.push({
            id: callId,
            name: toolName,
            response: {
              ok: result.ok,
              summary: result.summary,
              warnings: result.warnings,
              screen: result.screen
            }
          });
        } catch (err) {
          const rawMsg = err instanceof Error ? err.message : String(err);
          const cleanMsg = rawMsg
            .replace(/\u001b\[[0-9;]*m/g, '')
            .split('\n')[0]
            ?.trim() || 'Action failed';
          this.callbacks.onToolEvent({
            id: eventId,
            name: toolName,
            label,
            status: 'error',
            detail: cleanMsg,
            timestamp: Date.now()
          });

          responses.push({
            id: callId,
            name: toolName,
            response: {
              ok: false,
              error: cleanMsg
            }
          });
        }
      }

      if (responses.length > 0 && this.session && !this.closed) {
        this.callbacks.onStateChange('thinking');
        this.session.sendToolResponse({ functionResponses: responses });
      }
    }
  }

  private finalizeUserTranscript(): void {
    if (this.currentUserTurnId && this.currentUserText.trim()) {
      this.callbacks.onTranscript({
        id: this.currentUserTurnId,
        speaker: 'user',
        text: this.currentUserText.trim(),
        timestamp: Date.now(),
        final: true
      });
    }
    this.currentUserTurnId = null;
    this.currentUserText = '';
  }

  private finalizeAgentTranscript(): void {
    if (this.currentAgentTurnId && this.currentAgentText.trim()) {
      this.callbacks.onTranscript({
        id: this.currentAgentTurnId,
        speaker: 'agent',
        text: this.currentAgentText.trim(),
        timestamp: Date.now(),
        final: true
      });
    }
    this.currentAgentTurnId = null;
    this.currentAgentText = '';
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    try {
      this.session?.close();
    } catch {
      // Ignore close error
    }
    this.session = null;
  }
}
