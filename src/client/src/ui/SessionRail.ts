import type { ToolEventPayload, TranscriptEntry, WorkflowStepState } from '../../../shared/protocol';

const DEFAULT_STEPS: WorkflowStepState[] = [
  { id: 'connect', label: 'Connect to EspoCRM', status: 'pending' },
  { id: 'navigate_contacts', label: 'Open Contacts', status: 'pending' },
  { id: 'open_form', label: 'Create Contact Form', status: 'pending' },
  { id: 'fill_details', label: 'Fill Contact Details', status: 'pending' },
  { id: 'review_confirm', label: 'Review & Confirm', status: 'pending' },
  { id: 'save_verify', label: 'Save & Verify Record', status: 'pending' }
];

export class SessionRail {
  private stepsEl: HTMLElement;
  private feedEl: HTMLElement;
  private entryNodes = new Map<string, HTMLElement>();
  private toolNodes = new Map<string, HTMLElement>();

  constructor(stepsEl: HTMLElement, feedEl: HTMLElement) {
    this.stepsEl = stepsEl;
    this.feedEl = feedEl;
    this.renderSteps(DEFAULT_STEPS);
  }

  renderSteps(steps: WorkflowStepState[]): void {
    this.stepsEl.innerHTML = steps
      .map((step, index) => {
        const icon =
          step.status === 'done'
            ? '<span class="step-dot done" aria-hidden="true">✓</span>'
            : step.status === 'active'
              ? `<span class="step-dot active" aria-hidden="true">${index + 1}</span>`
              : `<span class="step-dot pending" aria-hidden="true">${index + 1}</span>`;
        return `<li class="step-item ${step.status}">${icon}<span class="step-label">${escapeHtml(step.label)}</span></li>`;
      })
      .join('');
  }

  upsertTranscript(entry: TranscriptEntry): void {
    this.clearEmptyState();
    let node = this.entryNodes.get(entry.id);
    if (!node) {
      node = document.createElement('div');
      node.className = `feed-msg ${entry.speaker}`;
      this.feedEl.appendChild(node);
      this.entryNodes.set(entry.id, node);
    }

    const roleLabel =
      entry.speaker === 'user' ? 'You' : entry.speaker === 'agent' ? 'Cedar' : 'System';

    node.innerHTML = `
      <div class="feed-meta">
        <span class="feed-speaker">${roleLabel}</span>
        ${entry.final ? '' : '<span class="feed-live-tag">live</span>'}
      </div>
      <div class="feed-body">${escapeHtml(entry.text)}</div>
    `;
    this.scrollToBottom();
  }

  upsertToolEvent(event: ToolEventPayload): void {
    this.clearEmptyState();
    let node = this.toolNodes.get(event.id);
    if (!node) {
      node = document.createElement('div');
      this.feedEl.appendChild(node);
      this.toolNodes.set(event.id, node);
    }

    node.className = `tool-card ${event.status}`;
    const indicator =
      event.status === 'running'
        ? '<span class="tool-spinner"></span>'
        : event.status === 'success'
          ? '<span class="tool-icon">✓</span>'
          : '<span class="tool-icon">!</span>';

    node.innerHTML = `
      <div class="tool-row">
        ${indicator}
        <span class="tool-label">${escapeHtml(event.label)}</span>
      </div>
      ${event.detail ? `<div class="tool-detail">${escapeHtml(event.detail)}</div>` : ''}
    `;
    this.scrollToBottom();
  }

  reset(): void {
    this.entryNodes.clear();
    this.toolNodes.clear();
    this.renderSteps(DEFAULT_STEPS);
    this.feedEl.innerHTML = `
      <div class="feed-empty">
        Start the demo to talk live with Cedar while it navigates EspoCRM on screen.
      </div>
    `;
  }

  private clearEmptyState(): void {
    const empty = this.feedEl.querySelector('.feed-empty');
    if (empty) empty.remove();
  }

  private scrollToBottom(): void {
    this.feedEl.scrollTop = this.feedEl.scrollHeight;
  }
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
