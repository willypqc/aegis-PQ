import qrcode from 'qrcode-generator';

export function latticeSvg(): string {
  let paths = '';
  const cx = 150;
  const cy = 100;
  for (let ring = 1; ring <= 5; ring++) {
    const R = ring * 22;
    const pts: string[] = [];
    for (let k = 0; k < 6; k++) {
      const a = (Math.PI / 3) * k - Math.PI / 6;
      pts.push(`${(cx + R * Math.cos(a)).toFixed(1)},${(cy + R * Math.sin(a)).toFixed(1)}`);
    }
    paths += `<polygon points="${pts.join(' ')}" fill="none" stroke="rgba(255,255,255,${(0.22 - ring * 0.03).toFixed(2)})" stroke-width="1"/>`;
  }
  for (let k = 0; k < 6; k++) {
    const a = (Math.PI / 3) * k - Math.PI / 6;
    paths += `<line x1="${cx}" y1="${cy}" x2="${(cx + 110 * Math.cos(a)).toFixed(1)}" y2="${(cy + 110 * Math.sin(a)).toFixed(1)}" stroke="rgba(255,255,255,.08)" stroke-width="1"/>`;
  }
  for (let ring = 1; ring <= 4; ring++) {
    for (let k = 0; k < 6; k++) {
      const a = (Math.PI / 3) * k - Math.PI / 6;
      paths += `<circle cx="${(cx + ring * 22 * Math.cos(a)).toFixed(1)}" cy="${(cy + ring * 22 * Math.sin(a)).toFixed(1)}" r="1.6" fill="rgba(189,180,255,${(0.7 - ring * 0.12).toFixed(2)})"/>`;
    }
  }
  return `<svg class="lattice" viewBox="0 0 250 220" aria-hidden="true">${paths}</svg>`;
}

export function waveSvg(pk: Uint8Array): string {
  const W = 400;
  const H = 64;
  const mid = H / 2;
  const line = (offset: number, amp: number) => {
    const pts: string[] = [];
    const n = 80;
    for (let i = 0; i <= n; i++) {
      const b = pk[(i * 11 + offset) % pk.length]!;
      const b2 = pk[(i * 7 + offset + 3) % pk.length]!;
      const env = Math.sin((i / n) * Math.PI);
      const v = ((b - 128) / 128) * 0.7 + Math.sin(i / 3 + offset) * ((b2 - 128) / 128) * 0.3;
      pts.push(`${((i / n) * W).toFixed(1)},${(mid + v * amp * (0.35 + 0.65 * env)).toFixed(1)}`);
    }
    return pts.join(' ');
  };
  return `<svg class="wave" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true">
    <defs><linearGradient id="wg" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#8B5CF6"/><stop offset=".55" stop-color="#2DD4BF"/><stop offset="1" stop-color="#34D399"/></linearGradient></defs>
    <line x1="0" y1="${mid}" x2="${W}" y2="${mid}" stroke="rgba(226,232,240,.08)"/>
    <polyline fill="none" stroke="#8B5CF6" stroke-width="1" opacity=".35" points="${line(40, 26)}"/>
    <polyline fill="none" stroke="url(#wg)" stroke-width="1.6" stroke-linejoin="round" points="${line(0, 24)}"/>
  </svg>`;
}

export function renderQrSvg(text: string): string {
  const qr = qrcode(0, 'M');
  qr.addData(text);
  qr.make();
  const count = qr.getModuleCount();
  const pad = 3;
  const size = count + pad * 2;
  let paths = '';
  for (let r = 0; r < count; r++) {
    for (let c = 0; c < count; c++) {
      if (qr.isDark(r, c)) {
        paths += `M${c + pad},${r + pad}h1v1h-1z`;
      }
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges" role="img" aria-label="Vault PDA address QR code"><rect width="${size}" height="${size}" rx="2" fill="#E8EAED"/><path d="${paths}" fill="#090A0C"/></svg>`;
}
