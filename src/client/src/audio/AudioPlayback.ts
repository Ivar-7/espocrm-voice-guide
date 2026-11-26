/**
 * Gapless 24kHz Int16 PCM audio player with instant flush() on barge-in interruption.
 */
export class AudioPlayback {
  private context: AudioContext | null = null;
  private activeSources = new Set<AudioBufferSourceNode>();
  private nextStartTime = 0;
  private onRms: (rms: number) => void;
  private rmsDecayTimer: number | null = null;

  constructor(onRms: (rms: number) => void) {
    this.onRms = onRms;
  }

  init(): void {
    if (!this.context) {
      this.context = new AudioContext({ sampleRate: 24000 });
    }
    if (this.context.state === 'suspended') {
      void this.context.resume();
    }
  }

  enqueueBase64Pcm(base64: string, sampleRate = 24000): void {
    this.init();
    if (!this.context) return;

    const bytes = base64ToUint8Array(base64);
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const sampleCount = Math.floor(bytes.byteLength / 2);
    if (sampleCount === 0) return;

    const float32 = new Float32Array(sampleCount);
    let sumSq = 0;
    for (let i = 0; i < sampleCount; i++) {
      const s = view.getInt16(i * 2, true) / 32768;
      float32[i] = s;
      sumSq += s * s;
    }

    const rms = Math.min(1, Math.sqrt(sumSq / sampleCount) * 3.8);
    this.onRms(rms);
    if (this.rmsDecayTimer) window.clearTimeout(this.rmsDecayTimer);
    this.rmsDecayTimer = window.setTimeout(() => this.onRms(0), 220);

    const buffer = this.context.createBuffer(1, sampleCount, sampleRate);
    buffer.copyToChannel(float32, 0);

    const source = this.context.createBufferSource();
    source.buffer = buffer;
    source.connect(this.context.destination);

    const now = this.context.currentTime;
    const startAt = Math.max(now + 0.02, this.nextStartTime);
    this.nextStartTime = startAt + buffer.duration;

    this.activeSources.add(source);
    source.onended = () => {
      this.activeSources.delete(source);
    };
    source.start(startAt);
  }

  /**
   * Immediately halts all queued agent speech when the user interrupts (barge-in).
   */
  flush(): void {
    for (const source of this.activeSources) {
      try {
        source.stop();
        source.disconnect();
      } catch {
        // Ignore already-stopped sources
      }
    }
    this.activeSources.clear();
    if (this.context) {
      this.nextStartTime = this.context.currentTime;
    }
    this.onRms(0);
  }

  close(): void {
    this.flush();
    if (this.context) {
      void this.context.close();
      this.context = null;
    }
  }
}

function base64ToUint8Array(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}
