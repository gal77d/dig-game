import * as THREE from 'three';

// Plays animations made for one skeleton on another skeleton with the same bone names
// (Mixamo / Ready Player Me style), even if their bones are oriented differently.
// Each frame: take how far every source bone has turned from its rest pose (in world space)
// and apply that same turn to the matching target bone's rest pose.
const clean = n => n.replace(/^mixamorig:?/, '').replace(/^.*:/, '');

export class Retargeter {
  constructor(source, target) {
    this.source = source; this.target = target;
    source.updateMatrixWorld(true); target.updateMatrixWorld(true);
    const sb = {}; source.traverse(o => { if (o.isBone) sb[clean(o.name)] = o; });
    this.pairs = [];
    target.traverse(o => {
      if (!o.isBone) return;
      const s = sb[clean(o.name)];
      if (!s) return;
      this.pairs.push({
        s, t: o,
        sRest: s.getWorldQuaternion(new THREE.Quaternion()),
        tRest: o.getWorldQuaternion(new THREE.Quaternion()),
        hips: clean(o.name) === 'Hips',
        sRestY: s.position.y, tRestY: o.position.y
      });
    });
    // parents before children (traverse already gives that order)
    this._q = new THREE.Quaternion(); this._p = new THREE.Quaternion();
  }
  apply() {
    this.source.updateMatrixWorld(true);
    const world = new Map();
    for (const p of this.pairs) {
      const sNow = p.s.getWorldQuaternion(this._q);
      const delta = sNow.clone().multiply(p.sRest.clone().invert());
      const tWorld = delta.multiply(p.tRest);
      const parent = p.t.parent;
      const pw = world.get(parent) || parent.getWorldQuaternion(this._p).clone();
      p.t.quaternion.copy(pw.clone().invert().multiply(tWorld));
      world.set(p.t, tWorld);
      if (p.hips && p.sRestY) p.t.position.y = p.tRestY * Math.max(0.9, Math.min(1.06, p.s.position.y / p.sRestY));
    }
    this.target.updateMatrixWorld(true);
  }
}
