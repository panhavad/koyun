import * as THREE from 'three';
import { split } from './materials.js';

const CELL = 44, _s = new THREE.Sphere(), _f = new THREE.Frustum(), _m = new THREE.Matrix4(), _c = new THREE.Color();

/**
 * Draws every repeated prop (trees, posts, motos, spectators) with one call per kind and detail level.
 * Instances are bucketed into small cells. Each refresh copies only the cells near the camera and in view,
 * using a light version of the mesh beyond `farAt`.
 */
export class Scatter {
  constructor(group, scale = 1) { this.group = group; this.scale = scale; this.kinds = []; this.last = null; }

  /** list: [[Matrix4, tint?]]. near/far: [[geometry, material]]. far may be null when the near mesh is already light. */
  add(list, near, far, { range = 1e4, farAt = 40, casts = true } = {}) {
    if (!list.length) return;
    const by = new Map(), tinted = list[0][1] !== undefined;
    for (const e of list) { const p = e[0].elements, k = Math.floor(p[12] / CELL) + ',' + Math.floor(p[14] / CELL); (by.get(k) || by.set(k, []).get(k)).push(e); }
    const cells = [...by.values()].map(l => {
      const m = new Float32Array(l.length * 16), t = tinted ? new Float32Array(l.length * 3) : null; let x = 0, y = 0, z = 0;
      l.forEach(([e, c], i) => { m.set(e.elements, i * 16); x += e.elements[12]; y += e.elements[13]; z += e.elements[14]; if (t) t.set(_c.set(c).toArray(), i * 3); });
      x /= l.length; y /= l.length; z /= l.length;
      return { x, y: y + 4, z, r: Math.max(...l.map(([e]) => Math.hypot(e.elements[12] - x, e.elements[14] - z))) + 9, m, t, n: l.length };
    });
    const build = parts => {
      if (!parts) return null;
      const im = new THREE.InstancedBufferAttribute(new Float32Array(list.length * 16), 16), ic = tinted ? new THREE.InstancedBufferAttribute(new Float32Array(list.length * 3), 3) : null; im.setUsage(THREE.DynamicDrawUsage);
      const meshes = parts.map(([g, mat]) => { const o = split(new THREE.InstancedMesh(g, mat, 1)); o.instanceMatrix = im; if (ic) o.instanceColor = ic; o.count = 0; o.frustumCulled = false; o.matrixAutoUpdate = false; o.receiveShadow = true; o.userData.keep = true; this.group.add(o); return o; });
      return { im, ic, meshes, n: 0 };
    };
    this.kinds.push({ cells, near: build(near), far: build(far), range: range * this.scale, farAt: farAt * this.scale, casts });
    this.last = null;
  }

  update(cam, shadowFar) {
    const e = cam.matrixWorld.elements, L = this.last;
    if (L && Math.hypot(e[12] - L[0], e[14] - L[1]) < 1.2 && Math.abs(e[8] - L[2]) + Math.abs(e[10] - L[3]) < 0.025 && Math.abs(e[13] - L[4]) < 1) return;
    this.last = [e[12], e[14], e[8], e[10], e[13]];
    _f.setFromProjectionMatrix(_m.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
    const cx = e[12], cz = e[14];
    for (const k of this.kinds) {
      const N = k.near, F = k.far; N.n = 0; if (F) F.n = 0;
      for (const c of k.cells) {
        const d = Math.hypot(c.x - cx, c.z - cz); if (d - c.r > k.range) continue;
        // keep casters just outside the view, otherwise their shadows would pop
        _s.center.set(c.x, c.y, c.z); _s.radius = c.r + 5; if (d > (k.casts ? shadowFar * 0.55 : 0) + c.r && !_f.intersectsSphere(_s)) continue;
        const o = F && d > k.farAt + c.r * 0.5 ? F : N; o.im.array.set(c.m, o.n * 16); if (o.ic) o.ic.array.set(c.t, o.n * 3); o.n += c.n;
      }
      for (const o of [N, F]) {
        if (!o) continue;
        o.im.clearUpdateRanges(); if (o.n) { o.im.addUpdateRange(0, o.n * 16); o.im.needsUpdate = true; if (o.ic) o.ic.needsUpdate = true; }
        for (const m of o.meshes) { m.count = o.n; m.visible = o.n > 0; m.castShadow = k.casts && (o === N || k.farAt < shadowFar); }
      }
    }
  }
}
