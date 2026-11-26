import './styles/main.css';
import type { AgentState, ServerMessage } from '../../shared/protocol';
import { AudioCapture } from './audio/AudioCapture';
import { AudioPlayback } from './audio/AudioPlayback';
import { SessionClient } from './network/SessionClient';
import { SessionRail } from './ui/SessionRail';
import { ViewportCanvas } from './ui/ViewportCanvas';
import { VoiceOrb } from './ui/VoiceOrb';

const el = {
  viewportCanvas: document.getElementById('viewport-canvas') as HTMLCanvasElement,
  heroOrb: document.getElementById('hero-orb') as HTMLCanvasElement,
  railOrb: document.getElementById('rail-orb') as HTMLCanvasElement,
  launchOverlay: document.getElementById('launch-overlay') as HTMLElement,
  launchStatus: document.getElementById('launch-status') as HTMLElement,
  btnStartVoice: document.getElementById('btn-start-voice') as HTMLButtonElement,
  btnStartText: document.getElementById('btn-start-text') as HTMLButtonElement,
  btnReset: document.getElementById('btn-reset') as HTMLButtonElement,
  btnEnd: document.getElementById('btn-end') as HTMLButtonElement,
  btnMute: document.getElementById('btn-mute') as HTMLButtonElement,
  connDot: document.getElementById('conn-dot') as HTMLElement,
  routeDisplay: document.getElementById('route-display') as HTMLElement,
  agentBadge: document.getElementById('agent-badge') as HTMLElement,
  agentStatusText: document.getElementById('agent-status-text') as HTMLElement,
  actionToast: document.getElementById('action-toast') as HTMLElement,
  actionToastText: document.getElementById('action-toast-text') as HTMLElement,
  workflowSteps: document.getElementById('workflow-steps') as HTMLElement,
  sessionFeed: document.getElementById('session-feed') as HTMLElement,
  textForm: document.getElementById('text-form') as HTMLFormElement,
  textInput: document.getElementById('text-input') as HTMLInputElement,
  btnSend: document.getElementById('btn-send') as HTMLButtonElement,
  promptChips: document.getElementById('prompt-chips') as HTMLElement
};

const heroOrb = new VoiceOrb(el.heroOrb);
const railOrb = new VoiceOrb(el.railOrb);
const rail = new SessionRail(el.workflowSteps, el.sessionFeed);

let sessionActive = false;
let micEnabled = false;

const audioCapture = new AudioCapture();
const audioPlayback = new AudioPlayback((rms) => {
  railOrb.setAmplitude(rms);
  heroOrb.setAmplitude(rms);
});

const client = new SessionClient(handleServerMessage, handleDisconnect);

const viewport = new ViewportCanvas(el.viewportCanvas, {
  click: (x, y) => {
    if (sessionActive) client.send({ type: 'pointer_click', x, y });
  },
  scroll: (deltaY) => {
    if (sessionActive) client.send({ type: 'pointer_scroll', deltaY });
  }
});

const STATE_LABELS: Record<AgentState, string> = {
  idle: 'Standby',
  connecting: 'Connecting',
  listening: 'Listening',
  thinking: 'Thinking',
  speaking: 'Speaking',
  acting: 'Operating CRM',
  error: 'Error'
};

function setAgentState(state: AgentState, message?: string): void {
  heroOrb.setState(state);
  railOrb.setState(state);
  el.agentBadge.className = `agent-badge ${state}`;
  el.agentBadge.textContent = STATE_LABELS[state];
  if (message) {
    el.agentStatusText.textContent = message;
  }

  el.connDot.className =
    state === 'idle' || state === 'error'
      ? 'conn-dot idle'
      : state === 'acting' || state === 'connecting' || state === 'thinking'
        ? 'conn-dot busy'
        : 'conn-dot live';
}

function setControlsEnabled(active: boolean): void {
  el.btnReset.disabled = !active;
  el.btnEnd.disabled = !active;
  el.btnMute.disabled = !active || !micEnabled;
  el.textInput.disabled = !active;
  el.btnSend.disabled = !active;
  el.promptChips.querySelectorAll<HTMLButtonElement>('button.chip').forEach((chip) => {
    chip.disabled = !active;
  });
}

async function startDemo(withMic: boolean): Promise<void> {
  el.btnStartVoice.disabled = true;
  el.btnStartText.disabled = true;
  el.launchStatus.classList.remove('hidden');
  el.launchStatus.textContent = withMic
    ? 'Requesting microphone access...'
    : 'Connecting to live EspoCRM browser...';

  setAgentState('connecting', 'Initializing live session...');
  audioPlayback.init();

  try {
    if (withMic) {
      await audioCapture.start(
        (base64Pcm) => {
          if (sessionActive) {
            client.send({ type: 'audio_in', data: base64Pcm, sampleRate: 16000 });
          }
        },
        (rms) => {
          railOrb.setAmplitude(rms);
        }
      );
      micEnabled = true;
    } else {
      micEnabled = false;
    }

    el.launchStatus.textContent = 'Launching EspoCRM browser & Gemini voice...';
    await client.connect();
    client.send({ type: 'start_session' });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    el.launchStatus.textContent = `Could not start: ${msg}`;
    setAgentState('error', msg);
    audioCapture.stop();
    el.btnStartVoice.disabled = false;
    el.btnStartText.disabled = false;
  }
}

function stopDemo(): void {
  sessionActive = false;
  client.send({ type: 'stop_session' });
  client.disconnect();
  audioCapture.stop();
  audioPlayback.flush();
  viewport.clear();
  setControlsEnabled(false);
  setAgentState('idle', 'Session ended. Start again anytime.');
  el.actionToast.classList.add('hidden');
  el.launchOverlay.classList.remove('hidden');
  el.launchStatus.classList.add('hidden');
  el.btnStartVoice.disabled = false;
  el.btnStartText.disabled = false;
}

function handleDisconnect(): void {
  if (!sessionActive) return;
  sessionActive = false;
  audioCapture.stop();
  audioPlayback.flush();
  setControlsEnabled(false);
  setAgentState('idle', 'Connection closed.');
  el.actionToast.classList.add('hidden');
  el.launchOverlay.classList.remove('hidden');
  el.btnStartVoice.disabled = false;
  el.btnStartText.disabled = false;
}

function handleServerMessage(msg: ServerMessage): void {
  switch (msg.type) {
    case 'session_ready':
      sessionActive = true;
      viewport.setViewportSize(msg.viewport.width, msg.viewport.height);
      el.launchOverlay.classList.add('hidden');
      setControlsEnabled(true);
      setAgentState(
        'listening',
        micEnabled ? 'Listening — speak or interrupt anytime' : 'Connected — type below to guide Cedar'
      );
      break;

    case 'frame':
      viewport.renderFrame(msg.data, msg.width, msg.height);
      break;

    case 'audio_out':
      audioPlayback.enqueueBase64Pcm(msg.data, msg.sampleRate);
      break;

    case 'barge_in':
      audioPlayback.flush();
      break;

    case 'agent_state':
      setAgentState(msg.state, msg.message);
      if (msg.state === 'connecting' && msg.message) {
        el.launchStatus.textContent = msg.message;
      }
      break;

    case 'transcript':
      rail.upsertTranscript(msg.entry);
      break;

    case 'tool_event':
      rail.upsertToolEvent(msg.event);
      if (msg.event.status === 'running') {
        el.actionToastText.textContent = msg.event.label;
        el.actionToast.classList.remove('hidden');
      } else {
        el.actionToast.classList.add('hidden');
      }
      break;

    case 'screen_state':
      rail.renderSteps(msg.steps);
      el.routeDisplay.textContent = `demo.us.espocrm.com/${msg.state.hash || '#'}`;
      break;

    case 'error':
      rail.upsertTranscript({
        id: `err-${Date.now()}`,
        speaker: 'system',
        text: msg.message,
        timestamp: Date.now(),
        final: true
      });
      if (msg.fatal) {
        setAgentState('error', msg.message);
        el.launchStatus.classList.remove('hidden');
        el.launchStatus.textContent = msg.message;
        el.launchOverlay.classList.remove('hidden');
        el.btnStartVoice.disabled = false;
        el.btnStartText.disabled = false;
        sessionActive = false;
        audioCapture.stop();
        setControlsEnabled(false);
      }
      break;
  }
}

// Event bindings
el.btnStartVoice.addEventListener('click', () => {
  rail.reset();
  void startDemo(true);
});

el.btnStartText.addEventListener('click', () => {
  rail.reset();
  void startDemo(false);
});

el.btnEnd.addEventListener('click', () => stopDemo());

el.btnReset.addEventListener('click', () => {
  if (sessionActive) client.send({ type: 'reset_demo' });
});

el.btnMute.addEventListener('click', () => {
  const nextMuted = !audioCapture.isMuted();
  audioCapture.setMuted(nextMuted);
  el.btnMute.classList.toggle('muted', nextMuted);
  el.agentStatusText.textContent = nextMuted
    ? 'Microphone muted'
    : 'Listening — speak or interrupt anytime';
});

el.textForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const text = el.textInput.value.trim();
  if (!text || !sessionActive) return;
  audioPlayback.flush();
  client.send({ type: 'text_in', text });
  el.textInput.value = '';
});

el.promptChips.addEventListener('click', (e) => {
  const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('button.chip');
  if (!btn || !sessionActive) return;
  const prompt = btn.dataset.prompt;
  if (!prompt) return;
  audioPlayback.flush();
  client.send({ type: 'text_in', text: prompt });
});

setControlsEnabled(false);
