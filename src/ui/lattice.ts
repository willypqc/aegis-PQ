/** Project a trefoil of fine filaments, keeping the crossings opaque. */
export function mountLattice(canvas: HTMLCanvasElement): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  canvas.width = canvas.height = 1440;
  ctx.setTransform(2, 0, 0, 2, 720, 720);
  const { sin, cos, PI } = Math;
  const tau = 2 * PI;
  for (let i = 0; i < 720; i++) {
    const r = 320 + (i % 10 === 0 ? 8 : 2);
    const t = tau * i / 720;
    ctx.strokeStyle = i % 90 ? '#a4caff45' : '#baffee';
    ctx.beginPath();
    ctx.moveTo(318*cos(t),318*sin(t));
    ctx.lineTo(r*cos(t),r*sin(t));
    ctx.stroke();
  }
  for (let i = 0; i < 900; i++) {
    const t = i * 2.4;
    const r = 350 * Math.sqrt(i / 900);
    ctx.fillStyle = i % 7 ? '#99caee55' : '#dcffffcc';
    ctx.fillRect(r*cos(t),r*sin(t),1.4,1.4);
  }
  // Each cross section is perpendicular to the projected centerline.
  const sections = Array.from({length: 540}, (_, i) => {
    const t = i * tau / 540;
    const x = 78*(sin(t)+2*sin(2*t));
    const y = 34 + 78*(cos(t)-2*cos(2*t));
    const a = Math.atan2(-sin(t)+4*sin(2*t),cos(t)+4*cos(2*t));
    const z = sin(3*t);
    const ring = Array.from({length: 73}, (_, j) => {
      const u = j*PI/72;
      const w = 59*cos(u);
      const light = 24 + 33*sin(u) + 13*z + 18*cos(3*u+4*t);
      return { x:x-w*sin(a), y:y+w*cos(a),
        color:'hsl('+(217+54*sin(t-1.7)+12*cos(u))+' 95% '+light+'%)' };
    });
    return {i,z,ring};
  });
  for (const {i,ring} of [...sections].sort((a,b)=>a.z-b.z)) {
    const next = sections[(i+1)%sections.length]!.ring;
    ctx.fillStyle = '#070f20';
    ctx.beginPath();
    for (const p of [ring[0],ring[72],next[72],next[0]]) ctx.lineTo(p!.x,p!.y);
    ctx.fill();
    ctx.lineWidth = .95;
    ring.forEach((p,j)=>{
      ctx.strokeStyle = p.color;
      ctx.beginPath();
      ctx.moveTo(p.x,p.y);
      ctx.lineTo(next[j]!.x,next[j]!.y);
      ctx.stroke();
    });
  }
}
