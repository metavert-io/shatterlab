// node tools/props/ktx2.mjs [--force] [--all] [--jobs N] [name ...]: the photographed maps (web/public/assets/textures/
// <name>_<kind>.webp, Poly Haven, CC0, as tools/fetch-assets.mjs packed them) encoded to KTX2 beside them, for
// props/ktx2.js to load in their place as GPU-compressed textures, with their mipmaps.
//
// Each map takes the smallest encoding whose error against the webp holds its kind's floor (basisu's own measure: the
// PSNR of the top level's RGB, decoded as the GPU will see it), trying them smallest first; where none holds, the most
// faithful of them:
//   colour (sRGB) and ORM (linear): ETC1S (BasisLZ, rate-distortion built in) at quality 128, 192, 255. Floor 35 dB.
//     The page transcodes it to ETC2 RGB (half a byte a pixel) or BC7.
//   normal (linear, the encoder's normal-map tuning): UASTC LDR 4x4 with rate-distortion optimisation (lambda 8, 4, 2, 1,
//     0.5) and Zstandard supercompression (level 18). Floor 38 dB (an RMS error of 3.2 levels in 255: about 1.4 degrees
//     of the normal's angle). The page transcodes it to ASTC 4x4 or BC7 (1 byte a pixel).
// The floors are chosen (none is a standard): the most faithful that keep the download within a quarter over the webps'
// (ETC1S is a quarter of UASTC's size at its best, and UASTC goes no lower: a lossy webp at 2k is smaller than either).
// Maps that are the same image (byte for byte) are encoded once: the others' entries say `same` and the page loads that
// one file for both. Every image is flipped vertically first, so the texture lies as three's TextureLoader lays the webp
// (its flipY), which a compressed texture cannot do.
//
// Writes <name>_<kind>.ktx2 and ktx2.json (each map's choice, size and error; the page reads it to know what to load)
// beside the webps, and copies three's Basis transcoder (three/examples/jsm/libs/basis) to web/public/assets/basis/.
// --all: also measures every candidate of every map (for choosing the floors), into ktx2.json's `tried`. A map already
// encoded and newer than its webp is skipped (--force: not).
//
// Needs basisu (Basis Universal, Apache-2.0; `brew install basis_universal` puts it on the PATH) and dwebp (WebP's
// decoder) or ImageMagick. Writes only under web/public/assets/ (not in git) and a scratch folder in TMPDIR.
import { execFile, execFileSync } from 'node:child_process';
import { promisify } from 'node:util';
import { existsSync, mkdirSync, readdirSync, statSync, copyFileSync, rmSync, mkdtempSync, realpathSync, readFileSync, writeFileSync, renameSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, dirname } from 'node:path';
import { tmpdir, cpus } from 'node:os';
import { fileURLToPath } from 'node:url';

const run = promisify(execFile);
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const TEX = join(ROOT, 'web/public/assets/textures'), BASIS = join(ROOT, 'web/public/assets/basis');
const args = process.argv.slice(2), force = args.includes('--force'), all = args.includes('--all');
const jobs = +(args[args.indexOf('--jobs') + 1] ?? 0) || Math.max(1, Math.min(4, cpus().length >> 2));
const names = args.filter((a, i) => !a.startsWith('--') && args[i - 1] !== '--jobs');
const has = cmd => { try { execFileSync('/usr/bin/which', [cmd], { stdio: 'ignore' }); return true; } catch { return false; } };
if (!has('basisu')) { console.error('ktx2: basisu not found (brew install basis_universal)'); process.exit(1); }
const decoder = has('dwebp') ? 'dwebp' : has('magick') ? 'magick' : null;
if (!decoder) { console.error('ktx2: no WebP decoder (dwebp or ImageMagick)'); process.exit(1); }
if (!existsSync(TEX)) { console.error(`ktx2: no ${TEX} (run node tools/fetch-assets.mjs first)`); process.exit(1); }

const FLOOR = { color: 35, orm: 35, normal: 38, disp: 35 };
const COMMON = ['-ktx2', '-mipmap', '-y_flip', '-stats'];
const etc1s = q => ({ mode: `etc1s-q${q}`, args: ['-q', String(q), '-comp_level', '2'] });
const uastc = l => ({ mode: `uastc-rdo${l}`, args: ['-uastc', '-uastc_level', '2', '-uastc_rdo_l', String(l), '-ktx2_zstandard_level', '18'] });
const LADDER = {
  color: [etc1s(128), etc1s(192), etc1s(255)],
  orm: [etc1s(128), etc1s(192), etc1s(255)],
  disp: [etc1s(128), etc1s(192), etc1s(255)],
  normal: [uastc(8), uastc(4), uastc(2), uastc(1), uastc(0.5)],
};
const space = kind => (kind === 'color' ? ['-srgb', '-mip_srgb'] : ['-linear', ...(kind === 'normal' ? ['-normal_map'] : [])]);

// the transcoder the page loads (from three itself, so its version matches the KTX2Loader's)
const lib = join(ROOT, 'node_modules/three/examples/jsm/libs/basis');
mkdirSync(BASIS, { recursive: true });
for (const f of ['basis_transcoder.js', 'basis_transcoder.wasm']) copyFileSync(join(lib, f), join(BASIS, f));

const manifestPath = join(TEX, 'ktx2.json');
const manifest = existsSync(manifestPath) ? JSON.parse(readFileSync(manifestPath, 'utf8')) : {};
const re = /^(.+)_(color|normal|orm|disp)\.webp$/;
const files = readdirSync(TEX).filter(f => re.test(f) && (!names.length || names.includes(f.match(re)[1]))).sort();
const scratch = mkdtempSync(join(process.env.TMPDIR || tmpdir(), 'ktx2-'));
// the same image under two names: the first (by name) is encoded, the others point at it
const firstOf = new Map(), same = {};
for (const f of files) {
  const h = createHash('sha256').update(readFileSync(realpathSync(join(TEX, f)))).digest('hex');
  if (firstOf.has(h)) same[f] = firstOf.get(h); else firstOf.set(h, f);
}

// one encoding: its size and the top level's RGB PSNR (basisu -stats: the first "RGB Avg" line, the codec's own output)
async function encode(png, out, kind, c) {
  const { stdout } = await run('nice', ['-n', '10', 'basisu', ...COMMON, ...c.args, ...space(kind), '-output_file', out, png], { maxBuffer: 1 << 26 });
  const m = stdout.match(/RGB Avg:.*?PSNR:\s*([\d.]+)/);
  return { mode: c.mode, bytes: statSync(out).size, psnr: m ? +m[1] : null };
}

async function one(f) {
  const src = realpathSync(join(TEX, f)), kind = f.match(re)[2], out = join(TEX, f.replace(/\.webp$/, '.ktx2'));
  if (same[f]) { rmSync(out, { force: true }); manifest[f] = { kind, webp: statSync(src).size, same: same[f] }; return; }
  if (!force && !all && existsSync(out) && manifest[f]?.mode && statSync(out).mtimeMs > statSync(src).mtimeMs) return;
  const png = join(scratch, f.replace(/\.webp$/, '.png'));
  if (decoder === 'dwebp') execFileSync('dwebp', [src, '-o', png], { stdio: 'ignore' });
  else execFileSync('magick', [src, png], { stdio: 'ignore' });
  const tried = [];
  let pick = null;
  for (const c of LADDER[kind]) {
    const r = { ...(await encode(png, join(scratch, `${f}.${c.mode}.ktx2`), kind, c)), file: join(scratch, `${f}.${c.mode}.ktx2`) };
    tried.push(r);
    if (r.psnr !== null && r.psnr >= FLOOR[kind]) { pick = r; if (!all) break; }
  }
  // (none held: the most faithful of them)
  pick ??= tried.reduce((a, r) => ((r.psnr ?? -1) > (a.psnr ?? -1) ? r : a));
  renameSync(pick.file, out);
  for (const r of tried) rmSync(r.file, { force: true });
  rmSync(png, { force: true });
  const strip = ({ file, ...r }) => r;
  manifest[f] = { kind, webp: statSync(src).size, ...strip(pick), floor: FLOOR[kind], ...(all ? { tried: tried.map(strip) } : {}) };
  console.log(`${f}: ${pick.mode}, ${(pick.bytes / 1e3).toFixed(0)} kB (webp ${(statSync(src).size / 1e3).toFixed(0)} kB), ${pick.psnr} dB${pick.psnr < FLOOR[kind] ? ` (under the ${FLOOR[kind]} dB floor: the most faithful)` : ''}`);
}

const t0 = Date.now(), queue = files.slice();
let failed = 0;
await Promise.all(Array.from({ length: jobs }, async () => {
  while (queue.length) {
    const f = queue.shift();
    try { await one(f); } catch (e) { failed++; console.error(`ktx2: ${f}: ${String(e.message).split('\n')[0]}`); }
  }
}));
rmSync(scratch, { recursive: true, force: true });
writeFileSync(manifestPath, JSON.stringify(manifest, null, 1));
const list = Object.entries(manifest).filter(([f]) => files.includes(f)).map(([, v]) => v);
const sum = (k, l = list) => l.reduce((a, v) => a + (v[k] ?? 0), 0);
console.log(`ktx2: ${list.length} maps (${Object.keys(same).length} the same image as another) in ${((Date.now() - t0) / 1000).toFixed(0)} s, ${failed} failed; webp ${(sum('webp') / 1e6).toFixed(2)} MB -> ktx2 ${(sum('bytes') / 1e6).toFixed(2)} MB (${(100 * sum('bytes') / sum('webp')).toFixed(0)} %)`);
process.exit(failed ? 1 : 0);
