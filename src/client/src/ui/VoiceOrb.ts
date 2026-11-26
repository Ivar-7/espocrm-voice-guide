import type { AgentState } from '../../../shared/protocol';

/**
 * Custom Canvas 2D reactive liquid-amber orb driven by real mic & speech RMS energy.
 */
export class VoiceOrb {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private state: AgentState = 'idle';
  private targetLevel = 0;
  private smoothLevel = 0;
  private phase = 0;
  private rafId: number | null = null;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('2D context unavailable for VoiceOrb');
    this.ctx = ctx;
    this.startLoop();
  }

  setState(state: AgentState): void {
    this.state = state;
  }

  setAmplitude(level: number): void {
    this.targetLevel = Math.max(0, Math.min(1, level));
  }

  private startLoop(): void {
    const render = () => {
      this.draw();
      this.rafId = requestAnimationFrame(render);
    };
    this.rafId = requestAnimationFrame(render);
  }

  private draw(): void {
    const dpr = window.devicePixelRatio || 1;
    const rect = this.canvas.getBoundingClientRect();
    const w = Math.max(1, Math.round(rect.width * dpr));
    const h = Math.max(1, Math.round(rect.height * dpr));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }

    const ctx = this.ctx;
    ctx.clearRect(0, 0, w, h);

    this.smoothLevel += (this.targetLevel - this.smoothLevel) * 0.16;
    const speed =
      this.state === 'speaking'
        ? 0.055
        : this.state === 'acting' || this.state === 'connecting'
          ? 0.045
          : this.state === 'listening'
            ? 0.025
            : 0.015;
    this.phase += speed;

    const cx = w / 2;
    const cy = h / 2;
    const baseRadius = Math.min(w, h) * 0.31;
    const pulse =
      Math.sin(this.phase * 1.4) * (baseRadius * 0.04) +
      this.smoothLevel * (baseRadius * 0.24);
    const radius = baseRadius + pulse;

    const palette = this.getPalette();

    // Outer ambient halo
    const halo = ctx.createRadialGradient(cx, cy, radius * 0.35, cx, cy, radius * 1.75);
    halo.addColorStop(0, palette.glowStrong);
    halo.addColorStop(0.55, palette.glowSoft);
    halo.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(cx, cy, radius * 1.75, 0, Math.PI * 2);
    ctx.fill();

    // Organic morphing liquid ring
    ctx.save();
    ctx.beginPath();
    const points = 64;
    for (let i = 0; i <= points; i++) {
      const angle = (i / points) * Math.PI * 2;
      const wobble =
        Math.sin(angle * 3 + this.phase * 1.8) * (1.5 + this.smoothLevel * 8) * dpr +
        Math.cos(angle * 5 - this.phase * 1.2) * (1.0 + this.smoothLevel * 4) * dpr;
      const r = radius + wobble;
      const x = cx + Math.cos(angle) * r;
      const y = cy + Math.sin(angle) * r;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();

    const core = ctx.createRadialGradient(
      cx - radius * 0.28,
      cy - radius * 0.28,
      radius * 0.08,
      cx,
      cy,
      radius * 1.1
    );
    core.addColorStop(0, palette.highlight);
    core.addColorStop(0.48, palette.mid);
    core.addColorStop(1, palette.deep);
    ctx.fillStyle = core;
    ctx.fill();
    ctx.restore();

    // Fine specular ring
    ctx.strokeStyle = palette.rim;
    ctx.lineWidth = 1.2 * dpr;
    ctx.beginPath();
    ctx.arc(cx, cy, radius * 1.12, 0, Math.PI * 2);
    ctx.stroke();
  }

  private getPalette() {
    switch (this.state) {
      case 'acting':
        return {
          highlight: '#FFF4D6',
          mid: '#F59E0B',
          deep: '#92400E',
          glowStrong: 'rgba(245, 158, 11, 0.34)',
          glowSoft: 'rgba(217, 119, 6, 0.08)',
          rim: 'rgba(253, 230, 138, 0.35)'
        };
      case 'speaking':
        return {
          highlight: '#FFFBEB',
          mid: '#F4B860',
          deep: '#B45309',
          glowStrong: 'rgba(244, 184, 96, 0.42)',
          glowSoft: 'rgba(217, 119, 6, 0.12)',
          rim: 'rgba(254, 243, 199, 0.45)'
        };
      case 'error':
        return {
          highlight: '#FEE2E2',
          mid: '#EF4444',
          deep: '#7F1D1D',
          glowStrong: 'rgba(239, 68, 68, 0.3)',
          glowSoft: 'rgba(185, 28, 28, 0.06)',
          rim: 'rgba(252, 165, 165, 0.35)'
        };
      case 'listening':
        return {
          highlight: '#FEF3C7',
          mid: '#E59838',
          deep: '#78350F',
          glowStrong: 'rgba(229, 152, 56, 0.28)',
          glowSoft: 'rgba(180, 83, 9, 0.06)',
          rim: 'rgba(245, 208, 138, 0.28)'
        };
      default:
        return {
          highlight: '#F5E6C8',
          mid: '#C48335',
          deep: '#5C3411',
          glowStrong: 'rgba(196, 131, 53, 0.22)',
          glowSoft: 'rgba(120, 53, 15, 0.05)',
          rim: 'rgba(245, 230, 200, 0.2)'
        };
    }
  }

  destroy(): void {
    if (this.rafId !== null) cancelAnimationFrame(this.rafId);
  }
}
