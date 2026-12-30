// The can's printed band: an invented design (no brand: a lemon sparkling water), drawn once into a canvas and wrapped
// round the can by each point's first place (u round the can, the front panel facing the camera; v up the printed band).
// The layout is a drinks can's: the flavour's name and fruit on the front, a wave of colour round it, and on the back a
// panel of small print, a barcode and the volume. Colours and layout chosen; drawn here, no image files.
//   canPrint(THREE) -> THREE.CanvasTexture (2048 x 1024: u the whole way round, v the band from its bottom), or null
//   without a canvas (node)
export function canPrint(THREE) {
  const W = 2048, H = 1024;
  const cv = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(W, H) : typeof document !== 'undefined' ? Object.assign(document.createElement('canvas'), { width: W, height: H }) : null;
  if (!cv) return null;
  const g = cv.getContext('2d');
  // a seeded generator, so the print is the same every load
  let s = 7; const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  // the ground: a deep red, lighter towards the middle of the band
  const bg = g.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, '#6e0c16'); bg.addColorStop(0.45, '#b3172a'); bg.addColorStop(1, '#5c0a12');
  g.fillStyle = bg; g.fillRect(0, 0, W, H);
  // the wave: a pale yellow ribbon edged in white, once round the can
  const wave = (y0, a, ph) => x => y0 + a * Math.sin(x / W * Math.PI * 2 + ph) + a * 0.35 * Math.sin(x / W * Math.PI * 6 + ph * 2);
  const band = (top, bot, fill) => { g.beginPath(); for (let x = 0; x <= W; x += 8) g.lineTo(x, top(x)); for (let x = W; x >= 0; x -= 8) g.lineTo(x, bot(x)); g.closePath(); g.fillStyle = fill; g.fill(); };
  band(wave(H * 0.66, 46, 0.4), wave(H * 0.74, 52, 0.55), '#f6f1e4');
  band(wave(H * 0.675, 44, 0.42), wave(H * 0.725, 48, 0.53), '#f2c230');
  band(wave(H * 0.2, 30, 2.1), wave(H * 0.235, 34, 2.2), 'rgba(255,255,255,0.75)');
  // fine bubbles over the ground
  for (let i = 0; i < 420; i++) { const x = rnd() * W, y = rnd() * H, r = 2 + rnd() ** 3 * 16; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.strokeStyle = `rgba(255,236,220,${0.12 + rnd() * 0.25})`; g.lineWidth = 1.5 + r * 0.12; g.stroke(); }
  // the front (u 0.25, facing the camera): a lemon slice and the flavour's name
  const fx = W * 0.25;
  const slice = (cx, cy, R) => {
    g.beginPath(); g.arc(cx, cy, R, 0, Math.PI * 2); g.fillStyle = '#f7d23a'; g.fill();
    g.beginPath(); g.arc(cx, cy, R * 0.9, 0, Math.PI * 2); g.fillStyle = '#fbf3cf'; g.fill();
    for (let k = 0; k < 10; k++) { const a0 = k / 10 * Math.PI * 2 + 0.05, a1 = (k + 1) / 10 * Math.PI * 2 - 0.05; g.beginPath(); g.moveTo(cx + Math.cos((a0 + a1) / 2) * R * 0.12, cy + Math.sin((a0 + a1) / 2) * R * 0.12); g.arc(cx, cy, R * 0.82, a0, a1); g.closePath(); g.fillStyle = '#f5cf2e'; g.fill(); }
    g.beginPath(); g.arc(cx, cy, R * 0.1, 0, Math.PI * 2); g.fillStyle = '#fbf3cf'; g.fill();
  };
  slice(fx + 150, H * 0.36, 150); slice(fx - 190, H * 0.3, 92);
  g.save(); g.translate(fx, H * 0.6); g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = '900 210px "Helvetica Neue", Helvetica, Arial, sans-serif'; g.lineJoin = 'round';
  g.lineWidth = 22; g.strokeStyle = '#4a0710'; g.strokeText('LEMON', 0, 0); g.fillStyle = '#ffffff'; g.fillText('LEMON', 0, 0);
  g.font = '700 58px "Helvetica Neue", Helvetica, Arial, sans-serif'; g.fillStyle = '#fff4d6'; g.fillText('S P A R K L I N G   W A T E R', 0, 150);
  g.font = '600 40px "Helvetica Neue", Helvetica, Arial, sans-serif'; g.fillStyle = 'rgba(255,240,220,0.85)'; g.fillText('no sugar  ·  natural flavour', 0, 215);
  g.restore();
  // the back (u 0.75): a panel of small print, a barcode, the volume
  const bx = W * 0.75 - 170, by = H * 0.14;
  g.fillStyle = '#f7f2ea'; g.fillRect(bx, by, 340, 420);
  g.fillStyle = '#2b2b2b'; g.fillRect(bx + 14, by + 14, 312, 34);
  g.font = '700 26px Helvetica, Arial, sans-serif'; g.fillStyle = '#f7f2ea'; g.textAlign = 'left'; g.fillText('per 100 ml', bx + 24, by + 40);
  g.fillStyle = '#3a3a3a';
  for (let r = 0; r < 11; r++) { const y = by + 70 + r * 30; g.fillRect(bx + 18, y, 150 + rnd() * 80, 9); g.fillRect(bx + 270, y, 40 + rnd() * 20, 9); g.fillRect(bx + 14, y + 19, 312, 2); }
  // (the barcode: invented bars)
  const cx0 = bx + 30, cy0 = by + 470;
  g.fillStyle = '#ffffff'; g.fillRect(cx0 - 16, cy0 - 14, 312, 150);
  g.fillStyle = '#111111'; for (let x = cx0; x < cx0 + 280;) { const w = 2 + Math.floor(rnd() * 4) * 2; if (rnd() > 0.42) g.fillRect(x, cy0, w, 104); x += w + 2 + Math.floor(rnd() * 3) * 2; }
  g.font = '600 22px Helvetica, Arial, sans-serif'; g.fillText('LOT 18 12  ·  BB 06 27', cx0 + 40, cy0 + 128);
  g.font = '800 64px "Helvetica Neue", Helvetica, Arial, sans-serif'; g.fillStyle = '#ffffff'; g.textAlign = 'center'; g.fillText('330 ml', W * 0.75, H * 0.86);
  // fine print in lines round the bottom of the band
  g.font = '500 20px Helvetica, Arial, sans-serif'; g.fillStyle = 'rgba(255,235,225,0.7)'; g.textAlign = 'left';
  for (let x = 40; x < W; x += 520) g.fillText('Store cool  ·  Best before: see base  ·  Recycle me', x, H * 0.955);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace; t.wrapS = THREE.RepeatWrapping; t.wrapT = THREE.ClampToEdgeWrapping; t.anisotropy = 8;
  // (no mipmaps: u wraps at the back of the can, where a mip level would show the seam)
  t.generateMipmaps = false; t.minFilter = THREE.LinearFilter; t.magFilter = THREE.LinearFilter;
  return t;
}
