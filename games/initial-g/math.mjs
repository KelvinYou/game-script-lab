// The subset of three.js the game's car code touches. Quaternions only orient the
// rendered model, never the physics, so they are no-ops here.
export class Vector3 {
  constructor(x = 0, y = 0, z = 0) { this.x = x; this.y = y; this.z = z; }
  set(x, y, z) { this.x = x; this.y = y; this.z = z; return this; }
  clone() { return new Vector3(this.x, this.y, this.z); }
  copy(v) { return this.set(v.x, v.y, v.z); }
  negate() { return this.set(-this.x, -this.y, -this.z); }
  lerp(v, t) { return this.set(this.x + (v.x - this.x) * t, this.y + (v.y - this.y) * t, this.z + (v.z - this.z) * t); }
  cross(v) { return this.set(this.y * v.z - this.z * v.y, this.z * v.x - this.x * v.z, this.x * v.y - this.y * v.x); }
  normalize() { const l = Math.hypot(this.x, this.y, this.z) || 1; return this.set(this.x / l, this.y / l, this.z / l); }
}
export class Quaternion {
  setFromRotationMatrix() { return this; }
  clone() { return new Quaternion(); }
}
export class Matrix4 { makeBasis() { return this; } }
export const MathUtils = { lerp: (a, b, t) => a + (b - a) * t };
