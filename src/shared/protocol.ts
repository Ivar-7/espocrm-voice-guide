export type AgentState = 'idle' | 'connecting' | 'listening' | 'thinking' | 'speaking' | 'acting' | 'error';

export type WorkflowStepId =
  | 'connect'
  | 'navigate_contacts'
  | 'open_form'
  | 'fill_details'
  | 'review_confirm'
  | 'save_verify';

export type StepStatus = 'pending' | 'active' | 'done';

export interface WorkflowStepState {
  id: WorkflowStepId;
  label: string;
  status: StepStatus;
}

export interface ContactDraftState {
  salutation: string;
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  phoneType: string;
  accounts: string[];
  title: string;
  description: string;
  street: string;
  city: string;
  state: string;
  postalCode: string;
  country: string;
}

export interface EspoScreenState {
  url: string;
  hash: string;
  view: 'login' | 'dashboard' | 'contacts_list' | 'contact_create' | 'contact_detail' | 'other';
  pageTitle: string;
  recordId: string | null;
  recordName: string | null;
  form: ContactDraftState | null;
  validationErrors: string[];
}

export interface ToolEventPayload {
  id: string;
  name: string;
  label: string;
  status: 'running' | 'success' | 'error';
  detail?: string;
  timestamp: number;
}

export interface TranscriptEntry {
  id: string;
  speaker: 'user' | 'agent' | 'system';
  text: string;
  timestamp: number;
  final: boolean;
}

// Server -> Client WebSocket messages
export type ServerMessage =
  | { type: 'session_ready'; viewport: { width: number; height: number } }
  | { type: 'agent_state'; state: AgentState; message?: string }
  | { type: 'frame'; data: string; width: number; height: number }
  | { type: 'audio_out'; data: string; sampleRate: number }
  | { type: 'barge_in' }
  | { type: 'transcript'; entry: TranscriptEntry }
  | { type: 'tool_event'; event: ToolEventPayload }
  | { type: 'screen_state'; state: EspoScreenState; steps: WorkflowStepState[] }
  | { type: 'error'; message: string; fatal?: boolean };

// Client -> Server WebSocket messages
export type ClientMessage =
  | { type: 'start_session' }
  | { type: 'stop_session' }
  | { type: 'audio_in'; data: string; sampleRate: number }
  | { type: 'text_in'; text: string }
  | { type: 'pointer_click'; x: number; y: number }
  | { type: 'pointer_scroll'; deltaY: number }
  | { type: 'reset_demo' };
