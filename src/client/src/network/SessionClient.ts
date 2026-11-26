import type { ClientMessage, ServerMessage } from '../../../shared/protocol';

export type ServerMessageHandler = (msg: ServerMessage) => void;

export class SessionClient {
  private ws: WebSocket | null = null;
  private onMessage: ServerMessageHandler;
  private onClose: () => void;

  constructor(onMessage: ServerMessageHandler, onClose: () => void) {
    this.onMessage = onMessage;
    this.onClose = onClose;
  }

  connect(): Promise<void> {
    return new Promise((resolve, reject) => {
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const url = `${protocol}//${window.location.host}/ws`;
      const ws = new WebSocket(url);
      this.ws = ws;

      ws.onopen = () => resolve();
      ws.onerror = () => reject(new Error('Could not connect to WebSocket server.'));
      ws.onmessage = (event) => {
        try {
          const parsed = JSON.parse(String(event.data)) as ServerMessage;
          this.onMessage(parsed);
        } catch {
          // Ignore malformed frame
        }
      };
      ws.onclose = () => {
        this.ws = null;
        this.onClose();
      };
    });
  }

  send(message: ClientMessage): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(message));
    }
  }

  disconnect(): void {
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
  }
}
