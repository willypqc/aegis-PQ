import qrcode from 'qrcode-generator';

/** Falcon-512 public key: 1 header byte, then 512 coefficients mod 12289, 14 bits each. */
export function keyMapSvg(pk: Uint8Array): string {
  const paths = ['', '', '', ''];
  let acc = 0, bits = 0, i = 0;
  for (let p = 1; p < pk.length && i < 512; p++) {
    acc = ((acc << 8) | pk[p]!) & 0x3fffff;
    bits += 8;
    if (bits >= 14) {
      bits -= 14;
      const v = (acc >> bits) & 0x3fff;
      const level = Math.min(3, Math.floor((v * 4) / 12289));
      paths[level] += `M${i % 32} ${Math.floor(i / 32)}h.72v.72h-.72z`;
      i++;
    }
  }
  return `<svg class="keymap" viewBox="0 0 31.72 15.72" role="img" aria-label="Map of the 512 coefficients of your Falcon-512 public key">${paths
    .map((d, l) => `<path class="k${l}" d="${d}"/>`)
    .join('')}</svg>`;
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
