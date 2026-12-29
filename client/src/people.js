import * as THREE from 'three';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { std, tex } from './materials.js';
import { GRIP, DECK_Y, M4 } from './models.js';
import { rng, damp, clamp } from './physics.js';

const V = () => new THREE.Vector3(), Q = () => new THREE.Quaternion();
const a = V(), b = V(), c = V(), d = V(), p = V(), e = V(), t = V(), v0 = V(), v1 = V(), q0 = Q(), q1 = Q(), q2 = Q(), X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1);
export const AVATARS = ['a', 'b', 'c', 'd', 'e', 'f'];

const wpos = (o, r) => r.setFromMatrixPosition(o.matrixWorld);
function turn(bone, q) { bone.parent.getWorldQuaternion(q1); q2.copy(q1).invert(); bone.quaternion.premultiply(q1).premultiply(q).premultiply(q2); bone.updateMatrix(); bone.matrixWorld.multiplyMatrices(bone.parent.matrixWorld, bone.matrix); }
const chain = (...bs) => { for (const x of bs) { x.updateMatrix(); x.matrixWorld.multiplyMatrices(x.parent.matrixWorld, x.matrix); } };

/** Analytic two-bone IK in world space. `pole` is the direction the joint should bend toward. */
function ik(up, mid, end, target, pole) {
  chain(up, mid, end); wpos(up, a); wpos(mid, b); wpos(end, c); const l1 = a.distanceTo(b), l2 = b.distanceTo(c); d.copy(target).sub(a); const L = clamp(d.length(), Math.abs(l1 - l2) + 0.01, (l1 + l2) * 0.995); d.normalize();
  p.copy(pole).addScaledVector(d, -pole.dot(d)).normalize(); const cs = clamp((l1 * l1 + L * L - l2 * l2) / (2 * l1 * L), -1, 1), sn = Math.sqrt(1 - cs * cs); e.copy(a).addScaledVector(d, cs * l1).addScaledVector(p, sn * l1); t.copy(a).addScaledVector(d, L);
  turn(up, q0.setFromUnitVectors(v0.copy(b).sub(a).normalize(), v1.copy(e).sub(a).normalize())); chain(mid, end); wpos(mid, b); wpos(end, c); turn(mid, q0.setFromUnitVectors(v0.copy(c).sub(b).normalize(), v1.copy(t).sub(b).normalize())); chain(end);
}

/** Bakes gripping fingers into the mesh, then folds finger and face joints into the hand and head. Looks the same, costs a quarter. */
function compact(scene) {
  let m; scene.traverse(o => o.isSkinnedMesh && (m = o));
  const sk = m.skeleton, g = m.geometry, finger = sk.bones.map(o => /Finger/.test(o.name)), n = g.attributes.position.count;
  for (const o of sk.bones) { const f = /Finger[1-4](\d?)$/.exec(o.name); if (f) o.quaternion.multiply(q0.setFromAxisAngle(Z, f[1] ? -0.95 : -0.75)); }
  scene.updateMatrixWorld(true);
  const kept = sk.bones.filter(o => /Pelvis|Spine|Neck|Head$|Clavicle|arm$|Arm$|Hand$|Thigh|Calf|Foot/.test(o.name)), pos = new Float32Array(n * 3), si = g.attributes.skinIndex, sw = g.attributes.skinWeight;
  const to = sk.bones.map(o => { let x = o; while (x && !kept.includes(x)) x = x.parent; return Math.max(0, kept.indexOf(x)); }), idx = new Uint8Array(n * 4);
  // skinning also undoes vertex quantisation, so skinned results go back through the inverse of an unbent joint
  const hand = kept.find(o => /Hand$/.test(o.name)), back = m.matrixWorld.clone().invert().multiply(hand.matrixWorld).multiply(sk.boneInverses[sk.bones.indexOf(hand)]).invert();
  for (let i = 0; i < n; i++) {
    v0.fromBufferAttribute(g.attributes.position, i);
    let grip = false; for (let k = 0; k < 4; k++) { const j = si.getComponent(i, k); if (finger[j] && sw.getComponent(i, k) > 0) grip = true; idx[i * 4 + k] = to[j]; }
    if (grip) { m.applyBoneTransform(i, v0); v0.applyMatrix4(back); }
    pos.set([v0.x, v0.y, v0.z], i * 3);
  }
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('skinIndex', new THREE.BufferAttribute(idx, 4));
  const inv = kept.map(o => sk.boneInverses[sk.bones.indexOf(o)]);
  for (const o of sk.bones) if (!kept.includes(o)) o.removeFromParent();
  m.bind(new THREE.Skeleton(kept, inv), m.bindMatrix);
}

export class People {
  async init(gltf, quality) {
    this.src = {}; await Promise.all(AVATARS.map(async k => {
      const [g, lo] = await Promise.all([gltf.loadAsync(`/assets/models/av_${k}.glb`), gltf.loadAsync(`/assets/models/lo_${k}.glb`)]); const b = `/assets/models/av_${k}`;
      const mat = std({ map: tex(b + '_d.webp', true, false, false), normalMap: tex(b + '_n.webp', false, false, false), roughness: 0.78, metalness: 0, alphaTest: 0.4, side: THREE.DoubleSide }, [], true); for (const s of [g.scene, lo.scene]) s.scale.setScalar(0.01);
      for (const s of [g.scene, lo.scene]) compact(s);
      for (const s of [g.scene, lo.scene]) s.traverse(o => { if (o.isMesh) { o.material = mat; o.castShadow = o.receiveShadow = true; o.frustumCulled = false; } }); this.src[k] = { scene: g.scene, lo: lo.scene, mat, still: std({ map: mat.map, normalMap: mat.normalMap, roughness: 0.78, metalness: 0, alphaTest: 0.4, side: THREE.DoubleSide }, []) };
    }));
  }

  spawn(k, hat, lo) { const s = this.src[AVATARS[k % 6]]; return new Person(lo ? s.lo : s.scene, hat); }

  riders() { return (this.moto ||= AVATARS.slice(0, 4).map(k => ({ geo: bakeRider(this.src[k].lo), mat: this.src[k].still }))); }

  /** Small groups of people around named places in the open city. */
  folk(city, world, density) {
    const R = rng(77), geos = (this.baked ||= AVATARS.flatMap(k => [0, 1].map(i => ({ geo: bake(this.src[k].lo, i), mat: this.src[k].still })))), lists = geos.map(() => []);
    const one = (x, z, th) => { const l = city.locate(x, z, 0, {}); if (Math.abs(l.lat) - l.hw < 0.7 || city.push(x, z, 0.35)) return; city.post(x, z, 0.26); lists[Math.floor(R() * lists.length)].push(M4(x, Math.abs(l.lat) - l.hw < 2.2 ? 0.165 : 0.02, z, 0, th, 0, 0.94 + R() * 0.1)); };
    for (const p of city.places) for (let i = 0; i < 34 * density; i++) { const sd = R() < 0.5 ? 1 : -1, d = (R() - 0.5) * 60, lat = sd * (p.hw + 0.8 + R() * 1.3); one(p.x + Math.sin(p.th) * d + Math.cos(p.th) * lat, p.z + Math.cos(p.th) * d - Math.sin(p.th) * lat, p.th - sd * Math.PI / 2 + (R() - 0.5) * 2); }
    for (let i = 0; i < 700 * density; i++) { const k = Math.floor(R() * city.n), sd = R() < 0.5 ? 1 : -1, lat = sd * (city.hw[k] + 0.8 + R() * 1.2); one(city.x[k] + Math.cos(city.th[k]) * lat, city.z[k] - Math.sin(city.th[k]) * lat, R() * 6.28); }
    lists.forEach((l, i) => world.scatter.add(l.map(m => [m]), [[geos[i].geo, geos[i].mat]], null, { range: 80, casts: density >= 1 }));
  }

  /** Bakes posed low-poly spectators into instanced crowds lining the route. */
  crowd(track, world, density) {
    const R = rng(501), g = new THREE.Group(), L = [], geos = (this.baked ||= AVATARS.flatMap(k => [0, 1].map(i => ({ geo: bake(this.src[k].lo, i), mat: this.src[k].still })))); const lists = geos.map(() => []);
    const add = (s, sd, lat) => { const q = track.point(s, sd * lat); lists[Math.floor(R() * lists.length)].push(M4(q.x, 0.165, q.z, 0, q.th - sd * Math.PI / 2 + (R() - 0.5) * 0.9, 0, 0.94 + R() * 0.1)); };
    for (let s = -46; s < 36; s += 1.25 / density) for (const sd of [1, -1]) { const at = track.at(s), lim = sd > 0 ? at.limL : at.limR; if (R() < 0.8) add(s, sd, lim + 0.35 + R() * 1.3); }
    for (let s = 60; s < track.length - 60; s += (17 + R() * 20) / density) { const sd = R() < 0.5 ? 1 : -1, i = track.index(s), k = world.kind[sd > 0 ? 0 : 1][i], lim = sd > 0 ? track.limL[i] : track.limR[i]; if (k === 1) continue; const room = world.clr[sd > 0 ? 0 : 1][i] - lim; if (room < 0.7) continue; for (let j = 0, m = 1 + Math.floor(R() * 4); j < m; j++) add(s + j * 0.8 + R() * 0.3, sd, lim + 0.4 + R() * Math.min(1.2, room - 0.4)); }
    lists.forEach((l, i) => world.scatter.add(l.map(m => [m]), [[geos[i].geo, geos[i].mat]], null, { range: 95, casts: density >= 1 })); return g;
  }
}

/** A rider posed for the step-through motos: seated, feet on the pegs, hands on the bars. Origin matches the moto model. */
export function bakeRider(scene) {
  const P = new Person(scene), B = P.b, R = P.root; R.position.set(0, 0.84 - P.hip + 0.06, -0.3); R.updateMatrixWorld(true); P.spin(B.Spine, X, 0.16); B.Spine.updateMatrixWorld(true);
  for (const s of ['L', 'R']) { const g = s === 'L' ? 1 : -1; ik(B[s + 'Thigh'], B[s + 'Calf'], B[s + 'Foot'], new THREE.Vector3(g * 0.17, 0.33, 0.12), new THREE.Vector3(g * 0.3, 0.5, 1)); ik(B[s + 'UpperArm'], B[s + 'Forearm'], B[s + 'Hand'], new THREE.Vector3(g * 0.3, 1.07, 0.26), new THREE.Vector3(g, -0.6, -0.3)); }
  R.updateMatrixWorld(true); return freeze(R);
}

function bake(scene, pose) {
  const P = new Person(scene), B = P.b; P.root.updateMatrixWorld(true); const R = P.root; for (const s of ['L', 'R']) { const sg = s === 'L' ? 1 : -1; wpos(B[s + 'UpperArm'], a); const up = pose && s === 'R'; const tg = up ? v0.set(a.x + sg * 0.16, a.y + 0.46, a.z + 0.16).clone() : v0.set(a.x + sg * 0.1, a.y - 0.52, a.z + 0.06).clone(); ik(B[s + 'UpperArm'], B[s + 'Forearm'], B[s + 'Hand'], tg, up ? new THREE.Vector3(sg, -0.3, -0.2) : new THREE.Vector3(sg * 0.4, 0, -1)); } R.updateMatrixWorld(true); return freeze(R);
}
function freeze(R) {
  let m; R.traverse(o => o.isSkinnedMesh && (m = o)); m.skeleton.update(); const g = m.geometry, n = g.attributes.position.count, pos = new Float32Array(n * 3), out = new THREE.BufferGeometry(); for (let i = 0; i < n; i++) { v0.fromBufferAttribute(g.attributes.position, i); m.applyBoneTransform(i, v0); v0.applyMatrix4(m.matrixWorld); pos.set([v0.x, v0.y, v0.z], i * 3); } out.setAttribute('position', new THREE.BufferAttribute(pos, 3)); const u = g.attributes.uv, uv = new Float32Array(n * 2); for (let i = 0; i < n; i++) uv.set([u.getX(i), u.getY(i)], i * 2); out.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); out.setIndex(g.index.clone()); out.computeVertexNormals(); return out;
}

export class Person {
  constructor(src, hat) {
    this.root = clone(src); this.b = {}; this.rest = new Map(); this.root.traverse(o => { if (o.isBone) { this.b[o.name.replace(/^Bip01_?/, '').replace(/_/g, '') || 'Root'] = o; this.rest.set(o, [o.position.clone(), o.quaternion.clone()]); } if (o.isMesh) this.mesh = o; }); this.root.updateMatrixWorld(true); this.hip = wpos(this.b.Pelvis, V()).y; this.lx = this.lz = 0; this.bob = Math.random() * 9; this.legs = ['Spine', 'Spine1', 'Spine2', 'Neck', 'Head', 'LClavicle', 'RClavicle', 'LUpperArm', 'RUpperArm', 'LForearm', 'RForearm', 'LHand', 'RHand', 'LThigh', 'RThigh', 'LCalf', 'RCalf', 'LFoot', 'RFoot'].map(k => this.b[k]).filter(Boolean);
    if (hat) { const h = hat(), H = this.b.Head; wpos(H, a); const s = H.getWorldScale(v1).x; H.getWorldQuaternion(q0).invert(); h.quaternion.copy(q0); h.position.copy(v0.set(0, 0.135, 0.012)).applyQuaternion(q0).divideScalar(s); h.scale.setScalar(1.02 / s); H.add(h); }
  }

  reset() { for (const o of this.legs) o.quaternion.copy(this.rest.get(o)[1]); }
  spin(bone, axis, ang) { this.root.getWorldQuaternion(q0); turn(bone, new THREE.Quaternion().setFromAxisAngle(v0.copy(axis).applyQuaternion(q0), ang)); }
  world(x, y, z, frame) { return new THREE.Vector3(x, y, z).applyMatrix4(frame.matrixWorld); }
  dir(x, y, z) { this.root.getWorldQuaternion(q0); return new THREE.Vector3(x, y, z).applyQuaternion(q0); }

  /** Seated on the trailer lip, both hands on the handlebars. `T` is the tractor model. */
  drive(T, s, dt, time) {
    const B = this.b, st = T.seat, lean = clamp(s.phi, -0.7, 0.7); this.lx = damp(this.lx, lean * 0.3 + s.roll * 1.5, 8, dt); this.reset(); this.root.position.set(st.x + this.lx * 0.25, st.y - this.hip + 0.06 + Math.sin(time * 41) * 0.0018, st.z); this.root.updateMatrixWorld(true);
    this.spin(B.Spine, X, 0.2 + s.acc * 0.012); this.spin(B.Spine, Z, -this.lx * 0.55); chain(B.Spine1, B.Spine2); this.spin(B.Spine2, Y, lean * 0.5); B.Spine2.updateMatrixWorld(true); if (B.Neck) this.spin(B.Neck, X, -0.12); B.Neck?.updateMatrixWorld(true);
    for (const k of ['L', 'R']) { const g = k === 'L' ? 1 : -1; ik(B[k + 'Thigh'], B[k + 'Calf'], B[k + 'Foot'], this.world(g * 0.17, DECK_Y - 0.25, -0.76, T.deck), this.dir(g * 0.35, 1, 0.5)); const gp = GRIP(g); gp.y += 0.035; gp.z -= 0.05; ik(B[k + 'UpperArm'], B[k + 'Forearm'], B[k + 'Hand'], gp.applyMatrix4(T.body.matrixWorld), this.dir(g * 0.75, -0.7, -0.35)); }
  }

  /** Braced against the cargo. lean x/z in -1..1, in the trailer frame. */
  brace(T, seat, lean, load, dt, time) {
    const B = this.b, S = SEATS[seat % SEATS.length], back = S[2] ? -1 : 1; this.lx = damp(this.lx, lean.x, 9, dt); this.lz = damp(this.lz, lean.z, 9, dt); const crouch = lean.hold ? 0.2 : 0.09, sh = Math.sin(time * 7 + this.bob) * 0.006; this.reset(); this.root.rotation.y = S[2] ? Math.PI : 0; this.root.position.set(S[0] + this.lx * 0.24, DECK_Y - crouch + sh, S[1] + this.lz * 0.13); this.root.updateMatrixWorld(true);
    this.spin(B.Spine, X, 0.3 + (lean.hold ? 0.2 : 0) + this.lz * 0.24 * back); this.spin(B.Spine, Z, -this.lx * 0.5 * back); B.Spine.updateMatrixWorld(true); if (B.Neck) { this.spin(B.Neck, X, -0.25); B.Neck.updateMatrixWorld(true); }
    for (const k of ['L', 'R']) { const g = (k === 'L' ? 1 : -1) * back; ik(B[k + 'Thigh'], B[k + 'Calf'], B[k + 'Foot'], this.world(S[0] + g * 0.2, DECK_Y + 0.085, S[1] - 0.05 * back, T.deck), this.dir(k === 'L' ? 0.25 : -0.25, 0.1, 1)); const y = 0.98 + (k === 'L' ? 0.12 : 0), hz = (S[2] ? -2.98 : -4.62) - (-4.05); ik(B[k + 'UpperArm'], B[k + 'Forearm'], B[k + 'Hand'], this.world(S[0] * 0.75 + g * 0.2 + load.x * y, DECK_Y + y, -4.05 + hz + load.z * y * 0.6 - back * 0.07, T.deck), this.dir(k === 'L' ? 0.8 : -0.8, -0.8, -0.2)); }
  }

  /** Relaxed passenger sitting on the boards. */
  sit(T, dt, s) { const B = this.b; this.lx = damp(this.lx, s.roll * 4 - s.lat * 0.03, 5, dt); this.reset(); this.root.position.set(0.12, DECK_Y - this.hip + 0.12, -4.75); this.root.updateMatrixWorld(true); this.spin(B.Spine, X, 0.12); this.spin(B.Spine, Z, -this.lx * 0.6); B.Spine.updateMatrixWorld(true); for (const k of ['L', 'R']) { const g = k === 'L' ? 1 : -1; ik(B[k + 'Thigh'], B[k + 'Calf'], B[k + 'Foot'], this.world(0.12 + g * 0.16, DECK_Y + 0.09, -4.1 - (g > 0 ? 0.12 : 0), T.deck), this.dir(g * 0.25, 1, 0.3)); ik(B[k + 'UpperArm'], B[k + 'Forearm'], B[k + 'Hand'], g > 0 ? this.world(0.32, DECK_Y + 0.46, -4.36, T.deck) : this.world(-0.24, DECK_Y + 0.05, -4.86, T.deck), this.dir(g, -0.4, -0.6)); } }
}
/** [x, z, faces rear] standing places around the cargo. */
export const SEATS = [[0.36, -5.02, 0], [-0.36, -5.02, 0], [0.36, -2.52, 1], [-0.36, -2.52, 1], [0, -5.06, 0]];
