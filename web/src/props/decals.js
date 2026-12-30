// The props' decals: an invented sticker set drawn on one canvas at load (no image files, no brands, no standards
// bodies' marks): a crush-hazard warning, station plates, steel rules, a load cell's calibration sticker, a rating plate,
// a pressure gauge's dial and the air cannon's maker's plate. Every name, number and date on them is invented.
//
//   const D = propDecals(THREE)   -> { texture, quad(name, width, height, segs) -> PlaneGeometry with uvs in that sticker,
//                                      cells, dispose() }
// Names: 'warn-crush', 'warn-pressure', 'station-P1', 'station-P2', 'station-R1', 'station-W1', 'station-B1', 'cal', 'rating',
// 'rule' (300 mm), 'rule-v' (the same, numbered for standing up), 'gauge' (a 0-250 bar dial), 'gauge-16' (0-16 bar),
// 'gauge-60' (0-60 bar, a small cell: for a 63 mm gauge seen from a metre or more),
// 'plate-cannon', 'tape', 'warn-swing' (a swinging load), 'rating-gantry', 'plate-vise' (the wood-end vise's maker's
// plate, 4:1).
const W = 2048, H = 1152;   // (the layout's units; the canvas is drawn at RES of them)
// the canvas at half the layout: 1024 x 576, 3.1 MB with its mipmaps. Chosen from the closest shots: the press's at 0.75 m
// with a 30 degree lens is about 2,700 px a metre at 1080 lines, and the smallest stickers here keep 3,200 or more
const RES = 0.5;
const CELLS = {
  'warn-crush': [0, 0, 640, 320], 'warn-pressure': [640, 0, 1280, 320], cal: [1280, 0, 1664, 192], rating: [1664, 0, 2048, 192],
  'plate-cannon': [1280, 192, 2048, 448], gauge: [0, 320, 384, 704],
  'station-P1': [384, 320, 640, 576], 'station-P2': [640, 320, 896, 576], 'station-R1': [896, 320, 1152, 576], 'station-W1': [1152, 448, 1408, 704], 'station-B1': [1728, 448, 1984, 704],
  'gauge-16': [1408, 448, 1728, 768], 'warn-swing': [384, 576, 768, 768], 'rating-gantry': [768, 576, 1152, 768], 'gauge-60': [1152, 320, 1280, 448],
  rule: [0, 768, 2048, 864], 'rule-v': [0, 864, 2048, 960], tape: [0, 960, 2048, 1024],
  'plate-vise': [0, 1024, 512, 1152],
};
const cache = new WeakMap();
const SANS = '"Helvetica Neue", Helvetica, Arial, sans-serif', MONO = 'ui-monospace, Menlo, monospace';

// a sticker's quad: a plane w x h with its uvs in the sticker's cell
const quadOf = THREE => (name, w, h, segs = 1) => {
  const r = CELLS[name]; if (!r) throw new Error(`props/decals: no sticker '${name}'`);
  const g = new THREE.PlaneGeometry(w, h, segs, 1), U = g.attributes.uv;
  for (let i = 0; i < U.count; i++) U.setXY(i, (r[0] + U.getX(i) * (r[2] - r[0])) / W, 1 - (r[3] - U.getY(i) * (r[3] - r[1])) / H);
  return g;
};

export function propDecals(THREE) {
  if (cache.has(THREE)) return cache.get(THREE);
  // (in node, where there is no canvas, the tools that build the props get the stickers' quads and an empty texture)
  if (typeof document === 'undefined') { const D = { texture: new THREE.Texture(), quad: quadOf(THREE), cells: CELLS, bytes: 0, dispose() {} }; cache.set(THREE, D); return D; }
  const cv = document.createElement('canvas'); cv.width = W * RES; cv.height = H * RES;
  const c = cv.getContext('2d'); c.scale(RES, RES);
  c.clearRect(0, 0, W, H);
  const box = (k, fn) => { const [x0, y0, x1, y1] = CELLS[k]; c.save(); c.translate(x0, y0); fn(x1 - x0, y1 - y0); c.restore(); };
  const rr = (x, y, w, h, r) => { c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath(); };
  const text = (s, x, y, size, { weight = 700, font = SANS, color = '#111', align = 'left', base = 'alphabetic', max } = {}) => { c.fillStyle = color; c.font = `${weight} ${size}px ${font}`; c.textAlign = align; c.textBaseline = base; c.fillText(s, x, y, max); };
  const triangle = (x, y, s, fill = '#f2c200') => {
    c.beginPath(); c.moveTo(x, y - s * 0.58); c.lineTo(x + s * 0.5, y + s * 0.29); c.lineTo(x - s * 0.5, y + s * 0.29); c.closePath();
    c.fillStyle = '#111'; c.fill(); c.lineJoin = 'round';
    c.beginPath(); c.moveTo(x, y - s * 0.44); c.lineTo(x + s * 0.39, y + s * 0.22); c.lineTo(x - s * 0.39, y + s * 0.22); c.closePath(); c.fillStyle = fill; c.fill();
  };
  // a warning label: black and yellow, a triangle with a pictogram, two lines of text
  // (drawn in a 640 x 320 layout, scaled to the cell)
  const boxAs = (k, W0, H0, fn) => box(k, (w, h) => { c.scale(w / W0, h / H0); fn(W0, H0); });
  const warning = (k, title, l1, l2, picto) => boxAs(k, 640, 320, (w, h) => {
    rr(4, 4, w - 8, h - 8, 18); c.fillStyle = '#f2c200'; c.fill();
    rr(14, 14, w - 28, h - 28, 12); c.lineWidth = 8; c.strokeStyle = '#111'; c.stroke();
    c.fillStyle = '#111'; c.fillRect(14, 14, w - 28, 74);
    text(title, w / 2, 70, 56, { color: '#f2c200', align: 'center', max: w - 60 });
    triangle(118, 205, 170); picto(118, 212);
    text(l1, 228, 180, 38, { max: w - 250 }); text(l2, 228, 228, 38, { max: w - 250 }); text('ZONE 2 · LAB SAFETY RULE 7', 228, 272, 22, { weight: 600, max: w - 250 });
  });
  warning('warn-crush', 'WARNING', 'CRUSH POINT', 'KEEP HANDS CLEAR', (x, y) => {
    c.fillStyle = '#111'; c.fillRect(x - 34, y - 52, 68, 14); c.fillRect(x - 6, y - 74, 12, 24);   // the platen and its rod
    c.fillRect(x - 40, y + 16, 80, 10);                                                             // the bed
    c.beginPath(); c.moveTo(x - 30, y + 14); c.quadraticCurveTo(x - 10, y - 18, x + 18, y - 4); c.lineTo(x + 26, y + 6); c.quadraticCurveTo(x, y - 2, x - 14, y + 14); c.closePath(); c.fill();   // a hand
  });
  warning('warn-pressure', 'CAUTION', 'STORED PRESSURE', 'VENT BEFORE SERVICE', (x, y) => {
    c.fillStyle = '#111'; c.beginPath(); c.arc(x, y - 10, 34, 0, Math.PI * 2); c.fill(); c.fillStyle = '#f2c200'; c.beginPath(); c.arc(x, y - 10, 24, 0, Math.PI * 2); c.fill();
    c.strokeStyle = '#111'; c.lineWidth = 7; c.beginPath(); c.moveTo(x, y - 10); c.lineTo(x + 16, y - 26); c.stroke();
  });
  warning('warn-swing', 'DANGER', 'SWINGING LOAD', 'KEEP OUT WHEN ARMED', (x, y) => {
    c.fillStyle = '#111'; c.fillRect(x - 40, y - 70, 80, 8);                                         // the beam
    c.strokeStyle = '#111'; c.lineWidth = 5; c.beginPath(); c.moveTo(x, y - 62); c.lineTo(x + 30, y - 6); c.stroke();   // the line
    c.beginPath(); c.arc(x + 34, y + 2, 16, 0, Math.PI * 2); c.fill();                              // the ball
    c.lineWidth = 4; c.beginPath(); c.arc(x, y - 62, 58, Math.PI * 0.2, Math.PI * 0.62); c.stroke();   // its swing
  });
  // station plates: a black square, white numbers, a thin white rule
  for (const s of ['P1', 'P2', 'R1', 'W1', 'B1']) box(`station-${s}`, (w, h) => {
    rr(6, 6, w - 12, h - 12, 20); c.fillStyle = '#121314'; c.fill();
    c.lineWidth = 5; c.strokeStyle = '#e8e6df'; rr(18, 18, w - 36, h - 36, 12); c.stroke();
    text('STATION', w / 2, 66, 30, { color: '#e8e6df', align: 'center', weight: 600 });
    text(s, w / 2, 196, 120, { color: '#e8e6df', align: 'center', weight: 800 });
  });
  // the load cell's calibration sticker: white, a green band, invented lab, dates and serial
  box('cal', (w, h) => {
    rr(3, 3, w - 6, h - 6, 14); c.fillStyle = '#f4f3ee'; c.fill();
    c.fillStyle = '#2f8f4e'; c.fillRect(3, 3, 76, h - 6);
    c.save(); c.translate(52, h / 2); c.rotate(-Math.PI / 2); text('CALIBRATED', 0, 0, 26, { color: '#fff', align: 'center', base: 'middle' }); c.restore();
    text('SHATTERLAB METROLOGY', 96, 38, 22, { weight: 700 });
    text('ID  LC-0412   RANGE 0-100 kN', 96, 76, 22, { weight: 500, font: MONO });
    text('CAL 2026-09-14   DUE 2027-09', 96, 112, 22, { weight: 500, font: MONO });
    text('BY', 96, 160, 22, { weight: 600 });
    c.strokeStyle = '#1d2a6b'; c.lineWidth = 3; c.beginPath(); c.moveTo(136, 158); c.bezierCurveTo(160, 120, 180, 175, 205, 140); c.bezierCurveTo(225, 118, 236, 172, 262, 150); c.bezierCurveTo(280, 136, 300, 160, 330, 146); c.stroke();
  });
  // a rating plate: brushed aluminium, black text, four rivets
  const brushed = (w, h) => {
    const g = c.createLinearGradient(0, 0, w, h); g.addColorStop(0, '#b9bcbf'); g.addColorStop(0.5, '#d3d5d7'); g.addColorStop(1, '#aeb1b4'); c.fillStyle = g; rr(3, 3, w - 6, h - 6, 10); c.fill();
    c.globalAlpha = 0.12; for (let i = 0; i < h; i += 2) { c.fillStyle = (i * 7919) % 3 ? '#fff' : '#000'; c.fillRect(6, i, w - 12, 1); } c.globalAlpha = 1;
    for (const [x, y] of [[18, 18], [w - 18, 18], [18, h - 18], [w - 18, h - 18]]) { c.fillStyle = '#8c9094'; c.beginPath(); c.arc(x, y, 8, 0, Math.PI * 2); c.fill(); c.fillStyle = '#e2e4e6'; c.beginPath(); c.arc(x - 2, y - 2, 4, 0, Math.PI * 2); c.fill(); }
  };
  box('rating', (w, h) => {
    brushed(w, h);
    text('BENCH PRESS  MODEL HX-100', 34, 44, 24, { weight: 800 });
    c.fillStyle = '#111'; c.fillRect(34, 54, w - 68, 3);
    text('RATED LOAD   100 kN', 34, 92, 21, { weight: 500, font: MONO });
    text('MAX PRESSURE 210 bar', 34, 124, 21, { weight: 500, font: MONO });
    text('SERIAL 0217   2019', 34, 156, 21, { weight: 500, font: MONO });
  });
  box('rating-gantry', (w, h) => {
    brushed(w, h);
    text('PORTAL GANTRY  PG-4', 34, 44, 24, { weight: 800 });
    c.fillStyle = '#111'; c.fillRect(34, 54, w - 68, 3);
    text('SAFE WORKING LOAD 500 kg', 34, 92, 21, { weight: 500, font: MONO });
    text('PROOF TESTED 2026-10-02', 34, 124, 21, { weight: 500, font: MONO });
    text('SERIAL G-0031   2021', 34, 156, 21, { weight: 500, font: MONO });
  });
  box('plate-cannon', (w, h) => {
    brushed(w, h);
    text('PNEUMATIC LAUNCHER  PL-50', 40, 58, 40, { weight: 800 });
    c.fillStyle = '#111'; c.fillRect(40, 72, w - 80, 4);
    text('BORE 51 mm      BARREL 1.70 m', 40, 122, 30, { weight: 500, font: MONO });
    text('MAX WORKING PRESSURE 16 bar', 40, 164, 30, { weight: 500, font: MONO });
    text('SERIAL SL-0003   BUILT 2024', 40, 206, 30, { weight: 500, font: MONO });
  });
  box('plate-vise', (w, h) => {
    brushed(w, h);
    text('MACHINE VISE  MV-80', 36, 50, 34, { weight: 800 });
    c.fillStyle = '#111'; c.fillRect(36, 60, w - 72, 3);
    text('JAW 80 mm   OPENS 100 mm', 36, 88, 19, { weight: 500, font: MONO });
    text('SERIAL V-0412   CAST 2019', 36, 112, 19, { weight: 500, font: MONO });
  });
  // pressure gauges' dials: 0-250 bar (the presses'), 0-16 bar (the cannon's) and 0-60 bar (the bottle's test pump) over
  // 270 degrees, minor ticks, numbers, a red band past the working limit; ref: drawn at that size and scaled to its cell;
  // needle false: the needle left off for a live one drawn over the dial (bottlepress.js), its stop pin under zero drawn
  const dial = (k, max, step, every, red, ref = 0, needle = true) => (ref ? (fn => boxAs(k, ref, ref, fn)) : (fn => box(k, fn)))((w, h) => {
    const cx = w / 2, cy = h / 2, R = w * 0.48;
    c.fillStyle = '#f3f1ea'; c.beginPath(); c.arc(cx, cy, R, 0, Math.PI * 2); c.fill();
    const a0 = Math.PI * 0.75, span = Math.PI * 1.5, ang = v => a0 + span * v / max;
    c.strokeStyle = '#c0261d'; c.lineWidth = 14; c.beginPath(); c.arc(cx, cy, R * 0.82, ang(red), ang(max)); c.stroke();
    for (let i = 0; i <= Math.round(max / step); i++) {
      const v = i * step, a = ang(v), big = Math.abs(v / every - Math.round(v / every)) < 1e-6, mid = i % 2 === 0, r0 = R * (big ? 0.72 : mid ? 0.78 : 0.82);
      c.strokeStyle = '#111'; c.lineWidth = big ? 5 : 2.5; c.beginPath(); c.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0); c.lineTo(cx + Math.cos(a) * R * 0.9, cy + Math.sin(a) * R * 0.9); c.stroke();
      if (big) text(String(Math.round(v)), cx + Math.cos(a) * R * 0.56, cy + Math.sin(a) * R * 0.56, 30, { align: 'center', base: 'middle', weight: 700 });
    }
    text('bar', cx, cy + R * 0.42, 28, { align: 'center', weight: 600 });
    text('CL 1.6', cx, cy + R * 0.62, 18, { align: 'center', weight: 500 });
    // the needle, resting at zero against its stop pin (or only the pin)
    c.fillStyle = '#111'; c.beginPath(); c.arc(cx + Math.cos(ang(0) - 0.09) * R * 0.66, cy + Math.sin(ang(0) - 0.09) * R * 0.66, 5, 0, Math.PI * 2); c.fill();
    if (!needle) return;
    c.beginPath(); c.arc(cx, cy, 12, 0, Math.PI * 2); c.fill();
    c.strokeStyle = '#111'; c.lineWidth = 6; c.beginPath(); c.moveTo(cx, cy); c.lineTo(cx + Math.cos(ang(0) - 0.04) * R * 0.78, cy + Math.sin(ang(0) - 0.04) * R * 0.78); c.stroke();
  });
  dial('gauge', 250, 5, 50, 210); dial('gauge-16', 16, 0.5, 2, 12); dial('gauge-60', 60, 2, 10, 50, 384, false);
  // steel rules: mm ticks, longer each 5 and 10, numbered each 10 (cm); 'rule-v' numbered turned for standing up
  const rule = (k, turned) => box(k, (w, h) => {
    const g = c.createLinearGradient(0, 0, 0, h); g.addColorStop(0, '#c9ccd0'); g.addColorStop(0.5, '#e2e4e6'); g.addColorStop(1, '#b8bbbf'); c.fillStyle = g; rr(2, 2, w - 4, h - 4, 6); c.fill();
    const mm = (w - 40) / 300;
    for (let i = 0; i <= 300; i++) {
      const x = 20 + i * mm, L = i % 10 === 0 ? h * 0.5 : i % 5 === 0 ? h * 0.34 : h * 0.22;
      c.fillStyle = '#16171a'; c.fillRect(x - 0.9, 4, 1.8, L);
      if (i % 10 === 0 && i > 0 && i < 300) {
        if (turned) { c.save(); c.translate(x + 4, h * 0.62); c.rotate(Math.PI / 2); text(String(i / 10), 0, 0, 22, { base: 'middle', weight: 700 }); c.restore(); }
        else text(String(i / 10), x, h * 0.88, 26, { align: 'center', weight: 700 });
      }
    }
    text('mm', w - 64, h * 0.9, 18, { weight: 600 });
  });
  rule('rule', false); rule('rule-v', true);
  // hazard tape: black and yellow at 45 degrees
  box('tape', (w, h) => { c.fillStyle = '#f2c200'; c.fillRect(0, 0, w, h); c.fillStyle = '#121212'; for (let x = -h; x < w + h; x += h) { c.beginPath(); c.moveTo(x, h); c.lineTo(x + h / 2, 0); c.lineTo(x + h, 0); c.lineTo(x + h / 2, h); c.closePath(); c.fill(); } });

  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
  const quad = quadOf(THREE);
  const D = { texture: tex, quad, cells: CELLS, bytes: W * H * RES * RES * 4 * 4 / 3, dispose() { tex.dispose(); } };
  cache.set(THREE, D);
  return D;
}
