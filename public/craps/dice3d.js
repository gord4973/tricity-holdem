// Tricity Craps - photo-real 3D table + physically simulated dice (three.js + cannon-es, both served locally).
// The server decides the numbers. Each screen simulates a real throw (bounces off the back-wall pyramids), then
// re-labels the dice faces so the faces that physically land on top show the server's numbers.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import * as CANNON from 'cannon';

const IN = { x0: -11, x1: 11, z0: -6.2, z1: 6.4 }, WALL_H = 1.3, DIE = .52;
const L2W = (x, y) => ({ x: x / 100 - 10.24, z: y / 100 - 5.12 }); // layout px -> world
function rng(seed) { let a = seed >>> 0 || 1; return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
const ease = t => t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;

// ---------- procedural textures ----------
function cnv(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
function dieFace(v, hiRes) { const S = hiRes ? 256 : 160, c = cnv(S, S), x = c.getContext('2d');
  const g = x.createRadialGradient(S * .35, S * .3, S * .05, S * .5, S * .5, S * .75); g.addColorStop(0, '#e8303a'); g.addColorStop(1, '#a50d18'); x.fillStyle = g; x.fillRect(0, 0, S, S);
  const P = { 1: [[0, 0]], 2: [[-1, -1], [1, 1]], 3: [[-1, -1], [0, 0], [1, 1]], 4: [[-1, -1], [1, -1], [-1, 1], [1, 1]], 5: [[-1, -1], [1, -1], [0, 0], [-1, 1], [1, 1]], 6: [[-1, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [1, 1]] }[v];
  for (const [a, b] of P) { const cx = S / 2 + a * S * .27, cy = S / 2 + b * S * .27, r = S * .085;
    x.beginPath(); x.arc(cx, cy + r * .12, r * 1.08, 0, 7); x.fillStyle = '#5a0008'; x.fill(); // engraved rim
    const pg = x.createRadialGradient(cx - r * .3, cy - r * .35, r * .1, cx, cy, r); pg.addColorStop(0, '#ffffff'); pg.addColorStop(1, '#d9d4c8'); x.beginPath(); x.arc(cx, cy, r, 0, 7); x.fillStyle = pg; x.fill(); }
  x.font = `700 ${S * .07}px Oswald, sans-serif`; x.fillStyle = '#ffffff30'; x.textAlign = 'center'; if (v === 1) x.fillText('TRICITY', S / 2, S * .9);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t; }
function noiseTex(n = 256, alpha = 1) { const c = cnv(n, n), x = c.getContext('2d'), d = x.createImageData(n, n); for (let i = 0; i < d.data.length; i += 4) { const v = 110 + Math.random() * 146; d.data[i] = d.data[i + 1] = d.data[i + 2] = v; d.data[i + 3] = 255 * alpha; } x.putImageData(d, 0, 0); const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; return t; }
function woodTex() { const c = cnv(1024, 128), x = c.getContext('2d'); const g = x.createLinearGradient(0, 0, 0, 128); g.addColorStop(0, '#5b2a12'); g.addColorStop(.5, '#7a3a19'); g.addColorStop(1, '#4a200c'); x.fillStyle = g; x.fillRect(0, 0, 1024, 128);
  for (let i = 0; i < 90; i++) { x.strokeStyle = `rgba(${30 + Math.random() * 40},${10 + Math.random() * 15},0,${.15 + Math.random() * .25})`; x.lineWidth = .5 + Math.random() * 2; x.beginPath(); const y = Math.random() * 128; x.moveTo(0, y); for (let k = 0; k <= 1024; k += 64) x.lineTo(k, y + Math.sin(k * .01 + i) * 4 + Math.random() * 2); x.stroke(); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; return t; }
function pyramidTex() { const c = cnv(256, 256), x = c.getContext('2d'); x.fillStyle = '#1a1a1a'; x.fillRect(0, 0, 256, 256); const n = 4, s = 256 / n;
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) { const cx = i * s + s / 2, cy = j * s + s / 2; [['#3a3a3a', [-1, -1], [1, -1]], ['#0c0c0c', [1, 1], [-1, 1]], ['#262626', [1, -1], [1, 1]], ['#161616', [-1, 1], [-1, -1]]].forEach(([col, a, b]) => { x.beginPath(); x.moveTo(cx, cy); x.lineTo(cx + a[0] * s / 2, cy + a[1] * s / 2); x.lineTo(cx + b[0] * s / 2, cy + b[1] * s / 2); x.closePath(); x.fillStyle = col; x.fill(); }); }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; return t; }
const CHIP = [{ v: 50000, c: '#6a2c91', e: '#f3d54a', l: '500' }, { v: 10000, c: '#161616', e: '#f0f0f0', l: '100' }, { v: 2500, c: '#118a3c', e: '#f4f4f4', l: '25' }, { v: 500, c: '#c8161e', e: '#f4f4f4', l: '5' }, { v: 100, c: '#ececec', e: '#2a62c9', l: '1' }];
function chipTop(d) { const S = 256, c = cnv(S, S), x = c.getContext('2d'); x.fillStyle = d.c; x.fillRect(0, 0, S, S);
  for (let k = 0; k < 8; k++) { x.save(); x.translate(S / 2, S / 2); x.rotate(k * Math.PI / 4); x.fillStyle = d.e; x.fillRect(-14, -S / 2, 28, 44); x.restore(); }
  x.beginPath(); x.arc(S / 2, S / 2, S * .33, 0, 7); x.fillStyle = '#f7f3ea'; x.fill(); x.lineWidth = 6; x.strokeStyle = d.c; x.stroke(); x.setLineDash([6, 6]); x.beginPath(); x.arc(S / 2, S / 2, S * .29, 0, 7); x.lineWidth = 3; x.strokeStyle = d.c + 'aa'; x.stroke();
  x.fillStyle = d.c === '#ececec' ? '#2a62c9' : d.c; x.font = `700 ${d.l.length > 2 ? 64 : 80}px Oswald, sans-serif`; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(d.l, S / 2, S / 2 + 4);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; }
function chipSide(d) { const c = cnv(512, 32), x = c.getContext('2d'); x.fillStyle = d.c; x.fillRect(0, 0, 512, 32); x.fillStyle = d.e; for (let k = 0; k < 8; k++) x.fillRect(k * 64 + 18, 0, 28, 32); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; }
export function breakChips(c) { const out = []; for (const d of CHIP) { const n = Math.floor(c / d.v); for (let i = 0; i < n; i++) out.push(d.v); c -= n * d.v; } if (c > 0) out.push(100); return out; }

export class CrapsScene {
  constructor(el, o = {}) {
    this.el = el; this.mode = o.mode || 'host'; this.onEvent = o.onEvent || (() => {}); this.lowPower = !!o.lowPower;
    const R = this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
    R.setPixelRatio(Math.min(devicePixelRatio || 1, this.mode === 'phone' ? 2 : 1.75)); R.outputColorSpace = THREE.SRGBColorSpace; R.toneMapping = THREE.ACESFilmicToneMapping; R.toneMappingExposure = .9;
    R.shadowMap.enabled = true; R.shadowMap.type = THREE.PCFSoftShadowMap; el.appendChild(R.domElement); R.domElement.style.cssText = 'display:block;width:100%;height:100%;touch-action:none';
    const S = this.scene = new THREE.Scene(); const pm = new THREE.PMREMGenerator(R); S.environment = pm.fromScene(new RoomEnvironment(), .04).texture; S.environmentIntensity = .3;
    this.cam = new THREE.PerspectiveCamera(38, 1, .1, 200); this.camHome = { pos: new THREE.Vector3(0, 15, 15.5), look: new THREE.Vector3(0, 0, .2) };
    this.camCur = { pos: this.camHome.pos.clone(), look: this.camHome.look.clone() };
    this._lights(); this._table(o.layoutCanvas); this._dice(); this._puck(); this._chipsInit();
    this.hl = []; this.shake = 0; this.play = null; this.dirty = true; this.fx = [];
    this.resize(); this._ro = new ResizeObserver(() => this.resize()); this._ro.observe(el);
    const loop = t => { this._raf = requestAnimationFrame(loop); this._frame(t / 1000); }; this._raf = requestAnimationFrame(loop);
  }
  _lights() { const S = this.scene; S.add(new THREE.HemisphereLight(0xfff2dd, 0x10220f, .28));
    const sp = this.key = new THREE.SpotLight(0xfff1dc, 520, 60, Math.PI / 4.6, .7, 1.6); sp.position.set(1.5, 22, 4); sp.target.position.set(0, 0, 0); sp.castShadow = true; sp.shadow.mapSize.set(this.mode === 'phone' ? 1024 : 2048, this.mode === 'phone' ? 1024 : 2048); sp.shadow.bias = -.0004; sp.shadow.radius = 4; sp.shadow.camera.near = 8; sp.shadow.camera.far = 40; S.add(sp, sp.target);
    const f1 = new THREE.PointLight(0xffd9a0, 60, 40, 1.8); f1.position.set(-10, 9, 8); const f2 = new THREE.PointLight(0xa0c8ff, 35, 40, 1.8); f2.position.set(11, 8, -4); S.add(f1, f2); }
  _table(layoutCanvas) {
    const S = this.scene, W = IN.x1 - IN.x0, D = IN.z1 - IN.z0;
    // felt with the printed layout
    const feltCv = cnv(2200, 1260); if (layoutCanvas) { window.CrapsLayout.draw(feltCv, false, 1, { x: 76, y: 108, w: 2200, h: 1260 }); }
    const ft = this.feltTex = new THREE.CanvasTexture(feltCv); ft.colorSpace = THREE.SRGBColorSpace; ft.anisotropy = this.renderer.capabilities.getMaxAnisotropy();
    const bump = noiseTex(256); bump.repeat.set(60, 34);
    const felt = new THREE.Mesh(new THREE.PlaneGeometry(W, D), new THREE.MeshStandardMaterial({ map: ft, roughness: .93, metalness: 0, bumpMap: bump, bumpScale: 1.2 }));
    felt.rotation.x = -Math.PI / 2; felt.position.set((IN.x0 + IN.x1) / 2, 0, (IN.z0 + IN.z1) / 2); felt.receiveShadow = true; S.add(felt);
    // inner walls with rubber pyramids, wood outside, padded leather rail on top
    const pyr = pyramidTex(), wood = woodTex(), pm = (rx, ry) => { const t = pyr.clone(); t.needsUpdate = true; t.repeat.set(rx, ry); return new THREE.MeshStandardMaterial({ map: t, bumpMap: t, bumpScale: 4, roughness: .8 }); };
    const wm = new THREE.MeshPhysicalMaterial({ map: wood, roughness: .38, clearcoat: .8, clearcoatRoughness: .2 });
    const wall = (w, h, d, x, y, z, inner) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), [wm, wm, wm, wm, inner, inner]); m.position.set(x, y, z); m.castShadow = m.receiveShadow = true; S.add(m); return m; };
    const back = new THREE.Mesh(new THREE.BoxGeometry(W + 1.2, WALL_H, .6), [wm, wm, wm, wm, pm((W + 1.2) / 1.1, WALL_H / 1.1), wm]); back.position.set(0, WALL_H / 2, IN.z0 - .3); back.receiveShadow = true; S.add(back);
    for (const sx of [-1, 1]) { const m = new THREE.Mesh(new THREE.BoxGeometry(.6, WALL_H, D + 1.2), [sx < 0 ? wm : pm(D / 1.1, WALL_H / 1.1), sx < 0 ? pm(D / 1.1, WALL_H / 1.1) : wm, wm, wm, wm, wm]); m.position.set(sx * (W / 2 + .3), WALL_H / 2, (IN.z0 + IN.z1) / 2); m.receiveShadow = true; S.add(m); }
    const near = new THREE.Mesh(new THREE.BoxGeometry(W + 1.2, WALL_H * .8, .6), wm); near.position.set(0, WALL_H * .4, IN.z1 + .3); near.receiveShadow = true; S.add(near);
    // padded rail: a leather tube around the rounded-rect top
    const pts = [], r = 1, hw = W / 2 + .45, hz0 = IN.z0 - .45, hz1 = IN.z1 + .45; const corner = (cx, cz, a0) => { for (let k = 0; k <= 6; k++) { const a = a0 + k / 6 * Math.PI / 2; pts.push(new THREE.Vector3(cx + Math.cos(a) * r, 0, cz + Math.sin(a) * r)); } };
    corner(hw - r, hz1 - r, 0); corner(-hw + r, hz1 - r, Math.PI / 2); corner(-hw + r, hz0 + r, Math.PI); corner(hw - r, hz0 + r, Math.PI * 1.5);
    const path = new THREE.CatmullRomCurve3(pts, true, 'centripetal'); const leather = new THREE.MeshPhysicalMaterial({ color: 0x2a0d0e, roughness: .5, clearcoat: .5, clearcoatRoughness: .45, bumpMap: noiseTex(128), bumpScale: .6, sheen: .4, sheenColor: new THREE.Color(0x663333) });
    const tube = new THREE.Mesh(new THREE.TubeGeometry(path, 180, .5, 20, true), leather); tube.position.y = WALL_H + .28; tube.castShadow = true; tube.receiveShadow = true; S.add(tube);
    const tube2 = new THREE.Mesh(new THREE.TubeGeometry(path, 180, .2, 12, true), wm); tube2.position.y = WALL_H - .12; tube2.scale.set(1.012, 1, 1.03); S.add(tube2);
    // floor so shadows have somewhere to fall
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(200, 200), new THREE.MeshStandardMaterial({ color: 0x120a08, roughness: 1 })); floor.rotation.x = -Math.PI / 2; floor.position.y = -2.4; floor.receiveShadow = true; S.add(floor);
    const apron = new THREE.Mesh(new THREE.BoxGeometry(W + 2.6, 2.4, D + 2.6), wm); apron.position.set(0, -1.21, (IN.z0 + IN.z1) / 2); S.add(apron);
    // highlight layer for winning / losing spots
    this.hlGroup = new THREE.Group(); S.add(this.hlGroup);
    // physics world
    const w = this.world = new CANNON.World({ gravity: new CANNON.Vec3(0, -42, 0) }); w.allowSleep = true; w.defaultContactMaterial.friction = .3;
    this.mFelt = new CANNON.Material('felt'); this.mWall = new CANNON.Material('wall'); this.mDie = new CANNON.Material('die');
    w.addContactMaterial(new CANNON.ContactMaterial(this.mDie, this.mFelt, { friction: .42, restitution: .32 })); w.addContactMaterial(new CANNON.ContactMaterial(this.mDie, this.mWall, { friction: .15, restitution: .62 })); w.addContactMaterial(new CANNON.ContactMaterial(this.mDie, this.mDie, { friction: .18, restitution: .45 }));
    const plane = (pos, axis, ang, mat, tag) => { const b = new CANNON.Body({ mass: 0, material: mat, shape: new CANNON.Plane() }); b.position.set(...pos); if (axis) b.quaternion.setFromAxisAngle(new CANNON.Vec3(...axis), ang); b.tag = tag; w.addBody(b); return b; };
    plane([0, 0, 0], [1, 0, 0], -Math.PI / 2, this.mFelt, 'felt'); plane([0, 0, IN.z0], null, 0, this.mWall, 'back'); plane([0, 0, IN.z1], [0, 1, 0], Math.PI, this.mWall, 'near');
    plane([IN.x0, 0, 0], [0, 1, 0], Math.PI / 2, this.mWall, 'side'); plane([IN.x1, 0, 0], [0, 1, 0], -Math.PI / 2, this.mWall, 'side'); plane([0, 6, 0], [1, 0, 0], Math.PI / 2, this.mWall, 'ceil');
  }
  _dice() {
    this.faceTex = [0, 1, 2, 3, 4, 5, 6].map(v => v ? dieFace(v, this.mode === 'host') : null);
    this.faceMat = this.faceTex.map(t => t && new THREE.MeshPhysicalMaterial({ map: t, roughness: .16, clearcoat: 1, clearcoatRoughness: .04, emissive: 0x3a0004, emissiveIntensity: .35, specularIntensity: 1 }));
    const g = new RoundedBoxGeometry(DIE, DIE, DIE, 5, .075); this.dice = [0, 1].map(i => { const m = new THREE.Mesh(g, [3, 4, 1, 6, 2, 5].map(v => this.faceMat[v])); m.castShadow = true; m.receiveShadow = true; m.position.set(-2 + i, DIE / 2, 3.2); m.rotation.y = i * .6; m.visible = false; this.scene.add(m); return m; });
  }
  _puck() { const top = (on) => { const c = cnv(256, 256), x = c.getContext('2d'); x.fillStyle = on ? '#f7f5ef' : '#111'; x.fillRect(0, 0, 256, 256); x.beginPath(); x.arc(128, 128, 104, 0, 7); x.lineWidth = 10; x.strokeStyle = on ? '#111' : '#f7f5ef'; x.stroke();
      x.fillStyle = on ? '#111' : '#f7f5ef'; x.font = '700 84px Oswald, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(on ? 'ON' : 'OFF', 128, 132); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; };
    const side = new THREE.MeshStandardMaterial({ color: 0x888888, roughness: .3, metalness: .2 });
    this.puck = new THREE.Mesh(new THREE.CylinderGeometry(.42, .42, .13, 40), [side, new THREE.MeshPhysicalMaterial({ map: top(true), roughness: .25, clearcoat: 1 }), new THREE.MeshPhysicalMaterial({ map: top(false), roughness: .25, clearcoat: 1 })]);
    this.puck.castShadow = true; this.scene.add(this.puck); this.puckState = { point: undefined }; this.setPuck(null, true); }
  puckSpot(point) { const L = window.CrapsLayout.get(false), b = point ? L.s['p' + point] : L.s.puckOff, w = L2W(b.x + b.w / 2, point ? b.y + 30 : b.y + b.h / 2); return new THREE.Vector3(w.x, .07, w.z); }
  setPuck(point, instant) { if (this.puckState.point === point) return; const to = this.puckSpot(point), from = this.puck.position.clone(), r0 = this.puck.rotation.x, r1 = point ? 0 : Math.PI;
    this.puckState.point = point; if (instant || !this.puckState.inited) { this.puck.position.copy(to); this.puck.rotation.x = r1; this.puckState.inited = true; this.dirty = true; return; }
    this.fx.push({ dur: .9, f: k => { const e = ease(k); this.puck.position.lerpVectors(from, to, e); this.puck.position.y = .07 + Math.sin(e * Math.PI) * 1.4; this.puck.rotation.x = r0 + (r1 - r0) * e; } }); }
  _chipsInit() { const geo = new THREE.CylinderGeometry(.34, .34, .075, 36); this.chipMeshes = {};
    for (const d of CHIP) { const side = new THREE.MeshPhysicalMaterial({ map: chipSide(d), roughness: .35, clearcoat: .6 }), top = new THREE.MeshPhysicalMaterial({ map: chipTop(d), roughness: .3, clearcoat: .7 });
      const m = new THREE.InstancedMesh(geo, [side, top, top], 1600); m.count = 0; m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false; this.scene.add(m); this.chipMeshes[d.v] = m; } }
  // players: [{seat, bets:{spot:cents}}] -> stacks of 3D chips on the layout
  setBets(players) { const L = window.CrapsLayout.get(false), M = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(1, 1, 1), cnt = {}; for (const d of CHIP) cnt[d.v] = 0;
    const occupancy = {};
    for (const p of players) for (const [spot, amt] of Object.entries(p.bets || {})) { if (!amt) continue; const a = window.CrapsLayout.chipAnchor(L, spot); if (!a) continue;
      const key = spot.replace(/^(co|do)/, m => m === 'co' ? 'c' : 'd'), o = occupancy[key] = (occupancy[key] || 0) + 1, slotW = 74, cols = Math.max(1, Math.floor(a.w / slotW)), rows = Math.max(1, Math.floor(a.h / slotW)), n = cols * rows;
      let k = (p.seat * 7 + (spot.startsWith('co') || spot.startsWith('do') || spot === 'po' || spot === 'dpo' ? 3 : 0)) % n; if (n >= players.length) k = p.seat % n;
      const cx = a.x + (k % cols + .5) * (a.w / cols), cy = a.y + (Math.floor(k / cols) % rows + .5) * (a.h / rows), w = L2W(cx + (o > n ? (o % 3 - 1) * 14 : 0), cy + (o > n ? 10 : 0));
      const chips = breakChips(amt).slice(0, 12); chips.reverse(); chips.forEach((v, i) => { const m = this.chipMeshes[v]; if (!m || cnt[v] >= 1600) return; q.setFromEuler(new THREE.Euler(0, (p.seat * 1.7 + i * .9) % 6.28, 0)); M.compose(new THREE.Vector3(w.x + Math.sin(i * 2.1) * .02, .04 + i * .077, w.z + Math.cos(i * 1.3) * .02), q, sc); m.setMatrixAt(cnt[v]++, M); }); }
    for (const d of CHIP) { const m = this.chipMeshes[d.v]; m.count = cnt[d.v]; m.instanceMatrix.needsUpdate = true; } this.dirty = true; }
  // flash spots green (win) / red (lose)
  // highlight bet areas: win = gold additive glow, lose = darken. mode 'hold' keeps a win pulsing until clearFlash()
  flash(spots, mode) { const L = window.CrapsLayout.get(false);
    for (const [spot, kind] of spots) { const a = window.CrapsLayout.chipAnchor(L, spot === 'pass' ? 'pass' : spot); if (!a) continue; const c = L2W(a.x + a.w / 2, a.y + a.h / 2);
      const m = new THREE.Mesh(new THREE.PlaneGeometry(a.w / 100, a.h / 100), new THREE.MeshBasicMaterial({ color: kind === 'win' ? 0xffd23c : 0x000000, transparent: true, opacity: 0, blending: kind === 'win' ? THREE.AdditiveBlending : THREE.NormalBlending, depthWrite: false }));
      m.rotation.x = -Math.PI / 2; m.position.set(c.x, .02, c.z); this.hlGroup.add(m); const dispose = () => { this.hlGroup.remove(m); m.geometry.dispose(); m.material.dispose(); };
      if (mode === 'hold' && kind === 'win') { const t0 = performance.now() / 1000, fx = { dur: 1e6, hold: true, f: () => { const t = performance.now() / 1000 - t0; m.material.opacity = Math.min(1, t * 4) * (.38 + .2 * Math.sin(t * 7)) * (fx.fade != null ? Math.max(0, 1 - (performance.now() / 1000 - fx.fade) / .4) : 1); if (fx.fade != null && performance.now() / 1000 - fx.fade > .4) fx.t0 = -1e9; }, done: dispose }; this.fx.push(fx); continue; }
      this.fx.push({ dur: kind === 'win' ? 6.5 : 3, f: k => { m.material.opacity = Math.sin(Math.min(1, k * 9) * Math.PI / 2) * (k < .8 ? 1 : (1 - k) / .2) * (kind === 'win' ? .42 + .13 * Math.sin(k * 40) : .55); }, done: dispose }); } }
  clearFlash() { const now = performance.now() / 1000; for (const f of this.fx) if (f.hold && f.fade == null) f.fade = now; this.dirty = true; }
  spotToScreen(spot) { const L = window.CrapsLayout.get(false), a = window.CrapsLayout.chipAnchor(L, spot); if (!a) return null; const c = L2W(a.x + a.w / 2, a.y + a.h / 2); this.cam.updateMatrixWorld(); return this.worldToScreen(c.x, .05, c.z); }
  worldToScreen(x, y, z) { const v = new THREE.Vector3(x, y, z).project(this.cam), r = this.renderer.domElement.getBoundingClientRect(); return { x: r.left + (v.x + 1) / 2 * r.width, y: r.top + (1 - v.y) / 2 * r.height }; }
  setInset(px) { px = Math.round(px || 0); if (px === (this.inset || 0)) return; this.inset = px; this.resize(); }
  resize() { const w = this.el.clientWidth || 1, h = this.el.clientHeight || 1, ins = Math.min(this.inset || 0, w * .4); this.renderer.setSize(w, h, false); this.cam.aspect = (w + ins) / h;
    if (ins) this.cam.setViewOffset(w + ins, h, ins, 0, w, h); else this.cam.clearViewOffset();
    // fit the whole table: wider screens use the default framing, tall ones pull the camera back
    const a = (w + ins) / h, fitDist = a >= 1.55 ? 1 : 1.55 / a * (this.mode === 'phone' ? .62 : .82); this.camHome.pos.set(0, 15 * fitDist + (this.mode === 'phone' ? 0 : 0), 15.5 * fitDist * (a < 1 ? .72 : 1)); this.camHome.look.set(0, 0, a < 1 ? -.4 : .2);
    this.cam.fov = a < 1 ? 46 : 38; this.cam.updateProjectionMatrix(); if (!this.play) { this.camCur.pos.copy(this.camHome.pos); this.camCur.look.copy(this.camHome.look); } this.dirty = true; }
  showDice(d, at) { // put dice at rest (no animation) showing d
    for (let i = 0; i < 2; i++) { const m = this.dice[i]; m.visible = true; this._assign(m, 2, d[i]); m.quaternion.setFromEuler(new THREE.Euler(0, (at || 0) + i * .8, 0)); m.position.set(-1.2 + i * 1.1 + (at || 0) % 1, DIE / 2, -3.6 + i * .5); } this.dirty = true; }
  // ---------- the throw ----------
  _assign(mesh, topFace, v) { const A = [3, 4, 1, 6, 2, 5], opp = f => f ^ 1; if (A[topFace] !== v) { const g = A.indexOf(v); if ((g >> 1) === (topFace >> 1)) { A[g] = A[topFace]; A[topFace] = v; } else { const a = A[topFace], b = A[opp(topFace)]; A[topFace] = v; A[opp(topFace)] = 7 - v; A[g] = a; A[opp(g)] = b; } }
    mesh.material = A.map(x => this.faceMat[x]); }
  simulate(seed, power = .7, angle = 0) {
    const N = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]].map(a => new CANNON.Vec3(...a));
    for (let attempt = 0; attempt < 12; attempt++) {
      const r = rng(seed + attempt * 7919), w = this.world; (this.bodies || []).forEach(b => w.removeBody(b));
      const sx = angle * 7 + (r() - .5) * 1.5, bodies = this.bodies = [0, 1].map(i => { const b = new CANNON.Body({ mass: .3, material: this.mDie, shape: new CANNON.Box(new CANNON.Vec3(DIE / 2, DIE / 2, DIE / 2)), linearDamping: .08, angularDamping: .12, allowSleep: true, sleepSpeedLimit: .12, sleepTimeLimit: .22 });
        b.position.set(sx + (i ? .55 : -.55), 1.5 + r() * .5, IN.z1 - .9 - r() * .4); b.quaternion.setFromEuler(r() * 6.28, r() * 6.28, r() * 6.28);
        const sp = 15 + power * 8 + attempt * .6; b.velocity.set(-sx * .32 + (r() - .5) * 2.5, 2.5 + r() * 2.5, -sp * (.92 + r() * .16)); b.angularVelocity.set((r() - .5) * 40, (r() - .5) * 30, (r() - .5) * 40); w.addBody(b); return b; });
      const hits = [], frames = [], dt = 1 / 240; let hitBack = [false, false], t = 0, settled = -1;
      bodies.forEach((b, i) => b.addEventListener('collide', e => { const o = e.body, v = Math.abs(e.contact.getImpactVelocityAlongNormal()); if (o.tag === 'back') { hitBack[i] = true; b.angularVelocity.x += (r() - .5) * 18; b.angularVelocity.y += (r() - .5) * 18; b.velocity.x += (r() - .5) * 3; }
        if (v > .9) hits.push({ t, kind: o.tag || 'die', v, x: b.position.x, z: b.position.z }); }));
      for (let s = 0; s < 240 * 7; s++) { w.step(dt); t += dt; if (s % 2 === 0) frames.push({ t, p: bodies.map(b => [b.position.x, b.position.y, b.position.z]), q: bodies.map(b => [b.quaternion.x, b.quaternion.y, b.quaternion.z, b.quaternion.w]) });
        if (bodies.every(b => b.sleepState === CANNON.Body.SLEEPING || (b.velocity.length() < .05 && b.angularVelocity.length() < .08))) { if (settled < 0) settled = t; if (t - settled > .15) break; } else settled = -1; }
      // validate: both dice hit the back wall, landed flat and apart from the near rail
      const tops = bodies.map(b => { let best = -2, f = 0; N.forEach((n, i) => { const y = b.quaternion.vmult(n).y; if (y > best) { best = y; f = i; } }); return { f, flat: best > .985 }; });
      const ok = hitBack.every(Boolean) && tops.every(x => x.flat) && bodies.every(b => b.position.y < DIE * .6);
      if (ok || attempt === 11) return { frames, hits, tops, end: frames[frames.length - 1].t, ok, attempt };
    }
  }
  // animate a throw ending on d=[a,b]; resolves when the dice are at rest. budget = seconds available
  roll(d, o = {}) {
    const sim = this.simulate(o.seed || (Math.random() * 1e9 | 0), o.power, o.angle); sim.tops.forEach((tp, i) => this._assign(this.dice[i], tp.f, d[i]));
    const pre = .45, slow = Math.min(.9, sim.end * .35), slowK = .33, budget = Math.max(2.2, (o.budget || 4.6) - pre), fastLen = sim.end - slow, need = fastLen + slow / slowK; const fastK = need > budget ? Math.min(2.5, fastLen / Math.max(.4, budget - slow / slowK)) : 1;
    const playLen = pre + fastLen / fastK + slow / slowK, skip = Math.max(0, o.elapsed || 0);
    this.dice.forEach(m => m.visible = true); let hi = 0;
    return new Promise(res => { this.play = { sim, pre, slow, slowK, fastK, fastLen, playLen, t0: performance.now() / 1000 - skip, res, hi: 0, revealed: false, d }; this.onEvent('throw', { power: o.power }); if (skip > playLen) { this.play.t0 = performance.now() / 1000 - playLen; } });
  }
  _simTime(pt) { const P = this.play; if (pt < P.pre) return -1; const u = pt - P.pre; const a = P.fastLen / P.fastK; if (u < a) return u * P.fastK; return Math.min(P.sim.end, P.fastLen + (u - a) * P.slowK); }
  _frame(now) {
    const dtw = this._last ? Math.min(.05, now - this._last) : .016; this._last = now; let active = this.dirty; this.dirty = false;
    // generic tweens
    if (this.fx.length) { active = true; this.fx = this.fx.filter(f => { f.t0 = f.t0 ?? now; const k = Math.min(1, (now - f.t0) / f.dur); f.f(k); if (k >= 1) { f.done && f.done(); return false; } return true; }); }
    const P = this.play; let target = this.camHome, fovT = this.cam.aspect < 1 ? 46 : 38;
    if (P) { active = true; const pt = now - P.t0, st = this._simTime(pt), F = P.sim.frames;
      if (st < 0) { // dice shaking in the shooter's hand above the near rail
        const f0 = F[0], k = pt / P.pre; this.dice.forEach((m, i) => { m.position.set(f0.p[i][0] + Math.sin(pt * 40 + i) * .12, f0.p[i][1] + .4 + Math.sin(pt * 33 + i * 2) * .1 - k * .3, f0.p[i][2] + .6 - k * .6); m.quaternion.set(...f0.q[i]); m.rotateX(pt * 18 + i); m.rotateY(pt * 11); }); }
      else { const fi = Math.min(F.length - 1, st / (F[1].t - F[0].t)), i0 = Math.floor(fi), i1 = Math.min(F.length - 1, i0 + 1), a = fi - i0, qa = new THREE.Quaternion(), qb = new THREE.Quaternion();
        this.dice.forEach((m, i) => { const A = F[i0], B = F[i1]; m.position.set(A.p[i][0] + (B.p[i][0] - A.p[i][0]) * a, A.p[i][1] + (B.p[i][1] - A.p[i][1]) * a, A.p[i][2] + (B.p[i][2] - A.p[i][2]) * a); qa.set(...A.q[i]); qb.set(...B.q[i]); m.quaternion.slerpQuaternions(qa, qb, a); });
        while (P.hi < P.sim.hits.length && P.sim.hits[P.hi].t <= st) { const h = P.sim.hits[P.hi++]; this.onEvent('hit', h); if (h.kind === 'back' && h.v > 3) this.shake = Math.min(.5, this.shake + h.v * .025); }
        if (!P.slowOn && st >= P.fastLen) { P.slowOn = true; this.onEvent('slowmo', {}); } }
      // camera: follow the dice, push in during the slow-motion finish
      const c = new THREE.Vector3(); this.dice.forEach(m => c.add(m.position)); c.multiplyScalar(.5); const ph = st < 0 ? 0 : st >= P.fastLen ? 1 + Math.min(1, (st - P.fastLen) / P.slow) : st / Math.max(.01, P.fastLen);
      const phone = this.mode === 'phone', follow = { pos: new THREE.Vector3(c.x * .5, phone ? 9 : 8.5, c.z + (phone ? 9 : 9.5)), look: new THREE.Vector3(c.x * .8, 0, c.z - 1) }, close = { pos: new THREE.Vector3(c.x * .9 + .3, phone ? 3.6 : 4.4, c.z + (phone ? 4.2 : 5.2)), look: new THREE.Vector3(c.x, .2, c.z - .2) };
      if (ph < 1) target = { pos: this.camHome.pos.clone().lerp(follow.pos, ease(Math.min(1, ph * 1.6))), look: this.camHome.look.clone().lerp(follow.look, ease(Math.min(1, ph * 1.6))) };
      else { const k = ease(Math.min(1, ph - 1)); target = { pos: follow.pos.clone().lerp(close.pos, k), look: follow.look.clone().lerp(close.look, k) }; fovT = 34; }
      if (st >= P.sim.end && !P.revealed) { P.revealed = true; P.tEnd = now; this.onEvent('settle', { d: P.d }); }
      if (P.revealed) { target = close; fovT = 30; if (now - P.tEnd > .25 && P.res) { const r = P.res; P.res = null; r(); } }
      if (ph >= 1 || P.revealed) { const f = this._fit(target, fovT); if (f) target = f; else { fovT = this.cam.aspect < 1 ? 58 : 38; target = this._fit(this.camHome, fovT, 120) || this.camHome; } } // never zoom so far in that a die leaves the frame; dice very far apart -> pull back to the wide table view
    } else if (this.holdUntil && now < this.holdUntil) { target = this._hold || target; active = true; }
    // ease camera
    const k = 1 - Math.pow(P ? .0008 : .02, dtw); this.camCur.pos.lerp(target.pos, k); this.camCur.look.lerp(target.look, k); if (Math.abs(this.cam.fov - fovT) > .01) { this.cam.fov += (fovT - this.cam.fov) * k; this.cam.updateProjectionMatrix(); active = true; }
    if (this.camCur.pos.distanceTo(target.pos) > .005) active = true;
    this.cam.position.copy(this.camCur.pos); if (this.shake > .002) { this.cam.position.x += (Math.random() - .5) * this.shake; this.cam.position.y += (Math.random() - .5) * this.shake * .6; this.shake *= Math.pow(.02, dtw); active = true; } this.cam.lookAt(this.camCur.look);
    if ((active || this.alwaysRender) && !window.__noRender) this.renderer.render(this.scene, this.cam);
  }
  // Push the camera back along its view direction until BOTH dice (with margin) project inside the visible frame.
  // Handles the stats-panel view offset and the HUD bands (host plates at the bottom, phone header/skip button).
  _fit(view, fovDeg, cap = 26) { const look = view.look.clone(), dir = view.pos.clone().sub(look); let D = dir.length(); if (D < 1e-3) return view; dir.multiplyScalar(1 / D);
    const fwd = dir.clone().negate(), right = new THREE.Vector3().crossVectors(fwd, new THREE.Vector3(0, 1, 0)).normalize(), up = new THREE.Vector3().crossVectors(right, fwd);
    const w = this.el.clientWidth || 1, h = this.el.clientHeight || 1, ins = Math.min(this.inset || 0, w * .4), tv = Math.tan(fovDeg * Math.PI / 360), th = tv * (w + ins) / h;
    const xl = -th + 2 * th * ins / (w + ins), xr = th, M = this.mode === 'phone' ? (h > w ? { t: .1, b: .12, l: .08, r: .08 } : { t: .13, b: .14, l: .08, r: .08 }) : { t: .12, b: .2, l: .07, r: .07 };
    const L = xl + (xr - xl) * M.l, R = xr - (xr - xl) * M.r, T = tv - 2 * tv * M.t, B = -tv + 2 * tv * M.b, rad = DIE * .95; let need = D;
    for (const m of this.dice) { const q = m.position.clone().sub(look), x = q.dot(right), y = q.dot(up), z = q.dot(fwd);
      need = Math.max(need, (x + rad) / R - z, (x - rad) / L - z, (y + rad) / T - z, (y - rad) / B - z); }
    if (need > cap) return null; if (need <= D + 1e-4) return view; return { pos: look.clone().addScaledVector(dir, need), look }; }
  // test hook: are both dice fully on screen right now? returns their projected boxes in canvas pixels
  diceOnScreen() { const r = this.renderer.domElement.getBoundingClientRect(), out = []; this.cam.updateMatrixWorld();
    for (const m of this.dice) { let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; for (let i = 0; i < 8; i++) { const v = new THREE.Vector3((i & 1 ? .5 : -.5) * DIE, (i & 2 ? .5 : -.5) * DIE, (i & 4 ? .5 : -.5) * DIE).applyQuaternion(m.quaternion).add(m.position).project(this.cam);
        const px = (v.x + 1) / 2 * r.width, py = (1 - v.y) / 2 * r.height; x0 = Math.min(x0, px); y0 = Math.min(y0, py); x1 = Math.max(x1, px); y1 = Math.max(y1, py); }
      out.push({ x0, y0, x1, y1, inside: x0 >= 0 && y0 >= 0 && x1 <= r.width && y1 <= r.height }); }
    return { w: r.width, h: r.height, dice: out, ok: out.every(d => d.inside) }; }
  // after the result is shown: keep the close-up a moment, then glide home
  endRoll(holdSec = 1.6) { const P = this.play; if (!P) return; const close = { pos: this.camCur.pos.clone(), look: this.camCur.look.clone() }; this.play = null; this._hold = close; this.holdUntil = performance.now() / 1000 + holdSec; this.dirty = true; }
  dispose() { cancelAnimationFrame(this._raf); this._ro.disconnect(); this.renderer.dispose(); this.el.removeChild(this.renderer.domElement); }
}
export const CHIPS = CHIP;
