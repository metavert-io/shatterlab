// The page's shell: the WebGPU renderer, the camera and orbit controls, the post chain (AO, the haze, depth of field,
// chromatic aberration, bloom, the grade, a vignette, grain in the shadows), the loading screen with its progress bar, and the frame loop with its timings. Plain three.js WebGPU + TSL.
//
//   const app = await createApp({ title, camera: { pos, target, fov } })
//   app.ahead([[path, bytes], ...]); app.status('Warming the materials…'); await app.loaded();
//   app.start(frame => { ... })    frame: { now (ms), dt (real s, capped at 0.1), n }
//
// window.__shatter: { ready, fps, frameMs, worstMs, stalls (frames over 100 ms after ready), walk, controls, ... } for scripted checks.
// The keys walk the camera about the lab (stage/walk.js: app.walk).
// URL options: ?shot (no text or controls), ?cam=x,y,z,tx,ty,tz[,fov], ?dpr=1.
import { createAhead } from './ahead.js';
import { sureBuffers } from './buffers.js';
import * as THREE from 'three/webgpu';
import { Fn, pass, uniform, vec2, vec3, vec4, smoothstep, length, screenUV, mix, hash, float, time, dot, mrt, normalView, output } from 'three/tsl';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { ao } from 'three/addons/tsl/display/GTAONode.js';
import { dof } from 'three/addons/tsl/display/DepthOfFieldNode.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { createWalk } from './walk.js';

const q = new URLSearchParams(location.search);
export const params = { shot: q.has('shot'), get: k => q.get(k), has: k => q.has(k), num: (k, d) => (q.has(k) ? parseFloat(q.get(k)) : d) };
globalThis.__daedalaReady = false;

const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
export const el = html => { const d = document.createElement('div'); d.innerHTML = html.trim(); return d.firstElementChild; };

export async function createApp(o = {}) {
  document.body.classList.add('sl');
  if (params.shot) document.body.classList.add('sl-shot');
  const load = el(`<div id="sl-load"><small>Made with Daedala</small><h1>${esc(o.title)}</h1><div id="sl-bar"><div id="sl-fill"></div></div><div id="sl-msg">Starting…</div></div>`);
  document.body.append(load);
  const fill = load.querySelector('#sl-fill'), msg = load.querySelector('#sl-msg');
  const ui = { text: 'Starting…', done: false, failed: false, asked: 0, anyway: false, waiting: false };
  const progress = () => {
    if (ui.failed || ui.done) return;
    // (a run's file that did not come: said at once, and the lab opens without it only if asked to. A picture's is not: a
    // material without its maps keeps its own look)
    const gone = early.missing.filter(f => f.startsWith('data/'));
    if (gone.length && !ui.anyway) { if (gone.length !== ui.asked) { ui.asked = gone.length; ask(gone); } return; }
    // (while files are coming in the bar is their share; after that it only shows that the page is at work)
    const f = early.expected ? early.loaded / early.expected : 1, coming = f < 1;
    fill.style.width = (f * 100).toFixed(1) + '%'; fill.classList.toggle('busy', !coming);
    msg.textContent = coming ? `${ui.text} ${Math.floor(f * 100)} %${early.quiet >= 6 ? ', waiting for the connection…' : ''}` : ui.text;
  };
  const ask = gone => {
    fill.parentNode.style.visibility = 'hidden';
    msg.innerHTML = `${gone.length === 1 ? 'A file' : `${gone.length} files`} the lab needs did not arrive: <code>${esc(gone[0])}</code>${gone.length > 1 ? ' and others' : ''}. Is the connection up? What has come is kept, so another try is shorter.<br><button>Try again</button> <button>Open the lab without ${gone.length === 1 ? 'it' : 'them'}</button>`;
    const [again, anyway] = msg.querySelectorAll('button');
    again.onclick = () => location.reload();
    anyway.onclick = () => { ui.anyway = true; fill.parentNode.style.visibility = ''; progress(); if (ui.waiting) finish(); };
  };
  const fail = html => {
    if (ui.done || ui.failed) return;
    ui.failed = true; globalThis.__daedalaReady = { error: html.replace(/<[^>]+>/g, '') };
    fill.parentNode.style.display = 'none'; msg.innerHTML = html;
  };
  addEventListener('error', e => { if (!ui.done) fail(`The lab could not start: ${esc(e.message || 'unknown error')}.`); });
  addEventListener('unhandledrejection', e => { if (!ui.done) fail(`The lab could not start: ${esc(String(e.reason?.message ?? e.reason).slice(0, 300))}.`); });
  const early = createAhead({ fetch: window.fetch.bind(window), base: document.baseURI, onChange: () => progress() });
  window.fetch = early.fetch;
  if (!navigator.gpu) { fail('Shatterlab needs WebGPU: current Chrome or Edge, or Safari 26 or later.'); throw new Error('WebGPU not available'); }

  // (?gputime: the GPU's own time for each frame's passes, from timestamp queries, as __shatter.gpuMs: what a frame
  // costs on the GPU however busy the machine's CPUs are)
  const gpuTime = params.has('gputime');
  const renderer = new THREE.WebGPURenderer({ antialias: true, trackTimestamp: gpuTime });
  await renderer.init();
  renderer.buffersRefilled = sureBuffers(renderer.backend.device);   // (WebKit's empty mappings: stage/buffers.js)
  renderer.setPixelRatio(Math.min(devicePixelRatio, params.num('dpr', o.pixelRatio ?? 1.5)));
  renderer.setSize(innerWidth, innerHeight);
  // a filmic tone map: AgX (its highlights roll off to white without the ACES fit's hue shifts; ?tone=aces to compare)
  renderer.toneMapping = params.get('tone') === 'aces' ? THREE.ACESFilmicToneMapping : THREE.AgXToneMapping;
  renderer.toneMappingExposure = o.exposure ?? 1;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  document.body.prepend(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(o.background ?? 0x030405);
  const c = o.camera ?? {};
  const camera = new THREE.PerspectiveCamera(c.fov ?? 35, innerWidth / innerHeight, c.near ?? 0.02, c.far ?? 200);
  camera.position.set(...(c.pos ?? [0, 1.5, 6]));
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.set(...(c.target ?? [0, 1, 0])); controls.enableDamping = true; controls.dampingFactor = 0.08;
  controls.maxPolarAngle = Math.PI * 0.49; controls.minDistance = 0.25; controls.maxDistance = 30;
  if (params.get('cam')) { const v = params.get('cam').split(',').map(Number); camera.position.set(v[0], v[1], v[2]); if (v.length > 5) controls.target.set(v[3], v[4], v[5]); if (v[6]) { camera.fov = v[6]; camera.updateProjectionMatrix(); } }
  controls.update();
  const walk = createWalk({ THREE, camera, controls, scene, dom: renderer.domElement });

  // post: scene -> depth of field -> bloom -> vignette and grain. The lens: focus (m along the view), the range either
  // side of it that stays sharp-ish before the blur is full (m), the bokeh's size; a wide shot sets a long range
  const post = new THREE.RenderPipeline(renderer);
  const scenePass = pass(scene, camera);
  // ambient occlusion (GTAO, at half resolution) from the scene pass's own depth and view normals (written alongside its
  // colour: one pass, no pre-pass, so nothing is drawn twice and no material needs a second pipeline), applied to the lit
  // colour before the lens: contact shadows where things meet the floor and in the stands' corners. ?noao to compare
  // (the normals' target blends by its own alpha: every surface writes alpha 1 there, so its normal replaces what was
  // behind it, opaque or not; a volume drawn through the air (the smoke dust: its material's userData.noNormals) writes
  // alpha 0 and leaves the floor's normal behind it for the AO: written over, the box it is drawn on gave the AO a
  // hard-edged box round the dust)
  let aoNode = null;
  if (!params.has('noao')) {
    const normalOut = Fn(builder => builder.material?.userData?.noNormals ? vec4(0) : vec4(normalView, 1), 'vec4')();
    scenePass.setMRT(mrt({ output, normal: normalOut }).setBlendMode('normal', new THREE.BlendMode(THREE.NormalBlending)));
    aoNode = ao(scenePass.getTextureNode('depth'), scenePass.getTextureNode('normal'), camera);
    aoNode.resolutionScale = 0.5; aoNode.radius.value = o.ao?.radius ?? 0.35; aoNode.thickness.value = o.ao?.thickness ?? 1; aoNode.distanceExponent.value = 1.4; aoNode.samples.value = 12;
  }
  const raw0 = scenePass.getTextureNode('output');
  // (the AO thins out between 13 and 18 m from the lens: beyond about 18 m GTAO's samples on a floor seen that low turn
  // to grain, and the grain starts along a hard line across the floor (the end shot's far end); its contact shadows that
  // far are a pixel or two. ?aofar=a,b to compare)
  const aoFar = (params.get('aofar') ?? o.ao?.far?.join(',') ?? '13,18').split(',').map(Number);
  const aoAmt = float(o.ao?.strength ?? 0.75).mul(float(1).sub(smoothstep(aoFar[0], aoFar[1], scenePass.getViewZNode().negate())));
  const lit0 = aoNode ? vec4(raw0.rgb.mul(mix(float(1), aoNode.getTextureNode().sample(screenUV).r, aoAmt)), raw0.a) : raw0;
  const lens = { focus: uniform(2), range: uniform(20), bokeh: uniform(params.has('nodof') ? 0 : 1) };
  const uBloom = uniform(o.bloom?.strength ?? 0.35);
  // the lens's traits: lateral chromatic aberration growing toward the frame's edges (red out, blue in, by r^2), film
  // grain in the shadows only (a hash of the pixel and the frame, fading out above a low level), a vignette
  const uCA = uniform(params.num('ca', o.ca ?? 0.0022)), uGrain = uniform(params.num('grain', o.grain ?? 0.12));
  const uWB = uniform(params.num('wb', o.wb ?? 0.45)), keyLin = new THREE.Color(o.keyColor ?? 0xffd2a0);
  const keyV = vec3(keyLin.r, keyLin.g, keyLin.b).max(1e-3), wbRaw = keyV.pow(uWB.negate()), wbGain = wbRaw.div(dot(wbRaw, vec3(0.2126, 0.7152, 0.0722)));
  const chain = (haze = null) => {
    // the haze's light (stage/haze.js) joins the scene's before the lens, so the focus blurs it with what is behind it
    const raw = haze ? vec4(lit0.rgb.add(haze), lit0.a) : lit0;
    const dofNode = dof(raw, scenePass.getViewZNode(), lens.focus, lens.range, lens.bokeh), dofTex = dofNode.getTextureNode();
    const off = screenUV.sub(0.5), r2 = dot(off.mul(vec2(1.0, 0.5625)), off.mul(vec2(1.0, 0.5625))).mul(4);
    const ca = off.mul(r2.mul(uCA));
    const color = vec4(dofTex.sample(screenUV.add(ca)).r, dofNode.g, dofTex.sample(screenUV.sub(ca)).b, 1);
    const b = bloom(dofNode, 1, o.bloom?.radius ?? 0.5, o.bloom?.threshold ?? 0.9);
    const vig = smoothstep(1.35, 0.3, length(screenUV.sub(0.5).mul(vec2(1.0, 0.72)).mul(2.0)));
    const px = screenUV.mul(vec2(1920, 1080)).floor();
    const grain = hash(px.x.add(px.y.mul(2131.0)).add(time.mul(60).floor().mul(7919.0))).sub(0.5);
    // the grade, in linear light before the tone map: contrast about mid-grey (a power in log), deeper blacks, a little
    // more saturation, shadows cooled and highlights warmed (a high-speed shoot's tungsten key against daylight-blue rims)
    // white balance: the camera set a little warmer than the tungsten key (the key reads a shade warm, the daylight-gelled
    // rims blue, the hall's sodium-orange practicals orange); uWB: 0 = daylight balance, 1 = balanced to the key itself
    // (chosen: 0.45, a little short of half way from daylight to the key: a glazed white plate under the key reads white
    // with a trace of warmth, as the eye sees it, and the frame is not as cold as at 0.5; at 0.25 the plate read cream).
    // Scaled to keep the luminance
    const lit = color.add(b.mul(uBloom)).rgb.mul(wbGain);
    const pivot = float(0.18), contrast = lit.div(pivot).max(1e-5).pow(1.22).mul(pivot);   // (AgX is flatter than the ACES fit: a little more)
    const lum = dot(contrast, vec3(0.2126, 0.7152, 0.0722));
    const sat = mix(vec3(lum), contrast, 1.26);
    const tone = smoothstep(0.0, 0.6, lum);
    const graded = sat.mul(mix(vec3(0.9, 0.97, 1.08), vec3(1.06, 1.0, 0.92), tone)).sub(0.004).max(0);
    // (the grain's size in linear light: a share of a low level, so it is a sensor's noise floor in the shadows and gone
    // in the mid-tones and highlights)
    const shadowGrain = grain.mul(uGrain).mul(smoothstep(0.12, 0.0, lum)).mul(lum.add(0.0015));
    return vec4(graded.mul(mix(float(0.6), float(1.0), vig)).add(vec3(shadowGrain)), 1);
  };
  post.outputNode = chain();
  const setHaze = node => { post.outputNode = chain(node); post.needsUpdate = true; };

  addEventListener('resize', () => { camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); renderer.setSize(innerWidth, innerHeight); });

  const state = (window.__shatter = { ready: false, loading: [], fps: 0, frameMs: 0, worstMs: 0, stalls: 0, frames: 0, longFrames: [], walk: walk.info, controls });
  let resolveLoaded; const loadedP = new Promise(r => { resolveLoaded = r; });
  const finish = () => {
    if (ui.done || ui.failed) return;
    if (ui.asked && !ui.anyway) { ui.waiting = true; return; }   // (on the visitor's word)
    ui.done = true;
    fill.classList.remove('busy'); fill.style.transition = 'none'; fill.style.width = '100%';   // (full at the end, not wherever its sliding part was)
    try { walk.prepare(); } catch (e) { console.warn('walk: no grid of the set (the hall\'s walls still hold)', e); }   // (the set is built: the walk's grid of it, behind the loading screen)
    setTimeout(() => { load.style.opacity = '0'; load.style.pointerEvents = 'none'; setTimeout(() => load.remove(), 800); }, 200);
  };

  let last = performance.now(), frames = 0, acc = 0, n = 0, readyAt = 0, gpuPending = false, gpuFrom = 0;
  function start(update) {
    // (the clock is the frame's begin time, the timestamp the display's vsync gives the frame, not the moment the main
    // thread runs the callback: a callback run a few ms late still draws the frame shown at its vsync, and moving the
    // scene by the late moment instead would make even motion judder)
    renderer.setAnimationLoop(time => {
      const now = Number.isFinite(time) && time > 0 ? time : performance.now(), realMs = Math.max(0, now - last), dt = Math.min(realMs / 1000, 0.1); last = now;
      const t0 = performance.now();
      update?.({ now, dt, n: n++ });
      walk.update(dt);
      controls.update();
      walk.settle();
      post.render();
      if (gpuTime && !gpuPending) { gpuPending = true; renderer.resolveTimestampsAsync('render').then(ms => { if (Number.isFinite(ms)) { state.gpuMs = ms / Math.max(1, n - gpuFrom); gpuFrom = n; } gpuPending = false; }, () => { gpuPending = false; }); }
      const work = performance.now() - t0;
      state.frameMs = state.frameMs * 0.9 + work * 0.1; state.lastWork = work;
      if (state.ready) {
        state.frames++;
        if (now - readyAt > 500) {
          state.worstMs = Math.max(state.worstMs, realMs);
          if (realMs > 100) { state.stalls++; if (state.longFrames.length < 50) state.longFrames.push({ at: Math.round(now), ms: Math.round(realMs) }); }
        }
      }
      frames++; acc += dt; if (acc > 1) { state.fps = frames / acc; frames = 0; acc = 0; }
      if (!state.ready && ui.done) { state.ready = true; readyAt = now; globalThis.__daedalaReady = true; resolveLoaded(); }
    });
  }
  return {
    THREE, renderer, scene, camera, controls, walk, post, scenePass, state, start, params, uBloom, lens, setHaze, uCA, uGrain, uWB,
    ahead: early.ahead,
    // (state.loading: when each step of the loading began, ms since the page was opened)
    status: text => { state.loading.push([Math.round(performance.now()), text]); ui.text = text; progress(); },
    fail, finish, loaded: () => loadedP,
  };
}
