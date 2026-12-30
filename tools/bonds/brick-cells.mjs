// BONDS: find the whole bricks in the photographed brick texture (tools/assets/BONDS.json's bonds_brick, packed by
// tools/fetch-assets.mjs) for web/src/bonds/brick-cells.json, each wall brick taking one of them (web/src/bonds/textures.js).
//   node tools/bonds/brick-cells.mjs web/public/assets/textures/bonds_brick_color.webp web/src/bonds/brick-cells.json [overlay.png]
// Needs ImageMagick (magick). Run it again when bonds_brick's photograph changes, and look at the overlay.
// Find the whole bricks in a photographed running-bond brick texture: mortar is the mid-grey low-chroma colour between
// them; rows from the horizontal mortar lines, then each row's head joints. Writes JSON rects in uv (0..1, v down) and
// an overlay to check.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
const [src, out, overlay] = process.argv.slice(2), S = 1024;
const raw = execFileSync('magick', [src, '-resize', `${S}x${S}!`, '-depth', '8', 'rgb:-'], { maxBuffer: 64e6 });
const score = new Float32Array(S * S);
for (let i = 0; i < S * S; i++) {
  const r = raw[i * 3] / 255, g = raw[i * 3 + 1] / 255, b = raw[i * 3 + 2] / 255, L = (r + g + b) / 3, ch = Math.max(r, g, b) - Math.min(r, g, b);
  score[i] = Math.exp(-(((L - 0.36) / 0.09) ** 2)) * Math.max(0, 1 - ch * 4);
}
// rows: the mean score of each pixel row, smoothed; peaks are bed joints
const rowP = new Float32Array(S); for (let y = 0; y < S; y++) { let s = 0; for (let x = 0; x < S; x++) s += score[y * S + x]; rowP[y] = s / S; }
const smooth = (a, w) => a.map((_, i) => { let s = 0, n = 0; for (let k = -w; k <= w; k++) { const j = (i + k + a.length) % a.length; s += a[j]; n++; } return s / n; });
const peaks = (a, minGap) => { const p = []; for (let i = 0; i < a.length; i++) { const v = a[i]; let ok = true; for (let k = -minGap; k <= minGap; k++) if (a[(i + k + a.length) % a.length] > v) { ok = false; break; } if (ok && v > 0) p.push(i); } return p; };
const rs = smooth(rowP, 3), bed = peaks(rs, 25);
const rects = [];
for (let r = 0; r < bed.length; r++) {
  const y0 = bed[r], y1 = r + 1 < bed.length ? bed[r + 1] : bed[0] + S;
  if (y1 - y0 < 40 || y1 - y0 > 120) continue;
  const m0 = y0 + Math.round((y1 - y0) * 0.25), m1 = y0 + Math.round((y1 - y0) * 0.75);
  const colP = new Float32Array(S); for (let x = 0; x < S; x++) { let s = 0; for (let y = m0; y < m1; y++) s += score[(y % S) * S + x]; colP[x] = s / (m1 - m0); }
  const cs = smooth(colP, 2), head = peaks(cs, 60).filter(x => cs[x] > 0.25);
  for (let c = 0; c < head.length; c++) {
    const x0 = head[c], x1 = c + 1 < head.length ? head[c + 1] : head[0] + S;
    if (x1 - x0 < 120 || x1 - x0 > 320) continue;
    // the brick body: inset from the joints' centres by half a joint (about 4 % of a row height each side... measured: 8 px of 1024)
    const jx = 9, jy = 9;
    rects.push([(x0 + jx) / S, (y0 + jy) / S, (x1 - jx) / S, (y1 - jy) / S]);
  }
}
fs.writeFileSync(out, JSON.stringify({ texture: 'bonds_brick', note: 'whole bricks found in the texture (uv, v down, may run past 1: the texture repeats)', rects: rects.map(r => r.map(x => +x.toFixed(4))) }));
console.log('rows', bed.length, 'bricks', rects.length, 'row pitch', ((bed[bed.length - 1] - bed[0]) / (bed.length - 1)).toFixed(1));
if (overlay) {
  const draw = []; for (const [a, b, c, d] of rects) draw.push('-draw', `rectangle ${Math.round(a * S)},${Math.round(b * S)} ${Math.round(Math.min(c, 1) * S)},${Math.round(Math.min(d, 1) * S)}`);
  execFileSync('magick', [src, '-resize', `${S}x${S}!`, '-fill', 'none', '-stroke', 'lime', '-strokewidth', '2', ...draw, overlay]);
}
