/* =====================================================================
   MATT GILMAN SIMULATOR  -  Three.js r128, zero build step
   ===================================================================== */
(() => {
'use strict';
if (typeof THREE === 'undefined') { if (window.MGS_FAIL) window.MGS_FAIL('engine'); return; }

/* ---------------------------- helpers ---------------------------- */
const $ = id => document.getElementById(id);
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const lerp = (a, b, t) => a + (b - a) * t;
const TAU = Math.PI * 2;
const rr = (a, b) => a + Math.random() * (b - a);
const damp = (k, dt) => 1 - Math.exp(-k * dt);
let _seed = 1337;
const sr = () => { _seed = (_seed * 16807) % 2147483647; return (_seed - 1) / 2147483646; };
const srr = (a, b) => a + sr() * (b - a);
function angLerp(a, b, t) { const d = ((b - a + Math.PI) % TAU + TAU) % TAU - Math.PI; return a + d * t; }
function fmtClock(gm) {
  gm = Math.floor(gm); let h = Math.floor(gm / 60) % 24; const m = gm % 60;
  const ap = h >= 12 ? 'PM' : 'AM'; h = h % 12 || 12;
  return (h < 10 ? '0' : '') + h + ':' + (m < 10 ? '0' : '') + m + ' ' + ap;
}
const fmtShort = gm => fmtClock(gm).replace(/^0/, '');
const pad4 = n => String(Math.max(0, Math.floor(n))).padStart(4, '0');
const fmtSecs = s => Math.floor(s / 60) + ':' + (s % 60).toFixed(1).padStart(4, '0');

/* ----- saved data (localStorage can be unavailable in private modes: fall back quietly) ----- */
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (_) { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (_) {} }
};
const SET = Object.assign({ vol: 75, steer: 1, lefty: false, bigbtn: false, ghost: true, shake: true, weather: 'auto' }, store.get('mgs-settings', {}));
const saveSettings = () => store.set('mgs-settings', SET);

/* ----- seeded randomness: a Daily Shift uses the date as its seed so everyone gets the same day ----- */
function mkRng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ t >>> 15, t | 1); t ^= t + Math.imul(t ^ t >>> 7, t | 61); return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}
const hashStr = s => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };
const todayKey = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
const dayLabel = k => new Date(k + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' }).toUpperCase();
const shuffled = (arr, rng) => { const a = arr.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const RUN = { mode: null, key: null, rng: Math.random, cpRng: Math.random };

/* ----- game clock constants (minutes since midnight) ----- */
const QUOTA = 10;         // Copilot approvals required
const T_START = 450;      // 7:30 AM
const T_LATE = 511;       // 8:31 AM - hard deadline
const T_DEADLINE = 510;   // 8:30 AM
const T_SCRUM_ALERT = 615;// 10:15 AM
const T_SCRUM_END = 660;  // 11:00 AM
const T_LUNCH = 660;      // 11:00 AM
const T_CONN = 810;       // 1:30 PM
const T_END = 1020;       // 5:00 PM
const IX = 2000;          // interior world offset

/* ---------------------------- audio ------------------------------ */
const Snd = {
  ctx: null,
  muted: (() => { try { return localStorage.getItem('mgs-muted') === '1'; } catch (_) { return false; } })(),
  init() {
    if (this.ctx) { if (this.ctx.state === 'suspended' && !G.paused && !document.hidden) this.ctx.resume(); return; }
    try {
      const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
      const c = this.ctx = new AC();
      this.master = c.createGain(); this.master.gain.value = this.level(); this.master.connect(c.destination);
      // engine
      this.eng = c.createOscillator(); this.eng.type = 'sawtooth';
      const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 360;
      this.engG = c.createGain(); this.engG.gain.value = 0;
      this.eng.connect(lp); lp.connect(this.engG); this.engG.connect(this.master); this.eng.start();
      // noise buffer
      const nb = c.createBuffer(1, c.sampleRate, c.sampleRate), d = nb.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      this.nbuf = nb;
      // tire screech (looping bandpassed noise)
      const ns = c.createBufferSource(); ns.buffer = nb; ns.loop = true;
      const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1700; bp.Q.value = 5;
      this.scG = c.createGain(); this.scG.gain.value = 0;
      ns.connect(bp); bp.connect(this.scG); this.scG.connect(this.master); ns.start();
      // rain hiss (looping filtered noise, silent until it rains)
      const rs = c.createBufferSource(); rs.buffer = nb; rs.loop = true; rs.playbackRate.value = .7;
      const rh = c.createBiquadFilter(); rh.type = 'highpass'; rh.frequency.value = 900; this.rainLP = c.createBiquadFilter(); this.rainLP.type = 'lowpass'; this.rainLP.frequency.value = 7000;
      this.rainG = c.createGain(); this.rainG.gain.value = 0; rs.connect(rh); rh.connect(this.rainLP); this.rainLP.connect(this.rainG); this.rainG.connect(this.master); rs.start();
    } catch (e) { this.ctx = null; }
  },
  tone(f, d = .15, type = 'square', v = .15, slide = 0, delay = 0) {
    const c = this.ctx; if (!c) return;
    const t = c.currentTime + delay, o = c.createOscillator(), g = c.createGain();
    o.type = type; o.frequency.setValueAtTime(f, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(20, f + slide), t + d);
    g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(0.001, t + d);
    o.connect(g); g.connect(this.master); o.start(t); o.stop(t + d + .03);
  },
  noise(d = .2, v = .25, freq = 900, delay = 0, type = 'lowpass') {
    const c = this.ctx; if (!c) return;
    const t = c.currentTime + delay, s = c.createBufferSource(); s.buffer = this.nbuf;
    const f = c.createBiquadFilter(); f.type = type; f.frequency.value = freq;
    const g = c.createGain(); g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(0.001, t + d);
    s.connect(f); f.connect(g); g.connect(this.master); s.start(t, Math.random() * .5); s.stop(t + d + .02);
  },
  engine(on, frac = 0) {
    if (!this.ctx) return; const t = this.ctx.currentTime;
    this.engG.gain.setTargetAtTime(on ? .05 + .06 * frac : 0, t, .08);
    this.eng.frequency.setTargetAtTime(46 + frac * 120, t, .06);
  },
  screech(on) { if (!this.ctx) return; this.scG.gain.setTargetAtTime(on ? .07 : 0, this.ctx.currentTime, .05); },
  click() { this.tone(1900, .03, 'square', .06); },
  good() { this.tone(660, .08, 'square', .1); this.tone(990, .1, 'square', .1, 0, .07); },
  bad() { this.tone(180, .25, 'sawtooth', .13, -90); },
  coin() { this.tone(988, .07, 'square', .1); this.tone(1319, .18, 'square', .1, 0, .06); },
  thud(v = .3) { this.noise(.18, v, 220); this.tone(90, .15, 'sine', v, -50); },
  cone() { this.noise(.12, .22, 2500, 0, 'highpass'); this.tone(500, .12, 'triangle', .12, 400); },
  ding() { this.tone(2093, .6, 'sine', .15); this.tone(2093, .6, 'sine', .1, 0, .35); },
  alert() { for (let i = 0; i < 3; i++) { this.tone(880, .12, 'square', .1, 0, i * .22); this.tone(660, .1, 'square', .1, 0, i * .22 + .11); } },
  growl() { const c = this.ctx; if (!c) return; const t = c.currentTime, o = c.createOscillator(), g = c.createGain(), l = c.createOscillator(), lg = c.createGain();
    o.type = 'sawtooth'; o.frequency.value = 60; l.frequency.value = 22; lg.gain.value = 18; l.connect(lg); lg.connect(o.frequency);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(.2, t + .2); g.gain.linearRampToValueAtTime(0, t + .9);
    const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 200;
    o.connect(lp); lp.connect(g); g.connect(this.master); o.start(t); l.start(t); o.stop(t + 1); l.stop(t + 1); },
  zap() { this.tone(1200, .5, 'sawtooth', .13, -1000); this.noise(.4, .15, 3000, 0, 'highpass'); },
  chew() { this.noise(.07, .15, 700); },
  fanfare() {
    const n = [523, 659, 784, 1047, 784, 1047, 1319, 1047, 1319, 1568];
    n.forEach((f, i) => { this.tone(f, .18, 'square', .1, 0, i * .13); this.tone(f / 2, .18, 'triangle', .1, 0, i * .13); });
    this.tone(1568, .8, 'square', .1, 0, n.length * .13); this.tone(784, .8, 'triangle', .12, 0, n.length * .13);
  },
  sting() {   // objective-complete hit: low boom and a rising chord
    this.tone(55, .7, 'sine', .3, -20); this.noise(.5, .12, 400);
    [[220, 277, 330], [247, 311, 370]].forEach((c, i) => c.forEach(f => { this.tone(f, .5, 'sawtooth', .045, 0, i * .16); this.tone(f * 2, .35, 'triangle', .04, 0, i * .16); }));
  },
  swish() { this.noise(.32, .2, 900, 0, 'bandpass'); this.tone(500, .28, 'sine', .07, 700); },
  rain(v, indoors) { if (!this.ctx || !this.rainG) return; const t = this.ctx.currentTime; this.rainG.gain.setTargetAtTime(v * (indoors ? .05 : .13), t, .4); this.rainLP.frequency.setTargetAtTime(indoors ? 1400 : 7000, t, .3); },
  thunder(delay = 0, v = .5) {
    const c = this.ctx; if (!c) return; const t = c.currentTime + delay, s = c.createBufferSource(); s.buffer = this.nbuf; s.loop = true; s.playbackRate.value = .5;
    const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 170; const g = c.createGain();
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(v, t + .06); g.gain.linearRampToValueAtTime(v * .45, t + .5); g.gain.linearRampToValueAtTime(v * .7, t + .8); g.gain.exponentialRampToValueAtTime(.001, t + 3.2);
    s.connect(f); f.connect(g); g.connect(this.master); s.start(t); s.stop(t + 3.3);
  },
  shutter() { this.noise(.05, .3, 4000, 0, 'highpass'); this.noise(.07, .25, 2500, .09, 'highpass'); this.tone(1800, .03, 'square', .05, 0, .09); },
  whoop() { this.tone(700, .22, 'square', .05, 500); this.tone(1200, .22, 'square', .05, -500, .22); },
  sad() { [392, 349, 311, 262].forEach((f, i) => this.tone(f, .3, 'triangle', .15, 0, i * .25)); },
  level() { return this.muted ? 0 : .65 * SET.vol / 100; },
  applyLevel() { if (this.master) this.master.gain.setTargetAtTime(this.level(), this.ctx.currentTime, .02); },
  setMuted(m) {
    this.muted = m; try { localStorage.setItem('mgs-muted', m ? '1' : '0'); } catch (_) {}
    this.applyLevel();
  },
  unlock() { [784, 988, 1319].forEach((f, i) => this.tone(f, .16, 'triangle', .12, 0, i * .09)); },
  suspend() { if (this.ctx && this.ctx.state === 'running') this.ctx.suspend(); },
  resume() { if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume(); }
};

/* ------------------- portrait / fallback avatar ------------------- */
function cartoonAvatar(size = 256) {
  const c = document.createElement('canvas'); c.width = c.height = size; const x = c.getContext('2d'), s = size / 256;
  x.scale(s, s);
  const g = x.createLinearGradient(0, 0, 0, 256); g.addColorStop(0, '#cfe8ff'); g.addColorStop(1, '#ffffff'); x.fillStyle = g; x.fillRect(0, 0, 256, 256);
  x.fillStyle = '#1d2a44'; x.beginPath(); x.moveTo(20, 256); x.quadraticCurveTo(128, 190, 236, 256); x.fill();
  x.fillStyle = '#f5f7fb'; x.beginPath(); x.moveTo(98, 206); x.lineTo(128, 256); x.lineTo(158, 206); x.fill();
  x.fillStyle = '#5d8fc9'; x.fillRect(120, 214, 16, 42);
  x.fillStyle = '#f1c1a4'; x.beginPath(); x.ellipse(128, 120, 62, 72, 0, 0, TAU); x.fill();
  x.fillStyle = '#c9541f'; x.beginPath(); x.ellipse(128, 62, 68, 38, 0, Math.PI, 0); x.fill();
  x.fillRect(60, 60, 14, 40); x.fillRect(182, 60, 14, 40);
  x.beginPath(); x.moveTo(70, 150); x.quadraticCurveTo(128, 260, 186, 150); x.quadraticCurveTo(128, 190, 70, 150); x.fill();
  x.fillRect(96, 140, 64, 10);
  x.fillStyle = '#b8431a'; x.fillRect(88, 88, 30, 7); x.fillRect(138, 88, 30, 7);
  x.fillStyle = '#222'; x.beginPath(); x.arc(102, 108, 5, 0, TAU); x.arc(154, 108, 5, 0, TAU); x.fill();
  x.fillStyle = '#fff'; x.beginPath(); x.ellipse(128, 158, 20, 8, 0, 0, Math.PI); x.fill();
  return c;
}
const avatarFallback = cartoonAvatar(256);
function installPortraitFallbacks() {
  ['portrait-img', 'title-img'].forEach(id => {
    const im = $(id); if (!im) return;
    im.addEventListener('error', () => { im.src = avatarFallback.toDataURL(); }, { once: true });
  });
}
installPortraitFallbacks();
function portraitSource() {
  const im = $('portrait-img');
  if (im && im.complete && im.naturalWidth > 0 && im.src.indexOf('data:') !== 0) return im;
  return avatarFallback;
}

/* --------------------------- three.js ---------------------------- */
// The authored palette is sRGB, so convert colours once to linear for the lit pipeline.
const lin = hex => new THREE.Color(hex).convertSRGBToLinear();
const canvas = $('game');
let renderer, composer = null, bloomPass = null;
try { renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' }); }
catch (e) { if (window.MGS_FAIL) window.MGS_FAIL('webgl'); return; }
// phones can drop the GL context after sleeping; allow the browser to restore it, and offer a reload if it doesn't come back
let ctxLostTimer = 0;
canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); clearTimeout(ctxLostTimer); ctxLostTimer = setTimeout(() => window.MGS_FAIL && window.MGS_FAIL('lost'), 4000); });
canvas.addEventListener('webglcontextrestored', () => clearTimeout(ctxLostTimer));
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.outputEncoding = THREE.sRGBEncoding;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.32;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
const scene = new THREE.Scene();
const SKY = 0x9fd8f5;
scene.background = new THREE.Color(SKY);
scene.fog = new THREE.Fog(SKY, 140, 520);
const camera = new THREE.PerspectiveCamera(55, 1, 0.5, 900);
const hemi = new THREE.HemisphereLight(lin(0xffffff), lin(0x8aa07a), 0.85); scene.add(hemi);
const sun = new THREE.DirectionalLight(lin(0xfff2d6), 0.9); sun.position.set(-60, 120, 80); scene.add(sun);
// real shadows: one tight directional shadow frustum that follows the player/car
const MOBILE_GFX = /Mobi|Android|iPhone|iPad|iPod/.test(navigator.userAgent || '');
const SHADOW_MAX = MOBILE_GFX ? 1024 : Math.min(2048, renderer.capabilities.maxTextureSize || 2048);
let shadowRes = SHADOW_MAX;
sun.castShadow = true;
sun.shadow.mapSize.set(shadowRes, shadowRes);
sun.shadow.camera.left = -65; sun.shadow.camera.right = 65; sun.shadow.camera.top = 65; sun.shadow.camera.bottom = -65;
sun.shadow.camera.near = 1; sun.shadow.camera.far = 360;
sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.035;
sun.shadow.camera.updateProjectionMatrix();
scene.add(sun.target);
function setShadowRes(size) {
  if (size === shadowRes) return;
  shadowRes = size; sun.shadow.mapSize.set(size, size);
  if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; }
}

/* ----- time of day: sunrise on the commute, golden afternoon, dusk and night for the date ----- */
const SKY_KEYS = [   // [game minute, horizon sky, hemisphere light, sun light, sun colour, zenith sky]
  [450, 0xffb38a, .74, .7, 0xff9e6a, 0x5d6fbf], [480, 0xffd6b0, .82, .86, 0xffd1a0, 0x4f8fe0], [510, 0xbfe6ff, .86, .94, 0xfff0d2, 0x2f7fe8],
  [900, 0xbfe6ff, .86, .94, 0xfff0d2, 0x2f7fe8], [980, 0xffd29a, .82, .9, 0xffc882, 0x4a86d8], [1020, 0xff9a62, .72, .76, 0xff8a4e, 0x6a5ab8],
  [1045, 0xff6f8e, .58, .48, 0xff6a7a, 0x3b2f7a], [1070, 0x6a3f8a, .44, .26, 0xb47ad8, 0x1a1a4a], [1100, 0x2a2255, .38, .16, 0x8f90d8, 0x0a0c26]
];
const skyCol = new THREE.Color(), zenCol = new THREE.Color(), _ca = new THREE.Color(), _cb = new THREE.Color(), _skyDisp = new THREE.Color();
const _sunDir = new THREE.Vector3(0, .8, -.6).normalize();
let winMat = null;   // office windows (interior), tinted with the sky
function skyAt(gm) {
  let i = 0; while (i < SKY_KEYS.length - 2 && gm > SKY_KEYS[i + 1][0]) i++;
  const a = SKY_KEYS[i], b = SKY_KEYS[i + 1], t = clamp((gm - a[0]) / (b[0] - a[0]), 0, 1);
  skyCol.copy(_ca.setHex(a[1]).convertSRGBToLinear()).lerp(_cb.setHex(b[1]).convertSRGBToLinear(), t);
  zenCol.copy(_ca.setHex(a[5]).convertSRGBToLinear()).lerp(_cb.setHex(b[5]).convertSRGBToLinear(), t);
  return { t, a, b, night: clamp((gm - 1035) / 50, 0, 1) };
}
// CPU copy of three's ACESFilmicToneMapping + sRGB encode, used to keep fog/clear colour matched to the sky dome
function acesDisplay(out, c) {
  const e = renderer.toneMappingExposure / .6, r = c.r * e, g = c.g * e, b = c.b * e;
  const r1 = .59719 * r + .35458 * g + .04823 * b, g1 = .07600 * r + .90834 * g + .01566 * b, b1 = .02840 * r + .13383 * g + .83777 * b;
  const fit = v => (v * (v + .0245786) - .000090537) / (v * (.983729 * v + .4329510) + .238081);
  const fr = fit(r1), fg = fit(g1), fb = fit(b1);
  const ro = 1.60475 * fr - .53108 * fg - .07367 * fb, go = -.10208 * fr + 1.10813 * fg - .00605 * fb, bo = -.00327 * fr - .07276 * fg + 1.07602 * fb;
  const enc = x => { x = clamp(x, 0, 1); return x <= .0031308 ? x * 12.92 : Math.pow(x, .41666) * 1.055 - .055; };
  out.setRGB(enc(ro), enc(go), enc(bo));
}
/* gradient sky dome with a sun glow: follows the camera, drawn behind everything (outdoors only) */
const skyDome = new THREE.Mesh(new THREE.SphereGeometry(820, 24, 14), new THREE.ShaderMaterial({
  side: THREE.BackSide, depthWrite: false, fog: false,
  uniforms: { top: { value: new THREE.Color() }, hor: { value: new THREE.Color() }, sunC: { value: new THREE.Color() }, sunD: { value: new THREE.Vector3(0, .3, -1).normalize() }, glow: { value: 1 } },
  vertexShader: 'varying vec3 vD; void main(){ vD = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: 'uniform vec3 top, hor, sunC, sunD; uniform float glow; varying vec3 vD;' +
    'void main(){ float h = clamp(vD.y, -0.2, 1.0); vec3 c = mix(hor, top, pow(max(h, 0.0), 0.55));' +
    'c = mix(c, hor * 0.82, clamp(-h * 5.0, 0.0, 1.0));' +
    'float s = max(dot(vD, sunD), 0.0); c += sunC * (pow(s, 6.0) * 0.35 + pow(s, 90.0) * 0.9 + step(0.9993, s) * 1.6) * glow;' +
    'gl_FragColor = vec4(c, 1.0);' +
    '#include <tonemapping_fragment>\n#include <encodings_fragment>\n}'
}));
skyDome.renderOrder = -10; skyDome.frustumCulled = false; scene.add(skyDome);

/* ---- environment map: bake the game's own sky palette into a small PMREM for PBR reflections ---- */
const envCanvas = document.createElement('canvas'); envCanvas.width = 512; envCanvas.height = 256;
const envCtx = envCanvas.getContext('2d');
const envTex = new THREE.CanvasTexture(envCanvas);
envTex.mapping = THREE.EquirectangularReflectionMapping;
envTex.encoding = THREE.LinearEncoding;          // canvas holds linear radiance, like the sky shader uniforms
const envPMREM = new THREE.PMREMGenerator(renderer);
envPMREM.compileEquirectangularShader();
// Cooled/desaturated copy of the sky equirect, PMREM-baked separately for car paint so warm sunrise/sunset light
// reads as neutral highlights on dark paint instead of tinting it brown/mauve. Other materials keep scene.environment.
const paintEnvCanvas = document.createElement('canvas'); paintEnvCanvas.width = 512; paintEnvCanvas.height = 256;
const paintEnvCtx = paintEnvCanvas.getContext('2d');
const paintEnvTex = new THREE.CanvasTexture(paintEnvCanvas);
paintEnvTex.mapping = THREE.EquirectangularReflectionMapping;
paintEnvTex.encoding = THREE.LinearEncoding;
const paintEnvPMREM = new THREE.PMREMGenerator(renderer);
paintEnvPMREM.compileEquirectangularShader();
let envRT = null, paintEnvRT = null, envKey = '';
function buildEnvEquirect(gm) {
  const W = envCanvas.width, H = envCanvas.height, img = envCtx.createImageData(W, H), d = img.data;
  const pimg = paintEnvCtx.createImageData(W, H), pd = pimg.data;
  const top = zenCol, hor = skyCol, sunCol = sun.color, sd = _sunDir;
  const glow = (gm > 1075 ? clamp(1 - (gm - 1075) / 20, 0, 1) : 1) * (1 - WX.rain * .92);
  const nightK = Math.max(clamp((gm - 1025) / 45, 0, 1), clamp((478 - gm) / 26, 0, 1) * .8);
  const city = nightK * (1 - WX.rain * .15);
  const TAU2 = Math.PI * 2;
  for (let y = 0; y < H; y++) {
    const lat = (0.5 - (y + .5) / H) * Math.PI, sy = Math.sin(lat), cy = Math.cos(lat);
    for (let x = 0; x < W; x++) {
      const lon = ((x + .5) / W) * TAU2 - Math.PI;
      const dx = cy * Math.cos(lon), dy = sy, dz = cy * Math.sin(lon);
      const t = Math.pow(Math.max(dy, 0), .55);
      let r = hor.r + (top.r - hor.r) * t, g = hor.g + (top.g - hor.g) * t, b = hor.b + (top.b - hor.b) * t;
      const below = clamp(-dy * 5, 0, 1);
      if (below > 0) { r += (hor.r * .82 - r) * below; g += (hor.g * .82 - g) * below; b += (hor.b * .82 - b) * below; }
      const s = Math.max(dx * sd.x + dy * sd.y + dz * sd.z, 0);
      if (glow > 0 && s > 0) {
        const gl = (Math.pow(s, 6) * .35 + Math.pow(s, 90) * .9 + (s > .9993 ? 1.6 : 0)) * glow;
        r += sunCol.r * gl; g += sunCol.g * gl; b += sunCol.b * gl;
      }
      if (city > 0) {
        const band = Math.exp(-(dy * dy) / (.07 * .07)) * city;
        const warm = .55 + .45 * Math.sin(lon * 2 + .4);
        const pink = Math.pow(Math.max(0, Math.sin(lon * 3 + 1.1)), 3);
        const cyan = Math.pow(Math.max(0, Math.sin(lon * 5 - .8)), 4);
        r += band * (.11 * warm + .22 * pink + .03 * cyan);
        g += band * (.07 * warm + .025 * pink + .14 * cyan);
        b += band * (.035 * warm + .11 * pink + .18 * cyan);
      }
      const o = (y * W + x) * 4;
      d[o] = Math.round(clamp(r, 0, 1) * 255); d[o + 1] = Math.round(clamp(g, 0, 1) * 255); d[o + 2] = Math.round(clamp(b, 0, 1) * 255); d[o + 3] = 255;
      const lum = r * .2126 + g * .7152 + b * .0722;
      pd[o] = Math.round(clamp((lum + (r - lum) * .15) * .92, 0, 1) * 255);
      pd[o + 1] = Math.round(clamp((lum + (g - lum) * .15) * .98, 0, 1) * 255);
      pd[o + 2] = Math.round(clamp((lum + (b - lum) * .15) * 1.08, 0, 1) * 255);
      pd[o + 3] = 255;
    }
  }
  envCtx.putImageData(img, 0, 0); envTex.needsUpdate = true;
  paintEnvCtx.putImageData(pimg, 0, 0); paintEnvTex.needsUpdate = true;
}
function updateEnv(gm) {
  const key = Math.floor(gm / 20) + '|' + Math.round(WX.rain * 6);
  if (key === envKey) return;
  envKey = key;
  buildEnvEquirect(gm);
  const old = envRT, oldPaint = paintEnvRT;
  envRT = envPMREM.fromEquirectangular(envTex);
  scene.environment = envRT.texture;
  paintEnvRT = paintEnvPMREM.fromEquirectangular(paintEnvTex);
  camry.userData.paint.envMap = paintEnvRT.texture;
  if (old) old.dispose();
  if (oldPaint) oldPaint.dispose();
}
function updateSky(gm) {
  const s = skyAt(gm);
  hemi.intensity = lerp(s.a[2], s.b[2], s.t); sun.intensity = lerp(s.a[3], s.b[3], s.t); weatherSky();
  sun.color.copy(_ca.setHex(s.a[4]).convertSRGBToLinear()).lerp(_cb.setHex(s.b[4]).convertSRGBToLinear(), s.t);
  const day = clamp((gm - 450) / (1080 - 450), 0, 1), ang = lerp(.06, Math.PI - .06, day), el = Math.sin(ang) * .9 + .02;
  _sunDir.set(Math.cos(ang) * .8, el, -.6).normalize();
  skyDome.visible = G.loc === 'ext';
  if (skyDome.visible) {
    const u = skyDome.material.uniforms; u.top.value.copy(zenCol); u.hor.value.copy(skyCol);
    u.sunD.value.copy(_sunDir); u.sunC.value.copy(sun.color);
    u.glow.value = (gm > 1075 ? clamp(1 - (gm - 1075) / 20, 0, 1) : 1) * (1 - WX.rain * .92);
    skyDome.position.copy(camera.position);
  }
  if (G.loc === 'ext') {
    if (!scene.fog) scene.fog = new THREE.Fog(SKY, 140, 520);
    if (!(scene.background && scene.background.isColor)) scene.background = new THREE.Color();
    acesDisplay(_skyDisp, skyCol);
    scene.background.copy(_skyDisp); scene.fog.color.copy(_skyDisp); scene.fog.near = lerp(140, 45, WX.rain); scene.fog.far = lerp(520, 250, WX.rain);
  } else if (winMat) winMat.color.copy(skyCol).lerp(_ca.setHex(0xffffff), .25);
  updateEnv(gm);
  return s.night;
}
// Keep the tight sun shadow frustum centred on whatever the player is controlling.
const _shadowFocus = new THREE.Vector3();
function updateSunShadow() {
  if (G.loc === 'int') _shadowFocus.set(G.foot.x + IX, 0, G.foot.z);
  else if (G.mode === 'title' || G.inCar) _shadowFocus.set(G.car.x, 0, G.car.z);
  else _shadowFocus.set(G.foot.x, 0, G.foot.z);
  const d = 150;
  sun.position.set(_shadowFocus.x + _sunDir.x * d, _shadowFocus.y + _sunDir.y * d, _shadowFocus.z + _sunDir.z * d);
  sun.target.position.copy(_shadowFocus); sun.target.updateMatrixWorld();
}

const matCache = {};
// M() is the workhorse lit material: matte surfaces use Lambert, glossy ones pass specular/shininess to get Phong.
function M(color, o) {
  o = o || {};
  const glossy = o.specular !== undefined || o.shininess !== undefined;
  const k = (glossy ? 'P' : 'L') + color + (Object.keys(o).length ? JSON.stringify(o) : '');
  if (matCache[k]) return matCache[k];
  const opts = Object.assign({}, o);
  opts.color = color && color.isColor ? color.clone() : lin(color);
  if (opts.emissive !== undefined) opts.emissive = opts.emissive && opts.emissive.isColor ? opts.emissive.clone() : lin(opts.emissive);
  if (opts.specular !== undefined) opts.specular = opts.specular && opts.specular.isColor ? opts.specular.clone() : lin(opts.specular);
  if (glossy) {
    if (opts.specular === undefined) opts.specular = lin(0x555555);
    if (opts.shininess === undefined) opts.shininess = 45;
    return matCache[k] = new THREE.MeshPhongMaterial(opts);
  }
  return matCache[k] = new THREE.MeshLambertMaterial(opts);
}
// Standard PBR materials for the hero reflective surfaces (paint, glass, chrome, rims, wet roads).
// scene.environment supplies the sky PMREM, so materials pick up time-of-day reflections automatically.
const stdCache = {};
function stdMat(color, o) {
  o = o || {};
  const k = color + (Object.keys(o).length ? JSON.stringify(o) : '');
  if (stdCache[k]) return stdCache[k];
  const opts = Object.assign({}, o);
  opts.color = color && color.isColor ? color.clone() : lin(color);
  if (opts.roughness === undefined) opts.roughness = .38;
  if (opts.metalness === undefined) opts.metalness = .16;
  if (opts.envMapIntensity === undefined) opts.envMapIntensity = 1.0;
  return stdCache[k] = new THREE.MeshStandardMaterial(opts);
}
const bmCache = {};   // shared unlit materials (never mutated after creation) so identical parts can be merged
const BM = (color, o) => { const k = color + (o ? JSON.stringify(o) : ''); return bmCache[k] || (bmCache[k] = new THREE.MeshBasicMaterial(Object.assign({ color: lin(color) }, o || {}))); };
// Decides cast/receive flags before static merging (emissive/transparent decals stay out of the shadow pass).
function markShadows(root) {
  root.traverse(o => {
    if (!o.isMesh) return;
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    let lit = false, skip = false;
    for (const m of mats) {
      if (!m) continue;
      if (m.isMeshBasicMaterial || m.isShaderMaterial || m.isSpriteMaterial) skip = true;
      else lit = true;
      if (m.transparent || (m.blending !== undefined && m.blending !== THREE.NormalBlending)) skip = true;
    }
    if (!lit || skip) { o.castShadow = false; o.receiveShadow = false; return; }
    const g = o.geometry, flat = g && (g.type === 'PlaneGeometry' || g.type === 'CircleGeometry' || g.type === 'RingGeometry') && Math.abs(o.rotation.x) > 1.4;
    o.castShadow = !flat; o.receiveShadow = true;
  });
}
function box(w, h, d, mat) { return new THREE.Mesh(new THREE.BoxGeometry(w, h, d), typeof mat === 'number' ? M(mat) : mat); }
function cyl(rt, rb, h, seg, mat) { return new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), typeof mat === 'number' ? M(mat) : mat); }
function ball(r, mat, ws = 12, hs = 10) { return new THREE.Mesh(new THREE.SphereGeometry(r, ws, hs), typeof mat === 'number' ? M(mat) : mat); }
function at(o, x, y, z) { o.position.set(x, y, z); return o; }
function textTex(w, h, draw) { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); const t = new THREE.CanvasTexture(c); t.encoding = THREE.sRGBEncoding; return t; }

/* ============================= MODELS ============================= */
const SKIN = 0xf1c1a4, GINGER = 0xc9541f, GINGER2 = 0xb8431a, NAVY = 0x1d2a44, WHITE = 0xf4f6fa, TIE = 0x5d8fc9;

function buildMatt() {
  const root = new THREE.Group(), inner = new THREE.Group(); root.add(inner);
  const mkLeg = x => { const p = new THREE.Group(); p.position.set(x, 1.5, 0);
    const l = box(.62, 1.5, .66, NAVY); l.position.y = -.75; p.add(l);
    const s = box(.66, .32, 1.0, 0x0d0d12); s.position.set(0, -1.38, .18); p.add(s); inner.add(p); return p; };
  const legL = mkLeg(.4), legR = mkLeg(-.4);
  const torso = new THREE.Group(); torso.position.y = 1.5; inner.add(torso);
  torso.add(at(box(1.6, 1.75, .9, NAVY), 0, .88, 0));
  torso.add(at(box(.62, 1.55, .1, WHITE), 0, .9, .46));
  torso.add(at(box(.2, 1.05, .08, TIE), 0, .78, .52));
  torso.add(at(box(.28, .22, .1, TIE), 0, 1.38, .52));
  const lapL = box(.3, 1.1, .08, 0x141e33); lapL.position.set(.4, 1.0, .47); lapL.rotation.z = .25; torso.add(lapL);
  const lapR = box(.3, 1.1, .08, 0x141e33); lapR.position.set(-.4, 1.0, .47); lapR.rotation.z = -.25; torso.add(lapR);
  const mkArm = x => { const p = new THREE.Group(); p.position.set(x, 1.6, 0);
    const a = box(.42, 1.5, .46, NAVY); a.position.y = -.7; p.add(a);
    p.add(at(ball(.27, SKIN), 0, -1.55, 0)); torso.add(p); return p; };
  const armL = mkArm(1.0), armR = mkArm(-1.0);
  const head = new THREE.Group(); head.position.y = 2.75; torso.add(head);
  const sk = ball(.86, SKIN, 16, 12); sk.scale.set(1, 1.05, 1); head.add(sk);
  const hair = ball(.93, GINGER, 16, 10); hair.scale.set(1, .72, 1.02); hair.position.set(0, .42, -.1); head.add(hair);
  const quiff = box(1.0, .3, .5, GINGER); quiff.position.set(-.1, .78, .35); quiff.rotation.z = .12; head.add(quiff);
  const part = box(.07, .26, .9, 0x8c3412); part.position.set(.32, .83, .15); part.rotation.z = -.12; head.add(part);
  head.add(at(ball(.2, SKIN), .9, -.02, 0)); head.add(at(ball(.2, SKIN), -.9, -.02, 0));
  head.add(at(box(.4, .11, .1, GINGER2), .34, .34, .8)); head.add(at(box(.4, .11, .1, GINGER2), -.34, .34, .8));
  head.add(at(ball(.1, 0x1a1a1a, 8, 6), .34, .14, .8)); head.add(at(ball(.1, 0x1a1a1a, 8, 6), -.34, .14, .8));
  head.add(at(ball(.14, 0xe2a98a, 8, 6), 0, -.05, .86));
  const beard = ball(.88, GINGER, 14, 10); beard.scale.set(.97, .62, .88); beard.position.set(0, -.5, .08); head.add(beard);
  head.add(at(box(.72, .15, .16, GINGER), 0, -.2, .8));
  head.add(at(box(.42, .1, .06, 0xffffff), 0, -.36, .87));
  // billboard nameplate
  const spr = new THREE.Sprite(new THREE.SpriteMaterial({ transparent: true, depthWrite: false }));
  spr.scale.set(5.6, 2.8, 1); spr.position.y = 7.3; root.add(spr);
  root.userData = { inner, legL, legR, torso, armL, armR, head, spr, phase: 0 };
  // blob shadow
  const sh = new THREE.Mesh(new THREE.CircleGeometry(1.3, 14), BM(0x000000, { transparent: true, opacity: .3 })); sh.rotation.x = -Math.PI / 2; sh.position.y = .06; root.add(sh);
  // bake each rigid body part; the animated joints (legs, arms, head) stay separate groups
  markShadows(root);
  [legL, legR, armL, armR, head].forEach(p => mergeStatic(p, new Set(), 1e6)); mergeStatic(torso, new Set([armL, armR, head]), 1e6);
  return root;
}
function drawNameplate(tex) {
  const c = tex.image, x = c.getContext('2d'); x.clearRect(0, 0, 256, 128);
  x.fillStyle = '#0b1220e6'; x.strokeStyle = '#ffe600'; x.lineWidth = 6;
  x.beginPath(); x.roundRect ? x.roundRect(4, 14, 248, 100, 22) : x.rect(4, 14, 248, 100); x.fill(); x.stroke();
  x.save(); x.beginPath(); x.arc(62, 64, 40, 0, TAU); x.clip();
  const draw = src => x.drawImage(src, 0, 0, src.naturalWidth || src.width, src.naturalHeight || src.height, 22, 24, 80, 80);
  try { draw(portraitSource()); x.getImageData(60, 60, 1, 1); }                 // throws if the canvas got tainted (e.g. file:// origin)
  catch (e) { x.clearRect(0, 0, 256, 128); x.fillStyle = '#0b1220e6'; x.beginPath(); x.rect(4, 14, 248, 100); x.fill(); draw(avatarFallback); }
  x.restore(); x.strokeStyle = '#ffe600'; x.lineWidth = 4; x.beginPath(); x.arc(62, 64, 40, 0, TAU); x.stroke();
  x.fillStyle = '#ffe600'; x.font = '900 40px Arial Black, Arial'; x.textAlign = 'left'; x.fillText('MATT', 114, 78);
  x.fillStyle = '#fff'; x.font = '700 15px Arial'; x.fillText('EY CONSULTANT', 114, 100);
  tex.needsUpdate = true;
}

function buildPerson(shirt, pants, brief) {
  const g = new THREE.Group();
  const mk = x => { const p = new THREE.Group(); p.position.set(x, 1.1, 0); const l = box(.4, 1.1, .45, pants); l.position.y = -.55; p.add(l); g.add(p); return p; };
  const lL = mk(.25), lR = mk(-.25);
  g.add(at(box(1.0, 1.2, .6, shirt), 0, 1.7, 0));
  g.add(at(ball(.5, SKIN), 0, 2.7, 0));
  g.add(at(ball(.52, [0x3a2a1a, 0x777777, 0x222222, 0xd9a441][Math.floor(Math.random() * 4)], 10, 6), 0, 2.9, -.05));
  if (brief) g.add(at(box(.9, .6, .25, 0x6b3f1d), .8, 1.0, .2));
  g.userData = { lL, lR };
  markShadows(g);
  return g;
}

function buildCamry() {
  const g = new THREE.Group(), body = new THREE.Group(); g.add(body);
  const paint = new THREE.MeshStandardMaterial({ color: lin(0x0f1116), roughness: .34, metalness: .18, envMapIntensity: .7 });   // its own material so the garage can repaint it
  body.add(at(box(3.3, 1.0, 7.0, paint), 0, 1.0, 0));
  body.add(at(box(2.9, .95, 3.4, paint), 0, 1.95, -.5));
  const glass = new THREE.MeshStandardMaterial({ color: lin(0x24344a), transparent: true, opacity: .55, roughness: .08, metalness: .85, envMapIntensity: 1.4 });
  body.add(at(box(2.96, .66, 3.0, glass), 0, 2.0, -.5));
  const ws = box(2.6, .66, .1, glass); ws.position.set(0, 2.0, 1.2); ws.rotation.x = -.5; body.add(ws);
  body.add(at(box(2.6, .66, .1, glass), 0, 2.0, -2.2));
  const hood = new THREE.Group(); hood.position.set(0, 1.5, 1.2); body.add(hood);
  hood.add(at(box(3.2, .14, 2.3, paint), 0, .02, 1.15));
  body.add(at(box(3.2, .14, 1.4, paint), 0, 1.52, -2.8));
  const bumper = new THREE.Group(); bumper.position.set(0, .85, 3.5); body.add(bumper);
  bumper.add(box(3.4, .5, .4, 0x222428)); bumper.add(at(box(1.5, .32, .06, stdMat(0xb8bcc4, { roughness: .18, metalness: .92, envMapIntensity: 1.35 })), 0, .08, .22));
  const headM = new THREE.MeshBasicMaterial({ color: lin(0xfff3b0) }), tailM = new THREE.MeshBasicMaterial({ color: lin(0x661111) });
  body.add(at(box(.9, .3, .15, headM), 1.15, 1.22, 3.5)); body.add(at(box(.9, .3, .15, headM), -1.15, 1.22, 3.5));
  body.add(at(box(.9, .3, .15, tailM), 1.15, 1.25, -3.5)); body.add(at(box(.9, .3, .15, tailM), -1.15, 1.25, -3.5));
  const wheels = [], rimM = new THREE.MeshStandardMaterial({ color: lin(0xc0c4cc), roughness: .24, metalness: .9, envMapIntensity: 1.3 });
  [[1.7, 2.2], [-1.7, 2.2], [1.7, -2.2], [-1.7, -2.2]].forEach(([x, z]) => {
    const w = new THREE.Group(); w.position.set(x, .66, z);
    const t = cyl(.66, .66, .5, 12, 0x141414); t.rotation.z = Math.PI / 2; w.add(t);
    const h = cyl(.34, .34, .52, 6, rimM); h.rotation.z = Math.PI / 2; w.add(h); g.add(w); wheels.push(w);
  });
  // Matt at the wheel
  const driver = new THREE.Group(); driver.position.set(.75, 1.9, .2); body.add(driver);
  driver.add(at(box(.8, .9, .5, NAVY), 0, 0, -.15));
  driver.add(at(ball(.46, SKIN, 10, 8), 0, .9, -.05));
  const dh = ball(.5, GINGER, 10, 6); dh.scale.set(1, .7, 1); driver.add(at(dh, 0, 1.15, -.1));
  driver.add(at(box(.5, .35, .3, GINGER), 0, .68, .25));
  const wheelS = new THREE.Group(); wheelS.position.set(.75, 1.8, .85); wheelS.rotation.x = -.9; body.add(wheelS);
  const tor = new THREE.Mesh(new THREE.TorusGeometry(.38, .07, 6, 14), M(0x111111)); wheelS.add(tor);
  const sh = new THREE.Mesh(new THREE.CircleGeometry(1, 16), BM(0x000000, { transparent: true, opacity: .35 }));
  sh.rotation.x = -Math.PI / 2; sh.scale.set(2.2, 4.2, 1); sh.position.y = .06; g.add(sh);
  // headlight pool on the road (unlit additive decal: no real light, so no shader cost)
  const beamTex = textTex(64, 128, (x, w, h) => { const gr = x.createLinearGradient(0, h, 0, 0); gr.addColorStop(0, 'rgba(255,240,190,.9)'); gr.addColorStop(1, 'rgba(255,240,190,0)'); x.fillStyle = gr; x.beginPath(); x.moveTo(w * .3, h); x.lineTo(w * .7, h); x.lineTo(w, 0); x.lineTo(0, 0); x.closePath(); x.fill(); });
  const beam = new THREE.Mesh(new THREE.PlaneGeometry(9, 20), new THREE.MeshBasicMaterial({ map: beamTex, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }));
  beam.rotation.x = -Math.PI / 2; beam.position.set(0, .2, 13.4); beam.visible = false; g.add(beam);
  // underglow: a soft additive glow on the road under the car (garage upgrade, hidden until bought)
  const glowM = new THREE.MeshBasicMaterial({ map: textTex(64, 128, (x, w, h) => { const gr = x.createRadialGradient(w / 2, h / 2, 4, w / 2, h / 2, w / 2); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(.6, 'rgba(255,255,255,.45)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); x.save(); x.scale(1, 2); x.fillStyle = gr; x.fillRect(0, 0, w, h / 2); x.restore(); }),
    transparent: true, opacity: .6, depthWrite: false, blending: THREE.AdditiveBlending });
  const glow = new THREE.Mesh(new THREE.PlaneGeometry(6.2, 10.5), glowM); glow.rotation.x = -Math.PI / 2; glow.position.y = .14; glow.visible = false; g.add(glow);
  g.userData = { body, hood, bumper, wheels, wheelS, tailM, headM, driver, beam, paint, rimM, glass, glow };
  markShadows(g);
  mergeStatic(body, new Set([hood, bumper, driver, wheelS]), 1e6); mergeStatic(driver, new Set(), 1e6); mergeStatic(bumper, new Set(), 1e6);
  return g;
}

function buildSedan(color) {
  const g = new THREE.Group(), body = stdMat(color, { roughness: .4, metalness: .2, envMapIntensity: 1.05 }), glass = stdMat(0x2a3a52, { roughness: .08, metalness: .85, envMapIntensity: 1.35 });
  g.add(at(box(3.2, 1.0, 6.4, body), 0, 1.0, 0));
  g.add(at(box(2.8, .9, 3.2, body), 0, 1.9, -.3));
  g.add(at(box(2.86, .6, 2.9, glass), 0, 1.95, -.3));
  [[1.5, 2.1], [-1.5, 2.1], [1.5, -2.1], [-1.5, -2.1]].forEach(([x, z]) => g.add(at(box(.5, 1.1, 1.1, 0x151515), x, .55, z)));
  g.add(at(box(2.4, .3, .1, BM(0xfff1b0)), 0, 1.2, 3.2)); g.add(at(box(2.4, .3, .1, BM(0xaa1111)), 0, 1.25, -3.2));
  return g;
}
function buildCart() {
  const g = new THREE.Group(), white = stdMat(0xf2f2f2, { roughness: .36, metalness: .1, envMapIntensity: 1.0 }),
    green = stdMat(0x3b8f4a, { roughness: .38, metalness: .1, envMapIntensity: 1.0 }),
    post = stdMat(0x333333, { roughness: .42, metalness: .35, envMapIntensity: .9 });
  g.add(at(box(2.2, .8, 3.6, white), 0, .9, 0)); g.add(at(box(2.0, .15, 2.6, green), 0, 3.2, -.2));
  [[.9, -.8], [-.9, -.8], [.9, 1.0], [-.9, 1.0]].forEach(([x, z]) => g.add(at(box(.12, 1.6, .12, post), x, 2.4, z)));
  g.add(at(box(1.8, .5, .8, green), 0, 1.5, -.9));
  [[1.1, 1.2], [-1.1, 1.2], [1.1, -1.2], [-1.1, -1.2]].forEach(([x, z]) => g.add(at(box(.3, .8, .8, 0x111111), x, .4, z)));
  return g;
}
function buildVan() {
  const g = new THREE.Group();
  g.add(at(box(3.4, 3.4, 7, stdMat(0x7b4a22, { roughness: .42, metalness: .18, envMapIntensity: 1.0 })), 0, 2.4, 0)); g.add(at(box(3.45, .5, 7.05, 0xf1c40f), 0, 1.0, 0));
  g.add(at(box(3.0, 1.2, .1, stdMat(0x2a3a52, { roughness: .08, metalness: .85, envMapIntensity: 1.35 })), 0, 3.4, 3.5));
  [[1.7, 2.3], [-1.7, 2.3], [1.7, -2.3], [-1.7, -2.3]].forEach(([x, z]) => g.add(at(box(.4, 1.3, 1.3, 0x111111), x, .65, z)));
  return g;
}

/* ============================== WORLD ============================== */
const ext = new THREE.Group(); scene.add(ext);
const intr = new THREE.Group(); intr.position.x = IX; intr.visible = false; scene.add(intr);
const extC = { solids: [], circles: [] }, intC = { solids: [], circles: [] };
const placed = [];   // building footprints for placement checks

const ROADS = [
  { a: [-60, 0], b: [200, 0], w: 16 },
  { a: [10, 36], b: [10, 0], w: 12 },
  { a: [200, 0], b: [200, -280], w: 16 },
  { a: [200, -280], b: [440, -280], w: 16 },
  { a: [440, -280], b: [440, -560], w: 16 },
  { a: [440, -560], b: [190, -560], w: 16 }
];
const ROUTE = [[-60, 0], [200, 0], [200, -280], [440, -280], [440, -560], [190, -560]];
const ROUTE_SEG = []; let ROUTE_LEN = 0;
for (let i = 0; i < ROUTE.length - 1; i++) {
  const a = ROUTE[i], b = ROUTE[i + 1], l = Math.hypot(b[0] - a[0], b[1] - a[1]);
  ROUTE_SEG.push({ a, b, l, s0: ROUTE_LEN, dx: (b[0] - a[0]) / l, dz: (b[1] - a[1]) / l }); ROUTE_LEN += l;
}
function posAtS(s) {
  s = clamp(s, 0, ROUTE_LEN - .001);
  for (const g of ROUTE_SEG) if (s <= g.s0 + g.l) { const t = s - g.s0; return { x: g.a[0] + g.dx * t, z: g.a[1] + g.dz * t, dx: g.dx, dz: g.dz }; }
  return { x: 0, z: 0, dx: 1, dz: 0 };
}
const LOT = { x0: -8, x1: 50, z0: 12, z1: 40 };
const PARK = { x0: 206, x1: 436, z0: -276, z1: -6 };
const ZONE = { x: 255, z: -564.5, w: 16, d: 7 };          // yellow parking zone
const EY = { x0: 230, x1: 280, z0: -600, z1: -574, doorX: 255 };
const DOOR_RING = { x: 255, z: -571.5, r: 5 };
const TAV = { x: 330, z: -302, w: 24, d: 14, zx: 330, zz: -283.5, zw: 16, zd: 7, door: { x: 330, z: -292.2, r: 4.5 } };   // RailHouse Tavern (evening date)

function segDist(px, pz, a, b) {
  const abx = b[0] - a[0], abz = b[1] - a[1]; let t = ((px - a[0]) * abx + (pz - a[1]) * abz) / (abx * abx + abz * abz);
  t = clamp(t, 0, 1); return Math.hypot(px - (a[0] + abx * t), pz - (a[1] + abz * t));
}
function roadClear(x, z) { let m = 1e9; for (const r of ROADS) m = Math.min(m, segDist(x, z, r.a, r.b) - r.w / 2); return m; }
const inRect = (x, z, r, m = 0) => x > r.x0 - m && x < r.x1 + m && z > r.z0 - m && z < r.z1 + m;
function isOnRoad(x, z) { return roadClear(x, z) < 0.5 || inRect(x, z, LOT); }
function addSolid(C, cx, cz, w, d) { C.solids.push({ x0: cx - w / 2, x1: cx + w / 2, z0: cz - d / 2, z1: cz + d / 2 }); }
function overlapsPlaced(x, z, hw, hd, m = 3) { return placed.some(p => Math.abs(x - p.x) < hw + p.hw + m && Math.abs(z - p.z) < hd + p.hd + m); }

/* ---- facade textures ---- */
const facadeSrc = {};
function facadeImg(kind) {
  if (facadeSrc[kind]) return facadeSrc[kind];
  const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d');
  x.fillStyle = '#fff'; x.fillRect(0, 0, 64, 64);
  if (kind === 'brick') { x.strokeStyle = '#d8c6bd'; x.lineWidth = 1; for (let y = 0; y < 64; y += 8) { x.beginPath(); x.moveTo(0, y); x.lineTo(64, y); x.stroke(); for (let b = (y / 8) % 2 ? 0 : 8; b < 64; b += 16) { x.beginPath(); x.moveTo(b, y); x.lineTo(b, y + 8); x.stroke(); } } }
  x.fillStyle = kind === 'glass' ? '#4d6f94' : '#7ea0c4'; x.fillRect(12, 14, 40, 30);
  x.fillStyle = '#e6f2ff'; x.fillRect(14, 16, 14, 10);
  x.strokeStyle = '#e8e8ee'; x.lineWidth = 3; x.strokeRect(12, 14, 40, 30);
  return facadeSrc[kind] = c;
}
// the same window layout as facadeImg, black except for a warm lit pane: used as the emissive map so windows glow after dark
const glowSrc = {};
function facadeGlowImg(kind) {
  if (glowSrc[kind]) return glowSrc[kind];
  const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d');
  x.fillStyle = '#000'; x.fillRect(0, 0, 64, 64);
  const g = x.createLinearGradient(0, 14, 0, 44); g.addColorStop(0, '#ffe3a6'); g.addColorStop(1, '#ff9e4a');
  x.fillStyle = g; x.fillRect(13, 15, 38, 28);
  x.fillStyle = '#5a2c10'; x.fillRect(13, 15, 38, 4); x.fillRect(30, 15, 3, 28);   // blind and mullion
  return glowSrc[kind] = c;
}
const facadeMats = {};
function facadeMat(kind, color, rw, rh) {
  rw = Math.max(1, Math.round(rw)); rh = Math.max(1, Math.round(rh));
  const k = kind + color + rw + 'x' + rh; if (facadeMats[k]) return facadeMats[k];
  const t = new THREE.CanvasTexture(facadeImg(kind)); t.encoding = THREE.sRGBEncoding; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(rw, rh);
  const e = new THREE.CanvasTexture(facadeGlowImg(kind)); e.encoding = THREE.sRGBEncoding; e.wrapS = e.wrapT = THREE.RepeatWrapping; e.repeat.set(rw, rh);
  return facadeMats[k] = new THREE.MeshPhongMaterial({ color: lin(color), map: t, emissiveMap: e, emissive: lin(0x000000), specular: lin(0x2a3038), shininess: 28 });
}
function addBuilding(x, z, w, d, h, color, o = {}) {
  const kind = o.kind || 'plain', story = 5, wall = facadeMat(kind, color, 1, 1);
  const top = M(o.roofColor || 0x6d6d78), geo = new THREE.BoxGeometry(w, h, d), uv = geo.attributes.uv;
  // box faces are +x,-x,+y,-y,+z,-z with 4 vertices each: scale the side faces' UVs so windows repeat per ~7 units
  const rx = Math.max(1, Math.round(d / 7)), rz = Math.max(1, Math.round(w / 7)), ry = Math.max(1, Math.round(h / story));
  for (let f = 0; f < 6; f++) { if (f === 2 || f === 3) continue; const ru = f < 2 ? rx : rz; for (let i = f * 4; i < f * 4 + 4; i++) uv.setXY(i, uv.getX(i) * ru, uv.getY(i) * ry); }
  const m = new THREE.Mesh(geo, [wall, wall, top, top, wall, wall]); m.position.set(x, h / 2, z); ext.add(m);
  if (o.pitched) { const r = new THREE.Mesh(new THREE.ConeGeometry(.7071, 1, 4), M(o.roofColor || 0x8a6e5a)); r.rotation.y = Math.PI / 4; r.scale.set(w * 1.04, 3.2, d * 1.04); r.position.set(x, h + 1.6, z); ext.add(r); }
  addSolid(extC, x, z, w, d); placed.push({ x, z, hw: w / 2, hd: d / 2 });
  return m;
}
function addOak(x, z, s = 1) {
  const g = new THREE.Group(); g.add(at(cyl(.5 * s, .8 * s, 4.5 * s, 7, 0x6b4a2a), 0, 2.25 * s, 0));
  const c1 = ball(3.4 * s, 0x2f7d3a, 8, 6); c1.position.y = 6.4 * s; c1.scale.y = .8; g.add(c1);
  const c2 = ball(2.5 * s, 0x3b8f45, 8, 6); c2.position.set(1.8 * s, 5.4 * s, 1 * s); g.add(c2);
  for (let i = 0; i < 6; i++) { const a = i * 1.05, m = box(.18, 2.2 * s, .18, 0xaebd96); m.position.set(Math.cos(a) * 2.6 * s, 4.3 * s, Math.sin(a) * 2.6 * s); g.add(m); }
  g.position.set(x, 0, z); ext.add(g); extC.circles.push({ x, z, r: .9 * s });
}
const PALM_SPOTS = [];
function addPalm(x, z) { PALM_SPOTS.push({ x, z }); extC.circles.push({ x, z, r: .6 }); }
// Fallback palm: the original code-built tree, only used if the Blender GLB cannot load.
function buildCodePalms() {
  const g = new THREE.Group();
  PALM_SPOTS.forEach(({ x, z }) => {
    const p = new THREE.Group(), t = cyl(.3, .5, 9, 6, 0x8a6a45); t.position.y = 4.5; t.rotation.z = .08; p.add(t);
    for (let i = 0; i < 7; i++) { const f = new THREE.Mesh(new THREE.ConeGeometry(.55, 5, 4), M(0x2c9a4b)); const a = i / 7 * TAU;
      f.position.set(Math.cos(a) * 1.6 + .4, 9.2, Math.sin(a) * 1.6); f.rotation.z = Math.cos(a) * 1.25; f.rotation.x = -Math.sin(a) * 1.25; p.add(f); }
    p.position.set(x, 0, z); g.add(p);
  });
  markShadows(g);
  mergeStatic(g, new Set(), 120);
  ext.add(g); palmSource = 'code';
}
// Hero palm from Blender: one loaded model cloned to every palm spot, re-materialed to the game's shared
// Lambert palette and merged by material/cell so the whole grove costs only a handful of draw calls.
function buildGltfPalms(gltf) {
  const root = gltf && gltf.scene;
  if (!root) return false;
  const trunkM = M(0x8a6a45), frondM = M(0x2c9a4b);
  let meshes = 0;
  root.traverse(o => {
    if (!o.isMesh) return; meshes++;
    const n = ((o.material && o.material.name) || '').toLowerCase();
    o.material = n.indexOf('trunk') >= 0 ? trunkM : frondM;
    o.castShadow = true; o.receiveShadow = true;
  });
  if (!meshes) return false;
  const g = new THREE.Group();
  PALM_SPOTS.forEach(({ x, z }, i) => {
    const c = root.clone(true), s = 0.92 + ((i * 37) % 17) / 100;
    c.position.set(x, 0, z); c.rotation.y = (i * 2.399) % TAU; c.scale.setScalar(s);
    g.add(c);
  });
  mergeStatic(g, new Set(), 120);
  ext.add(g); palmSource = 'gltf';
  return true;
}
let palmsReady = false, palmSource = 'none';
function loadPalmAsset() {
  if (palmsReady) return;
  const fallback = () => { if (palmsReady) return; palmsReady = true; if (PALM_SPOTS.length) buildCodePalms(); };
  if (!PALM_SPOTS.length) { palmsReady = true; return; }
  if (typeof THREE.GLTFLoader !== 'function') { fallback(); return; }
  try {
    new THREE.GLTFLoader().load('assets/palm.glb', gltf => {
      if (palmsReady) return;
      palmsReady = true;
      try { if (!buildGltfPalms(gltf)) buildCodePalms(); } catch (e) { buildCodePalms(); }
    }, undefined, fallback);
  } catch (e) { fallback(); }
}
function labelPlane(text, w, h, bg, fg, sub) {
  const tex = textTex(512, Math.round(512 * h / w), (x, W, H) => {
    x.fillStyle = bg; x.fillRect(0, 0, W, H); x.strokeStyle = fg; x.lineWidth = 8; x.strokeRect(6, 6, W - 12, H - 12);
    x.fillStyle = fg; x.textAlign = 'center'; x.textBaseline = 'middle';
    x.font = '900 ' + (sub ? H * .5 : H * .62) + 'px Arial Black, Arial'; x.fillText(text, W / 2, sub ? H * .4 : H / 2);
    if (sub) { x.font = '800 ' + H * .2 + 'px Arial'; x.fillText(sub, W / 2, H * .8); }
  });
  return new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: tex }));
}


/* ----- night lights: lit windows, street lamps and neon signs, all driven by one 0..1 glow value ----- */
const NIGHT = { glow: -1, neon: [], halo: [],
  head: new THREE.MeshBasicMaterial({ color: lin(0x9a9890) }),
  pool: new THREE.MeshBasicMaterial({ map: null, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, color: lin(0xffc77a) }) };
const haloTex = textTex(128, 128, (x, w, h) => { const g = x.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2); g.addColorStop(0, 'rgba(255,255,255,.95)'); g.addColorStop(.35, 'rgba(255,255,255,.35)'); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.fillRect(0, 0, w, h); });
NIGHT.pool.map = haloTex;
function addLamp(x, z, ang) {   // ang: direction the arm reaches toward the road
  const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = ang;
  g.add(at(cyl(.16, .22, 7, 6, 0x2b2d36), 0, 3.5, 0)); g.add(at(box(.18, .18, 2.6, 0x2b2d36), 0, 6.9, 1.2));
  g.add(at(box(.7, .28, 1.1, NIGHT.head), 0, 6.75, 2.4));
  const pool = new THREE.Mesh(new THREE.PlaneGeometry(11, 11), NIGHT.pool); pool.rotation.x = -Math.PI / 2; pool.position.set(0, .17, 3.4); g.add(pool);
  ext.add(g); extC.circles.push({ x, z, r: .4 });
}
function neonSign(text, sub, col, w, h) {   // dark panel with tube lettering; unlit grey by day, bright plus a halo at night
  const tex = textTex(512, Math.round(512 * h / w), (x, W, H) => {
    x.fillStyle = '#0d0614'; x.fillRect(0, 0, W, H); x.textAlign = 'center'; x.textBaseline = 'middle';
    x.shadowColor = col; x.shadowBlur = 18; x.strokeStyle = col; x.lineWidth = 6; x.strokeRect(10, 10, W - 20, H - 20);
    x.font = 'italic 900 ' + (sub ? H * .46 : H * .6) + 'px Arial Black, Arial'; x.fillStyle = '#fff'; x.fillText(text, W / 2, sub ? H * .42 : H / 2);
    x.fillStyle = col; x.globalAlpha = .9; x.fillText(text, W / 2, sub ? H * .42 : H / 2); x.globalAlpha = 1;
    if (sub) { x.font = '800 ' + H * .17 + 'px Arial'; x.fillStyle = col; x.fillText(sub, W / 2, H * .8); }
  });
  const mat = new THREE.MeshBasicMaterial({ map: tex, color: lin(0x6c6c6c) }), m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
  const hm = new THREE.MeshBasicMaterial({ map: haloTex, color: lin(col), transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending });
  const halo = new THREE.Mesh(new THREE.PlaneGeometry(w * 1.9, h * 2.4), hm); halo.position.z = .05; m.add(halo);
  NIGHT.neon.push(mat); NIGHT.halo.push(hm); return m;
}
// 7:30 AM still has the lamps on (fading by about 7:50); dusk brings everything back for date night
const nightGlow = gm => Math.max(clamp((gm - 1025) / 45, 0, 1), clamp((478 - gm) / 26, 0, 1) * .8);
const _wc = new THREE.Color(0xffc068).convertSRGBToLinear();
function updateNight(gm) {
  const k = Math.round(Math.max(nightGlow(gm), WX.rain * .6) * 50) / 50; if (k === NIGHT.glow) return; NIGHT.glow = k;
  for (const key in facadeMats) facadeMats[key].emissive.copy(_wc).multiplyScalar(k * .9);
  NIGHT.head.color.setHex(0x9a9890).convertSRGBToLinear().lerp(_ca.setHex(0xfff1c4).convertSRGBToLinear(), k);
  NIGHT.pool.opacity = k * .55; NIGHT.pool.visible = k > .02;
  const neonDay = lin(0x6c6c6c).r;
  NIGHT.neon.forEach(m => m.color.setScalar(lerp(neonDay, 1, k))); NIGHT.halo.forEach(m => { m.opacity = k * .5; m.visible = k > .02; });
  updateRoadSurface();
}

/* ---- terrain hills (Cascades Park) ---- */
const HILLS = [{ x: 262, z: -64, r: 20, h: 3.2 }, { x: 385, z: -70, r: 30, h: 6 }, { x: 268, z: -205, r: 30, h: 6.5 }, { x: 410, z: -230, r: 22, h: 4 }];
function terrainH(x, z) {
  let h = 0; for (const k of HILLS) { const d = Math.hypot(x - k.x, z - k.z); if (d < k.r) h = Math.max(h, k.h * Math.sqrt(1 - (d / k.r) ** 2)); } return h;
}

function buildExterior() {
  /* ground: subtle procedural grass mottling so the big lawns are not flat colour */
  const aniso = Math.min(4, renderer.capabilities.getMaxAnisotropy());
  // Tiling normal/roughness maps baked from periodic procedural height fields (tools/make_pbr_maps.py -> assets/).
  // Each material gets its own texture wrapper so repeat can match its surface size while sharing the PNG image.
  const PBR_PENDING = [];
  function commitPBR() {   // only attach maps once both PNGs have decoded, so an unfinished file:// load never renders black roughness
    for (let i = PBR_PENDING.length - 1; i >= 0; i--) {
      const p = PBR_PENDING[i];
      if (p.nm.image && p.rm.image) { p.mat.normalMap = p.nm; p.mat.roughnessMap = p.rm; p.mat.needsUpdate = true; PBR_PENDING.splice(i, 1); }
    }
  }
  const tileLoader = file => {
    const pending = [];
    new THREE.TextureLoader().load('assets/' + file, tex => {
      tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.anisotropy = aniso;
      for (const c of pending) { c.image = tex.image; c.needsUpdate = true; }
      pending.length = 0; commitPBR();
    });
    return (rx, ry) => {
      const t = new THREE.Texture(); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = aniso; t.repeat.set(rx, ry);
      pending.push(t); return t;
    };
  };
  const asphaltN = tileLoader('asphalt_normal.png'), asphaltR = tileLoader('asphalt_rough.png');
  const concreteN = tileLoader('concrete_normal.png'), concreteR = tileLoader('concrete_rough.png');
  const concreteMat = hex => {
    const nm = concreteN(24, 1), rm = concreteR(24, 1);
    const mat = new THREE.MeshStandardMaterial({ color: lin(hex), roughness: .92, metalness: 0, envMapIntensity: .25, normalScale: new THREE.Vector2(.45, .45) });
    PBR_PENDING.push({ mat, nm, rm }); commitPBR(); return mat;
  };
  const grassBase = (() => {
    const c = document.createElement('canvas'); c.width = c.height = 256; const x = c.getContext('2d'), rng = mkRng(0x5eed);
    x.fillStyle = '#f4f8f1'; x.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 240; i++) { const r = 3 + rng() * 12, px = rng() * 256, py = rng() * 256, g = x.createRadialGradient(px, py, 0, px, py, r);
      g.addColorStop(0, rng() < .5 ? 'rgba(35,80,35,.12)' : 'rgba(255,255,225,.12)'); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.fillRect(px - r, py - r, r * 2, r * 2); }
    for (let i = 0; i < 1400; i++) { x.fillStyle = rng() < .55 ? 'rgba(30,70,30,.10)' : 'rgba(255,255,220,.10)'; x.fillRect(rng() * 256, rng() * 256, 1 + rng() * 1.5, 1 + rng() * 2.5); }
    const t = new THREE.CanvasTexture(c); t.encoding = THREE.sRGBEncoding; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = aniso; return t;
  })();
  const groundTex = grassBase.clone(); groundTex.repeat.set(90, 90);
  const parkTex = grassBase.clone(); parkTex.repeat.set((PARK.x1 - PARK.x0 + 24) / 22, (PARK.z1 - PARK.z0 + 24) / 22);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(1800, 1800), new THREE.MeshLambertMaterial({ color: lin(0x78c466), map: groundTex })); ground.rotation.x = -Math.PI / 2; ground.position.set(250, 0, -280); ext.add(ground);
  const park = new THREE.Mesh(new THREE.PlaneGeometry(PARK.x1 - PARK.x0 + 24, PARK.z1 - PARK.z0 + 24), new THREE.MeshLambertMaterial({ color: lin(0x66bb55), map: parkTex })); park.rotation.x = -Math.PI / 2; park.position.set((PARK.x0 + PARK.x1) / 2, .03, (PARK.z0 + PARK.z1) / 2); ext.add(park);
  /* roads: textured asphalt (edge lines, double-yellow centre), plain intersection patches, curbs */
  const roadTex = center => {
    const c = document.createElement('canvas'); c.width = 256; c.height = 128; const g = c.getContext('2d');
    g.fillStyle = '#3a3e47'; g.fillRect(0, 0, 256, 128);
    for (let i = 0; i < 900; i++) { const v = 48 + Math.floor(Math.random() * 30); g.fillStyle = 'rgb(' + v + ',' + (v + 2) + ',' + (v + 8) + ')'; g.fillRect(Math.random() * 256, Math.random() * 128, 1 + Math.random() * 2, 1 + Math.random() * 2); }
    g.fillStyle = 'rgba(20,22,28,.22)'; g.fillRect(0, 34, 256, 14); g.fillRect(0, 80, 256, 14);          // tyre wear
    g.fillStyle = '#f1f1ec'; g.fillRect(0, 7, 256, 4); g.fillRect(0, 117, 256, 4);                           // edge lines
    if (center) { g.fillStyle = '#f2c200'; g.fillRect(0, 59, 256, 3); g.fillRect(0, 66, 256, 3); }          // double yellow
    else { g.fillStyle = '#e8e8e2'; for (let x = 0; x < 256; x += 64) g.fillRect(x, 62, 36, 3); }
    const t = new THREE.CanvasTexture(c); t.encoding = THREE.sRGBEncoding; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = aniso; return t;
  };
  const flat = (geo, tex, x, y, z, ry) => {
    const fw = (geo.parameters && geo.parameters.width) || 16, fh = (geo.parameters && geo.parameters.height) || 16;
    const nx = Math.max(1, fw / 7), ny = Math.max(1, fh / 7), nm = asphaltN(nx, ny), rm = asphaltR(nx, ny);
    const mat = new THREE.MeshStandardMaterial({ map: tex, normalScale: new THREE.Vector2(.5, .5), roughness: .95, metalness: 0, envMapIntensity: .2 });
    PBR_PENDING.push({ mat, nm, rm }); commitPBR();
    ROADMATS.push(mat); const m = new THREE.Mesh(geo, mat); m.rotation.order = 'YXZ'; m.rotation.x = -Math.PI / 2; m.rotation.y = ry || 0; m.position.set(x, y, z); ext.add(m); return m;
  };
  const plainTex = roadTex(false); plainTex.repeat.set(1, 1);
  const curbMat = concreteMat(0xb9b6ae), walkMat = concreteMat(0xcdb89c);
  ROADS.forEach(r => {
    let ax = r.a[0], az = r.a[1], bx = r.b[0], bz = r.b[1]; const aisle = r.w <= 12;
    if (aisle) { const l0 = Math.hypot(bx - ax, bz - az); bx = ax + (bx - ax) / l0 * (l0 - 8); bz = az + (bz - az) / l0 * (l0 - 8); }   // stop at the road edge
    const dx = bx - ax, dz = bz - az, len = Math.hypot(dx, dz), ang = -Math.atan2(dz, dx);
    const tex = roadTex(!aisle); tex.repeat.set(len / 32, 1);
    flat(new THREE.PlaneGeometry(len, r.w), tex, (ax + bx) / 2, .1, (az + bz) / 2, ang);
    if (aisle) return;
    // curbs / sidewalks either side, trimmed where other roads cross
    const ux = dx / len, uz = dz / len, nx = -uz, nz = ux, trimA = r.a === ROUTE[0] || (r.a[0] === -60) ? 0 : 10.4, trimB = r.b[0] === 190 ? 0 : 10.4;
    [1, -1].forEach(side => {
      if (r.b[0] === 190 && side === 1) return;                   // college ave north side has its own sidewalk
      let spans = [[trimA, len - trimB]];
      if (r.a[0] === -60 && side === 1) spans = [[trimA, 62], [78, len - trimB]];   // gap for the Southwood lot aisle
      spans.forEach(([t0, t1]) => { const l = t1 - t0; if (l < 2) return; const off = r.w / 2 + 1.3, tm = (t0 + t1) / 2;
        const m = box(l, .22, 2.6, curbMat); m.position.set(ax + ux * tm + nx * off * side, .11, az + uz * tm + nz * off * side); m.rotation.y = ang; ext.add(m); });
    });
  });
  [[200, 0], [200, -280], [440, -280], [440, -560]].forEach(([x, z]) => flat(new THREE.PlaneGeometry(16, 16), plainTex, x, .105, z, 0));
  /* southwood lot */
  const lot = box(LOT.x1 - LOT.x0, .1, LOT.z1 - LOT.z0, 0x555a64); lot.position.set((LOT.x0 + LOT.x1) / 2, .07, (LOT.z0 + LOT.z1) / 2); ext.add(lot);
  for (let x = LOT.x0 + 6; x < LOT.x1; x += 8) { const l = box(.3, .02, 7, 0xeeeeee); l.position.set(x, .14, 34); ext.add(l); }
  /* sidewalk strip & brick crosswalks downtown */
  const sw = box(260, .16, 4, walkMat); sw.position.set(320, .08, -570.5); ext.add(sw);
  [[440, -420, true], [330, -560, false]].forEach(([x, z, vert]) => {
    for (let i = -3; i <= 3; i++) { const s = vert ? box(16, .03, .8, 0xa4553a) : box(.8, .03, 16, 0xa4553a); s.position.set(vert ? x : x + i * 1.6, .14, vert ? z + i * 1.6 : z); ext.add(s); }
  });

  /* ---------- ZONE 1: Southwood ---------- */
  const pastel = [0xf7c6d0, 0xc6e4f7, 0xfbe3a8, 0xc9f0cf, 0xe2d0f5, 0xffd8b5];
  for (let x = -54; x <= 120; x += 26) addBuilding(x, 64, 21, 16, 9, pastel[Math.abs(x / 26 | 0) % 6], { pitched: true, kind: 'plain' });
  for (let x = -54; x <= 170; x += 28) addBuilding(x, -32, 22, 15, 9, pastel[(Math.abs(x / 28 | 0) + 2) % 6], { pitched: true, kind: 'plain' });
  const sign = labelPlane('THE CANOPY OAKS', 12, 5, '#2d5a3d', '#fff2c6', 'AT SOUTHWOOD'); sign.position.set(-30, 5, 8); ext.add(sign);
  ext.add(at(box(.5, 5, .5, 0x6b4a2a), -35, 2.5, 8)); ext.add(at(box(.5, 5, .5, 0x6b4a2a), -25, 2.5, 8));
  [[-60, 190, -15], [-20, 100, 44]].forEach(([a, b, z]) => {
    const rail = box(b - a, .3, .3, 0xffffff); rail.position.set((a + b) / 2, 1.4, z); ext.add(rail);
    for (let x = a; x <= b; x += 3) ext.add(at(box(.35, 2, .2, 0xffffff), x, 1, z));
    addSolid(extC, (a + b) / 2, z, b - a, .5);
  });

  /* ---------- ZONE 2: Cascades Park & corridor ---------- */
  HILLS.forEach(k => { const m = new THREE.Mesh(new THREE.SphereGeometry(k.r, 18, 8, 0, TAU, 0, Math.PI / 2), M(0x58aa4a)); m.scale.y = k.h / k.r; m.position.set(k.x, 0, k.z); ext.add(m); });
  const shell = new THREE.Mesh(new THREE.CylinderGeometry(15, 15, 13, 20, 1, true, 0, Math.PI), new THREE.MeshLambertMaterial({ color: lin(0xe6e8ee), side: THREE.DoubleSide }));
  shell.position.set(400, 6.5, -120); shell.rotation.y = Math.PI / 2 + .3; ext.add(shell);
  ext.add(at(box(30, .8, 16, 0x8b8f99), 400, .4, -122)); addSolid(extC, 400, -128, 30, 8);
  const pond = new THREE.Mesh(new THREE.CircleGeometry(14, 20), M(0x4aa3df, { specular: 0xbfe8ff, shininess: 90 })); pond.rotation.x = -Math.PI / 2; pond.position.set(330, .06, -250); ext.add(pond);
  // office blocks beside the corridor
  for (let i = 0; i < 6; i++) { const x = 120 + (i % 2) * 40, z = -60 - i * 45; if (roadClear(x, z) > 30) addBuilding(x, z, 30, 30, srr(12, 22), [0xd7c9b8, 0xc8cfd8][i % 2], { kind: 'brick' }); }

  /* ---------- ZONE 3: Downtown / Capitol ---------- */
  for (let cx = 222; cx <= 420; cx += 46) for (let cz = -330; cz <= -520; cz -= 46) {
    if (roadClear(cx, cz) < 22 || overlapsPlaced(cx, cz, 15, 15, 2)) continue;
    addBuilding(cx, cz, srr(26, 32), srr(26, 32), srr(12, 36), [0xb4623f, 0xc9a07c, 0xa4553a, 0xd8cbbd][Math.floor(sr() * 4)], { kind: 'brick', roofColor: 0x555560 });
  }
  for (let cx = 100; cx <= 170; cx += 46) for (let cz = -330; cz >= -560; cz -= 46) if (roadClear(cx, cz) > 20) addBuilding(cx, cz, 30, 30, srr(10, 28), [0xb4623f, 0xc9a07c][Math.floor(sr() * 2)], { kind: 'brick' });
  // Capitol tower (22 stories) + historic Capitol dome
  const tow = new THREE.Mesh(new THREE.BoxGeometry(24, 88, 24), [facadeMat('glass', 0xf0efe8, 4, 18), facadeMat('glass', 0xf0efe8, 4, 18), M(0xdddddd), M(0xdddddd), facadeMat('glass', 0xf0efe8, 4, 18), facadeMat('glass', 0xf0efe8, 4, 18)]);
  tow.position.set(520, 44, -470); ext.add(tow); addSolid(extC, 520, -470, 24, 24); placed.push({ x: 520, z: -470, hw: 12, hd: 12 });
  ext.add(at(box(14, 8, 14, 0xe8e6de), 520, 92, -470));
  const dome = new THREE.Group(); dome.position.set(500, 0, -370);
  dome.add(at(box(44, 20, 28, 0xf2eee3), 0, 10, 0));
  for (let i = -5; i <= 5; i++) dome.add(at(box(1.6, 3.2, 1.2, i % 2 ? 0xd33a3a : 0xffffff), i * 3.8, 12.6, 14.3));
  dome.add(at(cyl(7, 8, 6, 14, 0xf6f4ec), 0, 23, 0));
  const dm = new THREE.Mesh(new THREE.SphereGeometry(7, 14, 8, 0, TAU, 0, Math.PI / 2), M(0xd9dde4)); dm.position.y = 26; dome.add(dm);
  dome.add(at(cyl(.2, .2, 4, 6, 0xffd23a), 0, 35, 0)); ext.add(dome); addSolid(extC, 500, -370, 44, 28); placed.push({ x: 500, z: -370, hw: 22, hd: 14 });
  for (let z = -300; z >= -540; z -= 40) { const x = 475; if (!overlapsPlaced(x, z, 12, 12, 0)) addBuilding(x + 10, z, 28, 28, srr(10, 24), 0xb4623f, { kind: 'brick' }); }
  // palms
  for (let x = 300; x <= 430; x += 14) if (Math.abs(x - 330) > 6) addPalm(x, -574);
  for (let z = -300; z >= -540; z -= 18) addPalm(453.5, z);
  // double-parked delivery vans on Monroe St
  [-330, -405, -490].forEach(z => { const v = buildVan(); v.position.set(446, 0, z); ext.add(v); addSolid(extC, 446, z, 3.6, 7.2); });
  // angled street parking along E College Ave
  const pcol = [0xd33, 0x3a6ee0, 0xdddddd, 0x3aa655, 0xe8b923, 0x888888];
  for (let x = 216; x <= 410; x += 10.5) { if (Math.abs(x - 330) < 12) continue; const c = buildSedan(pcol[Math.floor(x) % 6]); c.position.set(x, 0, -547.5); c.rotation.y = .55; ext.add(c); addSolid(extC, x, -547.5, 3.6, 5.4); }
  for (let x = 296; x <= 420; x += 10.5) { const c = buildSedan(pcol[Math.floor(x + 2) % 6]); c.position.set(x, 0, -571); c.rotation.y = Math.PI - .55; ext.add(c); addSolid(extC, x, -571, 3.6, 5.4); }

  /* ---------- RailHouse Tavern (evening date) ---------- */
  addBuilding(TAV.x, TAV.z, TAV.w, TAV.d, 9, 0x6e3a26, { kind: 'brick', roofColor: 0x3a2a22 });
  const tf = TAV.z + TAV.d / 2;   // front wall
  const tsg = labelPlane('RAILHOUSE', 16, 4.2, '#1d120c', '#ffcf6b', 'TAVERN  -  EST. TALLAHASSEE'); tsg.position.set(TAV.x, 6.6, tf + .12); ext.add(tsg);
  [-8, 8].forEach(dx => ext.add(at(box(5, 2.6, .2, BM(0xffc561)), TAV.x + dx, 2.6, tf + .1)));   // warm windows
  ext.add(at(box(3, 3.8, .2, BM(0x3a2418)), TAV.x, 1.9, tf + .1));
  const awn = box(TAV.w + .6, .3, 2.6, 0x1f5c3a); awn.position.set(TAV.x, 4.4, tf + 1.2); awn.rotation.x = .25; ext.add(awn);
  [-10.5, 10.5].forEach(dx => { ext.add(at(cyl(.12, .12, 3.4, 6, 0x222222), TAV.x + dx, 1.7, tf + 2.2)); ext.add(at(ball(.45, BM(0xffe2a0), 8, 6), TAV.x + dx, 3.6, tf + 2.2)); });

  /* ---------- ZONE 4: EY office (210 E College Ave) ---------- */
  const eyw = EY.x1 - EY.x0, eyd = EY.z1 - EY.z0;
  const eyb = new THREE.Mesh(new THREE.BoxGeometry(eyw, 15, Math.abs(eyd)), [facadeMat('brick', 0xc9714f, 7, 3), facadeMat('brick', 0xc9714f, 7, 3), M(0x555560), M(0x555560), facadeMat('brick', 0xc9714f, 7, 3), facadeMat('brick', 0xc9714f, 7, 3)]);
  eyb.position.set((EY.x0 + EY.x1) / 2, 7.5, (EY.z0 + EY.z1) / 2); ext.add(eyb);
  ext.add(at(box(eyw + .4, 5.4, .4, 0xe9dfc9), 255, 2.7, EY.z1 + .2));
  const glassM = new THREE.MeshPhongMaterial({ color: lin(0x6db3e8), transparent: true, opacity: .7, specular: lin(0xffffff), shininess: 90 });
  [238, 246, 264, 272].forEach(x => { ext.add(at(box(6.4, 4, .3, glassM), x, 2.8, EY.z1 + .45)); const aw = box(7.4, .3, 3.2, 0xffd900); aw.position.set(x, 5.9, EY.z1 + 1.6); aw.rotation.x = .3; ext.add(aw); });
  ext.add(at(box(4.4, 4.6, .3, M(0x9fd6ff, { transparent: true, opacity: .75 })), 255, 2.5, EY.z1 + .5));
  ext.add(at(box(4.8, .5, .5, 0x222222), 255, 5.0, EY.z1 + .6));
  for (let i = 0; i < 6; i++) ext.add(at(box(2.4, 2.6, .25, glassM), 236 + i * 8, 11.2, EY.z1 + .1));
  const eys = labelPlane('EY', 15, 5.2, '#1a1a24', '#ffe600', '210 E COLLEGE AVE'); eys.position.set(255, 8.6, EY.z1 + .55); ext.add(eys);
  addSolid(extC, 255, -587, eyw, 26);
  addBuilding(205, -585, 34, 24, 13, 0xb4623f, { kind: 'brick' }); addBuilding(310, -585, 40, 24, 16, 0xc9a07c, { kind: 'brick' });
  // parking zone
  const zt = textTex(256, 128, (x, W, H) => { x.fillStyle = '#ffe600'; x.fillRect(0, 0, W, H); x.strokeStyle = '#111'; x.lineWidth = 8; x.strokeRect(4, 4, W - 8, H - 8);
    x.fillStyle = '#111'; x.font = '900 46px Arial Black,Arial'; x.textAlign = 'center'; x.fillText('EY PARKING', W / 2, 62); x.font = '800 20px Arial'; x.fillText('PARK HERE', W / 2, 98); });
  zoneMesh = new THREE.Mesh(new THREE.PlaneGeometry(ZONE.w, ZONE.d), new THREE.MeshBasicMaterial({ map: zt, transparent: true, opacity: .6 }));
  zoneMesh.rotation.x = -Math.PI / 2; zoneMesh.position.set(ZONE.x, .2, ZONE.z); ext.add(zoneMesh);
  doorRing = new THREE.Mesh(new THREE.RingGeometry(3.2, 4.2, 28), new THREE.MeshBasicMaterial({ color: lin(0xffe600), transparent: true, opacity: .8, side: THREE.DoubleSide }));
  doorRing.rotation.x = -Math.PI / 2; doorRing.position.set(DOOR_RING.x, .25, DOOR_RING.z); ext.add(doorRing);
  const tzt = textTex(256, 128, (x, W, H) => { x.fillStyle = '#ff7ac8'; x.fillRect(0, 0, W, H); x.strokeStyle = '#111'; x.lineWidth = 8; x.strokeRect(4, 4, W - 8, H - 8);
    x.fillStyle = '#111'; x.font = '900 40px Arial Black,Arial'; x.textAlign = 'center'; x.fillText('RAILHOUSE', W / 2, 60); x.font = '800 20px Arial'; x.fillText('DATE NIGHT PARKING', W / 2, 98); });
  tavZone = new THREE.Mesh(new THREE.PlaneGeometry(TAV.zw, TAV.zd), new THREE.MeshBasicMaterial({ map: tzt, transparent: true, opacity: .7 }));
  tavZone.rotation.x = -Math.PI / 2; tavZone.position.set(TAV.zx, .2, TAV.zz); tavZone.visible = false; ext.add(tavZone);
  tavRing = new THREE.Mesh(new THREE.RingGeometry(3, 3.9, 28), new THREE.MeshBasicMaterial({ color: lin(0xff7ac8), transparent: true, opacity: .8, side: THREE.DoubleSide }));
  tavRing.rotation.x = -Math.PI / 2; tavRing.position.set(TAV.door.x, .3, TAV.door.z); tavRing.visible = false; ext.add(tavRing);


  /* ---------- street lamps along the commute, neon on the nightlife blocks ---------- */
  ROUTE_SEG.forEach((g, gi) => {
    const len = g.l, ux = g.dx, uz = g.dz, nx = -uz, nz = ux;
    for (let t = 18; t < len - 14; t += 34) {
      const side = (Math.round(t / 34) + gi) % 2 ? 1 : -1, off = 11.2, x = g.a[0] + ux * t + nx * off * side, z = g.a[1] + uz * t + nz * off * side;
      if (roadClear(x, z) < 1.5 || overlapsPlaced(x, z, .5, .5, 1) || inRect(x, z, LOT, 4) || inRect(x, z, PARK, -2)) continue;
      addLamp(x, z, Math.atan2(-nx * side, -nz * side));
    }
  });
  const sgn = (m, x, y, z, ry) => { m.position.set(x, y, z); m.rotation.y = ry || 0; ext.add(m); return m; };
  sgn(neonSign('OPEN', '', '#ff4fa3', 3.6, 1.6), TAV.x - 8, 4.4, tf + .16);
  sgn(neonSign('COLD BEER', 'LIVE TRIVIA TUESDAY', '#7be8ff', 4.6, 2), TAV.x + 8, 4.6, tf + .16);
  sgn(neonSign('MAGNOLIA DINER', 'OPEN LATE', '#ff4fa3', 14, 3.4), 205, 9.6, -572.8);
  sgn(neonSign('LIVE MUSIC', 'TONIGHT', '#ffcf4a', 11, 3.2), 322, 12.8, -572.8);
  sgn(neonSign('HOTEL', 'VACANCY', '#ff8a4c', 3, 7), 471.2, 9, -425, -Math.PI / 2);
  // a freestanding pole sign at the Southwood exit
  ext.add(at(box(.35, 7, .35, 0x2b2d36), -46, 3.5, -12.5)); sgn(neonSign('24 HR GAS', 'COLD DRINKS', '#6cf08e', 6, 2.6), -46, 8.2, -12.3);

  /* ---------- side-job props: a drive-up coffee kiosk on the corridor, a bus stop on the cross street ---------- */
  { const kx = 185.5, kz = -120;
    addBuilding(kx, kz, 6, 7, 4.2, 0xf4efe6, { kind: 'plain', roofColor: 0x2a9d8f });
    const aw = box(1.8, .25, 7.4, 0x2a9d8f); aw.position.set(kx + 3.6, 3.6, kz); aw.rotation.z = -.3; ext.add(aw);
    sgn(neonSign('CAPITAL BREW', 'DRIVE-THRU', '#7be8ff', 6, 1.9), kx + 3.05, 5.6, kz, Math.PI / 2);
    ext.add(at(box(.2, 1.4, 2.2, BM(0xffe2a0)), kx + 3.02, 2.2, kz)); }
  { const bx = SIDE.carpool.x, bz = -291.5;
    [-2.2, 2.2].forEach(dx => ext.add(at(box(.18, 3, .18, 0x2b2d36), bx + dx, 1.5, bz - .9)));
    ext.add(at(box(5.2, .2, 2.4, 0x2a9d8f), bx, 3.05, bz)); ext.add(at(box(4.6, 2.4, .1, M(0x9fd6ff, { transparent: true, opacity: .45 })), bx, 1.6, bz - 1.05));
    ext.add(at(box(3.4, .2, .8, 0x6b4a2a), bx, .75, bz - .5)); sgn(labelPlane('BUS', 1.6, 1, '#2a9d8f', '#ffffff'), bx + 2.6, 3.6, bz + .1);
    addSolid(extC, bx, bz - .6, 5.2, 1.2); placed.push({ x: bx, z: bz, hw: 3, hd: 1.5 }); }

  /* ---------- trees ---------- */
  const trySpot = (x, z, s) => { if (roadClear(x, z) < 6 || inRect(x, z, LOT, 14) || overlapsPlaced(x, z, 2, 2, 2)) return; if (Math.hypot(x - 255, z + 580) < 30) return; addOak(x, z, s); };
  for (let x = -50; x < 190; x += 15) { trySpot(x + srr(-3, 3), -14 + srr(-1, 1), srr(.9, 1.3)); trySpot(x + srr(-3, 3), 18 + srr(0, 20), srr(.9, 1.3)); }
  for (let z = -20; z > -280; z -= 17) { trySpot(184 + srr(-3, 1), z, srr(.9, 1.3)); trySpot(216 + srr(-1, 3), z, srr(.9, 1.3)); }
  for (let i = 0; i < 40; i++) { const x = srr(PARK.x0 + 8, PARK.x1 - 8), z = srr(PARK.z0 + 8, PARK.z1 - 8);
    const t = (x - 200) / 240, lz = -280 * t; if (Math.abs(z - lz) < 22) continue;   // keep the shortcut corridor clear
    if (HILLS.some(k => Math.hypot(x - k.x, z - k.z) < k.r + 3)) continue; if (Math.hypot(x - 400, z + 125) < 24) continue;
    trySpot(x, z, srr(.9, 1.4)); }
  for (let x = 210; x < 440; x += 22) trySpot(x, -296 + srr(-2, 2), srr(.9, 1.2));
}
let zoneMesh, doorRing, tavZone, tavRing;

/* ---- cones (launchable) ---- */
const cones = [];
const coneGeo = new THREE.CylinderGeometry(.12, .62, 1.5, 8), stripeGeo = new THREE.CylinderGeometry(.34, .42, .28, 8);
const coneMat = M(0xff6a1a), stripeMat = M(0xffffff);
let coneInst = null;
function coneMatrix(i, k) {
  if (k.state === 2) k.g.scale.setScalar(0);
  k.g.updateMatrix(); coneInst[0].setMatrixAt(i, k.g.matrix); coneInst[1].setMatrixAt(i, k.g.matrix);
}
function buildCones() {
  [.1, .165, .24, .3, .38, .45, .55, .62, .7, .78, .85, .92].forEach(f => {
    const base = ROUTE_LEN * f, side = Math.floor(sr() * 2) ? 1 : -1;
    for (let i = 0; i < 5; i++) {
      const p = posAtS(base + i * 2.8), off = clamp(side * (6 - i * 2.2) + srr(-.6, .6), -6.5, 6.5), rx = -p.dz, rz = p.dx;
      const g = new THREE.Object3D();                          // transform holder only; drawn through the instanced meshes
      g.position.set(p.x + rx * off, 0, p.z + rz * off);
      cones.push({ g, x: g.position.x, z: g.position.z, state: 0, vx: 0, vy: 0, vz: 0, t: 0, spin: 0 });
    }
  });
  coneInst = [new THREE.InstancedMesh(coneGeo.clone().translate(0, .75, 0), coneMat, cones.length), new THREE.InstancedMesh(stripeGeo.clone().translate(0, .85, 0), stripeMat, cones.length)];
  coneInst.forEach(im => { im.frustumCulled = false; im.castShadow = true; im.receiveShadow = true; im.instanceMatrix.setUsage(THREE.DynamicDrawUsage); ext.add(im); });   // instances span the map
  cones.forEach((k, i) => coneMatrix(i, k));
}

/* ---- collectibles ---- */
const COLL = {
  tupper: { color: 0xffc400, pts: 250, label: 'GOLDEN TUPPERWARE +250', mini: '#ffc400' },
  cooler: { color: 0xa24bff, pts: 300, label: 'COPILOT CREDITS +300', mini: '#c07bff' },
  brew: { color: 0xb87333, pts: 150, label: 'COLD BREW +150  TURBO!', mini: '#e0a060' },
  badge: { color: 0xffd23a, pts: 500, label: 'GOLDEN EY BADGE +500', mini: '#fff27a' }
};
const collectibles = [];
function makeCollectible(type, x, z, loc) {
  const g = new THREE.Group(), cfg = COLL[type], em = { emissive: cfg.color, emissiveIntensity: .45 };
  if (type === 'tupper') { g.add(at(box(1.8, 1.1, 1.3, M(cfg.color, em)), 0, 0, 0)); g.add(at(box(1.9, .3, 1.4, M(0xfff3b0, em)), 0, .65, 0)); }
  else if (type === 'cooler') { g.add(cyl(.8, .6, 1.5, 10, M(cfg.color, em))); g.add(at(cyl(.85, .85, .25, 10, M(0xffffff)), 0, .85, 0)); g.add(at(cyl(.08, .08, 1.0, 5, M(0xffffff)), .2, 1.4, 0)); }
  else if (type === 'brew') { g.add(cyl(.8, .6, 1.5, 10, M(0xf2f2f2))); g.add(at(cyl(.82, .62, .8, 10, M(cfg.color, em)), 0, -.3, 0)); g.add(at(cyl(.85, .85, .2, 10, M(0x222222)), 0, .85, 0)); }
  else { const c = cyl(1.0, 1.0, .25, 10, M(cfg.color, em)); c.rotation.x = Math.PI / 2; g.add(c); g.add(at(box(.9, .5, .3, M(0x111111)), 0, 0, .2)); }
  if (type === 'cooler') {      // floating name tag so the pickup is identifiable in the road
    const tag = new THREE.Sprite(new THREE.SpriteMaterial({ map: textTex(256, 64, (c, w, h) => { c.fillStyle = '#4a1d8f'; c.fillRect(0, 0, w, h); c.strokeStyle = '#d9b8ff'; c.lineWidth = 5; c.strokeRect(3, 3, w - 6, h - 6); c.fillStyle = '#fff'; c.font = '900 30px Arial Black, Arial'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('COPILOT CREDITS', w / 2, h / 2 + 2); }), transparent: true, depthWrite: false }));
    tag.scale.set(6, 1.5, 1); tag.position.y = 2.4; g.add(tag);
  }
  const baseY = loc === 'int' ? 2.2 : 2.6; g.position.set(x, baseY, z); (loc === 'int' ? intr : ext).add(g);
  markShadows(g);
  mergeStatic(g, new Set(), 1e6);
  const o = { type, x, z, loc, g, baseY, taken: false }; collectibles.push(o); return o;
}
// Each shift scatters the pickups over a pool of known-good spots (seeded, so a Daily Shift is the same for everyone)
function spotClear(x, z, C, m) {
  if (C.solids.some(s => !s.off && x > s.x0 - m && x < s.x1 + m && z > s.z0 - m && z < s.z1 + m)) return false;
  return !C.circles.some(c => Math.hypot(x - c.x, z - c.z) < c.r + m);
}
function extSpots() {
  const out = [[70, -4], [204, -150], [330, -276], [444, -400], [-20, 6], [150, 4], [200, -60], [440, -330], [300, -558], [120, -3], [284, -70], [440, -480], [360, -284],
    [300, -140], [360, -110], [250, -240], [330, -200], [-40, 50]];
  for (let s = 60, k = 0; s < S_ZONE - 30; s += 42, k++) { const p = posAtS(s), off = [-4, 0, 4][k % 3]; out.push([p.x - p.dz * off, p.z + p.dx * off]); }
  return out.filter(([x, z]) => spotClear(x, z, extC, 2.5) && terrainH(x, z) < .5);
}
function pickSpots(pool, n, rng, taken, gap) {
  const out = [];
  for (const p of shuffled(pool, rng)) { if (out.length >= n) break; if (taken.concat(out).some(q => Math.hypot(p[0] - q[0], p[1] - q[1]) < gap)) continue; out.push(p); }
  return out;
}
function buildRunCollectibles(rng) {
  collectibles.forEach(o => (o.loc === 'int' ? intr : ext).remove(o.g)); collectibles.length = 0;
  const badgeExt = [[98, -22], [395, -165], [250, -120], [160, -300], [-40, 50], [300, -140]].filter(([x, z]) => spotClear(x, z, extC, 2.5));
  const used = pickSpots(badgeExt, 2, rng, [], 60); used.forEach(p => makeCollectible('badge', p[0], p[1], 'ext'));
  const rest = pickSpots(extSpots(), 13, rng, used, 30), types = shuffled(['brew', 'brew', 'brew', 'brew', 'brew', 'tupper', 'tupper', 'tupper', 'tupper', 'cooler', 'cooler', 'cooler', 'cooler'], rng);
  rest.forEach((p, i) => makeCollectible(types[i], p[0], p[1], 'ext'));
  const badgeInt = pickSpots([[27.5, -17], [-22, -17], [28.5, -8]].filter(([x, z]) => spotClear(x, z, intC, 1.8)), 1, rng, [], 0);
  badgeInt.forEach(p => makeCollectible('badge', p[0], p[1], 'int'));
  const intSpots = [[-20, 6], [19, 18], [10, -2], [-26, 12], [-4, 14], [-22, -10], [14, 8], [6, 10], [-6, -4], [-20, 16]].filter(([x, z]) => spotClear(x, z, intC, 1.8));
  pickSpots(intSpots, 3, rng, badgeInt, 8).forEach((p, i) => makeCollectible(['brew', 'tupper', 'cooler'][i], p[0], p[1], 'int'));
}

/* ---- dynamic actors: traffic, golf carts, joggers, lobbyists ---- */
const actors = [];
function addCarActor(mesh, o) {
  mesh.visible = true; ext.add(mesh); markShadows(mesh); mergeStatic(mesh, new Set(), 1e6);
  const a = Object.assign({ kind: 'car', mesh, s: 0, dir: 1, speed: 14, lo: 0, hi: ROUTE_LEN, lane: 3.6, r: 2.3, stun: 0, x: 0, z: 0, h: 0, wob: 0 }, o);
  actors.push(a); return a;
}
function buildTraffic() {
  const cols = [0xd33a3a, 0x3a6ee0, 0xe6e6e6, 0x3aa655, 0xe8b923, 0x8a8f99, 0x7b3fe0];
  for (let i = 0; i < 12; i++) {
    const m = buildSedan(cols[i % cols.length]); addCarActor(m, { s: 230 + (ROUTE_LEN - 260) * (i / 12) + srr(-10, 10), dir: i % 2 ? 1 : -1, speed: srr(14, 24), lo: 215, hi: ROUTE_LEN - 20 });
  }
  for (let i = 0; i < 3; i++) addCarActor(buildCart(), { s: 40 + i * 70, dir: i % 2 ? 1 : -1, speed: 6, lo: 20, hi: 195, lane: 4, r: 1.7, cart: true });
  // morning joggers + jaywalking lobbyists
  [[30, -11, 120, -11], [60, 10, 100, 10], [140, -6, 60, -6]].forEach(([ax, az, bx, bz], i) => addPed(ax, az, bx, bz, [0xe63946, 0x2a9d8f, 0xf4a261][i], 0x222222, 4.5, false));
  [[440 - 8, -420, 440 + 10, -420], [330, -566, 330, -553]].forEach((p, i) => {
    addPed(p[0], p[1], p[2], p[3], 0x3a3f4a, 0x222233, 3, true); addPed(p[2], p[3], p[0], p[1], 0x59606e, 0x1e2233, 3.4, true); });
}
function addPed(ax, az, bx, bz, shirt, pants, speed, brief) {
  const m = buildPerson(shirt, pants, brief); ext.add(m); mergeStatic(m, new Set([m.userData.lL, m.userData.lR]), 1e6);
  actors.push({ kind: 'ped', mesh: m, a: [ax, az], b: [bx, bz], t: Math.random(), dir: 1, speed, r: 1.0, hitT: 0, vy: 0, y: 0, x: ax, z: az, phase: Math.random() * 6 });
}

/* ========================= EY INTERIOR (cutaway) ========================= */
const RINGS = {
  turnstile: { x: -12, z: 5, r: 6.5 }, desk: { x: 0, z: -6.2, r: 4.4 }, scrum: { x: 23, z: -7.6, r: 4.6 },
  fridge: { x: 24.8, z: 17, r: 3.8 }, micro: { x: 25.3, z: 10.2, r: 3.8 }, table: { x: 20, z: 9.6, r: 4.2 }
};
let turnArm, turnSolid, coolantMesh = null;
function buildInterior() {
  const W = (w, h, d, x, y, z, c, solid = true) => { const m = box(w, h, d, c); m.position.set(x, y, z); intr.add(m); if (solid) addSolid(intC, x, z, w, d); return m; };
  const glass = new THREE.MeshPhongMaterial({ color: lin(0x9fd6ff), transparent: true, opacity: .28, specular: lin(0xffffff), shininess: 90 });
  intr.add(at(box(60, .4, 40, 0xaab3c2), 0, -.2, 0));
  intr.add(at(box(18, .06, 40, 0xcfc6b2), -21, .03, 0));
  intr.add(at(box(14, .06, 16, 0x3a4663), 23, .03, -12));
  intr.add(at(box(14, .06, 16, 0xd9cfb4), 23, .03, 12));
  W(60, 12, .6, 0, 6, -20.3, 0x30384a, false);
  const logo = labelPlane('EY', 10, 4, '#1a1a24', '#ffe600'); logo.position.set(-3, 8, -19.95); intr.add(logo);
  // windows onto College Ave: their colour follows the time of day (see updateSky)
  winMat = new THREE.MeshBasicMaterial({ color: lin(SKY) });
  [-24, -16, 7, 13].forEach(x => { intr.add(at(box(5.4, 3.6, .1, 0x1c2230), x, 9.4, -19.98)); const w = new THREE.Mesh(new THREE.PlaneGeometry(4.8, 3), winMat); w.position.set(x, 9.4, -19.9); intr.add(w);
    intr.add(at(box(.18, 3, .12, 0x1c2230), x, 9.4, -19.85)); });
  W(.6, 3, 40, -30.3, 1.5, 0, 0x30384a, false); W(.6, 3, 40, 30.3, 1.5, 0, 0x30384a, false); W(60, 1, .6, 0, .5, 20.3, 0x30384a, false);
  // lobby / security partition with turnstile
  W(.5, 4.5, 22, -12, 2.25, -9, 0x3b4252); W(.5, 4.5, 12, -12, 2.25, 14, 0x3b4252);
  intr.add(at(box(.7, 1.8, .7, 0x888d96), -12, .9, 2.3)); intr.add(at(box(.7, 1.8, .7, 0x888d96), -12, .9, 7.7));
  turnArm = box(.25, .25, 5, M(0xff3b3b, { emissive: 0xff0000, emissiveIntensity: .6 })); turnArm.position.set(-12, 1.5, 5); intr.add(turnArm);
  turnSolid = { x0: -12.6, x1: -11.4, z0: 2, z1: 8, off: false }; intC.solids.push(turnSolid);
  W(5, 1.4, 2, -24, .7, -6, 0x6b4a2a); const rs = labelPlane('WELCOME', 4, 1.2, '#1a1a24', '#ffe600'); rs.position.set(-24, 2.3, -6.9); intr.add(rs);
  W(1, 1, 5, -28.5, .5, 12, 0x546a8a); W(3, 1, 1.4, -26, .5, -14, 0x546a8a, false);
  // matt's desk
  W(9, 1.2, 4, 0, .6, -11, 0x8a5a33);
  [-2.3, 2.3].forEach(x => { const mon = box(3.6, 2.2, .25, 0x0d0d12); mon.position.set(x, 2.6, -11.9); mon.rotation.y = -Math.sign(x) * .18; intr.add(mon);
    const scr = new THREE.Mesh(new THREE.PlaneGeometry(3.3, 1.9), BM(0x3b82f6)); scr.position.set(0, 0, .14); mon.add(scr); });
  intr.add(at(box(3, .15, 1, 0x222227), 0, 1.3, -9.6)); intr.add(at(box(1, .3, .6, 0x222227), 3, 1.35, -10));
  const ch = box(2, 2.2, 2, 0x222a38); ch.position.set(0, 1.2, -7.4); intr.add(ch);
  W(6, 1.2, 3, -8.5, .6, -15.5, 0x7a7d86); W(6, 1.2, 3, 9, .6, -15.5, 0x7a7d86); W(6, 1.2, 3, 8, .6, -3, 0x7a7d86);
  [[-8.5, -16], [9, -16], [8, -3.2]].forEach(([x, z]) => intr.add(at(box(2.6, 1.6, .2, 0x15151a), x, 2.0, z)));
  // plants
  [[-26, -17], [13, 17], [28.5, 1]].forEach(([x, z]) => { intr.add(at(cyl(.8, .6, 1.2, 8, 0x8a5a33), x, .6, z)); intr.add(at(ball(1.3, 0x2f9a4d, 8, 6), x, 2.2, z)); intC.circles.push({ x, z, r: 1 }); });
  // conference room
  W(.25, 5, 16, 16, 2.5, -12, glass); W(5, 5, .25, 18.5, 2.5, -4, glass); W(5, 5, .25, 27.5, 2.5, -4, glass);
  [[16, -20], [16, -4], [30, -4], [21, -4], [25, -4]].forEach(([x, z]) => intr.add(at(box(.35, 5.2, .35, 0x222733), x, 2.6, z)));
  W(10, 1.2, 4, 23, .6, -12, 0x7a4e2b);
  for (let i = -2; i <= 2; i++) { intr.add(at(box(1.4, 1.6, 1.4, 0x222a38), 23 + i * 2, 1, -9.2)); intr.add(at(box(1.4, 1.6, 1.4, 0x222a38), 23 + i * 2, 1, -14.8)); }
  intr.add(at(cyl(.7, .7, .2, 12, M(0x222222, { emissive: 0x2b86ff, emissiveIntensity: .5 })), 23, 1.3, -12));
  const board = textTex(512, 256, (x, w, h) => { x.fillStyle = '#fafafa'; x.fillRect(0, 0, w, h); x.strokeStyle = '#222'; x.lineWidth = 4; x.strokeRect(4, 4, w - 8, h - 8);
    ['TO DO', 'DOING', 'DONE'].forEach((t, i) => { x.fillStyle = '#222'; x.font = '900 28px Arial'; x.textAlign = 'center'; x.fillText(t, 85 + i * 170, 38); x.beginPath(); x.moveTo(170 * (i + 1) + 0, 50); x.lineTo(170 * (i + 1), h - 10); x.stroke();
      for (let k = 0; k < 3 - i * .8; k++) { x.fillStyle = ['#ffe66b', '#ff9aa2', '#9be7a5', '#9bd1ff'][(i + k) % 4]; x.fillRect(20 + i * 170 + k % 2 * 70, 60 + k * 55, 60, 46); } }); });
  const bp = new THREE.Mesh(new THREE.PlaneGeometry(11, 5.5), new THREE.MeshBasicMaterial({ map: board })); bp.position.set(23, 5.8, -19.9); intr.add(bp);
  // breakroom
  W(5, 4, .4, 18.5, 2, 4, 0x4a5368); W(5, 4, .4, 27.5, 2, 4, 0x4a5368); W(.4, 4, 16, 16, 2, 12, 0x4a5368);
  const steel = M(0xc3c9d1);
  W(3, 7, 2.6, 28, 3.5, 17.5, steel); intr.add(at(box(.15, 2.6, .2, 0x555a66), 26.4, 4, 16.2));
  W(2.6, 3, 10, 28.5, 1.5, 10, 0x8a8f99);
  intr.add(at(box(1.8, 1.2, 1.4, 0x25282e), 28.4, 3.6, 10)); intr.add(at(box(.1, .8, 1.0, M(0x27ff7a, { emissive: 0x27ff7a, emissiveIntensity: .6 })), 27.5, 3.6, 10));
  intr.add(at(cyl(3.2, 3.2, 1.2, 14, 0xd7b98a), 20, .6, 13.5)); intC.circles.push({ x: 20, z: 13.5, r: 3.3 });
  [[-4.5, 0], [4.5, 0], [0, -4.5], [0, 4.5]].forEach(([dx, dz]) => intr.add(at(box(1.3, 1.5, 1.3, 0x3a5a8a), 20 + dx, .8, 13.5 + dz)));
  // mission rings
  Object.keys(RINGS).forEach(k => { const R = RINGS[k];
    const m = new THREE.Mesh(new THREE.RingGeometry(R.r - .8, R.r, 36), new THREE.MeshBasicMaterial({ color: lin(0xffe600), transparent: true, opacity: .85, side: THREE.DoubleSide }));
    m.rotation.x = -Math.PI / 2; m.position.set(R.x, .15, R.z); m.visible = false; intr.add(m); R.mesh = m; });
}

/* ---- coworkers, Amy Jones, Ashlyn ---- */
const npcs = [];
function nameTag(text, bg, fg) {
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: textTex(256, 64, (c, w, h) => { c.fillStyle = bg; c.fillRect(0, 0, w, h); c.strokeStyle = fg; c.lineWidth = 5; c.strokeRect(3, 3, w - 6, h - 6); c.fillStyle = fg; c.font = '900 32px Arial Black, Arial'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(text, w / 2, h / 2 + 2); }), transparent: true, depthWrite: false }));
  s.scale.set(5, 1.25, 1); s.position.y = 4.6; return s;
}
function addNpc(parent, o) {
  const m = buildPerson(o.shirt, o.pants || 0x2a2f3a, false); parent.add(m);
  if (o.hair != null) m.children.forEach(c => { if (c.isMesh && c.position.y > 2.85) c.material = M(o.hair); });
  mergeStatic(m, new Set([m.userData.lL, m.userData.lR]), 1e6);
  if (o.seat) { m.userData.lL.rotation.x = m.userData.lR.rotation.x = -1.5; }
  if (o.tag) m.add(o.tag);
  const n = Object.assign({ mesh: m, x: o.x, z: o.z, h: o.h || 0, phase: Math.random() * 6, y0: o.y0 || 0 }, o);
  m.position.set(n.x, n.y0, n.z); m.rotation.y = n.h; npcs.push(n); return n;
}
let amy = null, ashlyn = null;
function buildCoworkers() {
  const chair = (x, z) => intr.add(at(box(1.4, 1.0, 1.4, 0x222a38), x, .5, z));
  // heads-down at their desks (facing the monitors)
  [[-8.5, -12.9, 0x6aa3d8], [9, -12.9, 0xd86a6a], [8, -.4, 0x7bc47b]].forEach(([x, z, c]) => { chair(x, z + .6); addNpc(intr, { kind: 'desk', x, z, h: Math.PI, shirt: c, seat: true, y0: -.15 }); intC.circles.push({ x, z: z + .3, r: .9 }); });
  // the standup crowd, already in the conference room
  [[21, -14.8, 0xe0b24a], [25, -14.8, 0x9a7bd8]].forEach(([x, z, c]) => addNpc(intr, { kind: 'meet', x, z, h: 0, shirt: c, seat: true, y0: .55 }));
  // a coffee lap around the open floor
  const w = addNpc(intr, { kind: 'walk', x: -8, z: 12, shirt: 0x3fa7a0, path: [[-8, 12.5], [11, 12.5], [11, 6], [-8, 6]], seg: 0, t: 0, speed: 3.2 });
  w.mesh.add(at(cyl(.22, .18, .5, 8, 0xffffff), .65, 1.6, .35));
  amy = addNpc(intr, { kind: 'amy', x: 0, z: 0, shirt: 0x8a4bff, pants: 0x1d2a44, hair: 0x5a2d1a, tag: nameTag('AMY JONES', '#4a1d8f', '#ffffff') }); amy.mesh.visible = false;
  ashlyn = addNpc(ext, { kind: 'ash', x: TAV.x + 3.2, z: TAV.door.z - 1.2, shirt: 0xff7ac8, pants: 0x1d2a44, hair: 0xd9a441, tag: nameTag('ASHLYN', '#7a1d55', '#ffffff') }); ashlyn.mesh.visible = false;
}
function updateNpcs(dt) {
  const f = G.foot;
  for (const n of npcs) {
    if (!n.mesh.visible || (n.mesh.parent === intr) !== (G.loc === 'int')) continue;
    n.phase += dt; const u = n.mesh.userData;
    if (n.kind === 'desk' || n.kind === 'meet') {               // typing / nodding along
      n.mesh.position.y = n.y0 + Math.abs(Math.sin(n.phase * (n.kind === 'desk' ? 9 : 2.2))) * .06;
      n.mesh.rotation.y = n.h + Math.sin(n.phase * .7) * .12;
    } else if (n.kind === 'walk') {
      const a = n.path[n.seg], b = n.path[(n.seg + 1) % n.path.length], l = Math.hypot(b[0] - a[0], b[1] - a[1]);
      n.t += n.speed * dt / l; if (n.t >= 1) { n.t = 0; n.seg = (n.seg + 1) % n.path.length; }
      n.x = lerp(a[0], b[0], n.t); n.z = lerp(a[1], b[1], n.t); n.mesh.position.set(n.x, 0, n.z);
      n.mesh.rotation.y = Math.atan2(b[0] - a[0], b[1] - a[1]);
      const sw = Math.sin(n.phase * 8) * .7; u.lL.rotation.x = sw; u.lR.rotation.x = -sw;
    } else {                                                    // Amy / Ashlyn: turn to face Matt and bounce a little
      n.mesh.rotation.y = angLerp(n.mesh.rotation.y, Math.atan2(f.x - n.x, f.z - n.z), damp(6, dt));
      n.mesh.position.y = Math.abs(Math.sin(n.phase * 3)) * .25;
    }
  }
}

/* ============================ STATE ============================ */
const matt = buildMatt(); scene.add(matt);
const nameTex = new THREE.CanvasTexture(Object.assign(document.createElement('canvas'), { width: 256, height: 128 })); nameTex.encoding = THREE.sRGBEncoding;
matt.userData.spr.material.map = nameTex; drawNameplate(nameTex);
$('portrait-img').addEventListener('load', () => drawNameplate(nameTex));
const camry = buildCamry(); ext.add(camry);
const arrow = new THREE.Mesh(new THREE.ConeGeometry(1.3, 2.8, 4), new THREE.MeshBasicMaterial({ color: lin(0xffe600) })); arrow.rotation.x = Math.PI; scene.add(arrow);

const G = {
  mode: 'title', loc: 'ext', inCar: false, gm: T_START, t: 0, score: 0,
  bd: { obj: 0, arrive: 0, time: 0, collect: 0, cones: 0, drift: 0, other: 0, epi: 0 }, counts: { cones: 0, collect: 0, drifts: 0, badges: 0, scrumStrikes: 0, connWrong: 0 },
  runT: 0, commuteT: null, epi: null, newAch: [],
  token: 0, tokenLock: 0, meltdowns: 0, lastTap: -9, hunger: 100, buff: false, turbo: 0,
  car: { x: 24, z: 26, h: Math.PI, vx: 0, vz: 0, y: 0, susp: 0, suspV: 0, hood: 0, bump: 0, bumpV: 0, driftT: 0, lastDrift: -9, smokeT: 0, onRoad: true, steer: 0, braking: false },
  foot: { x: -2, z: 24, h: Math.PI / 2, vx: 0, vz: 0, moving: 0 },
  done: { arrive: false, scrum: false, copilot: false, lunch: false, conn: false },
  badged: false, arriveStr: '', modal: null, transition: false, ctx: null, pose: 'idle',
  copilotCount: 0, callAt: 560 + Math.random() * 340, date: null, dateScore: 0, lunchStage: 0, scrumActive: false, sitX: 0, ffUsed: 0, flags: {}, coolant: null, growlT: 0, speechT: 0, zone: 1, drifting: false, paused: false
};
let camShake = 0, camSnap = true;
const reduceMotion = () => !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
const camPos = new THREE.Vector3(), camLook = new THREE.Vector3();
G.foot.x = -2; G.foot.z = 24;

/* ============================ HELPERS ============================ */
let toastTimer = 0;
function toast(t, ms = 2200) { const e = $('toast'); e.textContent = t; e.classList.remove('hidden'); e.style.animation = 'none'; void e.offsetWidth; e.style.animation = ''; toastTimer = ms / 1000; }
function popup(t, color) {
  const d = document.createElement('div'); d.className = 'pop'; d.textContent = t; if (color) d.style.color = color; d.style.left = (40 + Math.random() * 20) + '%';
  $('popups').appendChild(d); setTimeout(() => d.remove(), 1250);
}
function addScore(n, cat = 'other') { G.score += n; G.bd[cat] = (G.bd[cat] || 0) + n; }
function shakePortrait() { const p = $('portrait'); p.classList.remove('shake'); void p.offsetWidth; p.classList.add('shake'); }
function say(t, secs = 2.5) { G.speech = t; G.speechT = secs; }
function fade(on) { $('fade').classList.toggle('on', on); }
const dist = (ax, az, bx, bz) => Math.hypot(ax - bx, az - bz);

/* ======================= CINEMATIC FEEL: banners, area cards, heat, cash, radio ======================= */
// big centre-screen banner when an objective lands (queued so two never overlap)
const bannerQ = []; let bannerT = 0;
function banner(title, sub, color) { bannerQ.push({ title, sub, color }); if (bannerT <= 0) nextBanner(); }
function nextBanner() {
  const b = bannerQ.shift(), el = $('banner'); if (!b) { el.classList.add('hidden'); return; }
  el.innerHTML = '<h2>' + b.title + '</h2>' + (b.sub ? '<p>' + b.sub + '</p>' : '');
  el.style.setProperty('--bc', b.color || '#ffcf4a'); el.classList.remove('hidden'); el.style.animation = 'none'; void el.offsetWidth; el.style.animation = '';
  bannerT = 3.2; Snd.sting(); toastTimer = 0; $('toast').classList.add('hidden');   // the banner says the same thing, bigger
}
function updateBanner(dt) { if (bannerT > 0) { bannerT -= dt; if (bannerT <= 0) nextBanner(); } }
// area name card (bottom-right), shown when Matt crosses into a new part of town
let areaT = 0;
function areaCard(name, sub) {
  const el = $('area'); el.innerHTML = '<b>' + name + '</b>' + (sub ? '<small>' + sub + '</small>' : '');
  el.classList.remove('hidden', 'out'); el.style.animation = 'none'; void el.offsetWidth; el.style.animation = ''; areaT = 3.4;
}
function updateArea(dt) { if (areaT > 0) { areaT -= dt; if (areaT < .5) $('area').classList.add('out'); if (areaT <= 0) $('area').classList.add('hidden'); } }
// letterboxed cinematic caption (run start, date night)
let cineTimer = 0;
function cine(kicker, line, secs = 3.4) {
  const c = $('cine-cap'); c.innerHTML = '<small>' + kicker + '</small><b>' + line + '</b>';
  document.body.classList.add('cine'); clearTimeout(cineTimer); cineTimer = setTimeout(() => document.body.classList.remove('cine'), secs * 1000);
}
// HEAT: reckless driving (cones, crashes, flooring it off-road) earns up to five stars. Nothing chases Matt and
// nothing fails: let the heat cool off and you bank a bonus for how hot it got.
const heat = { v: 0, calm: 0, peak: 0, shown: -1 };
function addHeat(n) {
  if (G.loc !== 'ext' || G.epi && G.epi.stage !== 'drive') return;
  const before = Math.floor(heat.v); heat.v = Math.min(5, heat.v + n); heat.calm = 0; heat.peak = Math.max(heat.peak, Math.floor(heat.v));
  if (Math.floor(heat.v) > before) { const st = $('stars'); st.classList.remove('flash'); void st.offsetWidth; st.classList.add('flash'); Snd.whoop(); }
}
function updateHeat(dt) {
  if (G.inCar && G.loc === 'ext') { const c = G.car, sp = Math.hypot(c.vx, c.vz); if (sp > 30 && !c.onRoad) addHeat(.12 * dt); else if (sp > 38) addHeat(.05 * dt); }
  heat.calm += dt;
  if (heat.calm > 5 && heat.v > 0) {
    heat.v = Math.max(0, heat.v - .35 * dt);
    if (heat.v === 0 && heat.peak >= 1) { const bonus = heat.peak * 120; addScore(bonus, 'heat'); G.counts.heat = (G.counts.heat || 0) + 1;
      popup('HEAT CLEARED +' + bonus, '#7be8ff'); if (heat.peak >= 3) banner('HEAT CLEARED', heat.peak + '-STAR STREAK  +' + bonus, '#7be8ff'); heat.peak = 0; }
  }
  const n = Math.ceil(heat.v - .001);
  if (n !== heat.shown) { heat.shown = n; $('stars').querySelectorAll('i').forEach((s, i) => s.classList.toggle('on', i < n)); }
  setCls(document.body, 'hot3', n >= 3 && G.loc === 'ext');
}
// cash-style score counter that rolls up toward the real score
let cashShown = 0;
function updateCash(dt) {
  cashShown = G.score < cashShown ? G.score : Math.min(G.score, cashShown + Math.max(1, (G.score - cashShown) * damp(7, dt) + 40 * dt));
  setText('score', '$' + Math.floor(cashShown).toLocaleString('en-US'));
}
// speed vignette: the screen edges tighten as the Camry gets going
function updateGrade() {
  const sp = G.inCar && G.loc === 'ext' ? Math.hypot(G.car.vx, G.car.vz) : 0, k = clamp((sp - 18) / 30, 0, 1);
  const v = Math.round(k * 20) / 20; if (hc.speedfx !== v) { hc.speedfx = v; $('speedfx').style.opacity = v; }
}

/* ----- car radio: three made-up stations, every song generated live (no recordings) ----- */
const STATIONS = [
  { name: 'NEON 88.3', genre: 'SUNSET SYNTHWAVE', bpm: 100, kind: 'synth', col: '#ff4fa3' },
  { name: 'TRUNK 101.9', genre: 'PANHANDLE BASS', bpm: 140, kind: 'trap', col: '#7be8ff' },
  { name: 'MAGNOLIA 94.1', genre: 'SMOOTH YACHT GROOVE', bpm: 96, kind: 'yacht', col: '#ffcf4a' },
  { name: 'RADIO OFF', genre: '', kind: null, col: '#9aa6c0' }
];
const mtof = m => 440 * Math.pow(2, (m - 69) / 12);
const PROG = { synth: [[57, 60, 64], [53, 57, 60], [48, 52, 55], [55, 59, 62]], trap: [[50, 53, 57], [50, 53, 57], [46, 50, 53], [48, 52, 55]], yacht: [[50, 54, 57, 61], [47, 50, 54, 57], [43, 47, 50, 54], [45, 49, 52, 55]] };
const Radio = {
  st: clamp(store.get('mgs-radio', 0) | 0, 0, STATIONS.length - 1), playing: false, bus: null, step: 0, next: 0, timer: null, cardT: 0,
  ensure() { const c = Snd.ctx; if (!c || this.bus) return !!c; this.bus = c.createGain(); this.bus.gain.value = 0; this.bus.connect(Snd.master); return true; },
  start() {
    if (!STATIONS[this.st].kind || !this.ensure()) { this.stop(); return; }
    if (this.playing) return; this.playing = true; const c = Snd.ctx;
    this.bus.gain.setTargetAtTime(.55, c.currentTime, .3); this.next = c.currentTime + .08; this.step = 0;
    this.timer = setInterval(() => this.pump(), 40);
  },
  stop() { if (!this.playing) return; this.playing = false; clearInterval(this.timer); if (this.bus) this.bus.gain.setTargetAtTime(0, Snd.ctx.currentTime, .08); },
  cycle() { this.stop(); this.st = (this.st + 1) % STATIONS.length; store.set('mgs-radio', this.st); this.show(); Snd.noise(.18, .12, 2400, 0, 'bandpass'); },
  show() {
    const s = STATIONS[this.st], el = $('radio'); el.innerHTML = '<small>' + (s.kind ? 'NOW PLAYING' : '&nbsp;') + '</small><b>' + s.name + '</b>' + (s.genre ? '<span>' + s.genre + '</span>' : '');
    el.style.setProperty('--rc', s.col); el.classList.remove('hidden', 'out'); this.cardT = 3.2;
  },
  pump() {
    const c = Snd.ctx; if (!c || c.state !== 'running') return; const s = STATIONS[this.st], dur = 60 / s.bpm / 4;
    while (this.next < c.currentTime + .18) { this.play(s.kind, this.step, this.next, dur); this.next += dur; this.step = (this.step + 1) % 64; }
  },
  v(t, f, d, type, vol, cut, slide) {   // one voice into the radio bus
    const c = Snd.ctx, o = c.createOscillator(), g = c.createGain(); o.type = type; o.frequency.setValueAtTime(f, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(slide, t + d * .6);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + .005); g.gain.exponentialRampToValueAtTime(.0008, t + d);
    let n = o; if (cut) { const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = cut; o.connect(lp); n = lp; }
    n.connect(g); g.connect(this.bus); o.start(t); o.stop(t + d + .02);
  },
  nz(t, d, vol, freq, type) { const c = Snd.ctx, s = c.createBufferSource(); s.buffer = Snd.nbuf; const f = c.createBiquadFilter(); f.type = type || 'highpass'; f.frequency.value = freq;
    const g = c.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(.0008, t + d); s.connect(f); f.connect(g); g.connect(this.bus); s.start(t, Math.random() * .5); s.stop(t + d + .02); },
  kick(t, v = .55) { this.v(t, 140, .32, 'sine', v, 0, 42); },
  play(kind, step, t, dur) {
    const bar = step >> 4, s = step & 15, ch = PROG[kind][bar], root = ch[0];
    if (kind === 'synth') {
      if (s % 4 === 0) this.kick(t); if (s === 4 || s === 12) this.nz(t, .18, .22, 1800, 'bandpass');
      if (s % 2 === 1) this.nz(t, .04, .06, 8000);
      if (s % 2 === 0) this.v(t, mtof(root - 24), dur * 1.8, 'sawtooth', .13, 520);
      this.v(t, mtof(ch[s % 3] + 12 + (s % 6 === 5 ? 12 : 0)), dur * 1.4, 'square', .035, 2600);
      if (s === 0) ch.forEach(m => this.v(t, mtof(m), dur * 15, 'sawtooth', .025, 1200));
    } else if (kind === 'trap') {
      if (s === 0 || s === 7 || s === 10) { this.kick(t, .5); this.v(t, mtof(root - 24), dur * (s === 0 ? 6 : 3), 'sine', .32, 0, s === 10 ? mtof(root - 22) : 0); }
      if (s === 8) { this.nz(t, .2, .26, 1500, 'bandpass'); this.v(t, 190, .08, 'triangle', .1); }
      this.nz(t, .03, .05, 9000); if (s >= 13 && bar % 2) this.nz(t + dur / 2, .02, .04, 9000);
      const mel = [0, -1, 3, -1, 7, -1, 5, 3, -1, 10, -1, 7, -1, 3, 5, -1][s]; if (mel >= 0 && (bar < 2 || s < 8)) this.v(t, mtof(root + 24 + mel), .35, 'sine', .07);
    } else {
      if (s === 0 || s === 10) this.kick(t, .38); if (s === 4 || s === 12) this.nz(t, .1, .14, 2400, 'bandpass');
      if (s % 2 === 0) this.nz(t, .03, .035, 6000);
      const walk = [0, -1, -1, 7, -1, -1, 12, -1, 10, -1, -1, 7, -1, 5, -1, 4][s]; if (walk >= 0) this.v(t, mtof(root - 12 + walk), dur * 2.2, 'triangle', .2, 700);
      if (s === 2 || s === 6 || s === 11) ch.forEach(m => { this.v(t, mtof(m + 12), dur * 3, 'sine', .045); this.v(t, mtof(m + 24), dur * 1.2, 'triangle', .012); });
    }
  },
  update(dt) {
    const want = G.mode === 'play' && !G.paused && G.inCar && G.loc === 'ext' && !(G.epi && G.epi.stage !== 'drive') && !!STATIONS[this.st].kind;
    if (want && !this.playing) this.start(); else if (!want && this.playing) this.stop();
    if (this.cardT > 0) { this.cardT -= dt; if (this.cardT < .4) $('radio').classList.add('out'); if (this.cardT <= 0) $('radio').classList.add('hidden'); }
    setCls($('radio-btn'), 'hidden', !(G.mode === 'play' && G.inCar && G.loc === 'ext'));
  }
};

/* ============================ INPUT ============================ */
const input = { x: 0, y: 0, gas: false, brake: false, sprint: false, kx: 0, ky: 0, kgas: false, kbrake: false, ksprint: false };
(function setupInput() {
  const zone = $('joy-zone'), base = $('joy-base'), knob = $('joy-knob'); let jid = null, cx = 0, cy = 0;
  const idle = () => { const r = zone.getBoundingClientRect(); base.style.left = Math.min(90, r.width / 2) + 'px'; base.style.top = (r.height - 100) + 'px'; base.classList.add('show'); base.style.opacity = .35; knob.style.transform = ''; };
  const setKnob = (dx, dy) => { knob.style.transform = `translate(${dx}px,${dy}px)`; };
  zone.addEventListener('pointerdown', e => {
    if (jid !== null) return; jid = e.pointerId; try { zone.setPointerCapture(jid); } catch (_) {}
    const r = zone.getBoundingClientRect(); cx = e.clientX; cy = e.clientY; base.style.left = (cx - r.left) + 'px'; base.style.top = (cy - r.top) + 'px'; base.style.opacity = 1; e.preventDefault();
  });
  zone.addEventListener('pointermove', e => {
    if (e.pointerId !== jid) return; let dx = e.clientX - cx, dy = e.clientY - cy; const l = Math.hypot(dx, dy), M_ = 50;
    if (l > M_) { dx = dx / l * M_; dy = dy / l * M_; } setKnob(dx, dy); input.x = dx / M_; input.y = dy / M_; e.preventDefault();
  });
  const end = e => { if (e.pointerId !== jid) return; jid = null; input.x = input.y = 0; idle(); };
  G.releaseStick = () => { jid = null; input.x = input.y = 0; idle(); };
  zone.addEventListener('pointerup', end); zone.addEventListener('pointercancel', end);
  window.addEventListener('resize', () => { if (jid === null) idle(); }); setTimeout(idle, 0); G.idleJoy = idle;
  const hold = (id, prop) => { const el = $(id);
    el.addEventListener('pointerdown', e => { input[prop] = true; el.classList.add('down'); try { el.setPointerCapture(e.pointerId); } catch (_) {} e.preventDefault(); });
    const up = () => { input[prop] = false; el.classList.remove('down'); };
    el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up); el.addEventListener('lostpointercapture', up); };
  hold('btn-gas', 'gas'); hold('btn-brake', 'brake'); hold('btn-sprint', 'sprint');
  const tap = (id, fn) => $(id).addEventListener('pointerdown', e => { e.preventDefault(); Snd.init(); fn(); });
  tap('btn-act', () => doAction()); tap('btn-exit', () => doAction());
  const KM = { ArrowUp: 'u', KeyW: 'u', ArrowDown: 'd', KeyS: 'd', ArrowLeft: 'l', KeyA: 'l', ArrowRight: 'r', KeyD: 'r' }; const ks = {};
  const upd = () => { input.kx = (ks.r ? 1 : 0) - (ks.l ? 1 : 0); input.ky = (ks.d ? 1 : 0) - (ks.u ? 1 : 0); input.kgas = !!ks.u; };
  // when the window loses focus, keyup / pointerup never arrive: drop everything that is held
  const releaseAll = () => {
    for (const k in ks) ks[k] = false; upd(); input.kbrake = input.ksprint = false;
    input.gas = input.brake = input.sprint = false; ['btn-gas', 'btn-brake', 'btn-sprint'].forEach(id => $(id).classList.remove('down'));
    G.releaseStick();
  };
  window.addEventListener('blur', releaseAll);
  document.addEventListener('visibilitychange', () => { if (document.hidden) releaseAll(); });
  window.addEventListener('keydown', e => {
    if (hotkey(e)) { e.preventDefault(); return; }
    if (KM[e.code]) { ks[KM[e.code]] = true; upd(); e.preventDefault(); }
    else if (e.code === 'Space') { input.kbrake = true; e.preventDefault(); }
    else if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') input.ksprint = true;
    else if ((e.code === 'KeyE' || e.code === 'Enter') && !e.repeat) { if (G.mode === 'title') startGame('daily'); else doAction(); }
  });
  window.addEventListener('keyup', e => {
    if (KM[e.code]) { ks[KM[e.code]] = false; upd(); } else if (e.code === 'Space') input.kbrake = false; else if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') input.ksprint = false;
  });
  document.addEventListener('gesturestart', e => e.preventDefault());
  document.addEventListener('dblclick', e => e.preventDefault());
  document.addEventListener('touchmove', e => { if (!e.target.closest('.screen, .mbody, .panel')) e.preventDefault(); }, { passive: false });
})();
const stickX = () => clamp(input.x + input.kx, -1, 1), stickY = () => clamp(input.y + input.ky, -1, 1);

// keyboard UI (no on-screen stick, key prompts) on mouse + keyboard devices; switches live if the player touches the screen or types
const setKbd = on => { if (document.body.classList.contains('kbd') !== on) { document.body.classList.toggle('kbd', on); if (!on && G.idleJoy) setTimeout(G.idleJoy, 0); } };
setKbd(!!(window.matchMedia && matchMedia('(hover:hover) and (pointer:fine)').matches));
window.addEventListener('pointerdown', e => { if (e.pointerType === 'touch') setKbd(false); }, { capture: true, passive: true });
window.addEventListener('keydown', e => { if (/^(Key[WASDE]|Arrow|Space|Shift)/.test(e.code)) setKbd(true); }, { capture: true });

/* ============================ COLLISION ============================ */
function collide(px, pz, r, C) {
  let hx = 0, hz = 0, hit = false;
  for (const s of C.solids) {
    if (s.off || px < s.x0 - r || px > s.x1 + r || pz < s.z0 - r || pz > s.z1 + r) continue;
    const cx = clamp(px, s.x0, s.x1), cz = clamp(pz, s.z0, s.z1); const dx = px - cx, dz = pz - cz, d2 = dx * dx + dz * dz;
    if (d2 < r * r) {
      let nx, nz, pen; const d = Math.sqrt(d2);
      if (d > 1e-4) { nx = dx / d; nz = dz / d; pen = r - d; }
      else { const l = px - s.x0, rg = s.x1 - px, t = pz - s.z0, b = s.z1 - pz, m = Math.min(l, rg, t, b);
        if (m === l) { nx = -1; nz = 0; pen = l + r; } else if (m === rg) { nx = 1; nz = 0; pen = rg + r; } else if (m === t) { nx = 0; nz = -1; pen = t + r; } else { nx = 0; nz = 1; pen = b + r; } }
      px += nx * pen; pz += nz * pen; hx += nx; hz += nz; hit = true;
    }
  }
  for (const c of C.circles) {
    const dx = px - c.x, dz = pz - c.z; if (Math.abs(dx) > r + c.r || Math.abs(dz) > r + c.r) continue;
    const d = Math.hypot(dx, dz), m = r + c.r;
    if (d < m) { const nx = d > 1e-4 ? dx / d : 1, nz = d > 1e-4 ? dz / d : 0; px += nx * (m - d); pz += nz * (m - d); hx += nx; hz += nz; hit = true; }
  }
  const hl = Math.hypot(hx, hz) || 1; return { x: px, z: pz, hit, nx: hx / hl, nz: hz / hl };
}

/* ============================ SMOKE / FX ============================ */
const puffs = [];
for (let i = 0; i < 36; i++) { const m = new THREE.Mesh(new THREE.IcosahedronGeometry(.8, 0), new THREE.MeshBasicMaterial({ color: lin(0xe8e8e8), transparent: true, opacity: 0 })); m.visible = false; ext.add(m); puffs.push({ m, life: 0 }); }
function puff(x, z, soft) { const p = puffs.find(q => q.life <= 0); if (!p) return; p.life = p.max = soft ? .45 : .8; p.soft = !!soft; p.m.position.set(x, soft ? .4 : .8, z); p.m.visible = true; p.m.scale.setScalar(soft ? .35 : .6); }
function updatePuffs(dt) { for (const p of puffs) if (p.life > 0) { p.life -= dt; const k = 1 - p.life / p.max; p.m.scale.setScalar(p.soft ? .35 + k * 1.1 : .6 + k * 2.4); p.m.position.y += dt * (p.soft ? .6 : 1.5); p.m.material.opacity = (1 - k) * (p.soft ? .22 : .55); if (p.life <= 0) p.m.visible = false; } }

/* ============================ CAR ============================ */
function crash(imp) {
  if (imp < 4) return; Snd.thud(clamp(imp / 30, .12, .5)); const c = G.car;
  if (imp > 7) shakePortrait(); c.suspV -= clamp(imp * .18, 0, 6); camShake = Math.max(camShake, clamp(imp / 25, 0, 1));
  if (imp > 10) { addHeat(.45); sideReact('crash'); }
  if (imp > 16) { c.hood = 1; c.bumpV += imp * .6; }
}
function updateCar(dt) {
  const c = G.car, modal = !!G.modal;
  let ang = c.h, fx = Math.sin(ang), fz = Math.cos(ang);
  const sx = modal ? 0 : stickX(), sy = modal ? 0 : stickY();
  // throttle: GAS button / W key = full, or push the touch stick forward for analog one-thumb driving
  const stickThr = modal ? 0 : clamp((-input.y - .3) / .55, 0, 1);
  const thr = modal ? 0 : Math.max(input.gas || input.kgas ? 1 : 0, stickThr);
  const gas = thr > 0, brake = !modal && (input.brake || input.kbrake);
  let vF = c.vx * fx + c.vz * fz;
  const onRoad = isOnRoad(c.x, c.z);
  if (onRoad !== c.onRoad) { c.suspV -= 2.5; c.onRoad = onRoad; }
  const turbo = G.turbo > 0, maxF = (onRoad ? 42 : 29) * (turbo ? 1.35 : 1);
  // steering (turn the heading, velocity lags -> natural drift)
  c.steer = lerp(c.steer, sx, damp(12, dt));
  const grounded = clamp(Math.abs(vF) / 9, 0, 1), rev = vF < -.5 ? -1 : 1;
  const drifting = brake && vF > 12;
  c.h -= c.steer * 2.35 * SET.steer * grounded * rev * (drifting ? 1.45 : 1) * dt;
  fx = Math.sin(c.h); fz = Math.cos(c.h); const rx = -Math.cos(c.h), rz = Math.sin(c.h);
  vF = c.vx * fx + c.vz * fz; let vR = c.vx * rx + c.vz * rz;
  if (gas) { const tgt = maxF * (.35 + .65 * thr);
    if (vF < tgt) vF += 82 * (.4 + .6 * thr) * (1 - clamp(vF / maxF, 0, 1) * .55) * dt; else vF -= Math.min(vF - tgt, 13 * dt); }
  else if (!brake && sy < .6) { vF -= Math.sign(vF) * Math.min(Math.abs(vF), 13 * dt); }
  if (brake) { if (vF > 1) vF -= 58 * (1 - .28 * WX.wet) * dt; else vF = Math.max(vF - 32 * dt, -13); }
  else if (!gas && sy > .6 && vF < 2) vF = Math.max(vF - 32 * dt, -13);
  if (vF > maxF) vF -= (vF - maxF) * Math.min(1, 3 * dt);
  if (!onRoad) vF *= 1 - .35 * dt;
  vF *= 1 - .12 * dt;
  vR *= Math.exp(-(drifting ? 1.5 : 8.5 * (1 - .42 * WX.wet)) * dt);   // wet roads: the back end slides more
  c.vx = fx * vF + rx * vR; c.vz = fz * vF + rz * vR;
  c.x += c.vx * dt; c.z += c.vz * dt;
  c.braking = brake && vF > 1;
  // collisions: two circles
  let nx = 0, nz = 0, hit = false;
  for (const off of [2.0, -2.0]) {
    const px = c.x + fx * off, pz = c.z + fz * off, res = collide(px, pz, 1.85, extC);
    if (res.hit) { c.x += res.x - px; c.z += res.z - pz; nx += res.nx; nz += res.nz; hit = true; }
  }
  if (hit) { const nl = Math.hypot(nx, nz) || 1; nx /= nl; nz /= nl; const vn = c.vx * nx + c.vz * nz;
    if (vn < 0) { c.vx -= 1.4 * vn * nx; c.vz -= 1.4 * vn * nz; c.vx *= .88; c.vz *= .88; crash(-vn); } }
  c.x = clamp(c.x, -85, 600); c.z = clamp(c.z, -690, 110);
  // cones launch
  const speed = Math.hypot(c.vx, c.vz);
  for (const k of cones) if (k.state === 0) {
    if (dist(k.x, k.z, c.x, c.z) < 3.4 || dist(k.x, k.z, c.x + fx * 2, c.z + fz * 2) < 2.8) {
      if (speed < 4) continue; k.state = 1; k.t = 0; k.vx = c.vx * 1.05 + rr(-4, 4); k.vz = c.vz * 1.05 + rr(-4, 4); k.vy = rr(15, 22); k.spin = rr(6, 12);
      G.counts.cones++; addHeat(.35); addScore(50, 'cones'); if (G.counts.cones >= 30) unlock('cones'); popup('+50 CONE!', '#ff9a3c'); Snd.cone(); c.vx *= .985; c.vz *= .985;
    }
  }
  // drift scoring near capitol corners
  const drifting2 = Math.abs(vR) > 6 && speed > 14;
  G.drifting = drifting2;
  c.driftT = drifting2 ? c.driftT + dt : 0;
  if (c.driftT > .55 && G.t - c.lastDrift > 3 && (dist(c.x, c.z, 440, -560) < 55 || dist(c.x, c.z, 440, -280) < 55)) {
    c.lastDrift = G.t; G.counts.drifts++; addScore(100, 'drift'); if (G.counts.drifts >= 3) unlock('drift'); popup('CAPITOL DRIFT +100', '#7bd6ff'); Snd.coin();
  }
  if (drifting2) { c.smokeT -= dt; if (c.smokeT <= 0) { c.smokeT = .045; [1.7, -1.7].forEach(s => puff(c.x - fx * 2.2 + rx * s, c.z - fz * 2.2 + rz * s)); } }
  // suspension spring, terrain
  c.suspV += (-120 * c.susp - 9 * c.suspV) * dt; c.susp += c.suspV * dt;
  c.bumpV += (-90 * c.bump - 5 * c.bumpV) * dt; c.bump += c.bumpV * dt;
  c.hood = Math.max(0, c.hood - dt * .3);
  c.y = lerp(c.y, terrainH(c.x, c.z), damp(10, dt));
  // mesh
  const u = camry.userData; camry.position.set(c.x, c.y + c.susp * .25, c.z); camry.rotation.y = c.h;
  u.body.rotation.z = clamp(vR * .012, -.1, .1) + c.steer * .03 * Math.min(1, speed / 20); u.body.rotation.x = c.susp * .05 + (brake ? .03 : gas ? -.02 : 0);
  u.body.position.y = c.susp * .3; u.hood.rotation.x = -(c.hood > 0 ? .75 * Math.min(1, c.hood * 2.5) + Math.sin(G.t * 18) * .04 * c.hood : 0);
  u.bumper.rotation.x = c.bump * .12; u.bumper.position.y = .85 + c.bump * .05;
  u.wheels.forEach((w, i) => { w.rotation.x += vF * dt / .66; if (i < 2) w.rotation.y = -c.steer * .45; });
  u.wheelS.rotation.z = -c.steer * 1.6;
  u.tailM.color.setHex(c.braking ? 0xff2222 : 0x661111).convertSRGBToLinear();
  // audio
  const frac = clamp(speed / 42, 0, 1); Snd.engine(true, frac); Snd.screech(drifting2 || (brake && speed > 18));
  return speed;
}

/* ============================ ON FOOT ============================ */
function updateFoot(dt) {
  const f = G.foot, C = G.loc === 'ext' ? extC : intC, modal = !!G.modal || G.sitting;
  let ix = modal ? 0 : stickX(), iz = modal ? 0 : stickY(); const mag = Math.min(1, Math.hypot(ix, iz));
  const sprint = !modal && (input.sprint || input.ksprint) && mag > .15;
  const sp = (sprint ? 15 : 9.5) * (G.hunger < 30 ? .65 : 1) * (G.buff ? 1.2 : 1) * (G.turbo > 0 ? 1.5 : 1);
  const tx = mag > .05 ? ix / Math.max(mag, 1e-3) * sp * mag : 0, tz = mag > .05 ? iz / Math.max(mag, 1e-3) * sp * mag : 0;
  f.vx = lerp(f.vx, tx, damp(14, dt)); f.vz = lerp(f.vz, tz, damp(14, dt));
  f.x += f.vx * dt; f.z += f.vz * dt;
  const res = collide(f.x, f.z, .95, C); f.x = res.x; f.z = res.z;
  if (G.loc === 'int') { f.x = clamp(f.x, -29, 29); f.z = clamp(f.z, -19, 19); } else { f.x = clamp(f.x, -85, 600); f.z = clamp(f.z, -690, 110); }
  const spd = Math.hypot(f.vx, f.vz); f.moving = spd / 15;
  if (spd > .8) f.h = angLerp(f.h, Math.atan2(f.vx, f.vz), damp(14, dt));
  G.sprinting = sprint && spd > 3;
}

function poseMatt(dt) {
  const u = matt.userData, f = G.foot; let mode = G.pose;
  if (mode === 'idle' || mode === 'walk') mode = f.moving > .06 ? 'walk' : 'idle';
  u.phase += dt * (6 + 14 * f.moving * (G.sprinting ? 1.3 : 1));
  const amp = clamp(f.moving * 1.6, 0, 1.1) * (G.sprinting ? 1.15 : 1);
  if (mode === 'walk') {
    u.legL.rotation.x = Math.sin(u.phase) * amp; u.legR.rotation.x = -Math.sin(u.phase) * amp;
    u.armL.rotation.x = -Math.sin(u.phase) * amp * .9; u.armR.rotation.x = Math.sin(u.phase) * amp * .9;
    u.torso.rotation.x = G.sprinting ? .28 : .1; u.inner.position.y = Math.abs(Math.sin(u.phase)) * .22 * amp;
  } else if (mode === 'idle') {
    u.legL.rotation.x = u.legR.rotation.x = 0; u.armL.rotation.x = u.armR.rotation.x = Math.sin(G.t * 2) * .05;
    u.torso.rotation.x = 0; u.inner.position.y = Math.sin(G.t * 2.4) * .04;
  } else if (mode === 'sit') {
    u.legL.rotation.x = u.legR.rotation.x = -1.5; u.torso.rotation.x = .1; u.inner.position.y = -.05;
    const k = Math.sin(G.t * 16) * .12; u.armL.rotation.x = -1.2 + k; u.armR.rotation.x = -1.2 - k;
  } else if (mode === 'eat') {
    u.legL.rotation.x = u.legR.rotation.x = -1.5; u.inner.position.y = -.05; u.torso.rotation.x = .12 + Math.sin(G.t * 10) * .06;
    u.armR.rotation.x = -2.1 + Math.sin(G.t * 12) * .35; u.armL.rotation.x = -1.0; u.head.rotation.x = Math.sin(G.t * 10) * .1;
  } else if (mode === 'win') {
    u.armR.rotation.x = -3; u.armL.rotation.x = -3;
  }
  if (mode !== 'eat') u.head.rotation.x = 0;
  matt.rotation.y = f.h;
}

/* ============================ ACTORS ============================ */
function updateActors(dt) {
  const c = G.car, inCarExt = G.inCar && G.loc === 'ext';
  const fx = Math.sin(c.h), fz = Math.cos(c.h);
  for (const a of actors) {
    if (a.kind === 'car') {
      if (a.stun > 0) a.stun -= dt; else { a.s += a.dir * a.speed * dt; if (a.s > a.hi) a.s = a.lo; else if (a.s < a.lo) a.s = a.hi; }
      const p = posAtS(a.s), dx = p.dx * a.dir, dz = p.dz * a.dir; a.x = p.x - dz * a.lane; a.z = p.z + dx * a.lane; a.h = Math.atan2(dx, dz);
      a.wob = Math.max(0, a.wob - dt * 2);
      a.mesh.position.set(a.x, 0, a.z); a.mesh.rotation.y = a.h + Math.sin(G.t * 30) * .05 * a.wob;
      if (inCarExt && Math.abs(a.x - c.x) < 9 && Math.abs(a.z - c.z) < 9) {
        for (const off of [2.0, -2.0]) {
          const px = c.x + fx * off, pz = c.z + fz * off, d = dist(px, pz, a.x, a.z), m = 1.85 + a.r;
          if (d < m) {
            const nx = (px - a.x) / (d || 1), nz = (pz - a.z) / (d || 1); c.x += nx * (m - d) * .7; c.z += nz * (m - d) * .7;
            const vn = c.vx * nx + c.vz * nz; if (vn < 0) { c.vx -= 1.3 * vn * nx; c.vz -= 1.3 * vn * nz; crash(-vn + 4); }
            c.vx += nx * 3; c.vz += nz * 3; a.stun = 1.4; a.wob = 1;
          }
        }
      }
      if (inCarExt) watchMiss(a, 6.2, 16, a.stun > 0, 11, 'car');
    } else {
      const ex = a.b[0] - a.a[0], ez = a.b[1] - a.a[1], len = Math.hypot(ex, ez);
      if (a.hitT > 0) { a.hitT -= dt; a.vy -= 38 * dt; a.y = Math.max(0, a.y + a.vy * dt); if (a.y === 0 && a.vy < 0) a.vy = 0; a.mesh.rotation.z += dt * 12; if (a.hitT <= 0) { a.mesh.rotation.z = 0; a.y = 0; } }
      else { a.t += a.dir * a.speed / len * dt; if (a.t > 1) { a.t = 1; a.dir = -1; } else if (a.t < 0) { a.t = 0; a.dir = 1; } }
      a.x = a.a[0] + ex * a.t; a.z = a.a[1] + ez * a.t; a.phase += dt * a.speed * 2.6;
      a.mesh.position.set(a.x, a.y, a.z); if (a.hitT <= 0) a.mesh.rotation.y = Math.atan2(ex * a.dir, ez * a.dir);
      const sw = Math.sin(a.phase) * .8; a.mesh.userData.lL.rotation.x = sw; a.mesh.userData.lR.rotation.x = -sw;
      if (inCarExt && a.hitT <= 0 && Math.abs(a.x - c.x) < 8 && Math.abs(a.z - c.z) < 8) {
        if (dist(c.x + fx * 2, c.z + fz * 2, a.x, a.z) < 2.9 || dist(c.x - fx * 2, c.z - fz * 2, a.x, a.z) < 2.9) {
          a.hitT = 1.5; a.vy = 13; Snd.tone(300, .2, 'triangle', .15, 300); popup('WHOA!', '#fff'); c.vx *= .93; c.vz *= .93;
        }
      }
      if (inCarExt) watchMiss(a, 4.4, 12, a.hitT > 0, 10, 'ped');
    }
  }
}


/* ----- near misses: pass close to traffic or a pedestrian at speed without touching them. Chain them for a multiplier ----- */
const nm = { chain: 0, t: -9 };
function watchMiss(a, close, minSp, touching, far, kind) {
  const c = G.car, d = dist(c.x, c.z, a.x, a.z);
  if (touching) a.touched = true;
  else if (d < close && Math.hypot(c.vx, c.vz) > minSp) a.close = true;
  if (d > far) { if (a.close && !a.touched) nearMiss(kind); a.close = a.touched = false; }
}
function nearMiss(kind) {
  nm.chain = G.t - nm.t < 4 ? Math.min(5, nm.chain + 1) : 1; nm.t = G.t;
  const pts = (kind === 'ped' ? 60 : 75) * nm.chain; addScore(pts, 'near'); G.counts.near = (G.counts.near || 0) + 1;
  popup((kind === 'ped' ? 'CLOSE SHAVE' : 'NEAR MISS') + (nm.chain > 1 ? ' x' + nm.chain : '') + '  +' + pts, '#7be8ff');
  Snd.swish(); addHeat(.15); if (G.counts.near >= 10) unlock('near'); sideReact('near');
}

function updateCones(dt) {
  let dirty = false;
  cones.forEach((k, i) => { if (k.state !== 1) return; dirty = true;
    k.t += dt; k.vy -= 40 * dt; k.g.position.x += k.vx * dt; k.g.position.z += k.vz * dt; k.g.position.y += k.vy * dt;
    k.g.rotation.x += k.spin * dt; k.g.rotation.z += k.spin * .7 * dt;
    if (k.g.position.y < 0) { k.g.position.y = 0; k.vy = Math.abs(k.vy) * .35; k.vx *= .7; k.vz *= .7; }
    if (k.t > 2.8) k.state = 2;
    coneMatrix(i, k);
  });
  if (dirty) coneInst.forEach(im => { im.instanceMatrix.needsUpdate = true; });
}

function updateCollectibles(dt) {
  const px = G.loc === 'ext' ? (G.inCar ? G.car.x : G.foot.x) : G.foot.x, pz = G.loc === 'ext' ? (G.inCar ? G.car.z : G.foot.z) : G.foot.z;
  for (const o of collectibles) {
    if (o.taken) continue; o.g.rotation.y += dt * 2.2; o.g.position.y = o.baseY + Math.sin(G.t * 3 + o.x) * .35;
    o.g.visible = o.loc === G.loc;
    if (o.loc === G.loc && Math.abs(o.x - px) < 4 && Math.abs(o.z - pz) < 4 && dist(o.x, o.z, px, pz) < (G.inCar ? 4 : 3.2)) {
      o.taken = true; o.g.visible = false; const cfg = COLL[o.type]; G.counts.collect++; addScore(cfg.pts, 'collect'); popup(cfg.label, '#ffe600'); Snd.coin();
      if (o.type === 'badge' && ++G.counts.badges >= collectibles.filter(q => q.type === 'badge').length) unlock('badges');
      if (G.counts.collect >= collectibles.length) unlock('hoarder');
      if (o.type === 'tupper') G.hunger = Math.min(100, G.hunger + 25);
      else if (o.type === 'cooler') { G.token = Math.max(0, G.token - 40); if (G.tokenLock > 0 && G.token < 100) { G.tokenLock = 0; G.token = Math.min(G.token, 60); } }
      else if (o.type === 'brew') G.turbo = 10;
    }
  }
  if (G.coolant) {
    const k = G.coolant; k.mesh.rotation.y += dt * 3; k.mesh.position.y = 2.6 + Math.sin(G.t * 5) * .5;
    if (G.loc === 'int' && dist(k.x, k.z, G.foot.x, G.foot.z) < 3.4) {
      removeCoolant(); G.tokenLock = 0; G.token = 40; popup('CREDIT REQUEST APPROVED  +150 CREDITS', '#c07bff'); Snd.coin(); toast('CREDIT REQUEST FROM AMY JONES APPROVED. TOKENS AND CREDITS REPLENISHED.', 3000);
      addScore(150, 'collect');
    }
  }
}

/* ========================= OBJECTIVES / RULES ========================= */
const carInZone = () => Math.abs(G.car.x - ZONE.x) < ZONE.w / 2 + 1.5 && Math.abs(G.car.z - ZONE.z) < ZONE.d / 2 + 1.5;
const lunchRing = () => ['fridge', 'micro', 'table'][G.lunchStage] || 'table';
const scrumOpen = () => !G.done.scrum && G.gm >= T_SCRUM_ALERT;
const lunchOpen = () => !G.done.lunch && G.gm >= T_LUNCH;
const connOpen = () => !G.done.conn && G.done.copilot && G.gm >= T_CONN;

function objective() {
  if (G.loc === 'ext' && G.epi) {
    if (G.inCar) return { x: TAV.zx, z: TAV.zz, txt: 'DRIVE TO RAILHOUSE TAVERN BY 6:00 PM. PARK IN THE PINK ZONE' };
    if (carInTav()) return { x: TAV.door.x, z: TAV.door.z, txt: 'MEET ASHLYN AT THE DOOR' };
    return { x: G.car.x, z: G.car.z, txt: 'GET BACK IN THE CAMRY' };
  }
  if (G.loc === 'ext') {
    if (G.inCar) return { x: ZONE.x, z: ZONE.z, txt: 'DRIVE TO 210 E COLLEGE AVE BY 8:30 AM' };
    if (carInZone()) return { x: DOOR_RING.x, z: DOOR_RING.z, txt: 'WALK INTO THE EY OFFICE BY 8:30 AM' };
    return { x: G.car.x, z: G.car.z, txt: G.t < 3 || dist(G.foot.x, G.foot.z, G.car.x, G.car.z) > 8 ? 'GET TO YOUR BLACK CAMRY' : 'GET IN THE CAMRY' };
  }
  if (!G.badged) return { ring: 'turnstile', txt: 'BADGE IN AT THE SECURITY TURNSTILE' };
  if (G.tokenLock > 0 && G.coolant) return { x: G.coolant.x, z: G.coolant.z, txt: 'SPRINT TO AMY JONES\' CREDIT REQUEST!' };
  if (scrumOpen()) return { ring: 'scrum', txt: '10:15 ALERT: LEAD THE 10:30 SCRUM IN THE CONFERENCE ROOM' };
  if (lunchOpen() && G.hunger < 45) return { ring: lunchRing(), txt: 'EAT THE MANDATORY BEEF & RICE' };
  if (!G.done.copilot) return { ring: 'desk', txt: 'APPROVE COPILOT PROMPTS (' + G.copilotCount + '/' + QUOTA + ')' };
  if (lunchOpen()) return { ring: lunchRing(), txt: 'EAT THE MANDATORY BEEF & RICE' };
  if (connOpen()) return { ring: 'desk', txt: 'FINISH EY CHRISTMAS CONNECTIONS' };
  if (!G.done.scrum && G.gm < T_SCRUM_ALERT) return { txt: 'SCRUM ALERT AT 10:15 AM - FAST-FORWARD OR COLLECT BADGES' };
  if (!G.done.lunch) return { txt: 'LUNCH OPENS AT 11:00 AM' };
  if (!G.done.conn) return { txt: 'CONNECTIONS OPEN AT 1:30 PM' };
  return { txt: 'CLOCK OUT!' };
}
function ringActive(id) {
  switch (id) {
    case 'turnstile': return G.badged ? null : { label: 'BADGE IN', act: actBadge };
    case 'desk':
      if (!G.badged) return null;
      if (!G.done.copilot) return { label: 'USE LAPTOP', act: () => openModal('copilot') };
      if (connOpen()) return { label: 'USE LAPTOP', act: () => openModal('conn') };
      if (!G.done.conn) return { label: 'CONNECTIONS OPEN 1:30 PM', enabled: false };
      return null;
    case 'scrum':
      if (!G.badged || G.done.scrum) return null;
      return scrumOpen() ? { label: 'LEAD 10:30 SCRUM', act: () => openModal('scrum') } : G.gm < T_SCRUM_ALERT ? { label: 'SCRUM OPENS 10:15 AM', enabled: false } : null;
    case 'fridge': case 'micro': case 'table': {
      if (!G.badged || G.done.lunch || lunchRing() !== id) return null;
      if (!lunchOpen()) return { label: 'LUNCH OPENS 11:00 AM', enabled: false };
      return { label: ['GRAB MEAL PREP', 'COOK BEEF & RICE', 'EAT BEEF & RICE'][G.lunchStage], act: () => openModal('lunch') };
    }
  }
  return null;
}
function computeCtx() {
  G.ctx = null; if (G.mode !== 'play' || G.modal || G.transition) return;
  if (G.inCar) { G.ctx = { type: 'exit', label: 'EXIT CAR', enabled: Math.hypot(G.car.vx, G.car.vz) < 10, pulse: G.epi ? carInTav() : carInZone() }; return; }
  const f = G.foot;
  if (G.loc === 'ext' && G.epi) {
    if (dist(f.x, f.z, TAV.door.x, TAV.door.z) < TAV.door.r + 1) { G.ctx = carInTav() ? { type: 'enterTav', label: 'MEET ASHLYN', enabled: true, pulse: true } : { type: 'none', label: 'PARK IN THE PINK ZONE FIRST', enabled: false }; return; }
    if (dist(f.x, f.z, G.car.x, G.car.z) < 7.5) G.ctx = { type: 'enterCar', label: 'ENTER CAMRY', enabled: true };
    return;
  }
  if (G.loc === 'ext') {
    if (dist(f.x, f.z, DOOR_RING.x, DOOR_RING.z) < DOOR_RING.r) { G.ctx = carInZone() ? { type: 'enterEY', label: 'ENTER EY OFFICE', enabled: true, pulse: true } : { type: 'none', label: 'PARK IN THE YELLOW ZONE FIRST', enabled: false }; return; }
    if (dist(f.x, f.z, G.car.x, G.car.z) < 7.5) G.ctx = { type: 'enterCar', label: 'ENTER CAMRY', enabled: true };
    return;
  }
  let best = null, bd = 1e9;
  Object.keys(RINGS).forEach(id => { const R = RINGS[id], d = dist(f.x, f.z, R.x, R.z); if (d < R.r) { const a = ringActive(id); if (a && d < bd) { best = a; bd = d; } } });
  if (best) G.ctx = { type: 'ring', label: best.label, enabled: best.enabled !== false, act: best.act, pulse: best.enabled !== false };
}
function doAction() {
  if (G.mode !== 'play' || G.paused) return; const c = G.ctx; if (!c || G.transition) return;
  if (!c.enabled) { Snd.bad(); toast(c.type === 'exit' ? 'SLOW DOWN TO EXIT' : c.label, 1400); return; }
  Snd.click();
  if (c.type === 'exit') exitCar(); else if (c.type === 'enterCar') enterCar(); else if (c.type === 'enterEY') enterOffice(); else if (c.type === 'enterTav') epiScene(); else if (c.type === 'ring') c.act();
}
function exitCar() {
  const c = G.car; G.inCar = false; c.vx = c.vz = 0; Snd.engine(false); Snd.screech(false);
  G.foot.x = c.x + Math.cos(c.h) * 3.8; G.foot.z = c.z - Math.sin(c.h) * 3.8; G.foot.h = c.h; G.foot.vx = G.foot.vz = 0;
  camry.userData.driver.visible = false; camry.userData.tailM.color.setHex(0x661111).convertSRGBToLinear(); camSnap = false;
}
function enterCar() { G.inCar = true; Radio.show(); if (!G.flags.sideHint && !G.badged) { G.flags.sideHint = true; setTimeout(() => G.mode === 'play' && toast('OPTIONAL SIDE JOBS ON THE WAY: COFFEE RUN AND CARPOOL (CYAN RINGS)', 3200), 3400); } camry.userData.driver.visible = true; Snd.tone(220, .1, 'square', .1); Snd.tone(330, .1, 'square', .1, 0, .1); }
function enterOffice() {
  G.transition = true; fade(true);
  setTimeout(() => {
    G.loc = 'int'; ext.visible = false; intr.visible = true; scene.background = new THREE.Color(0x1b2233); scene.fog = null;
    intr.add(matt); G.foot.x = -17; G.foot.z = 8; G.foot.h = Math.PI / 2; G.foot.vx = G.foot.vz = 0; camSnap = true;
    fade(false); G.transition = false; areaCard('EY OFFICE', '210 E COLLEGE AVE'); toast('WELCOME TO EY. BADGE IN AT THE TURNSTILE!', 2600);
  }, 380);
}
function actBadge() {
  G.badged = true; G.done.arrive = true; turnSolid.off = true; turnArm.material = M(0x2cff7a, { emissive: 0x00ff55, emissiveIntensity: .7 }); turnArm.rotation.y = 1.2;
  const rem = Math.max(0, T_DEADLINE - G.gm), bonus = 250 + Math.floor(rem) * 20; G.arriveStr = fmtShort(G.gm);
  addScore(bonus, 'arrive'); if (G.gm < 481) unlock('early'); if (G.gm < T_LATE) unlock('ontime'); popup('BADGED IN ' + G.arriveStr + '  +' + bonus, '#7dff9a'); banner('CLOCKED IN', 'ARRIVED ' + G.arriveStr + '  +$' + bonus, '#7dff9a'); toast('BADGED IN AT ' + G.arriveStr + '. ARRIVAL LOCKED. +' + bonus, 3000);
}

/* ============================ METERS ============================ */
function addToken(d) {
  if (G.tokenLock > 0) return; G.token = clamp(G.token + d, 0, 100); if (G.token >= 100) overheat();
}
function overheat() {
  G.meltdowns++; Snd.zap();
  G.tokenLock = 12; G.token = 100; spawnCoolant();
  toast('TOKEN RATE LIMIT EXCEEDED! FIND AMY JONES\' CREDIT REQUEST!', 3000);
}
function removeCoolant() { if (G.coolant) { intr.remove(G.coolant.mesh); G.coolant = null; } if (amy) amy.mesh.visible = false; }
function spawnCoolant() {
  removeCoolant();
  const spots = [[-22, -14], [-6, 14], [27, -1], [27, 19], [-20, 4], [8, 15], [14, -2]].filter(p => dist(p[0], p[1], 0, -6) > 12);
  const p = spots[Math.floor(Math.random() * spots.length)], g = new THREE.Group();
  g.add(box(2.6, 1.7, .3, M(0xffffff, { emissive: 0xa24bff, emissiveIntensity: .35 }))); g.add(at(box(2.6, .12, .34, 0xa24bff), 0, .4, 0)); g.add(at(box(.9, .5, .36, M(0xffe600)), 0, -.2, 0));
  const halo = new THREE.Mesh(new THREE.RingGeometry(1.8, 2.2, 20), new THREE.MeshBasicMaterial({ color: lin(0xc07bff), side: THREE.DoubleSide })); halo.rotation.x = Math.PI / 2; g.add(halo);
  markShadows(g); g.position.set(p[0], 2.6, p[1]); intr.add(g); G.coolant = { mesh: g, x: p[0], z: p[1] };
  if (amy) { amy.x = p[0] + (p[0] > 0 ? -2.4 : 2.4); amy.z = p[1]; amy.mesh.position.set(amy.x, 0, amy.z); amy.mesh.visible = true; }
  if (G.modal) closeModal();
}

/* ============================ MODALS ============================ */
const MODALS = { copilot: 'm-copilot', scrum: 'm-scrum', conn: 'm-conn', lunch: 'm-lunch' };
const OCTO = '<svg viewBox="0 0 64 64"><g fill="#ff5a5a"><circle cx="32" cy="30" r="17"/><path d="M18 18 L16 4 L28 14Z M46 18 L48 4 L36 14Z"/><path d="M20 44 Q12 56 8 52 M28 47 Q26 60 20 58 M36 47 Q38 60 44 58 M44 44 Q52 56 56 52" stroke="#ff5a5a" stroke-width="5" fill="none" stroke-linecap="round"/></g><circle cx="25" cy="30" r="4" fill="#fff"/><circle cx="39" cy="30" r="4" fill="#fff"/><circle cx="25" cy="31" r="2" fill="#000"/><circle cx="39" cy="31" r="2" fill="#000"/></svg>';
['cp-lock', 'cn-lock'].forEach(id => { $(id).innerHTML = OCTO + '<h3>TOKEN RATE LIMIT EXCEEDED</h3><div class="count">12</div><p>Laptop locked. Close it and sprint to the floating Credit Request from Amy Jones to replenish your tokens and credits!</p>'; });
function openModal(name) {
  if (G.modal) return; G.modal = name; document.body.classList.add('modal-open'); $(MODALS[name]).classList.remove('hidden');
  if (name === 'copilot' || name === 'conn') { G.sitting = true; G.foot.x = 0; G.foot.z = -7.1; G.foot.h = Math.PI; G.foot.vx = G.foot.vz = 0; G.pose = 'sit'; }
  if (name === 'scrum') { G.foot.x = 23; G.foot.z = -7.6; G.foot.h = Math.PI; G.foot.vx = G.foot.vz = 0; G.pose = 'idle'; G.scrumActive = true; scrumStart(); }
  if (name === 'copilot') { cp.card = null; cp.gap = .2; $('cp-count').textContent = G.copilotCount; $('cp-fill').style.width = G.copilotCount / QUOTA * 100 + '%'; }
  if (name === 'conn') connRender();
  if (name === 'lunch') lunchOpenUI();
}
function closeModal() {
  if (!G.modal) return; Object.values(MODALS).forEach(id => $(id).classList.add('hidden'));
  document.body.classList.remove('modal-open'); G.modal = null; G.sitting = false; G.pose = 'idle'; G.scrumActive = false; cp.card = null;
}

/* ---- Copilot approval spree ---- */
$('cp-count').nextSibling.textContent = '/' + QUOTA;
const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
const CONTENT = window.MGS_CONTENT || {};
const VALID = CONTENT.copilotValid || [['Rename variable for clarity', '- let x = getRate();\n+ let hourlyRate = getRate();']];
const TRAPS = CONTENT.copilotTraps || [['DROP TABLE production_clients', '+ DROP TABLE production_clients;']];
const cp = { card: null, t: 0, limit: 3.4, gap: .2 };
function cpShow() {
  const r = RUN.cpRng, trap = r() < .2, pool = trap ? TRAPS : VALID; let it = pool[Math.floor(r() * pool.length)];
  if (cp.prev === it) it = pool[(pool.indexOf(it) + 1) % pool.length]; cp.prev = it;
  cp.card = { trap, it }; cp.limit = cp.t = Math.max(2.3, 3.7 - G.copilotCount * .07);
  const el = $('cp-card'); el.className = 'card'; el.style.animation = 'none'; void el.offsetWidth; el.style.animation = '';
  $('cp-title').textContent = it[0];
  $('cp-diff').innerHTML = it[1].split('\n').map(l => '<span class="' + (l[0] === '+' ? 'add' : l[0] === '-' ? 'del' : '') + '">' + esc(l) + '</span>').join('\n');
}
function cpAnswer(approve) {
  if (G.tokenLock > 0 || !cp.card || G.modal !== 'copilot') return; const c = cp.card; G.lastTap = G.t; Snd.click();
  if (approve) {
    if (c.trap) { addToken(35); popup('HALLUCINATION MERGED! +35% TOKENS', '#ff5a5a'); Snd.bad(); }
    else { addToken(8); G.copilotCount++; addScore(40); Snd.good(); }
  } else if (c.trap) { G.copilotCount++; addScore(40); popup('NICE CATCH!', '#7dff9a'); Snd.good(); }
  else { popup('Perfectly good PR rejected...', '#ffb3b3'); Snd.bad(); }
  cp.card = null; cp.gap = .22; $('cp-card').classList.add('hidden'); $('cp-count').textContent = G.copilotCount; $('cp-fill').style.width = G.copilotCount / QUOTA * 100 + '%';
  if (G.copilotCount >= QUOTA) { G.done.copilot = true; addScore(500, 'obj'); popup('COPILOT QUOTA COMPLETE +500', '#7dff9a'); banner('OBJECTIVE COMPLETE', 'COPILOT QUOTA  +$500', '#c78bff'); Snd.fanfare && Snd.good(); closeModal(); toast('COPILOT APPROVAL QUOTA COMPLETE!', 2600); }
}
function cpUpdate(dt) {
  if (G.modal !== 'copilot' || G.tokenLock > 0) return;
  if (cp.card) { cp.t -= dt; $('cp-timer').style.width = Math.max(0, cp.t / cp.limit * 100) + '%'; if (cp.t <= 0) { cp.card = null; cp.gap = .3; $('cp-card').classList.add('hidden'); } }
  else { cp.gap -= dt; if (cp.gap <= 0) { $('cp-card').classList.remove('hidden'); cpShow(); } }
}
$('cp-approve').addEventListener('pointerdown', e => { e.preventDefault(); cpAnswer(true); });
$('cp-reject').addEventListener('pointerdown', e => { e.preventDefault(); cpAnswer(false); });
$('cp-close').addEventListener('pointerdown', e => { e.preventDefault(); closeModal(); });

/* ---- Backup Scrum Facilitator ---- */
let SCRUM = [];   // three rounds, picked per shift from content.js
const sc = { round: 0, t: 4, strikes: 0, busy: false };
function scrumStart() { sc.round = 0; sc.strikes = 0; sc.busy = false; Snd.alert(); scrumShow(); }
function scrumShow() {
  const r = SCRUM[sc.round]; sc.t = 4; sc.busy = false;
  $('sc-round').textContent = 'ROUND ' + (sc.round + 1) + '/3'; $('sc-who').textContent = r.who; $('sc-text').textContent = '"' + r.say + '"';
  $('sc-lives').textContent = 'PATIENCE: ' + '●'.repeat(3 - sc.strikes) + '○'.repeat(sc.strikes);
  const opts = [{ t: r.ok, ok: true }, { t: r.bad[0] }, { t: r.bad[1] }].sort(() => Math.random() - .5), box_ = $('sc-options'); box_.innerHTML = '';
  opts.forEach((o, i) => { const b = document.createElement('button'); b.innerHTML = '<span class="kh num">' + (i + 1) + '</span>'; b.appendChild(document.createTextNode(o.t));
    b._pick = () => scrumPick(o.ok, b); b.addEventListener('pointerdown', e => { e.preventDefault(); b._pick(); }); box_.appendChild(b); });
}
function scrumPick(ok, btn) {
  if (sc.busy) return; Snd.click();
  if (ok) { sc.busy = true; Snd.good(); sc.round++; if (sc.round >= 3) { scrumWin(); return; } setTimeout(() => { if (G.modal === 'scrum') scrumShow(); }, 350); }
  else { btn.classList.add('wrong'); Snd.bad(); scrumStrike(); }
}
function scrumStrike() {
  sc.strikes++; G.counts.scrumStrikes++; if (sc.strikes >= 3) { toast('STANDUP DERAILED! (-5 MIN) TRY AGAIN', 2600); G.gm += 5; closeModal(); return; }
  if (!sc.busy) { sc.busy = true; setTimeout(() => { if (G.modal === 'scrum') scrumShow(); }, 400); }
}
function scrumWin() {
  G.done.scrum = true; addScore(1000, 'obj'); if (!G.counts.scrumStrikes) unlock('scrum'); popup('BACKUP SCRUM FACILITATOR: COMPLETE +1000', '#7dff9a'); banner('OBJECTIVE COMPLETE', 'BACKUP SCRUM FACILITATOR  +$1,000', '#7be8ff'); Snd.coin(); Snd.ding(); closeModal(); toast('BACKUP SCRUM FACILITATOR: COMPLETE', 2600);
}
function scrumUpdate(dt) {
  if (G.modal !== 'scrum' || sc.busy) return; sc.t -= dt; $('sc-timer').style.width = Math.max(0, sc.t / 4 * 100) + '%';
  if (sc.t <= 0) { Snd.bad(); sc.busy = false; scrumStrike(); }
}

/* ---- Mandatory Ground Beef & Rice ---- */
const lu = { heat: 0, eat: 0, heatT: 0 };
const LU = [
  { title: 'BREAKROOM FRIDGE', text: 'Matt\'s meal prep container is in the stainless steel fridge. Grab it before the macros run out.', btn: 'GRAB MEAL PREP', bar: false },
  { title: 'INDUSTRIAL MICROWAVE', text: 'Heat the ground beef and rice to sizzling perfection. Tap fast!', btn: 'HEAT BEEF & RICE', bar: true },
  { title: 'BREAKROOM TABLE', text: 'Consume the macros. All of them.', btn: 'CONSUME MACROS', bar: true }
];
function lunchOpenUI() {
  const s = LU[G.lunchStage]; $('lu-title').textContent = s.title; $('lu-text').textContent = s.text; $('lu-btn-t').textContent = s.btn;
  $('lu-fill').parentElement.style.visibility = s.bar ? 'visible' : 'hidden'; lu.heat = lu.eat = 0; $('lu-fill').style.width = '0%';
  if (G.lunchStage === 2) { G.sitting = true; G.foot.x = 20; G.foot.z = 9.7; G.foot.h = 0; G.foot.vx = G.foot.vz = 0; G.pose = 'eat'; }
}
$('lu-btn').addEventListener('pointerdown', e => { e.preventDefault(); luPress(); });
function luPress() {
  if (G.modal !== 'lunch') return; Snd.click();
  if (G.lunchStage === 0) { G.lunchStage = 1; popup('MEAL PREP ACQUIRED', '#ffe600'); closeModal(); toast('GOT THE MEAL PREP. WALK TO THE MICROWAVE.', 2400); }
  else if (G.lunchStage === 1) {
    lu.heat = Math.min(100, lu.heat + 6); $('lu-fill').style.width = lu.heat + '%'; Snd.tone(300 + lu.heat * 5, .05, 'sawtooth', .05);
    if (lu.heat >= 100) { G.lunchStage = 2; Snd.ding(); popup('SIZZLING!', '#ff9a3c'); closeModal(); toast('PERFECTLY HEATED. EAT AT THE BREAKROOM TABLE.', 2600); }
  } else {
    lu.eat = Math.min(100, lu.eat + 9); $('lu-fill').style.width = lu.eat + '%'; Snd.chew();
    G.hunger = Math.min(100, Math.max(G.hunger, lu.eat));
    if (lu.eat >= 100) { G.lunchStage = 3; G.done.lunch = true; G.hunger = 100; G.buff = true; addScore(1000, 'obj'); if (G.gm <= 690) unlock('lunch'); $('portrait').classList.add('gold'); popup('CLEAN BULK UNLOCKED +1000', '#ffd23a'); banner('OBJECTIVE COMPLETE', 'BEEF &amp; RICE CONSUMED  +$1,000', '#ffcf4a'); Snd.coin(); Snd.ding(); closeModal(); toast('MANDATORY BEEF & RICE: CONSUMED. CLEAN BULK ACTIVE!', 3000); }
  }
}
$('lu-close').addEventListener('pointerdown', e => { e.preventDefault(); closeModal(); });
setInterval(() => { if (!G.paused && G.modal === 'lunch' && G.lunchStage === 1 && lu.heat < 100) { lu.heat = Math.max(0, lu.heat - 3); $('lu-fill').style.width = lu.heat + '%'; } }, 250);

/* ---- EY Christmas Connections ---- */
let CGROUPS = [];   // four groups, picked per shift from content.js
const CCOLORS = ['#ffd23a', '#7bd6ff', '#8ee08e', '#d9a6ff'];
const cn = { solved: [], sel: [], tiles: [] };
function connRender() {
  const left = CGROUPS.map((g, i) => ({ g, i })).filter(o => !cn.solved.includes(o.i));
  if (!cn.tiles.length || cn.tiles.some(t => cn.solved.includes(t.g))) cn.tiles = left.flatMap(o => o.g.items.map(t => ({ t, g: o.i }))).sort(() => Math.random() - .5);
  $('cn-solved').innerHTML = cn.solved.map(i => '<div class="grp" style="background:' + CGROUPS[i].color + '">' + CGROUPS[i].name + '<small>' + CGROUPS[i].items.join(' / ') + '</small></div>').join('');
  const grid = $('cn-grid'); grid.innerHTML = '';
  cn.tiles.forEach(o => { const b = document.createElement('button'); b.textContent = o.t; if (cn.sel.includes(o)) b.className = 'sel';
    b.addEventListener('pointerdown', e => { e.preventDefault(); connPick(o, b); }); grid.appendChild(b); });
  $('cn-count').textContent = cn.solved.length; $('cn-fill').style.width = cn.solved.length / 4 * 100 + '%';
}
function connPick(o, b) {
  if (G.tokenLock > 0) return; Snd.click(); const i = cn.sel.indexOf(o);
  if (i >= 0) { cn.sel.splice(i, 1); connRender(); return; }
  if (cn.sel.length >= 4) return; cn.sel.push(o); connRender(); if (cn.sel.length < 4) return;
  const g = cn.sel[0].g, ok = cn.sel.every(s => s.g === g);
  if (ok) { cn.solved.push(g); cn.tiles = cn.tiles.filter(t => t.g !== g); cn.sel = []; addScore(50); addToken(6); Snd.good(); $('cn-msg').textContent = 'CONNECTED: ' + CGROUPS[g].name; connRender();
    if (cn.solved.length >= 4) { G.done.conn = true; addScore(750, 'obj'); if (!G.counts.connWrong) unlock('conn'); popup('EY CHRISTMAS CONNECTIONS COMPLETE +750', '#7dff9a'); banner('OBJECTIVE COMPLETE', 'CHRISTMAS CONNECTIONS  +$750', '#7dff9a'); Snd.ding(); closeModal(); toast('CHRISTMAS CONNECTIONS: COMPLETE!', 2600); } }
  else {
    const counts = {}; cn.sel.forEach(s => counts[s.g] = (counts[s.g] || 0) + 1); const one = Object.values(counts).some(v => v === 3);
    $('cn-msg').textContent = one ? 'ONE AWAY...' : 'NOT A GROUP. +4% TOKENS'; Snd.bad(); addToken(4); G.counts.connWrong++;
    [...$('cn-grid').children].forEach(el => { if (el.classList.contains('sel')) { el.classList.add('shake'); } });
    setTimeout(() => { cn.sel = []; if (G.modal === 'conn') connRender(); }, 380);
  }
}
$('cn-close').addEventListener('pointerdown', e => { e.preventDefault(); closeModal(); });


/* ---- Random event: a call from Ashlyn at RailHouse Tavern ---- */
const call = { state: null, t: 0, ringT: 0, hideT: 0 };   // state: 'ringing' -> 'asking' -> 'done'
const CALL_MISS_AFTER = 20;                                 // real seconds of ringing before it goes to voicemail
function callUI(html, buttons) {
  const box_ = $('m-call'); box_.classList.remove('hidden');
  $('call-body').innerHTML = html; const bx = $('call-btns'); bx.innerHTML = '';
  buttons.forEach(b => { const el = document.createElement('button'); el.className = 'gbtn wide ' + b.cls; el.innerHTML = b.t + (b.k ? '<span class="kh">' + b.k + '</span>' : '');
    el._fn = b.fn; el.dataset.key = b.k || ''; el.addEventListener('pointerdown', e => { e.preventDefault(); e.stopPropagation(); b.fn(); }); bx.appendChild(el); });
}
function ringTone() { Snd.tone(1320, .12, 'square', .1); Snd.tone(990, .12, 'square', .1, 0, .16); Snd.tone(1320, .12, 'square', .1, 0, .5); Snd.tone(990, .12, 'square', .1, 0, .66); }
function startCall() {
  call.state = 'ringing'; call.t = 0; call.ringT = 0; ringTone();
  callUI('<div class="phone">&#9742;</div><h3>INCOMING CALL</h3><p class="who">Ashlyn</p><p class="sub">RailHouse Tavern</p>',
    [{ t: 'DECLINE', cls: 'red', k: 'N', fn: callVoicemail }, { t: 'ANSWER', cls: 'green', k: 'Y', fn: callAnswer }]);
  $('m-call').classList.add('ringing');
}
function updateCall(dt) {
  if (call.hideT > 0) { call.hideT -= dt; if (call.hideT <= 0) $('m-call').classList.add('hidden'); }
  if (call.state !== 'ringing') return;
  call.t += dt; call.ringT += dt; if (call.ringT >= 1.8) { call.ringT = 0; ringTone(); }
  if (call.t >= CALL_MISS_AFTER) callVoicemail(true);
}
function callAnswer() {
  if (call.state !== 'ringing') return; call.state = 'asking'; $('m-call').classList.remove('ringing'); Snd.click();
  callUI('<p class="who">Ashlyn &middot; RailHouse Tavern</p><div class="bubble"><p>"Hey Matt, it\'s Ashlyn from RailHouse Tavern! I was wondering... would you want to go out on a date with me?"</p></div>',
    [{ t: 'DECLINE', cls: 'red', k: 'N', fn: () => callChoice(false) }, { t: 'ACCEPT', cls: 'green', k: 'Y', fn: () => callChoice(true) }]);
}
function callVoicemail(missed) {
  if (call.state !== 'ringing') return; call.state = 'done'; $('m-call').classList.remove('ringing'); Snd.click();
  G.date = 'missed'; G.dateScore = 0;
  callUI('<div class="phone">&#9742;</div><h3>' + (missed === true ? 'MISSED CALL' : 'SENT TO VOICEMAIL') + '</h3><p class="who">Ashlyn</p><p class="sub">RailHouse Tavern. Maybe another time.</p>', []);
  call.hideT = 2.2;
}
function callChoice(yes) {
  if (call.state !== 'asking') return; call.state = 'done';
  G.date = yes ? 'yes' : 'no'; G.dateScore = yes ? 300 : 150; addScore(G.dateScore, 'other'); Snd.good();
  callUI(yes ? '<p class="who">Matt</p><div class="bubble"><p>"Absolutely. I\'d love to."</p></div><p class="sub">Ashlyn: "Great, it\'s a date!"</p>'
             : '<p class="who">Matt</p><div class="bubble"><p>"Thanks so much for asking, but I\'m going to have to pass. Take care!"</p></div><p class="sub">Ashlyn: "No worries, you too!"</p>', []);
  popup(yes ? 'DATE WITH ASHLYN: ACCEPTED +300' : 'POLITELY DECLINED +150', yes ? '#ff9ad5' : '#ffe600');
  call.hideT = 3;
}

/* ============================ FAST FORWARD ============================ */
function ffTarget() {
  if (G.mode !== 'play' || G.loc !== 'int' || !G.badged || G.modal || G.tokenLock > 0) return null;
  if (!G.done.copilot || scrumOpen() || lunchOpen() || connOpen()) return null;
  const c = []; if (!G.done.scrum && G.gm < T_SCRUM_ALERT) c.push(T_SCRUM_ALERT); if (!G.done.lunch && G.gm < T_LUNCH) c.push(T_LUNCH); if (!G.done.conn && G.gm < T_CONN) c.push(T_CONN);
  return c.length ? Math.min(...c) : null;
}
$('ff-btn').addEventListener('pointerdown', e => { e.preventDefault(); fastForward(); });
function fastForward() {
  const t = ffTarget(); if (t == null) return; const bonus = Math.round((t - G.gm) * 3); G.gm = t; G.ffUsed++; addScore(bonus, 'time');
  popup('FAST-FORWARD +' + bonus, '#ffe600'); Snd.ding(); toast('FAST-FORWARDED TO ' + fmtShort(t), 1800);
}


/* ============================ SIDE JOBS (optional, on the morning commute) ============================
   Coffee run: roll slowly through the Capital Brew drive-thru, then get four cold brews to the EY lot. Every hard crash spills one.
   Carpool: stop at the bus stop for a coworker and drop them at EY. Crashes cost points and earn complaints. */
const SIDE = {
  coffee: { key: 'coffee', name: 'COFFEE RUN', x: 196, z: -120, r: 7, maxSp: 9, state: 'open', cups: 4, spillT: 0 },
  carpool: { key: 'carpool', name: 'CARPOOL', x: 380, z: -284, r: 7, maxSp: 4, state: 'open', bumps: 0, who: null, ped: null }
};
const DEFAULT_RIDERS = [{ name: 'DANA', team: 'AUDIT', hi: 'You are a lifesaver. The bus is 40 minutes late.', bump: ['My latte!', 'Is that how they drive in Southwood?'], near: ['That was CLOSE.', 'I saw my whole career flash before my eyes.'], bye: 'Same time tomorrow? I will bring donuts.' }];
function sideJobs() { return [SIDE.coffee, SIDE.carpool]; }
function buildSide() {
  sideJobs().forEach(j => {
    const ring = new THREE.Mesh(new THREE.RingGeometry(j.r - 1.2, j.r, 32), new THREE.MeshBasicMaterial({ color: lin(0x7be8ff), transparent: true, opacity: .7, side: THREE.DoubleSide, depthWrite: false }));
    ring.rotation.x = -Math.PI / 2; ring.position.set(j.x, .22, j.z); ext.add(ring); j.ring = ring;
    const tag = nameTag(j.name, '#0d3b4a', '#7be8ff'); tag.position.set(j.x, 6, j.z); tag.scale.set(7, 1.75, 1); ext.add(tag); j.tag = tag;
  });
  const ped = buildPerson(0x3a6ee0, 0x2a2f3a, true); ped.position.set(SIDE.carpool.x - .6, 0, -289.6); ext.add(ped);
  markShadows(ped); mergeStatic(ped, new Set([ped.userData.lL, ped.userData.lR]), 1e6); SIDE.carpool.ped = ped;
}
function setupSide(rng) {
  const riders = (CONTENT.carpool && CONTENT.carpool.length ? CONTENT.carpool : DEFAULT_RIDERS);
  const who = SIDE.carpool.who = riders[Math.floor(rng() * riders.length)];
  const p = SIDE.carpool.ped; if (p.userData.tag) p.remove(p.userData.tag);
  p.userData.tag = nameTag(who.name + ' · ' + who.team, '#0d3b4a', '#ffffff'); p.userData.tag.scale.set(6, 1.5, 1); p.add(p.userData.tag);
}
const pickLine = a => Array.isArray(a) ? a[Math.floor(Math.random() * a.length)] : a;
function sideStart(j) {
  j.state = 'active'; Snd.coin();
  if (j.key === 'coffee') { j.cups = 4; popup('4 COLD BREWS ON BOARD', '#7be8ff'); toast('SIDE JOB: GET 4 COLD BREWS TO EY. EVERY CRASH SPILLS ONE!', 3000); say('Four cold brews for the team. Do not spill.', 2.6); }
  else { j.bumps = 0; j.ped.visible = false; popup(j.who.name + ' HOPPED IN', '#7be8ff'); toast('SIDE JOB: DRIVE ' + j.who.name + ' TO EY. SMOOTH RIDE = BONUS!', 3000); say(j.who.name + ': "' + j.who.hi + '"', 3.2); }
}
function sideFinish(j) {
  j.state = 'done'; let pts, sub;
  if (j.key === 'coffee') { pts = j.cups * 75 + (j.cups === 4 ? 150 : 0); sub = 'COFFEE RUN  ' + j.cups + '/4 CUPS' + (j.cups === 4 ? '  ·  NOT A DROP SPILLED' : ''); }
  else { const smooth = j.bumps === 0; pts = Math.max(100, 300 - j.bumps * 50) + (smooth ? 100 : 0); sub = 'CARPOOL' + (smooth ? '  ·  SMOOTH RIDE' : '  ·  ' + j.bumps + ' BUMP' + (j.bumps > 1 ? 'S' : '')); say(j.who.name + ': "' + j.who.bye + '"', 3); }
  addScore(pts, 'side'); G.counts.side = (G.counts.side || 0) + 1; popup('SIDE JOB +' + pts, '#7be8ff');
  banner('SIDE JOB COMPLETE', sub + '  +$' + pts, '#7be8ff');
  if (SIDE.coffee.state === 'done' && SIDE.carpool.state === 'done') unlock('side');
}
let sideSayT = 0;
function sideReact(ev) {
  const cf = SIDE.coffee, cp_ = SIDE.carpool;
  if (ev === 'crash') {
    if (cf.state === 'active' && G.t - cf.spillT > 1) { cf.spillT = G.t; cf.cups--; Snd.noise(.3, .2, 1200);
      if (cf.cups > 0) popup('SPILLED A COLD BREW  ' + cf.cups + '/4', '#ff8a4c');
      else { cf.state = 'failed'; toast('ALL FOUR COLD BREWS ARE ON THE FLOOR MATS. SIDE JOB LOST.', 2800); } }
    if (cp_.state === 'active') { cp_.bumps++; if (G.t - sideSayT > 2) { sideSayT = G.t; say(cp_.who.name + ': "' + pickLine(cp_.who.bump) + '"', 2.4); } }
  } else if (ev === 'near' && cp_.state === 'active' && G.t - sideSayT > 5 && Math.random() < .6) { sideSayT = G.t; say(cp_.who.name + ': "' + pickLine(cp_.who.near) + '"', 2.4); }
}
function updateSide() {
  const live = G.loc === 'ext' && !G.epi && !G.badged, c = G.car, sp = Math.hypot(c.vx, c.vz);
  sideJobs().forEach(j => {
    const show = live && j.state === 'open'; j.ring.visible = j.tag.visible = show;
    if (show) { j.ring.material.opacity = .45 + .3 * Math.sin(G.t * 4); j.tag.position.y = 6 + Math.sin(G.t * 2.5) * .4;
      if (G.inCar && dist(c.x, c.z, j.x, j.z) < j.r) { if (sp < j.maxSp) sideStart(j); else if (!j.hinted) { j.hinted = true; toast(j.key === 'coffee' ? 'SLOW DOWN TO GRAB THE COFFEE ORDER' : 'STOP TO PICK UP ' + j.who.name, 1800); } } }
    if (j.state === 'active' && G.inCar && carInZone() && sp < 4) sideFinish(j);
    if (j.state === 'active' && G.badged) j.state = 'failed';
  });
  if (SIDE.carpool.ped) SIDE.carpool.ped.visible = SIDE.carpool.state === 'open' && G.loc === 'ext';
  // HUD line for the job in progress
  const a = sideJobs().filter(j => j.state === 'active').map(j => j.key === 'coffee' ? 'COFFEE ' + j.cups + '/4 CUPS' : 'RIDER: ' + j.who.name + (j.bumps ? ' (' + j.bumps + ' BUMP' + (j.bumps > 1 ? 'S' : '') + ')' : ''));
  setCls($('side'), 'hidden', !a.length); if (a.length) setText('side', 'SIDE JOB  ·  ' + a.join('  ·  '));
}


/* ============================ WEATHER ============================
   Each shift gets a seeded Florida forecast: maybe morning showers on the commute, maybe an afternoon thunderstorm
   that is still going for date night. Rain darkens the sky, pulls the fog in, wets the roads (less grip, darker asphalt,
   spray), switches on lamps and headlights, and storms bring lightning and thunder. */
const WX = { am: 0, pm: 0, pmAt: 999, rain: 0, wet: 0, storm: 0, flash: 0, bolt: 8, said: {} };
const ROADMATS = [];   // asphalt materials, darkened and made glossy when the roads are wet / at night
function updateRoadSurface() {
  const wk = Math.round(WX.wet * 20) / 20;
  const nk = Math.round(Math.max(nightGlow(G.gm), WX.rain * .6) * 20) / 20;
  const key = wk + '|' + nk;
  if (key === WX.rk) return; WX.rk = key;
  const gloss = Math.max(wk, nk * .45), rough = lerp(.95, .13, gloss), metal = lerp(0, .28, gloss), envI = lerp(.2, 1.55, gloss);
  ROADMATS.forEach(m => {
    m.color.setHex(0xffffff).convertSRGBToLinear().lerp(_wxRoad, wk);
    m.roughness = rough; m.metalness = metal; m.envMapIntensity = envI;
  });
}
function setupWeather(rng) {
  const a = rng(), b = rng(), c = rng(), d = rng();
  WX.am = a < .4 ? .55 + d * .45 : 0; WX.pm = b < .5 ? 1 : 0; WX.pmAt = 870 + Math.floor(c * 4) * 30;   // 2:30, 3:00, 3:30 or 4:00 PM
  if (SET.weather === 'clear') WX.am = WX.pm = 0;
  if (SET.weather === 'rain') { WX.am = 1; WX.pm = 1; WX.pmAt = 840; }
  WX.rain = WX.wet = 0; WX.said = {};
}
function rainAt(gm) {
  if (G.mode !== 'play') return 0;
  let r = 0;
  if (WX.am) r = Math.max(r, WX.am * clamp((508 - gm) / 18, 0, 1));                    // morning showers clear up around 8:20
  if (WX.pm) r = Math.max(r, clamp((gm - WX.pmAt) / 20, 0, 1) * (gm > 1095 ? .75 : 1));
  if (SET.weather === 'rain') r = Math.max(r, .8);
  return r;
}
function forecastText() {
  if (SET.weather === 'rain') return 'FORECAST: RAIN ALL DAY. DRIVE CAREFULLY.';
  const pm = WX.pm ? 'THUNDERSTORMS FROM ' + fmtShort(WX.pmAt) : '';
  if (WX.am && WX.pm) return 'FORECAST: MORNING SHOWERS, ' + pm + '.';
  if (WX.am) return 'FORECAST: MORNING SHOWERS, CLEARING BY 8:30.';
  if (WX.pm) return 'FORECAST: SUNNY, THEN ' + pm + '.';
  return 'FORECAST: SUNNY AND HUMID ALL DAY.';
}
const RAIN_N = 900, rainPos = new Float32Array(RAIN_N * 6), drops = [];
const rainGeo = new THREE.BufferGeometry(); rainGeo.setAttribute('position', new THREE.BufferAttribute(rainPos, 3));
const rainMesh = new THREE.LineSegments(rainGeo, new THREE.LineBasicMaterial({ color: 0xd6e4ff, transparent: true, opacity: .55, depthWrite: false }));
rainMesh.frustumCulled = false; rainMesh.visible = false; scene.add(rainMesh);
for (let i = 0; i < RAIN_N; i++) drops.push({ x: rr(-45, 45), y: rr(0, 34), z: rr(-45, 45), v: rr(48, 62) });
const _wxGrey = lin(0x7d8797), _wxZen = lin(0x4f5868), _wxRoad = lin(0x9aa2ae);
function updateWeather(dt) {
  const tgt = rainAt(G.gm); WX.rain += (tgt - WX.rain) * damp(.6, dt);
  WX.wet += ((WX.rain > .12 ? 1 : 0) - WX.wet) * damp(WX.rain > .12 ? .5 : .03, dt);   // roads soak quickly and dry slowly
  WX.storm = WX.pm && G.gm > WX.pmAt + 10 && WX.rain > .6 ? 1 : 0;
  const out = G.loc === 'ext', r = WX.rain;
  // particles around the player
  rainMesh.visible = out && r > .02;
  if (rainMesh.visible) {
    const n = Math.floor(RAIN_N * Math.min(1, r * 1.1)), cx = camLook.x, cz = camLook.z, wind = 6 + 8 * WX.storm, len = 1.7;
    for (let i = 0; i < n; i++) { const d = drops[i]; d.y -= d.v * dt; d.x += wind * dt;
      if (d.y < 0) { d.y += 34; d.x = rr(-45, 45); d.z = rr(-45, 45); } if (d.x > 45) d.x -= 90;
      const o = i * 6, x = cx + d.x, z = cz + d.z; rainPos[o] = x; rainPos[o + 1] = d.y; rainPos[o + 2] = z; rainPos[o + 3] = x - wind * .03; rainPos[o + 4] = d.y + len; rainPos[o + 5] = z; }
    rainGeo.setDrawRange(0, n * 2); rainGeo.attributes.position.needsUpdate = true; rainMesh.material.opacity = .25 + .35 * r;
  }
  // wet asphalt and road spray
  updateRoadSurface();
  if (out && G.inCar && WX.wet > .4) { const c = G.car, sp = Math.hypot(c.vx, c.vz); WX.sprayT = (WX.sprayT || 0) - dt;
    if (sp > 14 && WX.sprayT <= 0) { WX.sprayT = .09; puff(c.x - Math.sin(c.h) * 2.6 + rr(-.9, .9), c.z - Math.cos(c.h) * 2.6 + rr(-.9, .9), true); } }
  // lightning and thunder
  if (WX.storm && !reduceMotion()) { WX.bolt -= dt; if (WX.bolt <= 0) { WX.bolt = rr(7, 16); WX.flash = 1; Snd.thunder(rr(.3, 1.6), out ? .55 : .3); } }
  else if (WX.storm) { WX.bolt -= dt; if (WX.bolt <= 0) { WX.bolt = rr(9, 18); Snd.thunder(0, out ? .45 : .25); } }
  if (WX.flash > 0) { WX.flash = Math.max(0, WX.flash - dt * 4.5); }
  const fl = WX.flash > 0 ? (WX.flash > .55 || (WX.flash > .2 && WX.flash < .35) ? WX.flash : 0) : 0;
  const fo = out ? (fl * .35).toFixed(2) : (fl * .15).toFixed(2); if (hc.flash !== fo) { hc.flash = fo; $('flash').style.opacity = fo; }
  Snd.rain(r, !out);
  // announcements
  if (WX.am && !WX.said.am && G.gm < 500) { WX.said.am = true; }
  if (WX.pm && !WX.said.pm && G.gm >= WX.pmAt) { WX.said.pm = true; toast(out ? 'THUNDERSTORM ROLLING IN. ROADS ARE GETTING SLICK!' : 'THUNDERSTORM OVER DOWNTOWN. GOOD DAY TO BE INDOORS.', 3000); }
  if (out && G.inCar && WX.wet > .5 && !WX.said.wet) { WX.said.wet = true; toast('WET ROADS: LESS GRIP, LONGER BRAKING', 2400); }
  // HUD readout: conditions and temperature
  const temp = Math.round(lerp(71, 93, clamp((G.gm - 450) / 420, 0, 1)) - clamp((G.gm - 960) / 140, 0, 1) * 8 - r * 9);
  setText('wx', (WX.storm ? 'T-STORM' : r > .15 ? 'RAIN' : G.gm > 1060 ? 'CLEAR' : 'SUNNY') + '  ' + temp + '\u00b0F');
}
function weatherSky() {   // called from updateSky: grey out the sky and the light when it rains
  const r = WX.rain; if (r <= .001 && !WX.flash) return;
  skyCol.lerp(_wxGrey, r * .62); zenCol.lerp(_wxZen, r * .72);
  hemi.intensity *= 1 - .28 * r; sun.intensity *= 1 - .6 * r;
  if (WX.flash > 0) hemi.intensity += WX.flash * (reduceMotion() ? .3 : 1.1);
}

/* ============================ SHIFT SETUP (Daily Shift / Free Play) ============================ */
function setupRun(mode) {
  RUN.mode = mode; RUN.key = mode === 'daily' ? todayKey() : null;
  const seed = mode === 'daily' ? hashStr('mgs-daily|' + RUN.key) : (Math.random() * 4294967296) >>> 0;
  RUN.rng = mkRng(seed); RUN.cpRng = mkRng(seed ^ 0x9e3779b9); const r = RUN.rng;
  const chosen = [], seen = new Set();
  for (const g of shuffled(CONTENT.connections || [], r)) {
    if (chosen.length >= 4) break; const k = (g.items || []).map(t => t.toLowerCase());
    if (k.length !== 4 || k.some(t => seen.has(t))) continue; k.forEach(t => seen.add(t)); chosen.push(g);
  }
  CGROUPS = chosen.map((g, i) => ({ name: g.name, items: g.items.slice(), color: CCOLORS[i] }));
  SCRUM = shuffled((CONTENT.standup || []).filter(q => q.ok && q.bad && q.bad.length >= 2), r).slice(0, 3);
  G.callAt = 560 + r() * 220;                          // 9:20 AM - 1:00 PM, always before the day can end
  buildRunCollectibles(r); setupSide(r); setupWeather(r);
}
const loadDaily = () => store.get('mgs-daily', {});

/* ============================ ACHIEVEMENTS ============================ */
const ACH = [
  ['early', 'EARLY BIRD', 'Badge in by 8:00 AM'],
  ['ontime', 'PUNCTUAL', 'Badge in by 8:30 AM'],
  ['speed', 'SPEED COMMUTER', 'Park at EY within 50 seconds of clocking in'],
  ['cones', 'CONE ZONE', 'Launch 30 traffic cones in one shift'],
  ['drift', 'CAPITOL DRIFT KING', 'Land 3 Capitol drifts in one shift'],
  ['badges', 'BADGE HUNTER', 'Find every Golden EY Badge in one shift'],
  ['hoarder', 'COMPLETIONIST', 'Grab every pickup in one shift'],
  ['cool', 'COOL HEAD', 'Finish without ever hitting 100% Copilot tokens'],
  ['scrum', 'FLAWLESS FACILITATOR', 'Run standup without losing any patience'],
  ['conn', 'PERFECT CONNECTIONS', 'Solve Connections with no wrong guesses'],
  ['lunch', 'EARLY LUNCH', 'Finish the beef and rice by 11:30 AM'],
  ['srank', 'LEGENDARY', 'Earn an S-rank and the RPG'],
  ['date', 'DATE NIGHT', 'Make it to RailHouse Tavern for the date'],
  ['business', 'ALL BUSINESS', 'Politely decline the date and still earn an S-rank'],
  ['daily', 'DAILY GRIND', 'Finish a Daily Shift'],
  ['streak', 'REGULAR', 'Finish Daily Shifts on 3 different days'],
  ['near', 'THREADING THE NEEDLE', 'Pull off 10 near misses in one shift'],
  ['side', 'TEAM PLAYER', 'Finish the coffee run and the carpool in one shift'],
  ['storm', 'STORM CHASER', 'Park at EY while it is raining'],
  ['photo', 'SHUTTERBUG', 'Take a picture in photo mode'],
  ['garage', 'FRESH PAINT', 'Buy your first upgrade in the garage']
];
const achGot = store.get('mgs-ach', {});
const achQ = []; let achT = 0;
function unlock(id, anywhere) {
  if ((G.mode === 'title' && !anywhere) || achGot[id]) return; const a = ACH.find(x => x[0] === id); if (!a) return;
  achGot[id] = Date.now(); store.set('mgs-ach', achGot); G.newAch.push(id);
  if (G.mode === 'play') { achQ.push(a[1]); Snd.unlock(); }
}
function updateAchBanner(dt) {
  const el = $('ach-pop');
  if (achT > 0) { achT -= dt; if (achT <= 0) el.classList.add('hidden'); return; }
  if (!achQ.length) return; achT = 2.8; $('ach-name').textContent = achQ.shift();
  el.classList.remove('hidden'); el.style.animation = 'none'; void el.offsetWidth; el.style.animation = '';
}
function renderAchPanel() {
  const n = ACH.filter(a => achGot[a[0]]).length;
  $('ach-count').textContent = n + ' / ' + ACH.length;
  $('ach-list').innerHTML = ACH.map(a => '<li class="' + (achGot[a[0]] ? 'got' : '') + '"><b>' + a[1] + '</b><span>' + a[2] + '</span></li>').join('');
  $('ach-btn').textContent = 'ACHIEVEMENTS ' + n + '/' + ACH.length;
}

/* ============================ COMMUTE TIMER + GHOST CAR ============================ */
const ghost = { best: store.get('mgs-ghost', null), rec: [], mesh: null, mat: null };
if (ghost.best && !(ghost.best.t > 0 && Array.isArray(ghost.best.f) && ghost.best.f.length >= 6)) ghost.best = null;
function buildGhost() {
  const ud = camry.userData; camry.userData = {}; const g = camry.clone(true); camry.userData = ud;   // userData holds object refs: keep them out of the copy
  ghost.mat = new THREE.MeshBasicMaterial({ color: lin(0x8fe3ff), transparent: true, opacity: .32, depthWrite: false });
  g.traverse(o => { if (!o.isMesh) return; if (o.geometry.type === 'CircleGeometry' || o.geometry.type === 'PlaneGeometry') o.visible = false; else { o.material = ghost.mat; o.castShadow = false; o.receiveShadow = false; } });
  g.visible = false; ext.add(g); ghost.mesh = g;
}
function recordCommute() {
  if (G.commuteT != null || G.epi) return;
  const c = G.car;
  while (ghost.rec.length / 3 <= G.runT * 10 && ghost.rec.length < 27000) ghost.rec.push(Math.round(c.x * 10) / 10, Math.round(c.z * 10) / 10, Math.round(c.h * 100) / 100);
  if (G.inCar && carInZone() && Math.hypot(c.vx, c.vz) < 12) {
    const t = G.commuteT = Math.round(G.runT * 10) / 10, b = ghost.best, rec = !b || t < b.t;
    if (rec) { ghost.best = { t, f: ghost.rec.slice() }; store.set('mgs-ghost', ghost.best); }
    toast('PARKED IN ' + fmtSecs(t) + (rec ? (b ? '. NEW COMMUTE RECORD!' : '. RECORD SET: BEAT THE GHOST NEXT TIME!') : '. RECORD: ' + fmtSecs(b.t)), 2600);
    if (t < 50) unlock('speed'); if (WX.rain > .3) unlock('storm');
  }
}
function updateGhost() {
  const b = ghost.best, show = !!(b && SET.ghost && G.mode === 'play' && G.loc === 'ext' && !G.done.arrive && !G.epi);
  if (!ghost.mesh) { if (!show) return; buildGhost(); }
  ghost.mesh.visible = show; if (!show) return;
  const f = b.f, n = f.length / 3, k = Math.min(G.runT * 10, n - 1), i = Math.floor(k), j = Math.min(i + 1, n - 1), t = k - i;
  const x = lerp(f[i * 3], f[j * 3], t), z = lerp(f[i * 3 + 1], f[j * 3 + 1], t);
  ghost.mesh.position.set(x, terrainH(x, z), z); ghost.mesh.rotation.y = angLerp(f[i * 3 + 2], f[j * 3 + 2], t);
  ghost.mat.opacity = .34 * clamp((dist(x, z, G.car.x, G.car.z) - 3) / 8, .3, 1);
}

/* ============================ EVENING EPILOGUE: DATE AT RAILHOUSE ============================ */
const carInTav = () => Math.abs(G.car.x - TAV.zx) < TAV.zw / 2 + 1.5 && Math.abs(G.car.z - TAV.zz) < TAV.zd / 2 + 1.5;
function startEpilogue() {
  G.epi = { stage: 'intro' }; closeModal(); Snd.ding(); document.body.classList.add('modal-open'); call.state = 'done'; call.hideT = 0; $('m-call').classList.remove('ringing');
  callUI('<h3>5:00 PM. SHIFT COMPLETE.</h3><p class="who">Date with Ashlyn</p><p class="sub">RailHouse Tavern at 6:00 PM. Drive over for bonus points, or go straight to your results.</p>',
    [{ t: 'SKIP TO RESULTS', cls: 'blue', k: 'N', fn: epiSkip }, { t: 'DRIVE TO THE DATE', cls: 'green', k: 'Y', fn: epiGo }]);
}
function epiSkip() { if (!G.epi || G.epi.stage !== 'intro') return; G.epi.stage = 'skip'; $('m-call').classList.add('hidden'); Snd.click(); finishRun(); }
function epiGo() {
  if (!G.epi || G.epi.stage !== 'intro') return; G.epi.stage = 'go'; $('m-call').classList.add('hidden'); Snd.click(); G.transition = true; fade(true);
  setTimeout(() => {
    G.loc = 'ext'; ext.visible = true; intr.visible = false; scene.add(matt); removeCoolant(); G.tokenLock = 0;
    G.gm = T_END; G.inCar = true; Object.assign(G.car, { x: ZONE.x - 3, z: ZONE.z, h: Math.PI / 2, vx: 0, vz: 0, steer: 0, hood: 0 });
    camry.userData.driver.visible = true; tavZone.visible = true; ashlyn.mesh.visible = true;
    G.foot.x = ZONE.x; G.foot.z = ZONE.z - 4; camSnap = true; G.epi.stage = 'drive'; G.transition = false; fade(false); document.body.classList.remove('modal-open');
    cine('5:00 PM  ·  DOWNTOWN TALLAHASSEE', 'DATE NIGHT'); setTimeout(() => toast('DATE WITH ASHLYN AT 6:00. HEAD TO RAILHOUSE TAVERN!', 3200), 3000);
  }, 380);
}
function epiScene() {
  if (!G.epi || G.epi.stage !== 'drive') return; G.epi.stage = 'scene'; G.transition = true; document.body.classList.add('modal-open');
  const rem = 1080 - G.gm, late = rem < 0, bonus = late ? 100 : 300 + Math.round(rem) * 5;
  G.epi.late = late; G.epi.at = fmtShort(G.gm); addScore(bonus, 'epi'); Snd.ding(); popup((late ? 'MADE IT +' : 'ON TIME +') + bonus, '#ff9ad5'); banner('DATE NIGHT', (late ? 'FASHIONABLY LATE' : 'RIGHT ON TIME') + '  +$' + bonus, '#ff4fa3');
  G.foot.x = TAV.x - 1.2; G.foot.z = TAV.door.z - .6; G.foot.vx = G.foot.vz = 0; G.foot.h = Math.atan2(ashlyn.x - G.foot.x, ashlyn.z - G.foot.z);
  callUI('<p class="who">Ashlyn &middot; RailHouse Tavern</p><div class="bubble"><p>"' + (late ? 'There you are! I figured standup ran long.' : 'You made it, right on time!') + ' So, what are you drinking?"</p></div><p class="sub">Arrived ' + G.epi.at + ' &middot; +' + bonus + '</p>',
    [{ t: 'JUST WATER', cls: 'blue', k: 'N', fn: () => epiOrder(false) }, { t: 'AN RPG, ICE COLD', cls: 'green', k: 'Y', fn: () => epiOrder(true) }]);
}
function epiOrder(rpg) {
  if (!G.epi || G.epi.stage !== 'scene') return; G.epi.stage = 'done'; G.epi.order = rpg ? 'rpg' : 'water';
  addScore(rpg ? 250 : 150, 'epi'); Snd.good(); unlock('date');
  callUI('<p class="who">Matt</p><div class="bubble"><p>' + (rpg ? '"Rum, pineapple and ginger ale. Ice cold. Earned."' : '"Water for me. Big day of macros tomorrow."') + '</p></div><p class="sub">Ashlyn: "' + (rpg ? 'Make it two!' : 'Respect the discipline.') + '"</p>', []);
  setTimeout(() => { $('m-call').classList.add('hidden'); finishRun(); }, 2600);
}

/* ============================ END STATES ============================ */
function bust(reason, sub) { if (G.mode !== 'play') return; finish('bust', reason, sub); }
function win() {
  if (G.mode !== 'play' || G.epi) return;
  if (!G.flags.call) { G.flags.call = true; startCall(); return; }          // the call always comes before clock-out
  if (call.state === 'ringing' || call.state === 'asking') return;            // let Matt finish the conversation
  const rem = Math.max(0, T_END - G.gm), tb = Math.floor(rem) * 2; addScore(tb, 'time');
  if (G.date === 'yes') { startEpilogue(); return; }
  finishRun();
}
const rankOf = s => s >= 5000 ? 'S' : s >= 3000 ? 'A' : 'B';
function finishRun() { finish(rankOf(G.score)); }
function finish(kind, reason, sub) {
  G.mode = 'end'; G.paused = false; $('pause').classList.add('hidden'); closeModal(); Snd.engine(false);
  call.state = 'done'; $('m-call').classList.add('hidden'); $('m-call').classList.remove('ringing'); Snd.screech(false); document.body.classList.remove('modal-open');
  $('hud').classList.add('hidden'); $('controls').classList.add('hidden'); $('speech').classList.add('hidden'); $('toast').classList.add('hidden'); $('ach-pop').classList.add('hidden');
  // achievements decided at the end of the shift
  if (kind !== 'bust') {
    if (!G.meltdowns) unlock('cool'); if (kind === 'S') unlock('srank'); if (kind === 'S' && G.date === 'no') unlock('business');
  }
  let dailyPrev = null, dailyBest = false;
  if (RUN.mode === 'daily' && kind !== 'bust') {
    const d = loadDaily(); dailyPrev = d[RUN.key] || null; dailyBest = !dailyPrev || G.score > dailyPrev.score;
    if (dailyBest) d[RUN.key] = { score: G.score, rank: RANK_NAME[kind] || kind };
    const keys = Object.keys(d).sort(); while (keys.length > 60) delete d[keys.shift()]; store.set('mgs-daily', d);
    unlock('daily'); if (Object.keys(d).length >= 3) unlock('streak');
  }
  const rows = [['Core objectives', G.bd.obj], ['Arrival bonus (' + (G.arriveStr || 'never') + ')', G.bd.arrive], ['Time remaining / fast-forward', G.bd.time], ['Collectibles (' + G.counts.collect + '/' + collectibles.length + ')', G.bd.collect], ['Traffic cones (' + G.counts.cones + ')', G.bd.cones], ['Capitol drifts (' + G.counts.drifts + ')', G.bd.drift], ['Heat cleared (' + (G.counts.heat || 0) + 'x)', G.bd.heat || 0], ['Near misses (' + (G.counts.near || 0) + ')', G.bd.near || 0], ['Side jobs (' + (G.counts.side || 0) + '/2)', G.bd.side || 0], ['Copilot reviews & connections', G.bd.other - G.dateScore]];
  if (G.date) rows.push(['Ashlyn (RailHouse Tavern): ' + ({ yes: 'date accepted', no: 'politely declined', missed: 'went to voicemail' })[G.date], G.dateScore]);
  if (G.bd.epi) rows.push(['Date night at RailHouse (' + G.epi.at + ')', G.bd.epi]);
  const table = '<table class="sum">' + rows.map(r => '<tr><td>' + r[0] + '</td><td>' + r[1] + '</td></tr>').join('') + '<tr class="tot"><td>TOTAL</td><td>' + G.score + '</td></tr></table>';
  const prev = loadBest(), isBest = !prev || G.score > prev.score;
  if (isBest) saveBest({ score: G.score, rank: RANK_NAME[kind] || kind });
  let bestLine = isBest ? (prev ? '<div class="best new">NEW PERSONAL BEST! (OLD: ' + prev.score + ')</div>' : '<div class="best new">FIRST RUN ON THE BOOKS!</div>')
                        : '<div class="best">PERSONAL BEST: ' + prev.score + ' (' + prev.rank + ')</div>';
  if (RUN.mode === 'daily' && kind !== 'bust') bestLine += '<div class="best">DAILY SHIFT ' + dayLabel(RUN.key) + ': ' + (dailyBest ? (dailyPrev ? 'NEW BEST FOR TODAY (OLD: ' + dailyPrev.score + ')' : 'FIRST RUN TODAY') : 'TODAY\'S BEST ' + dailyPrev.score) + '</div>';
  const stats = [];
  if (G.commuteT != null) stats.push('COMMUTE ' + fmtSecs(G.commuteT) + (ghost.best && ghost.best.t < G.commuteT ? ' (RECORD ' + fmtSecs(ghost.best.t) + ')' : ghost.best && ghost.best.t === G.commuteT ? ' (RECORD)' : ''));
  if (G.epi && G.epi.order) stats.push('DATE NIGHT: ' + (G.epi.order === 'rpg' ? 'ONE RPG, ICE COLD' : 'WATER. DISCIPLINED.'));
  const statLine = stats.length ? '<div class="best stats">' + stats.join(' &middot; ') + '</div>' : '';
  const achLine = G.newAch.length ? '<div class="ach-new"><b>ACHIEVEMENTS UNLOCKED</b>' + G.newAch.map(id => '<span>' + ACH.find(a => a[0] === id)[1] + '</span>').join('') + '</div>' : '';
  let payLine = '';
  if (kind !== 'bust' && G.score > 0) { garage.wallet += G.score; saveGarage(); payLine = '<div class="best pay">+$' + G.score.toLocaleString('en-US') + ' TO YOUR GARAGE &middot; WALLET $' + garage.wallet.toLocaleString('en-US') + '</div>'; }
  const retry = statLine + bestLine + payLine + achLine + '<div class="end-btns"><button id="share-btn" class="gbtn blue wide">SHARE RESULT CARD</button><button id="retry-btn" class="gbtn green wide">ONE-TAP RETRY</button></div><button id="menu-btn" class="linkbtn">BACK TO TITLE (DAILY SHIFT / FREE PLAY)</button>';
  let h = '';
  const portrait = '<div class="vportrait"><img src="' + ($('portrait-img').currentSrc || 'matt.png') + '" alt="Matt">';
  const modeTag = '<div class="modetag">' + (RUN.mode === 'daily' ? 'DAILY SHIFT &middot; ' + dayLabel(RUN.key) : 'FREE PLAY') + '</div>';
  if (kind === 'bust') { h = modeTag + '<div class="stamp">BUSTED</div><div class="reason">' + reason + '</div><p style="font-family:Arial;font-size:12px;margin:0 0 6px">' + (sub || '') + '</p>' + table + retry; Snd.sad(); }
  else if (kind === 'S') {
    h = modeTag + '<div class="stamp win">S-RANK</div><div class="rpgname">LEGENDARY &middot; THE RPG UNLOCKED</div><div class="victory-art">' + portrait + '<div class="shades"><i></i><i></i></div></div><canvas id="rpg-canvas" width="260" height="380"></canvas></div>' +
      '<div class="reason">Rum, Pineapple, and Ginger Ale. Ice cold. Earned.</div>' + table + retry; Snd.fanfare(); if (!reduceMotion()) startConfetti();
  } else if (kind === 'A') {
    h = modeTag + '<div class="stamp rankA">A-RANK</div><div class="rpgname" style="color:#7bd6ff">PROMOTED</div><div class="victory-art">' + portrait + '</div></div><div class="reason">EXCEEDS EXPECTATIONS!</div><p style="font-family:Arial;font-size:12px;margin:0 0 6px">Matt clocks out on time, just shy of earning the top-shelf RPG. Score 5,000+ for the drink.</p>' + table + retry; Snd.ding();
  } else {
    h = modeTag + '<div class="stamp rankA">CLOCKED OUT</div><div class="victory-art">' + portrait + '</div></div><div class="reason">All five objectives complete.</div><p style="font-family:Arial;font-size:12px;margin:0 0 6px">No promotion this time. Hit 3,000+ for an A-rank and 5,000+ for the RPG.</p>' + table + retry; Snd.ding();
  }
  $('end-card').innerHTML = h; $('end').classList.remove('hidden');
  $('retry-btn').addEventListener('pointerdown', e => { e.preventDefault(); try { sessionStorage.setItem('mgs-retry', RUN.mode || 'free'); } catch (_) {} location.reload(); });
  $('menu-btn').addEventListener('click', () => location.reload());
  $('share-btn').addEventListener('click', () => shareCard(kind));
  G.rpgCanvas = $('rpg-canvas');
}
const RANK_NAME = { S: 'S-RANK', A: 'A-RANK', B: 'CLOCKED OUT' };
function loadBest() { try { const b = JSON.parse(localStorage.getItem('mgs-best')); return b && typeof b.score === 'number' ? b : null; } catch (_) { return null; } }
function saveBest(b) { try { localStorage.setItem('mgs-best', JSON.stringify(b)); } catch (_) {} }
function shareText(kind) {
  return 'I scored ' + G.score.toLocaleString('en-US') + ' in Matt Gilman Simulator' + (RUN.mode === 'daily' ? ' (Daily Shift ' + dayLabel(RUN.key) + ')' : '') + ': ' +
    (kind === 'S' ? 'S-RANK and an ice-cold RPG.' : kind === 'A' ? 'A-RANK, promoted. No RPG yet.' : 'clocked out. Beat me.');
}

/* ---- result card image (1080 x 1350, the shape group chats and stories show best) ---- */
function drawCard(kind, safeImg) {
  const W = 1080, H = 1350, cv = document.createElement('canvas'); cv.width = W; cv.height = H; const x = cv.getContext('2d');
  const bg = x.createRadialGradient(W / 2, 380, 60, W / 2, 520, 980); bg.addColorStop(0, '#24479e'); bg.addColorStop(1, '#0b1220'); x.fillStyle = bg; x.fillRect(0, 0, W, H);
  x.strokeStyle = '#ffe600'; x.lineWidth = 14; x.strokeRect(22, 22, W - 44, H - 44);
  x.textAlign = 'center'; x.fillStyle = '#fff'; x.font = '900 74px Arial Black, Arial'; x.fillText('MATT GILMAN', W / 2, 140);
  x.fillStyle = '#ffe600'; x.fillText('SIMULATOR', W / 2, 222);
  x.fillStyle = '#cfe0ff'; x.font = '800 36px Arial'; x.fillText(RUN.mode === 'daily' ? 'DAILY SHIFT  ·  ' + dayLabel(RUN.key) : 'FREE PLAY', W / 2, 284);
  const cx = kind === 'S' ? 420 : W / 2, cy = 520, r = 190;
  x.save(); x.beginPath(); x.arc(cx, cy, r, 0, TAU); x.clip(); x.fillStyle = '#222'; x.fillRect(cx - r, cy - r, r * 2, r * 2);
  const src = safeImg ? avatarFallback : portraitSource(); x.drawImage(src, 0, 0, src.naturalWidth || src.width, src.naturalHeight || src.height, cx - r, cy - r, r * 2, r * 2); x.restore();
  x.strokeStyle = '#ffe600'; x.lineWidth = 12; x.beginPath(); x.arc(cx, cy, r, 0, TAU); x.stroke();
  if (kind === 'S') { const g = document.createElement('canvas'); g.width = 260; g.height = 380; drawRPG(g, 1.2); x.drawImage(g, 640, 300, 260 * 1.05, 380 * 1.05); }
  const col = kind === 'S' ? '#ffd23a' : kind === 'bust' ? '#ff3b45' : '#7bd6ff', label = kind === 'bust' ? 'BUSTED' : RANK_NAME[kind];
  x.save(); x.translate(W / 2, 830); x.rotate(-.06); x.font = '900 96px Arial Black, Arial'; const tw = x.measureText(label).width + 70;
  x.fillStyle = '#0008'; x.fillRect(-tw / 2, -84, tw, 118); x.strokeStyle = col; x.lineWidth = 12; x.strokeRect(-tw / 2, -84, tw, 118); x.fillStyle = col; x.fillText(label, 0, 6); x.restore();
  x.fillStyle = '#fff'; x.font = '900 120px Arial Black, Arial'; x.fillText(G.score.toLocaleString('en-US'), W / 2, 1010);
  x.fillStyle = '#9fb3d9'; x.font = '800 32px Arial'; x.fillText('POINTS', W / 2, 1068);
  const facts = ['BADGED IN ' + (G.arriveStr || 'LATE'), G.counts.cones + ' CONES LAUNCHED'];
  if (G.commuteT != null) facts.splice(1, 0, 'COMMUTE ' + fmtSecs(G.commuteT));
  if (G.epi && G.epi.order) facts.push('DATE NIGHT AT RAILHOUSE');
  x.fillStyle = '#ffe600'; x.font = '800 36px Arial'; x.fillText(facts.slice(0, 2).join('   ·   '), W / 2, 1146); if (facts.length > 2) x.fillText(facts.slice(2).join('   ·   '), W / 2, 1196);
  x.fillStyle = '#cfe0ff'; x.font = '700 30px Arial'; x.fillText((location.host + location.pathname).replace(/\/$/, '') || 'Matt Gilman Simulator', W / 2, 1272);
  return cv;
}
function cardBlob(kind) {
  return new Promise(res => {
    const go = safe => { let cv; try { cv = drawCard(kind, safe); cv.toBlob(b => b ? res({ blob: b, url: URL.createObjectURL(b) }) : safe ? res(null) : go(true), 'image/jpeg', .9); } catch (_) { if (safe) res(null); else go(true); } };
    go(false);
  });
}
async function shareCard(kind) {
  const btn = $('share-btn'), text = shareText(kind), url = location.origin + location.pathname;
  btn.textContent = 'MAKING CARD...';
  const card = await cardBlob(kind); btn.textContent = 'SHARE RESULT CARD';
  if (card && navigator.canShare) {
    const file = new File([card.blob], 'matt-gilman-simulator.jpg', { type: 'image/jpeg' });
    if (navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file], title: 'Matt Gilman Simulator', text: text + ' ' + url }); return; }
      catch (e) { if (e && e.name === 'AbortError') return; }
    }
  }
  // no file sharing here (most laptops): show the card with save and copy options
  $('sv-img').src = card ? card.url : ''; $('sv-img').classList.toggle('hidden', !card);
  $('sv-save').href = card ? card.url : '#'; $('sv-save').classList.toggle('hidden', !card);
  $('sv-copy').textContent = 'COPY SCORE TEXT'; $('sv-copy').onclick = async () => {
    try { await navigator.clipboard.writeText(text + ' ' + url); $('sv-copy').textContent = 'COPIED!'; } catch (_) { $('sv-copy').textContent = url; }
  };
  $('share-view').classList.remove('hidden');
}
$('sv-close').addEventListener('click', () => $('share-view').classList.add('hidden'));
function drawRPG(cv, t) {
  const x = cv.getContext('2d'), W = cv.width, H = cv.height; x.clearRect(0, 0, W, H);
  const top = 90, bot = 350, lt = 56, rt = 204, lb = 82, rb = 178;
  const gx = (y, side) => side ? lerp(rt, rb, (y - top) / (bot - top)) : lerp(lt, lb, (y - top) / (bot - top));
  // glass body
  x.save(); x.beginPath(); x.moveTo(lt, top); x.lineTo(rt, top); x.lineTo(rb, bot); x.quadraticCurveTo(130, bot + 14, lb, bot); x.closePath(); x.clip();
  x.fillStyle = 'rgba(210,235,255,.18)'; x.fillRect(0, top, W, bot - top);
  const layers = [['#c8782b', .22], ['#f6d54a', .40], ['#f3e8a2', .38]]; let y = bot;
  layers.forEach(l => { const h = (bot - top - 16) * l[1]; x.fillStyle = l[0]; x.fillRect(0, y - h, W, h); y -= h; });
  x.fillStyle = 'rgba(255,255,255,.35)'; for (let i = 0; i < 14; i++) { const by = bot - ((t * 40 + i * 37) % (bot - top - 30)), bx = lerp(lb + 8, rb - 8, ((i * 53) % 100) / 100); x.beginPath(); x.arc(bx + Math.sin(t * 3 + i) * 3, by, 2 + i % 3, 0, TAU); x.fill(); }
  x.fillStyle = 'rgba(255,255,255,.75)'; [[96, 130], [140, 118], [118, 160]].forEach(([ix, iy], k) => { x.save(); x.translate(ix, iy); x.rotate(.3 * (k - 1) + Math.sin(t * 2 + k) * .05); x.fillRect(-16, -16, 32, 32); x.restore(); });
  x.fillStyle = 'rgba(255,255,255,.35)'; x.fillRect(lt + 16, top + 10, 10, bot - top - 40);
  x.restore();
  x.strokeStyle = '#eaf6ff'; x.lineWidth = 5; x.beginPath(); x.moveTo(lt, top); x.lineTo(lb, bot); x.quadraticCurveTo(130, bot + 14, rb, bot); x.lineTo(rt, top); x.stroke();
  x.beginPath(); x.ellipse(130, top, (rt - lt) / 2, 7, 0, 0, TAU); x.stroke();
  // frost drops
  x.fillStyle = 'rgba(255,255,255,.6)'; for (let i = 0; i < 9; i++) { x.beginPath(); x.ellipse(lerp(lb, rb, ((i * 37) % 100) / 100), top + 40 + (i * 29) % 190, 2.5, 4, 0, 0, TAU); x.fill(); }
  // straw
  x.strokeStyle = '#ff4d5a'; x.lineWidth = 8; x.lineCap = 'round'; x.beginPath(); x.moveTo(120, 250); x.lineTo(170, 34); x.stroke();
  x.strokeStyle = '#fff'; x.setLineDash([10, 10]); x.lineWidth = 3; x.stroke(); x.setLineDash([]);
  // pineapple wedge
  x.save(); x.translate(196, 92); x.rotate(.35);
  x.fillStyle = '#2f9a4d'; [[-14, -16, -26], [0, -22, 0], [14, -16, 26]].forEach(([dx, dy, r]) => { x.save(); x.translate(dx, dy - 6); x.rotate(r * Math.PI / 180); x.beginPath(); x.ellipse(0, -10, 5, 17, 0, 0, TAU); x.fill(); x.restore(); });
  x.fillStyle = '#ffd23a'; x.beginPath(); x.arc(0, 0, 30, 0, Math.PI); x.closePath(); x.fill(); x.strokeStyle = '#d99a00'; x.lineWidth = 3; x.stroke();
  x.fillStyle = '#fff2a8'; x.beginPath(); x.arc(0, 0, 22, 0.15, Math.PI - .15); x.closePath(); x.fill(); x.restore();
}
let confetti = null;
function startConfetti() {
  const cv = $('confetti'); cv.classList.remove('hidden'); cv.width = innerWidth; cv.height = innerHeight; const colors = ['#ffe600', '#ff6a3c', '#ff4d9a', '#4dd0ff', '#7dff9a', '#ffffff'];
  confetti = { cv, ps: Array.from({ length: 140 }, () => ({ x: Math.random() * innerWidth, y: -Math.random() * innerHeight, vx: rr(-30, 30), vy: rr(60, 180), r: rr(4, 9), c: colors[Math.floor(Math.random() * colors.length)], a: Math.random() * 6, va: rr(-6, 6) })) };
}
function updateConfetti(dt) {
  if (!confetti) return; const x = confetti.cv.getContext('2d'); x.clearRect(0, 0, confetti.cv.width, confetti.cv.height);
  confetti.ps.forEach(p => { p.x += (p.vx + Math.sin(p.a) * 30) * dt; p.y += p.vy * dt; p.a += p.va * dt; if (p.y > innerHeight + 10) { p.y = -10; p.x = Math.random() * innerWidth; }
    x.save(); x.translate(p.x, p.y); x.rotate(p.a); x.fillStyle = p.c; x.fillRect(-p.r / 2, -p.r / 4, p.r, p.r / 2); x.restore(); });
}

/* ============================ GUIDE (distance, road route, edge arrow) ============================ */
const S_ZONE = (() => { const g = ROUTE_SEG[ROUTE_SEG.length - 1]; return g.s0 + (g.a[0] - ZONE.x); })();   // route distance of the EY parking zone
const S_TAV = ROUTE_SEG[2].s0 + (TAV.zx - ROUTE_SEG[2].a[0]);                                                  // ... and of the RailHouse zone
function nearestOnRoute(px, pz) {
  let best = 1e9, bs = 0;
  for (const g of ROUTE_SEG) { const t = clamp((px - g.a[0]) * g.dx + (pz - g.a[1]) * g.dz, 0, g.l), d = Math.hypot(px - (g.a[0] + g.dx * t), pz - (g.a[1] + g.dz * t)); if (d < best) { best = d; bs = g.s0 + t; } }
  return { lat: best, s: bs };
}
const guide = { dist: null, route: null };
function updateGuide() {
  guide.dist = guide.route = null; const o = curObj;
  if (!o || G.loc !== 'ext' || o.x == null) return;
  const p = G.inCar ? G.car : G.foot, straight = dist(p.x, p.z, o.x, o.z);
  guide.dist = straight;
  const sT = o.x === ZONE.x && o.z === ZONE.z ? S_ZONE : o.x === TAV.zx && o.z === TAV.zz ? S_TAV : null;
  if (sT != null) {                                   // driving: follow the roads unless Matt is off cutting across the park
    const n = nearestOnRoute(p.x, p.z);
    if (n.lat < 30 && Math.abs(sT - n.s) > 2 && (sT === S_TAV || n.s < sT)) { guide.route = { s: n.s, sT }; guide.dist = Math.max(straight, n.lat + Math.abs(sT - n.s)); }
  }
}
function fmtDist(d) { return d >= 1000 ? (d / 1000).toFixed(1) + ' KM' : (Math.round(d / 10) * 10) + ' M'; }
function updateEdgeArrow() {
  const el = $('edge-arrow'), o = curObj;
  let wx = null, wz = null;
  if (o && !G.modal && G.mode === 'play') { if (o.ring) { wx = RINGS[o.ring].x + IX; wz = RINGS[o.ring].z; } else if (o.x != null) { wx = o.x + (G.loc === 'int' ? IX : 0); wz = o.z; } }
  if (wx == null) { setCls(el, 'hidden', true); return; }
  _v.set(wx, 2, wz).project(camera);
  const behind = _v.z > 1; let nx = _v.x, ny = _v.y;
  if (!behind && Math.abs(nx) < .9 && Math.abs(ny) < .85) { setCls(el, 'hidden', true); return; }
  if (behind) { nx = -nx; ny = -ny; if (Math.abs(nx) < 1e-3 && Math.abs(ny) < 1e-3) ny = -1; }
  const W = innerWidth, H = innerHeight, cx = W / 2, cy = H / 2;
  let dx = nx * cx, dy = -ny * cy;                    // screen-space direction from the centre
  const l = Math.hypot(dx, dy) || 1; dx /= l; dy /= l;
  const port = H > W, L = 36, R = W - 36, T = Math.min(H * .42, port ? 230 : 150), B = H - (port ? Math.min(H * .4, 300) : Math.min(H * .3, 150));   // stay clear of the HUD and the thumb controls
  const k = Math.min(dx > 0 ? (R - cx) / dx : dx < 0 ? (L - cx) / dx : 1e9, dy > 0 ? (B - cy) / dy : dy < 0 ? (T - cy) / dy : 1e9);
  el.style.transform = 'translate(' + (cx + dx * k - 26) + 'px,' + (cy + dy * k - 26) + 'px) rotate(' + Math.atan2(dy, dx) + 'rad)';
  setCls(el, 'hidden', false);
}

/* ============================ HUD ============================ */
const hc = {};
function setText(id, v) { if (hc[id] !== v) { hc[id] = v; $(id).textContent = v; } }
function setW(id, v) { v = Math.round(v * 10) / 10; if (hc['w' + id] !== v) { hc['w' + id] = v; $(id).style.width = v + '%'; } }
function setCls(el, cls, on) { const k = 'c' + (el.id || '') + cls; if (hc[k] !== on) { hc[k] = on; el.classList.toggle(cls, on); } }
const _v = new THREE.Vector3();
let curObj = null;

function zoneOf(x, z) {
  if (z < -540 && x < 345 && x > 180) return 4;
  if (z < -290 || (x > 420 && z < -270)) return 3;
  if (x > 150 || z < -60) return 2; return 1;
}
const ZN = { 1: 'SOUTHWOOD', 2: 'COMMUTE CORRIDOR / CASCADES PARK', 3: 'DOWNTOWN / CAPITOL DISTRICT', 4: 'EY OFFICE - 210 E COLLEGE AVE' };
const ZT = { 1: 'THE CANOPY OAKS AT SOUTHWOOD', 2: 'CASCADES PARK - CUT ACROSS THE HILLS!', 3: 'DOWNTOWN TALLAHASSEE - CAPITOL DISTRICT', 4: '210 E COLLEGE AVE - PARK IN THE YELLOW ZONE' };

function updateHUD(dt) {
  setText('clock', fmtClock(G.gm) + ' EST'); setCls($('clock'), 'urgent', !G.badged && T_DEADLINE - G.gm < 15 && G.gm < T_LATE + 1);
  curObj = objective(); setText('mission', curObj.txt);
  updateGuide(); if (guide.dist != null && guide.dist < 15) guide.dist = null; setCls($('dist'), 'hidden', guide.dist == null);
  if (guide.dist != null) setText('dist', (G.epi ? (guide.route ? 'RAILHOUSE BY ROAD: ' : G.inCar ? 'RAILHOUSE: ' : carInTav() ? 'TAVERN DOOR: ' : 'CAMRY: ') : guide.route ? 'EY OFFICE BY ROAD: ' : G.inCar ? 'EY OFFICE: ' : carInZone() ? 'EY DOOR: ' : 'CAMRY: ') + fmtDist(guide.dist));
  const lapOn = G.loc === 'ext' && G.commuteT == null && !G.epi; setCls($('lap'), 'hidden', !lapOn);
  if (lapOn) setText('lap', 'COMMUTE ' + fmtSecs(Math.floor(G.runT * 10) / 10) + (ghost.best ? '  ·  RECORD ' + fmtSecs(ghost.best.t) : ''));
  updateAchBanner(dt);
  updateEdgeArrow();
  setText('keys', G.inCar ? 'W GAS  ·  S REVERSE  ·  A/D STEER  ·  SPACE DRIFT  ·  E EXIT  ·  R RADIO  ·  C PHOTO  ·  P PAUSE' : 'WASD MOVE  ·  SHIFT SPRINT  ·  E INTERACT  ·  F FAST-FORWARD  ·  C PHOTO  ·  P PAUSE  ·  M MUTE');
  updateCash(dt); setW('rpg-fill', Math.min(100, G.score / 5000 * 100));
  setText('token-val', Math.round(G.token) + '%'); setW('token-fill', G.token); setText('hunger-val', Math.round(G.hunger) + '%'); setW('hunger-fill', G.hunger);
  setCls($('meters'), 'hot', G.token > 85); setCls($('portrait'), 'sweaty', G.token > 85); setCls($('portrait'), 'gold', G.buff);
  $('chips').querySelectorAll('span').forEach(s => setCls(s, 'done', !!G.done[s.dataset.k]));
  const zn = G.loc === 'int' ? 'EY OFFICE - INTERIOR' : ZN[G.zone]; setText('zone-name', zn);
  const t = ffTarget(), ff = $('ff-btn'); setCls(ff, 'hidden', t == null);
  if (t != null) setText('ff-btn', 'FAST-FORWARD TO ' + fmtShort(t) + '  (+' + Math.round((t - G.gm) * 3) + ' PTS)');
  // toast
  if (toastTimer > 0) { toastTimer -= dt; if (toastTimer <= 0) $('toast').classList.add('hidden'); }
  // controls
  const play = G.mode === 'play'; setCls($('btns-drive'), 'hidden', !(play && G.inCar)); setCls($('btns-foot'), 'hidden', !(play && !G.inCar));
  const act = $('btn-act'), c = G.ctx;
  if (G.inCar) { const ex = $('btn-exit'); setCls(ex, 'off', !(c && c.enabled)); setCls(ex, 'pulse', !!(c && c.pulse)); }
  else { setCls(act, 'hidden', !c); if (c) { setText('btn-act', c.label); setCls(act, 'off', !c.enabled); setCls(act, 'pulse', !!c.pulse); } }
  setCls($('btn-sprint'), 'hidden', G.loc !== 'int' && false);
  // speech bubble
  const sp = $('speech');
  if (G.speechT > 0) { G.speechT -= dt; const src = G.inCar ? camry.position : matt.getWorldPosition(_v);
    _v.set(src.x, (G.inCar ? 5.5 : 8.8), src.z); _v.project(camera);
    if (_v.z < 1) { sp.style.left = ((_v.x * .5 + .5) * innerWidth) + 'px'; sp.style.top = ((-_v.y * .5 + .5) * innerHeight) + 'px'; }
    if (sp.textContent !== G.speech) sp.textContent = G.speech; sp.classList.remove('hidden');
  } else sp.classList.add('hidden');
  // lock overlays
  const lk = G.tokenLock > 0;
  ['cp-lock', 'cn-lock'].forEach(id => { const e = $(id); setCls(e, 'hidden', !(lk && G.modal)); if (lk) e.querySelector('.count').textContent = Math.ceil(G.tokenLock); });
}

function drawMinimap() {
  const cv = $('minimap'), x = cv.getContext('2d'), S = 200, R = 100, ext_ = G.loc === 'ext';
  const p = G.inCar && ext_ ? G.car : G.foot, h = G.inCar && ext_ ? G.car.h : Math.PI, sc_ = ext_ ? (G.inCar ? .75 : 1.1) : 3.2;
  const tr = (wx, wz) => { const dx = wx - p.x, dz = wz - p.z; return [R + (-dx * Math.cos(h) + dz * Math.sin(h)) * sc_, R - (dx * Math.sin(h) + dz * Math.cos(h)) * sc_]; };
  x.clearRect(0, 0, S, S); x.fillStyle = ext_ ? '#1c3f2a' : '#222b3d'; x.fillRect(0, 0, S, S);
  const poly = pts => { x.beginPath(); pts.forEach((q, i) => { const t = tr(q[0], q[1]); i ? x.lineTo(t[0], t[1]) : x.moveTo(t[0], t[1]); }); x.closePath(); };
  if (ext_) {
    x.fillStyle = '#2f7a3f'; poly([[PARK.x0, PARK.z0], [PARK.x1, PARK.z0], [PARK.x1, PARK.z1], [PARK.x0, PARK.z1]]); x.fill();
    x.lineCap = 'round'; x.strokeStyle = '#8a8f99';
    ROADS.forEach(r => { const a = tr(r.a[0], r.a[1]), b = tr(r.b[0], r.b[1]); x.lineWidth = r.w * sc_; x.beginPath(); x.moveTo(a[0], a[1]); x.lineTo(b[0], b[1]); x.stroke(); });
    x.fillStyle = 'rgba(255,230,0,.8)'; poly([[ZONE.x - 8, ZONE.z - 3.5], [ZONE.x + 8, ZONE.z - 3.5], [ZONE.x + 8, ZONE.z + 3.5], [ZONE.x - 8, ZONE.z + 3.5]]); x.fill();
    if (G.epi) { x.fillStyle = 'rgba(255,122,200,.95)'; poly([[TAV.zx - 8, TAV.zz - 3.5], [TAV.zx + 8, TAV.zz - 3.5], [TAV.zx + 8, TAV.zz + 3.5], [TAV.zx - 8, TAV.zz + 3.5]]); x.fill(); }
    if (!G.badged && !G.epi) sideJobs().forEach(j => { if (j.state !== 'open') return; const t = tr(j.x, j.z); if (Math.hypot(t[0] - R, t[1] - R) > R - 6) return;
      x.fillStyle = '#7be8ff'; x.strokeStyle = '#06303c'; x.lineWidth = 2; x.beginPath(); x.arc(t[0], t[1], 6, 0, TAU); x.fill(); x.stroke();
      x.fillStyle = '#06303c'; x.font = '900 8px Arial'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(j.key === 'coffee' ? 'C' : 'P', t[0], t[1] + .5); });
    x.fillStyle = '#000'; const cp_ = tr(G.car.x, G.car.z); x.fillRect(cp_[0] - 3, cp_[1] - 3, 6, 6);
    collectibles.forEach(o => { if (o.taken || o.loc !== 'ext') return; const t = tr(o.x, o.z); if (Math.hypot(t[0] - R, t[1] - R) < R - 4) { x.fillStyle = COLL[o.type].mini; x.beginPath(); x.arc(t[0], t[1], 3, 0, TAU); x.fill(); } });
  } else {
    x.fillStyle = '#5b6680'; intC.solids.forEach(s => { if (s.off) return; poly([[s.x0, s.z0], [s.x1, s.z0], [s.x1, s.z1], [s.x0, s.z1]]); x.fill(); });
    collectibles.forEach(o => { if (o.taken || o.loc !== 'int') return; const t = tr(o.x, o.z); x.fillStyle = COLL[o.type].mini; x.beginPath(); x.arc(t[0], t[1], 3, 0, TAU); x.fill(); });
    if (G.coolant) { const t = tr(G.coolant.x, G.coolant.z); x.fillStyle = '#c07bff'; x.beginPath(); x.arc(t[0], t[1], 5, 0, TAU); x.fill(); }
  }
  // GPS line + objective pin
  const o = curObj; let ox = null, oz = null;
  if (o) { if (o.ring) { ox = RINGS[o.ring].x; oz = RINGS[o.ring].z; } else if (o.x != null) { ox = o.x; oz = o.z; } }
  if (ox != null) {
    let t = tr(ox, oz), dx = t[0] - R, dz = t[1] - R, l = Math.hypot(dx, dz), m = R - 8; if (l > m) { dx = dx / l * m; dz = dz / l * m; }
    x.strokeStyle = 'rgba(255,230,0,' + (.55 + .35 * Math.sin(G.t * 6)) + ')'; x.lineWidth = 4; x.setLineDash([8, 6]); x.beginPath();
    if (ext_ && guide.route) {                       // follow the roads: Matt -> nearest road point -> remaining turns -> parking zone
      x.save(); x.beginPath(); x.arc(R, R, R - 4, 0, TAU); x.clip(); x.beginPath(); x.moveTo(R, R);
      const q = posAtS(guide.route.s), pts = [[q.x, q.z]], s0 = guide.route.s, s1 = guide.route.sT;
      const turns = ROUTE_SEG.filter(g => g.s0 > Math.min(s0, s1) && g.s0 < Math.max(s0, s1)); if (s1 < s0) turns.reverse();
      turns.forEach(g => pts.push(g.a)); pts.push([ox, oz]);
      pts.forEach(pt => { const a = tr(pt[0], pt[1]); x.lineTo(a[0], a[1]); }); x.stroke(); x.restore();
    } else { x.moveTo(R, R); x.lineTo(R + dx, R + dz); x.stroke(); }
    x.setLineDash([]);
    x.fillStyle = '#ffe600'; x.strokeStyle = '#000'; x.lineWidth = 2; x.beginPath(); x.arc(R + dx, R + dz, 7, 0, TAU); x.fill(); x.stroke();
  }
  x.fillStyle = '#fff'; x.strokeStyle = '#000'; x.lineWidth = 2; x.beginPath(); x.moveTo(R, R - 10); x.lineTo(R + 7, R + 8); x.lineTo(R, R + 4); x.lineTo(R - 7, R + 8); x.closePath(); x.fill(); x.stroke();
}

/* ============================ MAIN UPDATE ============================ */
function update(dt) {
  G.t += dt;
  if (G.epi && G.epi.stage !== 'drive') { updateCall(dt); return; }   // epilogue cards: hold the world still
  G.runT += dt;
  const rate = G.badged && !G.epi ? 1 : 1 / 3;      // 1 real second = 1 in-game minute; the commute (and the drive to the date) runs at 1/3 speed
  G.gm += dt * rate;
  if (G.turbo > 0) G.turbo -= dt;
  // events
  if (!G.flags.alert && G.gm >= T_SCRUM_ALERT) { G.flags.alert = true; if (!G.done.scrum) { Snd.alert(); toast('10:15 AM ALERT: HEAD TO THE CONFERENCE ROOM FOR STANDUP!', 3200); } }
  if (!G.flags.lunch && G.gm >= T_LUNCH) { G.flags.lunch = true; if (G.badged) toast('11:00 AM: LUNCH WINDOW OPEN. BEEF AND RICE TIME.', 3000); }
  if (!G.flags.conn && G.gm >= T_CONN) { G.flags.conn = true; if (G.done.copilot) toast('1:30 PM: EY CHRISTMAS CONNECTIONS NOW OPEN AT YOUR LAPTOP.', 3000); }
  if (!G.flags.call && G.badged && !G.epi && G.gm >= G.callAt && !G.modal && !G.transition) { G.flags.call = true; startCall(); }
  if (G.epi && !G.flags.dateLate && G.gm >= 1080) { G.flags.dateLate = true; toast('6:00 PM. ASHLYN IS WAITING. HURRY!', 2600); }
  // hunger (drains from 7:30 until the mandatory lunch is eaten)
  const moving = G.inCar ? false : G.sprinting;
  if (!G.done.lunch) G.hunger = Math.max(0, G.hunger - .4 * (moving ? 1.6 : 1) * dt * rate);
  if (!G.done.lunch && G.hunger < 30) { G.growlT -= dt; if (G.growlT <= 0) { G.growlT = 12; Snd.growl();
    if (!(G.t - (G.lastHungerSay || -99) < 36)) { G.lastHungerSay = G.t; say('Macros dropping... need ground beef and rice...', 3); } } }
  // token cooling
  if (G.tokenLock > 0) { G.tokenLock -= dt; if (G.tokenLock <= 0) { G.tokenLock = 0; G.token = 60; removeCoolant(); toast('RATE LIMIT LIFTED. TOKENS RESET TO 60%.', 2400); } }
  else if (G.t - G.lastTap > .9 && G.token > 0) G.token = Math.max(0, G.token - 4 * dt);

  if (G.loc === 'ext') {
    if (G.inCar) updateCar(dt); else { updateFoot(dt); camry.userData.driver.visible = false; }
    updateActors(dt); updateCones(dt); updatePuffs(dt); recordCommute();
    const p = G.inCar ? G.car : G.foot, z = zoneOf(p.x, p.z); if (z !== G.zone) { G.zone = z; areaCard(ZN[z], ZT[z]); }
  } else {
    updateFoot(dt); updateCones(dt);
  }
  updateNpcs(dt); updateGhost(); updateSide();
  updateCollectibles(dt);
  cpUpdate(dt); scrumUpdate(dt); updateCall(dt);
  if (camShake > 0) camShake = Math.max(0, camShake - dt * 2.5);

  // rings & arrow
  const o = curObj;
  Object.keys(RINGS).forEach(id => { const R = RINGS[id]; R.mesh.visible = G.loc === 'int' && !!(o && o.ring === id) && !G.modal; R.mesh.material.opacity = .55 + .35 * Math.sin(G.t * 5); });
  zoneMesh.material.opacity = G.loc === 'ext' && !G.done.arrive ? .45 + .25 * Math.sin(G.t * 4) : .0; doorRing.visible = G.loc === 'ext' && !G.epi && carInZone(); doorRing.material.opacity = .5 + .4 * Math.sin(G.t * 6);
  if (G.epi) { tavZone.material.opacity = carInTav() ? .4 : .55 + .25 * Math.sin(G.t * 4); tavRing.visible = carInTav(); tavRing.material.opacity = .5 + .4 * Math.sin(G.t * 6); }
  arrow.visible = !!(o && (o.ring || o.x != null)) && !G.modal;
  if (arrow.visible) {
    const ax = o.ring ? RINGS[o.ring].x : o.x, az = o.ring ? RINGS[o.ring].z : o.z;
    const off = G.loc === 'int' ? IX : 0, ay = (o.ring || (o.x != null && G.loc === 'int')) ? 7.5 : (o.x === G.car.x ? 8 : 7);
    arrow.position.set(ax + off, ay + Math.sin(G.t * 5) * .9, az); arrow.rotation.y += dt * 2.5;
  }
  computeCtx();

  // fail / win checks
  if (!G.transition) {
    if (!G.badged && !G.flags.late && G.gm >= T_LATE) { G.flags.late = true; toast('8:30 AM PASSED. NO ARRIVAL BONUS, BUT KEEP GOING!', 3200); }
    if (!G.epi && G.done.arrive && G.done.scrum && G.done.copilot && G.done.lunch && G.done.conn) win();
  }
}

/* ============================ CAMERA ============================ */
function updateCamera(dt, title) {
  let dp = new THREE.Vector3(), dl = new THREE.Vector3(), fov = 55;
  if (title && gar.on) {
    if (gar.drag == null) gar.yaw += dt * .22; const port = innerHeight > innerWidth, r = port ? 17 : 11.5;   // portrait: the panel covers the bottom half, so aim below the car to lift it into view
    dp.set(G.car.x + Math.sin(gar.yaw) * r, port ? 11 : 4.4, G.car.z + Math.cos(gar.yaw) * r); dl.set(G.car.x, port ? -5.5 : 1.2, G.car.z); fov = port ? 50 : 45;
  } else if (title) {
    const a = G.t * .15; dp.set(10 + Math.cos(a) * 38, 16, 22 + Math.sin(a) * 38); dl.set(10, 3, 22);
  } else if (G.loc === 'int') {
    const port = innerHeight > innerWidth, k = port ? 1 : .35, f = G.foot, d = port ? 1.3 : 1;
    const tx = IX + f.x * k, tz = f.z * k * .8; dp.set(tx, 31 * d, tz + 29 * d); dl.set(tx, 0, tz); fov = 52;
  } else if (G.inCar) {
    const c = G.car, sp = Math.hypot(c.vx, c.vz), fx = Math.sin(c.h), fz = Math.cos(c.h), port = innerHeight > innerWidth * 1.1;
    const back = port ? 19 + sp * .14 : 13 + sp * .09, up = port ? 11 + sp * .06 : 6.8 + sp * .035, ahead = port ? 14 : 6;
    dp.set(c.x - fx * back, up, c.z - fz * back); dl.set(c.x + fx * ahead, 1.6, c.z + fz * ahead); fov = 55 + sp * .22 + (G.turbo > 0 ? 6 : 0);
  } else { const f = G.foot; dp.set(f.x, 21, f.z + 20); dl.set(f.x, 0, f.z - 2); }
  if (camSnap) { camPos.copy(dp); camLook.copy(dl); camSnap = false; }
  else { camPos.lerp(dp, damp(G.inCar && !title ? 7 : 6, dt)); camLook.lerp(dl, damp(10, dt)); }
  camera.position.copy(camPos); if (camShake > 0 && SET.shake && !reduceMotion()) camera.position.add(_v.set(rr(-1, 1), rr(-1, 1), rr(-1, 1)).multiplyScalar(camShake * .6));
  camera.lookAt(camLook); camera.fov = lerp(camera.fov, fov, damp(4, dt)); camera.updateProjectionMatrix();
}


/* ============================ PHOTO MODE ============================
   Freezes the shift, hides the HUD and hands over an orbit camera around Matt (or the Camry).
   Five colour filters preview live (SVG colour matrices on the canvas) and are baked into the saved
   picture with the same matrices, plus an optional caption frame. */
const satM = k => { const a = .2126 * (1 - k), b = .7152 * (1 - k), c = .0722 * (1 - k); return [a + k, b, c, 0, 0, a, b + k, c, 0, 0, a, b, c + k, 0, 0]; };
const noirM = (() => { const c = 1.35, o = .5 - .5 * c; return [.2126 * c, .7152 * c, .0722 * c, 0, o, .2126 * c, .7152 * c, .0722 * c, 0, o, .2126 * c, .7152 * c, .0722 * c, 0, o]; })();
const PHF = [
  { k: 'none', n: 'NONE' },
  { k: 'vivid', n: 'VIVID', m: satM(1.5) },
  { k: 'golden', n: 'GOLDEN HOUR', m: [1.12, .12, 0, 0, .03, .04, 1.0, 0, 0, .01, 0, .02, .8, 0, 0] },
  { k: 'neon', n: 'NEON NIGHTS', m: [1.18, 0, .16, 0, 0, 0, .86, .12, 0, 0, .18, .08, 1.22, 0, .03] },
  { k: 'noir', n: 'NOIR', m: noirM }
];
(() => {   // the live-preview filters
  const ns = 'http://www.w3.org/2000/svg', svg = document.createElementNS(ns, 'svg'); svg.setAttribute('width', 0); svg.setAttribute('height', 0); svg.style.position = 'absolute';
  PHF.forEach(f => { if (!f.m) return; const fl = document.createElementNS(ns, 'filter'); fl.id = 'phf-' + f.k; fl.setAttribute('color-interpolation-filters', 'sRGB');
    const cm = document.createElementNS(ns, 'feColorMatrix'); cm.setAttribute('type', 'matrix'); cm.setAttribute('values', f.m.join(' ') + ' 0 0 0 1 0'); fl.appendChild(cm); svg.appendChild(fl); });
  document.body.appendChild(svg);
})();
const ph = { on: false, yaw: 0, pitch: .4, dist: 18, tgt: new THREE.Vector3(), f: 0, frame: true, tag: true, ptrs: new Map(), pinch: 0 };
const photoAllowed = () => G.mode === 'play' && !G.paused && !G.modal && !G.transition && !(G.epi && G.epi.stage !== 'drive') && $('m-call').classList.contains('hidden');
function photoEnter() {
  if (ph.on || !photoAllowed()) return;
  ph.on = G.photo = true; Snd.click(); Snd.suspend();
  (G.inCar && G.loc === 'ext' ? ph.tgt.copy(camry.position) : matt.getWorldPosition(ph.tgt)); ph.tgt.y += G.inCar ? 1.4 : 2.4;
  const off = camera.position.clone().sub(ph.tgt); ph.dist = clamp(off.length(), 6, 70); ph.pitch = clamp(Math.asin(off.y / off.length()), .04, 1.35); ph.yaw = Math.atan2(off.x, off.z);
  arrow.visible = false; document.body.classList.add('photo'); $('photo').classList.remove('hidden'); renderPhotoUI();
}
function photoExit() {
  if (!ph.on) return; ph.on = G.photo = false; canvas.style.filter = ''; matt.userData.spr.visible = true;
  document.body.classList.remove('photo'); $('photo').classList.add('hidden'); $('photo-view').classList.add('hidden');
  Snd.resume(); last = performance.now(); Snd.click();
}
function renderPhotoUI() {
  const box = $('ph-filters'); box.innerHTML = '';
  PHF.forEach((f, i) => { const b = document.createElement('button'); b.className = 'phf' + (i === ph.f ? ' on' : ''); b.innerHTML = f.n + '<span class="kh num">' + (i + 1) + '</span>';
    b.addEventListener('click', () => { ph.f = i; Snd.click(); renderPhotoUI(); }); box.appendChild(b); });
  canvas.style.filter = PHF[ph.f].m ? 'url(#phf-' + PHF[ph.f].k + ')' : '';
  $('ph-frame').textContent = 'CAPTION: ' + (ph.frame ? 'ON' : 'OFF'); $('ph-tag').textContent = 'NAMEPLATE: ' + (ph.tag ? 'ON' : 'OFF');
  matt.userData.spr.visible = ph.tag;
}
function updatePhoto(dt) {
  ph.yaw -= stickX() * 1.6 * dt; ph.pitch = clamp(ph.pitch - stickY() * 1.1 * dt, .04, 1.35);
  const cp = Math.cos(ph.pitch); camera.position.set(ph.tgt.x + Math.sin(ph.yaw) * cp * ph.dist, ph.tgt.y + Math.sin(ph.pitch) * ph.dist, ph.tgt.z + Math.cos(ph.yaw) * cp * ph.dist);
  if (camera.position.y < .6) camera.position.y = .6;
  camera.lookAt(ph.tgt); camera.fov = lerp(camera.fov, 50, damp(6, dt)); camera.updateProjectionMatrix();
  skyDome.position.copy(camera.position);
}
const zoomPhoto = k => { ph.dist = clamp(ph.dist * k, 4, 90); };
(() => {   // drag to orbit, pinch or wheel to zoom
  const el = $('ph-touch');
  el.addEventListener('pointerdown', e => { el.setPointerCapture(e.pointerId); ph.ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY }); ph.pinch = 0; });
  el.addEventListener('pointermove', e => {
    const p = ph.ptrs.get(e.pointerId); if (!p) return;
    if (ph.ptrs.size === 1) { ph.yaw -= (e.clientX - p.x) * .008; ph.pitch = clamp(ph.pitch + (e.clientY - p.y) * .006, .04, 1.35); }
    p.x = e.clientX; p.y = e.clientY;
    if (ph.ptrs.size === 2) { const [a, b] = [...ph.ptrs.values()], d = Math.hypot(a.x - b.x, a.y - b.y); if (ph.pinch) zoomPhoto(ph.pinch / d); ph.pinch = d; }
  });
  const up = e => { ph.ptrs.delete(e.pointerId); ph.pinch = 0; };
  el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
  el.addEventListener('wheel', e => { e.preventDefault(); zoomPhoto(1 + clamp(e.deltaY, -100, 100) * .0012); }, { passive: false });
})();
function photoShoot() {
  updatePhoto(0); renderScene(0);
  const src = renderer.domElement, W = src.width, H = src.height, cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const x = cv.getContext('2d'); x.drawImage(src, 0, 0);
  const m = PHF[ph.f].m;
  if (m) { const img = x.getImageData(0, 0, W, H), d = img.data;
    for (let i = 0; i < d.length; i += 4) { const r = d[i], g = d[i + 1], b = d[i + 2];
      d[i] = m[0] * r + m[1] * g + m[2] * b + m[4] * 255; d[i + 1] = m[5] * r + m[6] * g + m[7] * b + m[9] * 255; d[i + 2] = m[10] * r + m[11] * g + m[12] * b + m[14] * 255; }
    x.putImageData(img, 0, 0); }
  const vg = x.createRadialGradient(W / 2, H * .45, Math.min(W, H) * .45, W / 2, H * .45, Math.max(W, H) * .75); vg.addColorStop(0, 'rgba(42,12,58,0)'); vg.addColorStop(1, 'rgba(42,12,58,.45)'); x.fillStyle = vg; x.fillRect(0, 0, W, H);
  if (ph.frame) {
    const u = H / 720, pad = 28 * u, g = x.createLinearGradient(0, H - 150 * u, 0, H); g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,.55)'); x.fillStyle = g; x.fillRect(0, H - 150 * u, W, 150 * u);
    x.textBaseline = 'alphabetic'; x.fillStyle = '#fff'; x.font = 'italic 900 ' + Math.round(34 * u) + 'px Impact, "Arial Black", Arial'; x.fillText('MATT GILMAN SIMULATOR', pad, H - pad - 26 * u);
    const zn = G.loc === 'int' ? 'EY OFFICE' : (ZN[G.zone] || 'TALLAHASSEE'); x.fillStyle = '#7be8ff'; x.font = '800 ' + Math.round(15 * u) + 'px Arial';
    x.fillText((zn + '  \u00b7  ' + fmtShort(G.gm) + '  \u00b7  ' + $('wx').textContent).toUpperCase(), pad, H - pad);
  }
  Snd.resume(); Snd.shutter(); setTimeout(() => ph.on && Snd.suspend(), 260);
  const fl = $('ph-flash'); fl.classList.remove('go'); void fl.offsetWidth; fl.classList.add('go'); unlock('photo');
  cv.toBlob(blob => { if (!blob) return; ph.blob = blob; if (ph.url) URL.revokeObjectURL(ph.url); ph.url = URL.createObjectURL(blob);
    $('pv-img').src = ph.url; $('pv-save').href = ph.url; $('pv-save').download = 'matt-gilman-' + fmtShort(G.gm).replace(/[: ]/g, '') + '.jpg';
    const file = new File([blob], 'matt-gilman-photo.jpg', { type: 'image/jpeg' }); ph.file = file;
    $('pv-share').classList.toggle('hidden', !(navigator.canShare && navigator.canShare({ files: [file] })));
    $('photo-view').classList.remove('hidden'); }, 'image/jpeg', .92);
}
$('pv-share').addEventListener('click', async () => { try { await navigator.share({ files: [ph.file], title: 'Matt Gilman Simulator' }); } catch (_) {} });
$('pv-close').addEventListener('click', () => $('photo-view').classList.add('hidden'));
$('ph-shot').addEventListener('click', () => photoShoot());
$('ph-exit').addEventListener('click', () => photoExit());
$('ph-frame').addEventListener('click', () => { ph.frame = !ph.frame; Snd.click(); renderPhotoUI(); });
$('ph-tag').addEventListener('click', () => { ph.tag = !ph.tag; Snd.click(); renderPhotoUI(); });
$('photo-btn').addEventListener('click', () => photoEnter());
function photoKey(e) {
  const c = e.code;
  if (c === 'Escape' || c === 'KeyC') { if (!e.repeat) { if (!$('photo-view').classList.contains('hidden')) $('photo-view').classList.add('hidden'); else photoExit(); } return true; }
  if (c === 'Space' || c === 'Enter') { if (!e.repeat) photoShoot(); return true; }
  if (/^Digit[1-5]$/.test(c)) { ph.f = +c.slice(5) - 1; renderPhotoUI(); return true; }
  if (c === 'KeyQ' || c === 'Minus' || c === 'NumpadSubtract') { zoomPhoto(1.08); return true; }
  if (c === 'KeyE' || c === 'Equal' || c === 'NumpadAdd') { zoomPhoto(1 / 1.08); return true; }
  if (c === 'KeyH') { if (!e.repeat) { ph.frame = !ph.frame; renderPhotoUI(); } return true; }
  if (c === 'KeyN') { if (!e.repeat) { ph.tag = !ph.tag; renderPhotoUI(); } return true; }
  if (c === 'KeyP' || c === 'KeyM' || c === 'KeyF' || c === 'KeyR') return true;
  return false;   // WASD / arrows fall through to the stick and orbit the camera
}


/* ============================ GARAGE ============================
   Every finished shift pays its score into a garage wallet. Spend it on paint, rims, underglow and window tint
   for the Camry, previewed live on the title screen. Purchases and the current look are saved on the device. */
const GARAGE = {
  paint: { n: 'PAINT', items: [['black', 'MIDNIGHT BLACK', 0x0f1116, 0], ['white', 'PEARL WHITE', 0xeef0f4, 800], ['silver', 'CHROME SILVER', 0xaab2bf, 1200], ['red', 'GARNET RED', 0x9a1c30, 1200],
    ['teal', 'GULF TEAL', 0x14a6a0, 2000], ['orange', 'SUNSET ORANGE', 0xff7a2e, 2000], ['pink', 'FLAMINGO PINK', 0xff5fa8, 2500], ['violet', 'NEON VIOLET', 0x7a3cff, 3000], ['gold', 'CAPITOL GOLD', 0xd9a92a, 5000]] },
  rims: { n: 'RIMS', items: [['silver', 'STOCK SILVER', 0xc0c4cc, 0], ['black', 'GLOSS BLACK', 0x1a1a1e, 600], ['gold', 'GOLD', 0xe0b030, 1500], ['pink', 'HOT PINK', 0xff4fa3, 1500], ['teal', 'ELECTRIC TEAL', 0x2de2e6, 1500]] },
  glow: { n: 'UNDERGLOW', items: [['none', 'NONE', null, 0], ['pink', 'PINK', 0xff4fa3, 2500], ['teal', 'TEAL', 0x2de2e6, 2500], ['gold', 'GOLD', 0xffcf4a, 2500], ['lime', 'LIME', 0x6cf08e, 2500], ['violet', 'VIOLET', 0x9a5cff, 2500]] },
  tint: { n: 'TINT', items: [['stock', 'STOCK', [0x24344a, .55], 0], ['limo', 'LIMO', [0x05070c, .9], 800], ['sunset', 'SUNSET', [0xff7a5a, .5], 1200], ['ice', 'ICE', [0x7be8ff, .42], 1200]] }
};
const GCATS = Object.keys(GARAGE);
const garage = Object.assign({ wallet: null, owned: {}, paint: 'black', rims: 'silver', glow: 'none', tint: 'stock' }, store.get('mgs-garage', {}));
if (garage.wallet == null) { const b = loadBest(); garage.wallet = b ? Math.min(b.score, 6000) : 0; }   // returning players start with their best shift (up to $6,000)
const saveGarage = () => store.set('mgs-garage', garage);
const gItem = (cat, id) => GARAGE[cat].items.find(i => i[0] === id) || GARAGE[cat].items[0];
const gOwned = (cat, id) => gItem(cat, id)[3] === 0 || !!garage.owned[cat + ':' + id];
function applyLook(look) {   // look: { paint, rims, glow, tint } (ids)
  const u = camry.userData;
  u.paint.color.setHex(gItem('paint', look.paint)[2]).convertSRGBToLinear(); u.rimM.color.setHex(gItem('rims', look.rims)[2]).convertSRGBToLinear();
  const gl = gItem('glow', look.glow)[2]; u.glow.visible = gl != null; if (gl != null) u.glow.material.color.setHex(gl).convertSRGBToLinear();
  const t = gItem('tint', look.tint)[2]; u.glass.color.setHex(t[0]).convertSRGBToLinear(); u.glass.opacity = t[1];
}
const gar = { on: false, cat: 'paint', look: null, sel: null, yaw: .6, drag: null, night: false };
function garageOpen() {
  Snd.init(); Snd.click(); gar.on = true; gar.look = { paint: garage.paint, rims: garage.rims, glow: garage.glow, tint: garage.tint }; gar.sel = null;
  $('title').classList.add('hidden'); $('garage').classList.remove('hidden'); renderGarage();
}
function garageClose() {
  gar.on = false; applyLook(garage); G.gm = T_START; gar.night = false; Snd.click();
  $('garage').classList.add('hidden'); $('title').classList.remove('hidden'); renderTitle();
}
function renderGarage() {
  $('gw').textContent = '$' + garage.wallet.toLocaleString('en-US');
  $('g-tabs').innerHTML = GCATS.map(c => '<button data-c="' + c + '" class="' + (c === gar.cat ? 'on' : '') + '">' + GARAGE[c].n + '</button>').join('');
  $('g-tabs').querySelectorAll('button').forEach(b => b.addEventListener('click', () => { gar.cat = b.dataset.c; gar.sel = null; gar.look[gar.cat] = garage[gar.cat]; applyLook(gar.look); Snd.click(); renderGarage(); }));
  const cat = gar.cat, cur = gar.sel || garage[cat];
  $('g-items').innerHTML = GARAGE[cat].items.map(([id, name, val, price]) => {
    const col = val == null ? 'transparent' : Array.isArray(val) ? '#' + val[0].toString(16).padStart(6, '0') : '#' + val.toString(16).padStart(6, '0');
    const tagT = garage[cat] === id ? 'EQUIPPED' : gOwned(cat, id) ? 'OWNED' : '$' + price.toLocaleString('en-US');
    return '<button data-id="' + id + '" class="gi' + (id === cur ? ' sel' : '') + (garage[cat] === id ? ' eq' : '') + '"><i style="background:' + col + '"' + (val == null ? ' class="none"' : '') + '></i><b>' + name + '</b><small>' + tagT + '</small></button>';
  }).join('');
  $('g-items').querySelectorAll('.gi').forEach(b => b.addEventListener('click', () => { gar.sel = b.dataset.id; gar.look[cat] = gar.sel; applyLook(gar.look); Snd.click(); renderGarage(); }));
  const act = $('g-act'), id = gar.sel;
  if (!id || id === garage[cat]) { act.textContent = 'EQUIPPED'; act.className = 'gbtn wide off'; act.onclick = null; }
  else if (gOwned(cat, id)) { act.textContent = 'EQUIP ' + gItem(cat, id)[1]; act.className = 'gbtn green wide'; act.onclick = () => { garage[cat] = id; saveGarage(); Snd.good(); gar.sel = null; renderGarage(); }; }
  else { const price = gItem(cat, id)[3], short = price - garage.wallet;
    if (short > 0) { act.textContent = 'NEED $' + short.toLocaleString('en-US') + ' MORE'; act.className = 'gbtn wide off'; act.onclick = null; }
    else { act.textContent = 'BUY FOR $' + price.toLocaleString('en-US'); act.className = 'gbtn green wide';
      act.onclick = () => { garage.wallet -= price; garage.owned[cat + ':' + id] = true; garage[cat] = id; saveGarage(); Snd.coin(); Snd.ding(); const first = !achGot.garage; unlock('garage', true); gar.sel = null; renderGarage(); if (first) { G.newAch = []; $('g-act').textContent = 'ACHIEVEMENT UNLOCKED: FRESH PAINT'; } }; } }
  $('g-night').textContent = gar.night ? 'PREVIEW: NIGHT' : 'PREVIEW: DAY';
}
$('garage-btn').addEventListener('click', garageOpen);
$('g-done').addEventListener('click', garageClose);
$('g-night').addEventListener('click', () => { gar.night = !gar.night; G.gm = gar.night ? 1090 : T_START; Snd.click(); renderGarage(); });
(() => { const el = $('g-touch');
  el.addEventListener('pointerdown', e => { el.setPointerCapture(e.pointerId); gar.drag = e.clientX; });
  el.addEventListener('pointermove', e => { if (gar.drag == null) return; gar.yaw -= (e.clientX - gar.drag) * .01; gar.drag = e.clientX; });
  const up = () => { gar.drag = null; }; el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
})();
function updateGlow() {   // underglow breathes a little and is much brighter after dark
  const u = camry.userData; if (!u.glow.visible) return;
  u.glow.material.opacity = (.3 + .55 * Math.max(NIGHT.glow, 0)) * (.88 + .12 * Math.sin(G.t * 3));
}

/* ============================ PAUSE / MUTE / HOTKEYS ============================ */
function setPaused(on) {
  if (G.mode !== 'play' || G.paused === on) return;
  if (on && ph.on) photoExit();
  G.paused = on; $('pause').classList.toggle('hidden', !on);
  if (on) Snd.suspend(); else { Snd.resume(); last = performance.now(); }
}
function syncMuteUI() {
  $('btn-mute').classList.toggle('muted', Snd.muted); $('btn-mute').setAttribute('aria-label', Snd.muted ? 'Unmute sound' : 'Mute sound');
  $('pause-mute').textContent = 'SOUND: ' + (Snd.muted ? 'OFF' : 'ON');
}
function toggleMute() { Snd.init(); Snd.setMuted(!Snd.muted); syncMuteUI(); }
syncMuteUI();
$('btn-mute').addEventListener('pointerdown', e => { e.preventDefault(); e.stopPropagation(); toggleMute(); });
$('pause-mute').addEventListener('pointerdown', e => { e.preventDefault(); toggleMute(); });
$('btn-pause').addEventListener('pointerdown', e => { e.preventDefault(); e.stopPropagation(); setPaused(true); });
$('resume-btn').addEventListener('pointerdown', e => { e.preventDefault(); setPaused(false); });
// leaving the app / tab: stop the clock and silence the engine and ringtone
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { if (G.mode === 'play') setPaused(true); Snd.suspend(); }
  else if (!G.paused) Snd.resume();
});

// keyboard shortcuts for the mini-games and system actions; returns true when the key was used
const SCRUM_KEYS = { Digit1: 0, Digit2: 1, Digit3: 2, Numpad1: 0, Numpad2: 1, Numpad3: 2 };
function hotkey(e) {
  const c = e.code;
  if (gar.on) { if (c === 'Escape') { garageClose(); return true; } return c !== 'KeyM' ? false : (toggleMute(), true); }
  if (panelOpen()) { if (c === 'Escape') { closePanels(); return true; } return c !== 'KeyM' ? true : (toggleMute(), true); }
  if (c === 'KeyM') { if (!e.repeat) toggleMute(); return true; }
  if (G.mode !== 'play') return false;
  if (ph.on) return photoKey(e);
  if (G.paused) { if (!e.repeat && (c === 'KeyP' || c === 'Escape' || c === 'Enter' || c === 'Space')) setPaused(false); return true; }
  if (c === 'KeyP') { if (!e.repeat) setPaused(true); return true; }
  if (!$('m-call').classList.contains('hidden') && (c === 'KeyY' || c === 'KeyN')) {
    const b = [...$('call-btns').children].find(el => el.dataset.key === (c === 'KeyY' ? 'Y' : 'N'));
    if (b) { if (!e.repeat) b._fn(); return true; }
  }
  if (G.modal) {
    const m = G.modal;
    if (c === 'Escape') { if (!e.repeat && m !== 'scrum') { Snd.click(); closeModal(); } return true; }
    if (m === 'copilot' && (c === 'ArrowLeft' || c === 'KeyA' || c === 'ArrowRight' || c === 'KeyD')) { if (!e.repeat) cpAnswer(c === 'ArrowRight' || c === 'KeyD'); return true; }
    if (m === 'scrum' && c in SCRUM_KEYS) { const b = $('sc-options').children[SCRUM_KEYS[c]]; if (b && !e.repeat) b._pick(); return true; }
    if (m === 'lunch' && (c === 'Space' || c === 'Enter' || c === 'KeyE')) { if (!e.repeat) luPress(); return true; }
    return false;
  }
  if (c === 'Escape') { if (!e.repeat) setPaused(true); return true; }
  if (c === 'KeyF') { if (!e.repeat) fastForward(); return true; }
  if (c === 'KeyC') { if (!e.repeat) photoEnter(); return true; }
  if (c === 'KeyR' && G.inCar && G.loc === 'ext') { if (!e.repeat) Radio.cycle(); return true; }
  return false;
}

/* ============================ START / LOOP ============================ */
function resize() {
  const w = innerWidth, h = innerHeight; renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix();
  if (composer) composer.setSize(w, h);
  const cv = $('confetti'); if (confetti) { cv.width = w; cv.height = h; }
}
window.addEventListener('resize', resize); window.addEventListener('orientationchange', () => setTimeout(resize, 200));

(() => {   // iPhone/iPad Safari, not already installed: suggest Add to Home Screen
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const installed = navigator.standalone || (window.matchMedia && (matchMedia('(display-mode: standalone)').matches || matchMedia('(display-mode: fullscreen)').matches));
  if (ios && !installed) $('a2hs').classList.remove('hidden');
})();
function rotateTip() {
  if (G.mode !== 'play' || document.body.classList.contains('kbd') || innerHeight <= innerWidth) return;
  try { if (localStorage.getItem('mgs-rotate-tip')) return; localStorage.setItem('mgs-rotate-tip', '1'); } catch (_) { return; }
  toast('TIP: TURN YOUR PHONE SIDEWAYS FOR A WIDER VIEW', 3200);
}
function startGame(mode) {
  if (G.mode !== 'title') return; mode = mode === 'free' ? 'free' : 'daily';
  setupRun(mode); closePanels();
  Snd.init(); G.mode = 'play'; G.runT = 0; setTimeout(rotateTip, 3600); $('title').classList.add('hidden'); $('hud').classList.remove('hidden'); $('controls').classList.remove('hidden');
  if (G.idleJoy) G.idleJoy(); cine(mode === 'daily' ? 'DAILY SHIFT  ·  ' + dayLabel(RUN.key) : 'FREE PLAY', 'TALLAHASSEE, 7:30 AM'); setTimeout(() => { if (G.mode === 'play') toast('RUN TO YOUR BLACK CAMRY!', 2600); }, 3200); setTimeout(() => { if (G.mode === 'play') toast(forecastText(), 3000); }, 6000); camSnap = true; G.zone = 1;
}
const startBtn = (id, mode) => { $(id).addEventListener('pointerdown', e => { e.preventDefault(); startGame(mode); }); $(id).addEventListener('click', () => startGame(mode)); };
startBtn('start-btn', 'daily'); startBtn('free-btn', 'free');

/* ---- title screen: today's shift, records, achievements ---- */
function renderTitle() {
  const b = loadBest(), d = loadDaily()[todayKey()];
  $('start-btn').innerHTML = 'DAILY SHIFT &middot; ' + dayLabel(todayKey()) + '<small>Same puzzles for everyone today</small>';
  const lines = [];
  if (d) lines.push("TODAY'S BEST: " + d.score.toLocaleString('en-US') + ' (' + d.rank + ')');
  if (b) lines.push('ALL-TIME BEST: ' + b.score.toLocaleString('en-US'));
  if (ghost.best) lines.push('COMMUTE RECORD: ' + fmtSecs(ghost.best.t));
  lines.push('GARAGE WALLET: $' + garage.wallet.toLocaleString('en-US'));
  $('best-line').innerHTML = lines.join('<br>'); $('best-line').classList.toggle('hidden', !lines.length);
  renderAchPanel();
}
renderTitle();

/* ---- settings and achievements panels ---- */
const SETTING_OPTS = {
  vol: [[25, 'LOW'], [50, 'MED'], [75, 'HIGH'], [100, 'MAX']],
  steer: [[.75, 'GENTLE'], [1, 'NORMAL'], [1.3, 'SHARP']],
  lefty: [[false, 'RIGHT THUMB'], [true, 'LEFT THUMB']],
  bigbtn: [[false, 'NORMAL'], [true, 'LARGE']],
  ghost: [[true, 'ON'], [false, 'OFF']],
  shake: [[true, 'ON'], [false, 'OFF']],
  weather: [['auto', 'FORECAST'], ['clear', 'ALWAYS CLEAR'], ['rain', 'ALWAYS RAIN']]
};
function applySettings() {
  document.body.classList.toggle('lefty', !!SET.lefty); document.body.classList.toggle('bigbtn', !!SET.bigbtn);
  Snd.applyLevel(); if (G.idleJoy) setTimeout(G.idleJoy, 0);
}
function renderSettings() {
  document.querySelectorAll('#settings .seg').forEach(seg => {
    const k = seg.dataset.k; seg.innerHTML = '';
    SETTING_OPTS[k].forEach(([v, label]) => { const b = document.createElement('button'); b.textContent = label; if (SET[k] === v) b.className = 'on';
      b.addEventListener('click', () => { SET[k] = v; saveSettings(); applySettings(); renderSettings(); if (k === 'vol') { Snd.init(); Snd.coin(); } }); seg.appendChild(b); });
  });
}
function openPanel(id) { closePanels(); $(id).classList.remove('hidden'); if (id === 'settings') renderSettings(); else renderAchPanel(); }
function closePanels() { ['settings', 'ach-panel'].forEach(id => $(id).classList.add('hidden')); }
const panelOpen = () => !$('settings').classList.contains('hidden') || !$('ach-panel').classList.contains('hidden');
$('set-btn').addEventListener('click', () => openPanel('settings'));
$('pause-set').addEventListener('click', () => openPanel('settings'));
$('ach-btn').addEventListener('click', () => openPanel('ach-panel'));
document.querySelectorAll('.panel .close').forEach(b => b.addEventListener('click', closePanels));
applySettings();
window.addEventListener('pointerdown', () => Snd.init(), { passive: true });
$('radio-btn').addEventListener('pointerdown', e => { e.preventDefault(); e.stopPropagation(); Snd.init(); Radio.cycle(); });

let last = performance.now(), mmT = 0;
// adaptive resolution: if the frame rate stays low, render fewer pixels (down to 1.25x); raise it again when there is headroom
const DPR_MAX = Math.min(window.devicePixelRatio || 1, 2), DPR_MIN = Math.min(1.25, DPR_MAX);
const fpsWin = { t: 0, n: 0, slow: 0, fast: 0, bad: false };
G.dpr = DPR_MAX;
// quality tiers: 2 = full post (bloom), 1 = plain renderer (bloom bypassed), 0 = plain renderer after lowest DPR step.
// Mobile is capped at tier 1 so Safari never has to run the post chain; desktop starts at the full tier.
const POST_CAPABLE = !MOBILE_GFX && !!(THREE.EffectComposer && THREE.RenderPass && THREE.ShaderPass && THREE.UnrealBloomPass && THREE.CopyShader && THREE.LuminosityHighPassShader);
const QUALITY = { tier: POST_CAPABLE ? 2 : 1, max: POST_CAPABLE ? 2 : 1 };
function setQualityTier(t) { QUALITY.tier = clamp(t | 0, 0, QUALITY.max); return QUALITY.tier; }
function initPost() {
  if (!POST_CAPABLE) return;
  composer = new THREE.EffectComposer(renderer);
  // The scene is rendered with the Phase 1 ACES+sRGB pipeline directly into these sRGB targets,
  // and the final copy pass writes those display values raw (no second tone map / gamma pass).
  composer.renderTarget1.texture.encoding = THREE.sRGBEncoding;
  composer.renderTarget2.texture.encoding = THREE.sRGBEncoding;
  composer.addPass(new THREE.RenderPass(scene, camera));
  bloomPass = new THREE.UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), .42, .48, .89);
  composer.addPass(bloomPass);
  composer.addPass(new THREE.ShaderPass(THREE.CopyShader));
  composer.setSize(innerWidth, innerHeight);
  setQualityTier(QUALITY.max);
}
function renderScene(dt) {
  if (composer && QUALITY.tier >= 2) composer.render(dt);
  else renderer.render(scene, camera);
}
function trackFps(raw) {
  if (G.mode !== 'play' || G.paused) return;
  if (raw > .25) fpsWin.bad = true;                  // a hitch (tab switch, alert): ignore this window
  fpsWin.t += raw; fpsWin.n++; if (fpsWin.t < 2) return;
  const fps = fpsWin.n / fpsWin.t, bad = fpsWin.bad; fpsWin.t = fpsWin.n = 0; fpsWin.bad = false; if (bad) return;
  if (fps < 40) { fpsWin.fast = 0;
    if (++fpsWin.slow >= 2) {
      if (QUALITY.tier > 0) QUALITY.tier--;
      if (DPR_MAX > 1 && G.dpr > DPR_MIN) { G.dpr = Math.max(DPR_MIN, G.dpr - .25); renderer.setPixelRatio(G.dpr); if (composer) composer.setPixelRatio(G.dpr); if (shadowRes > 1024) setShadowRes(1024); }
      fpsWin.slow = 0;
    }
  } else if (fps > 55) { fpsWin.slow = 0;
    if (++fpsWin.fast >= 4) {
      if (DPR_MAX > 1 && G.dpr < DPR_MAX) { G.dpr = Math.min(DPR_MAX, G.dpr + .25); renderer.setPixelRatio(G.dpr); if (composer) composer.setPixelRatio(G.dpr); if (G.dpr >= DPR_MAX && shadowRes < SHADOW_MAX) setShadowRes(SHADOW_MAX); }
      else if (QUALITY.tier < QUALITY.max) QUALITY.tier++;
      fpsWin.fast = 0;
    }
  } else fpsWin.slow = fpsWin.fast = 0;
}
function frame(now) {
  requestAnimationFrame(frame);
  const raw = (now - last) / 1000, dt = Math.min(.05, raw); last = now; trackFps(raw);
  if (G.mode === 'play' && ph.on) { updatePhoto(dt); updateSunShadow(); renderScene(dt); return; }
  if (G.mode === 'play' && G.paused) { updateSunShadow(); renderScene(dt); return; }
  if (G.mode === 'play') {
    update(dt);
    updateWeather(dt); const night = updateSky(G.gm), beam = camry.userData.beam; if (G.loc === 'ext') updateNight(G.gm);
    const lit = Math.max(night, WX.rain * .7); beam.visible = lit > .15 && G.loc === 'ext'; beam.material.opacity = lit * .5;
    if (G.mode === 'play') {
      // visuals follow state
      if (G.loc === 'int' && matt.parent !== intr) intr.add(matt);
      matt.visible = !G.inCar; matt.position.set(G.foot.x, 0, G.foot.z); poseMatt(dt);
      updateCamera(dt); updateHUD(dt); updateGlow(); updateHeat(dt); updateBanner(dt); updateArea(dt); updateGrade(); Radio.update(dt); mmT -= dt; if (mmT <= 0) { mmT = .05; drawMinimap(); }
      const pt = G.hunger < 30 && !G.done.lunch ? 1 : 0; matt.userData.spr.visible = !G.inCar;
    }
  } else if (G.mode === 'title') {
    G.t += dt; updateSky(G.gm); updateNight(G.gm); matt.position.set(G.foot.x, 0, G.foot.z); poseMatt(dt); updateCamera(dt, true);
    camry.position.set(G.car.x, 0, G.car.z); camry.rotation.y = G.car.h; updateGlow();
  } else {
    G.t += dt; updateConfetti(dt); if (G.rpgCanvas && G.rpgCanvas.isConnected) drawRPG(G.rpgCanvas, G.t);
  }
  updateSunShadow();
  renderScene(dt);
}

/* ====================== STATIC GEOMETRY MERGING ======================
   The world is built from ~2,000 small meshes. Each one is a separate draw call, which is what costs
   frame time and battery on phones (the triangle count is tiny). After building, every static mesh is
   baked into one mesh per (material, map cell): same look, a few dozen draw calls, and cells off-screen
   are still culled. Anything that moves, animates or swaps material is listed in `skip` and left alone. */
function mergeStatic(root, skip, cell) {
  root.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(root.matrixWorld).invert(), buckets = new Map(), victims = [], m = new THREE.Matrix4(), nm = new THREE.Matrix3(), wp = new THREE.Vector3();
  (function walk(o) {
    if (skip.has(o)) return;
    if (o.isMesh && o.geometry && o.geometry.isBufferGeometry && o.geometry.attributes.position && o.geometry.attributes.normal) {
      const g = o.geometry, mats = Array.isArray(o.material) ? o.material : [o.material];
      const total = g.index ? g.index.count : g.attributes.position.count;
      const groups = Array.isArray(o.material) && g.groups.length ? g.groups : [{ start: 0, count: total, materialIndex: 0 }];
      o.getWorldPosition(wp); const key = Math.round(wp.x / cell) + ',' + Math.round(wp.z / cell);
      const mw = new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld);
      groups.forEach(gr => { const mat = mats[gr.materialIndex]; if (!mat) return; const k = mat.uuid + '|' + key;
        if (!buckets.has(k)) buckets.set(k, { mat, items: [], cast: false, recv: false });
        const b = buckets.get(k); b.cast = b.cast || !!o.castShadow; b.recv = b.recv || !!o.receiveShadow;
        b.items.push({ g, mw, start: gr.start, count: Math.min(gr.count, total - gr.start) }); });
      victims.push(o);
    }
    o.children.slice().forEach(walk);
  })(root);
  buckets.forEach(({ mat, items, cast, recv }) => {
    let nv = 0, ni = 0; items.forEach(it => { nv += it.g.attributes.position.count; ni += it.count; });
    const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), uv = new Float32Array(nv * 2), idx = nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni);
    let vo = 0, io = 0; const v = new THREE.Vector3();
    items.forEach(it => {
      const P = it.g.attributes.position, N = it.g.attributes.normal, U = it.g.attributes.uv, I = it.g.index; m.copy(it.mw); nm.getNormalMatrix(m);
      for (let i = 0; i < P.count; i++) {
        v.fromBufferAttribute(P, i).applyMatrix4(m); pos.set([v.x, v.y, v.z], (vo + i) * 3);
        v.fromBufferAttribute(N, i).applyMatrix3(nm).normalize(); nor.set([v.x, v.y, v.z], (vo + i) * 3);
        if (U) { uv[(vo + i) * 2] = U.getX(i); uv[(vo + i) * 2 + 1] = U.getY(i); }
      }
      for (let i = 0; i < it.count; i++) idx[io + i] = vo + (I ? I.getX(it.start + i) : it.start + i);
      vo += P.count; io += it.count;
    });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geo.setIndex(new THREE.BufferAttribute(idx, 1)); geo.computeBoundingSphere();
    const merged = new THREE.Mesh(geo, mat); merged.castShadow = cast; merged.receiveShadow = recv; root.add(merged);
  });
  victims.forEach(o => o.parent && o.parent.remove(o));
  (function prune(o) { o.children.slice().forEach(prune); if (o !== root && !o.isMesh && !o.isSprite && !skip.has(o) && o.children.length === 0 && o.parent) o.parent.remove(o); })(root);
  return { meshes: victims.length, merged: buckets.size };
}

/* ============================ INIT ============================ */
{
  const extDynamic = new Set(ext.children);                        // camry, smoke puffs: added before the world is built
  buildExterior(); extDynamic.add(zoneMesh); extDynamic.add(doorRing);
  markShadows(ext);
  G.mergeStats = { ext: mergeStatic(ext, extDynamic, 120) };
  buildCones(); buildTraffic(); buildSide();
  buildInterior();
  markShadows(intr);
  G.mergeStats.int = mergeStatic(intr, new Set([turnArm, ...Object.values(RINGS).map(R => R.mesh)]), 1e6);
  buildCoworkers();
}
loadPalmAsset();
camry.position.set(G.car.x, 0, G.car.z); camry.rotation.y = G.car.h; camry.userData.driver.visible = false; applyLook(garage);
matt.position.set(G.foot.x, 0, G.foot.z); matt.rotation.y = G.foot.h;
resize(); camSnap = true; initPost();
window.MGS = { palms: () => ({ ready: palmsReady, spots: PALM_SPOTS.length, source: palmSource }), garage, gar, garageOpen, garageClose, applyLook, G, RUN, SIDE, NIGHT, WX, ph, photoEnter, photoExit, photoShoot, nearMiss, crash, SET, ghost, npcs, achGot, unlock, setupRun, epiGo, epiScene, epiOrder, startEpilogue, carInTav, TAV, CGROUPS: () => CGROUPS, SCRUM: () => SCRUM, updateSky, shareCard, cardBlob, input, RINGS, ROUTE, camry, matt, collectibles, actors, cones, openModal, closeModal, enterOffice, actBadge, addToken, bust, win, startGame, ffTarget, setPaused, startCall, call, Snd, cp, guide, camera, renderer, scene, trackFps, QUALITY, setQualityTier, envInfo: () => ({ key: envKey, hasMap: !!envRT }), bloom: () => bloomPass, post: () => ({ tier: QUALITY.tier, composer: !!composer, bloom: bloomPass ? { strength: bloomPass.strength, radius: bloomPass.radius, threshold: bloomPass.threshold } : null }) };   // debug hook
requestAnimationFrame(frame);
window.MGS_BOOTED = true;
try { const m = sessionStorage.getItem('mgs-retry'); if (m) { sessionStorage.removeItem('mgs-retry'); startGame(m === 'free' ? 'free' : 'daily'); } } catch (_) {}
})();
