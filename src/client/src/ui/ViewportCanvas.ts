export class ViewportCanvas {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private logicalWidth = 1280;
  private logicalHeight = 800;
  private hasFrame = false;
  private onInteract: {
    click: (x: number, y: number) => void;
    scroll: (deltaY: number) => void;
  };

  constructor(
    canvas: HTMLCanvasElement,
    onInteract: { click: (x: number, y: number) => void; scroll: (deltaY: number) => void }
  ) {
    this.canvas = canvas;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('2D context unavailable for ViewportCanvas');
    this.ctx = ctx;
    this.onInteract = onInteract;
    this.bindPointerEvents();
  }

  setViewportSize(width: number, height: number): void {
    this.logicalWidth = width;
    this.logicalHeight = height;
    this.canvas.width = width;
    this.canvas.height = height;
  }

  renderFrame(base64Jpeg: string, width: number, height: number): void {
    if (width && height && (this.logicalWidth !== width || this.logicalHeight !== height)) {
      this.setViewportSize(width, height);
    }

    const img = new Image();
    img.onload = () => {
      this.hasFrame = true;
      this.ctx.drawImage(img, 0, 0, this.canvas.width, this.canvas.height);
    };
    img.src = `data:image/jpeg;base64,${base64Jpeg}`;
  }

  clear(): void {
    this.hasFrame = false;
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
  }

  private bindPointerEvents(): void {
    this.canvas.addEventListener('click', (e) => {
      if (!this.hasFrame) return;
      const rect = this.canvas.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return;

      const scaleX = this.logicalWidth / rect.width;
      const scaleY = this.logicalHeight / rect.height;
      const x = Math.round((e.clientX - rect.left) * scaleX);
      const y = Math.round((e.clientY - rect.top) * scaleY);
      this.onInteract.click(x, y);
    });

    this.canvas.addEventListener(
      'wheel',
      (e) => {
        if (!this.hasFrame) return;
        e.preventDefault();
        this.onInteract.scroll(Math.round(e.deltaY));
      },
      { passive: false }
    );
  }
}
