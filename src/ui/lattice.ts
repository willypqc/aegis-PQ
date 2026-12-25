/** Onboarding animation: a slowly waving lattice where a signal locks onto the nearest point. */
export function mountLattice(canvas: HTMLCanvasElement): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  const COLS = 17;
  const ROWS = 11;
  let pointer: { x: number; y: number } | null = null;

  const at = (e: PointerEvent) => {
    const r = canvas.getBoundingClientRect();
    pointer = { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  canvas.addEventListener('pointermove', at);
  canvas.addEventListener('pointerdown', at);
  canvas.addEventListener('pointerleave', () => (pointer = null));

  const draw = (ms: number) => {
    const t = reduced.matches ? 0 : ms / 1000;
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    // Perspective projection of a waving plane.
    const pts = Array.from({ length: ROWS }, (_, r) =>
      Array.from({ length: COLS }, (_, c) => {
        const depth = r / (ROWS - 1);
        const scale = 0.45 + depth * 0.65;
        const wave = Math.sin(c * 0.55 + t * 1.1) * Math.cos(r * 0.6 + t * 0.8);
        return {
          x: w / 2 + (c - (COLS - 1) / 2) * (w / (COLS - 1)) * scale,
          y: h * 0.16 + depth * h * 0.68 + wave * 14 * scale,
          scale,
          wave,
        };
      }),
    );

    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(52,211,153,.16)';
    ctx.beginPath();
    pts.forEach((row, r) =>
      row.forEach((p, c) => {
        const right = row[c + 1];
        const down = pts[r + 1]?.[c];
        if (right) { ctx.moveTo(p.x, p.y); ctx.lineTo(right.x, right.y); }
        if (down) { ctx.moveTo(p.x, p.y); ctx.lineTo(down.x, down.y); }
      }),
    );
    ctx.stroke();

    for (const p of pts.flat()) {
      ctx.globalAlpha = Math.min(1, 0.25 + p.scale * 0.4 + p.wave * 0.25);
      ctx.fillStyle = '#98A0AE';
      ctx.beginPath();
      ctx.arc(p.x, p.y, 1.8 * p.scale, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    const target = pointer ?? {
      x: w / 2 + Math.sin(t * 0.7) * w * 0.28,
      y: h / 2 + Math.sin(t * 1.13) * h * 0.22,
    };
    let near = pts[0]![0]!;
    for (const p of pts.flat()) {
      if (Math.hypot(p.x - target.x, p.y - target.y) < Math.hypot(near.x - target.x, near.y - target.y)) near = p;
    }
    ctx.strokeStyle = '#34D399';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(target.x, target.y);
    ctx.lineTo(near.x, near.y);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(near.x, near.y, 7 + Math.sin(t * 4) * 1.5, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = '#34D399';
    ctx.beginPath();
    ctx.arc(near.x, near.y, 3, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#F4F5F7';
    ctx.beginPath();
    ctx.arc(target.x, target.y, 3, 0, Math.PI * 2);
    ctx.fill();
  };

  // The loop ends once the screen is re-rendered and this canvas is removed.
  // Browsers pause requestAnimationFrame in hidden tabs.
  const loop = (ms: number) => {
    if (!canvas.isConnected) return;
    draw(ms);
    if (!reduced.matches) requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
}
