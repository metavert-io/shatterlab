// The camera's overlay and the controls: the frame rate as a high-speed camera shows it, the time scale, the run's time
// code and frame, a REC light; LIVE or BAKED in the corner; the caption (the material and the solver running it); the
// scrub bar with the tour's shots on it; play, the time scale, the tour or a free camera, and the fire panel.
import { el } from './app.js';

const CSS = `
.sl-ui{position:fixed;z-index:20;pointer-events:none;text-shadow:0 1px 10px #000c}
#sl-cam{left:22px;top:18px;font:600 12px ui-monospace,Menlo,monospace;letter-spacing:.08em;display:flex;flex-direction:column;gap:5px}
#sl-cam .row{display:flex;gap:14px;align-items:baseline}#sl-cam .fps{font-size:22px;letter-spacing:.02em}
#sl-cam .rec{display:inline-block;width:9px;height:9px;border-radius:50%;background:#e33;margin-right:6px;box-shadow:0 0 8px #e33}
#sl-cam .dim{opacity:.6}
#sl-badge{right:22px;top:18px;font:700 11px ui-monospace,Menlo,monospace;letter-spacing:.22em;padding:6px 11px;border:1px solid #ffffff55;border-radius:4px;background:#00000066}
#sl-badge.live{border-color:#ff5a4a;color:#ff8a7a;box-shadow:0 0 14px #ff3a2a55}
#sl-frame{inset:14px;border:1px solid #ffffff14;border-radius:2px}
#sl-frame:before,#sl-frame:after{content:"";position:absolute;width:22px;height:22px;border:2px solid #ffffff55}
#sl-frame:before{left:-1px;top:-1px;border-right:0;border-bottom:0}#sl-frame:after{right:-1px;bottom:-1px;border-left:0;border-top:0}
#sl-cap{left:26px;bottom:92px;max-width:min(640px,calc(100vw - 60px));transition:opacity .35s;padding:10px 14px 10px 12px;margin-left:-12px;border-radius:8px;background:linear-gradient(90deg,#000000a0,#00000060 70%,#00000000)}
#sl-cam{padding:8px 12px 8px 10px;margin:-8px 0 0 -10px;border-radius:8px;background:linear-gradient(90deg,#00000090,#00000040 80%,#00000000)}
#sl-cap .k{font-size:11px;letter-spacing:.22em;text-transform:uppercase;opacity:.62}
#sl-cap .t{font-size:30px;font-weight:650;margin-top:3px;letter-spacing:.01em}
#sl-cap .s{font-size:14px;opacity:.8;margin-top:3px}
#sl-bar2{left:22px;right:22px;bottom:18px;pointer-events:auto;display:flex;gap:10px;align-items:center;font-size:11px}
#sl-bar2 button{font:inherit;font-size:11px;letter-spacing:.05em;color:#e8eaee;background:#ffffff12;border:1px solid #ffffff2a;border-radius:99px;padding:6px 12px;cursor:pointer;white-space:nowrap}
#sl-bar2 button:hover{background:#ffffff24}#sl-bar2 button.on{background:#e8eaee;color:#05060a}
#sl-scrub{flex:1;position:relative;height:26px;cursor:pointer}
#sl-scrub .track{position:absolute;left:0;right:0;top:12px;height:2px;background:#ffffff26}
#sl-scrub .fill{position:absolute;left:0;top:12px;height:2px;background:#e8eaee}
#sl-scrub .tick{position:absolute;top:7px;width:1px;height:12px;background:#ffffff44}
#sl-scrub .tick b{position:absolute;top:-13px;left:3px;font-weight:500;font-size:9px;opacity:.55;white-space:nowrap;letter-spacing:.04em}
#sl-scrub .head{position:absolute;top:6px;width:3px;height:14px;margin-left:-1px;background:#fff;border-radius:2px}
#sl-gauge{right:22px;top:56px;width:250px;padding:10px 12px;border-radius:8px;background:#000000a8;border:1px solid #ffffff22;font:600 11px ui-monospace,Menlo,monospace;letter-spacing:.06em;display:none}
#sl-gauge.on{display:block}#sl-gauge .v{font-size:18px;margin:2px 0 6px}#sl-gauge .d{opacity:.6;font-size:10px}#sl-gauge canvas{width:226px;height:96px;display:block;margin-top:4px}
#sl-fire{right:22px;bottom:70px;pointer-events:auto;display:none;flex-direction:column;gap:8px;padding:14px 16px;border-radius:10px;background:#07080bdd;border:1px solid #ffffff22;font-size:12px;min-width:260px}
#sl-fire.open{display:flex}#sl-fire label{display:flex;justify-content:space-between;gap:12px;align-items:center;font-size:10px;letter-spacing:.12em;text-transform:uppercase;opacity:.9}
#sl-fire select,#sl-fire input[type=range]{accent-color:#e8eaee;width:150px;font:inherit;font-size:12px;background:#111;color:#eee;border:1px solid #333;border-radius:4px}
#sl-fire .go{font:inherit;font-weight:700;letter-spacing:.2em;padding:10px;border-radius:6px;border:0;background:#ff4a3a;color:#fff;cursor:pointer;margin-top:4px}
#sl-fire .note{font-size:11px;opacity:.6;line-height:1.45}
@media (max-width:760px){#sl-cap .t{font-size:21px}#sl-cap{bottom:104px}#sl-fire{bottom:104px}#sl-cam .fps{font-size:17px}
#sl-bar2{flex-wrap:wrap;gap:8px 5px;justify-content:space-between}#sl-bar2 button{padding:6px 8px;letter-spacing:0}#sl-scrub{order:-1;flex:1 0 100%}
body:has(#sl-fire.open) #sl-cap{display:none}}`;

export function createHud({ tour, stations, names = {}, onScrub, onPlay, onScale, onMode, onFire, scales }) {
  const style = document.createElement('style'); style.textContent = CSS; document.head.appendChild(style);
  const frame = el('<div id="sl-frame" class="sl-ui"></div>');
  const cam = el(`<div id="sl-cam" class="sl-ui"><div class="row"><span><span class="rec"></span><span class="fps">—</span></span><span class="scale dim"></span></div><div class="row"><span class="tc"></span><span class="fr dim"></span><span class="sh dim"></span></div></div>`);
  const badge = el('<div id="sl-badge" class="sl-ui">BAKED</div>');
  const cap = el('<div id="sl-cap" class="sl-ui"><div class="k"></div><div class="t"></div><div class="s"></div></div>');
  const bar = el(`<div id="sl-bar2" class="sl-ui"></div>`);
  const play = el('<button>Pause</button>'), scrub = el('<div id="sl-scrub"><div class="track"></div><div class="fill"></div><div class="head"></div></div>');
  const tourB = el('<button class="on">Tour</button>'), fireB = el('<button>Fire</button>');
  const scaleBs = scales.map(s => { const b = el(`<button>${s.label}</button>`); b.addEventListener('click', () => onScale(s.speed)); return b; });
  bar.append(play, tourB, scrub, ...scaleBs, fireB);
  // the tour's shots on the scrub bar
  // (a station by its label's last part, without its article: 'The Press: a steel panel' is Steel panel)
  const cap1 = x => x[0].toUpperCase() + x.slice(1), tickName = s => { const l = names[s.station ?? s.name]; return l ? cap1(l.split(': ').pop().replace(/^an? /i, '')) : cap1(s.name); };
  for (const s of tour.shots) { const t = el(`<div class="tick" style="left:${(s.start / tour.duration * 100).toFixed(3)}%"><b>${tickName(s)}</b></div>`); scrub.appendChild(t); }
  // (each named only where its name has room after the one before it)
  const nameTicks = () => {
    const names = [...scrub.querySelectorAll('.tick b')], W = scrub.clientWidth; let free = 0;
    for (const b of names) { b.style.display = ''; const x = b.parentElement.offsetLeft + 3, w = b.offsetWidth, room = x >= free && x + w <= W; if (room) free = x + w + 8; else b.style.display = 'none'; }
  };
  const fire = el(`<div id="sl-fire" class="sl-ui">
    <label>target <select class="tg">${stations.map(s => `<option value="${s.id}">${s.label}</option>`).join('')}</select></label>
    <label>projectile <select class="pj"><option value="50">50 mm steel ball, 0.51 kg</option><option value="25">25 mm steel ball, 64 g</option><option value="75">75 mm steel ball, 1.73 kg</option></select></label>
    <label>speed <input class="sp" type="range" min="10" max="60" step="1" value="40"><output>40 m/s</output></label>
    <button class="go">FIRE</button>
    <div class="note">Runs live in this page: the same pieces and solver, at the live resolution. Click a target to pick it.</div></div>`);
  const gauge = el('<div id="sl-gauge" class="sl-ui"><div class="d"></div><div class="v"></div><canvas width="452" height="192"></canvas></div>');
  document.body.append(frame, cam, badge, cap, bar, fire, gauge);
  new ResizeObserver(nameTicks).observe(scrub);
  const gc = gauge.querySelector('canvas'), g2 = gc.getContext('2d');
  let gaugeKey = '';
  const sp = fire.querySelector('.sp'), spo = fire.querySelector('output');
  sp.addEventListener('input', () => { spo.textContent = `${sp.value} m/s`; });
  // (FIRE gives the focus back to the page, so the keys walk the camera while the run plays: stage/walk.js leaves keys
  // alone while the panel has the focus)
  fire.querySelector('.go').addEventListener('click', e => { e.currentTarget.blur(); onFire({ station: fire.querySelector('.tg').value, diameter: +fire.querySelector('.pj').value / 1000, speed: +sp.value }); });
  fireB.addEventListener('click', () => { const open = fire.classList.toggle('open'); fireB.classList.toggle('on', open); if (open) onMode('fire'); });
  tourB.addEventListener('click', () => onMode('tour'));
  play.addEventListener('click', () => onPlay());
  // scrubbing: press and drag on the bar
  let drag = false;
  const seek = e => { const b = scrub.getBoundingClientRect(); onScrub(Math.min(1, Math.max(0, (e.clientX - b.left) / b.width))); };
  scrub.addEventListener('pointerdown', e => { drag = true; scrub.setPointerCapture(e.pointerId); seek(e); });
  scrub.addEventListener('pointermove', e => { if (drag) seek(e); });
  scrub.addEventListener('pointerup', () => { drag = false; });
  const fill = scrub.querySelector('.fill'), head = scrub.querySelector('.head');
  let capKey = '';
  return {
    selectTarget(id) { fire.querySelector('.tg').value = id; },
    set({ speed, T, rate, shot, caption, live, playing, mode, progress, scaleOn }) {
      cam.querySelector('.fps').textContent = rate.text;
      cam.querySelector('.scale').textContent = rate.scale;
      cam.querySelector('.tc').textContent = `T ${T >= 0 ? '+' : ''}${(T * 1000).toFixed(3)} ms`;
      cam.querySelector('.fr').textContent = rate.fps > 0 ? `F ${Math.floor(T * rate.fps).toLocaleString('en-US')}` : '';
      cam.querySelector('.sh').textContent = shot ?? '';
      badge.textContent = live ? 'LIVE' : 'BAKED'; badge.classList.toggle('live', !!live);
      const key = caption ? caption.title + caption.line + caption.kicker : '';
      if (key !== capKey) { capKey = key; cap.querySelector('.k').textContent = caption?.kicker ?? ''; cap.querySelector('.t').textContent = caption?.title ?? ''; cap.querySelector('.s').textContent = caption?.line ?? ''; }
      play.textContent = playing ? 'Pause' : 'Play';
      tourB.classList.toggle('on', mode === 'tour');
      fireB.classList.toggle('on', mode === 'fire');
      scaleBs.forEach((b, i) => b.classList.toggle('on', mode !== 'tour' && Math.abs(scales[i].speed - scaleOn) < 1e-9));
      const pc = (progress * 100).toFixed(3) + '%'; fill.style.width = pc; head.style.left = pc;
    },
    closeFire() { fire.classList.remove('open'); },
    // the press's (or the racking ram's) gauge: { title, force (N), travel (m), maxForce, peak: { force, travel }, total
    // travel, curve: [[travel, force], ...] so far }; or a burst test's, pressure against time: { kind: 'pressure', title,
    // p (Pa), t (s since the pump started), max (Pa: the transducer's range, the graph's top), span (s: the graph's
    // width), peak: { p, t } (the burst, t since the pump started), curve: [[t, p], ...] so far }; null hides it
    gauge(g) {
      gauge.classList.toggle('on', !!g); if (!g) return;
      const W = gc.width, H = gc.height, P = g.kind === 'pressure';
      let X, Y, key;
      if (P) {
        const MPa = v => `${(v / 1e6).toFixed(2)} MPa`;
        gauge.querySelector('.d').textContent = `${g.title} · burst ${MPa(g.peak?.p ?? 0)} at ${(g.peak?.t ?? 0).toFixed(2)} s`;
        gauge.querySelector('.v').textContent = `${MPa(g.p)}  ·  ${Math.max(0, g.t).toFixed(3)} s`;
        key = g.curve.length + '|' + g.p.toFixed(0) + '|' + g.t.toFixed(4);
        X = x => 8 + (x / Math.max(g.span, 1e-6)) * (W - 16); Y = y => H - 10 - (y / Math.max(g.max, 1e-6)) * (H - 22);
      } else {
        const kN = g.maxForce > 5000, f = v => (kN ? `${(v / 1000).toFixed(1)} kN` : `${Math.round(v).toLocaleString('en-US')} N`);
        gauge.querySelector('.d').textContent = `${g.title} · peak ${f(g.peak?.force ?? 0)} at ${((g.peak?.travel ?? 0) * 1000).toFixed(1)} mm`;
        gauge.querySelector('.v').textContent = `${f(g.force)}  ·  ${(g.travel * 1000).toFixed(1)} mm`;
        key = g.curve.length + '|' + g.force.toFixed(1);
        X = x => 8 + (x / Math.max(g.totalTravel, 1e-6)) * (W - 16); Y = y => H - 10 - (y / Math.max(g.maxForce, 1e-6)) * (H - 22);
      }
      if (key === gaugeKey) return; gaugeKey = key;
      g2.clearRect(0, 0, W, H);
      g2.strokeStyle = '#ffffff22'; g2.lineWidth = 2; for (let k = 1; k < 4; k++) { g2.beginPath(); g2.moveTo(8, H - 10 - k * (H - 22) / 4); g2.lineTo(W - 8, H - 10 - k * (H - 22) / 4); g2.stroke(); }
      g2.strokeStyle = '#ffb65c'; g2.lineWidth = 3; g2.beginPath(); g.curve.forEach(([x, y], i) => (i ? g2.lineTo(X(x), Y(y)) : g2.moveTo(X(x), Y(y)))); g2.stroke();
      // (the burst marked once the curve has reached it: a ring at the peak)
      if (P && g.peak && g.curve.length && g.curve[g.curve.length - 1][0] >= g.peak.t) { g2.strokeStyle = '#fff'; g2.lineWidth = 2; g2.beginPath(); g2.arc(X(g.peak.t), Y(g.peak.p), 7, 0, 7); g2.stroke(); }
      const last = g.curve[g.curve.length - 1]; if (last) { g2.fillStyle = '#fff'; g2.beginPath(); g2.arc(X(last[0]), Y(last[1]), 5, 0, 7); g2.fill(); }
    },
  };
}
