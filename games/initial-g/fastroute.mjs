// Faster replacements for the game's Route.at and Route.project, about two thirds of a lap's
// CPU. Same arithmetic in the same order (Math.hypot included), so results are bit-identical;
// test/initial-g.test.mjs compares them with the downloaded originals.
export function at(e) {
  e = Math.min(this.n - 1.001, Math.max(0, e));
  const i = Math.floor(e), t = e - i, a = this.r[i], b = this.r[i + 1];
  const p = a.p, q = b.p, f = a.f, g = b.f, l = a.l, m = b.l;
  return {
    p: [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, p[2] + (q[2] - p[2]) * t],
    f: [f[0] + (g[0] - f[0]) * t, f[1] + (g[1] - f[1]) * t, f[2] + (g[2] - f[2]) * t],
    l: [l[0] + (m[0] - l[0]) * t, l[1] + (m[1] - l[1]) * t, l[2] + (m[2] - l[2]) * t],
    a, b, t,
  };
}

export function project(x, z, from) {
  const R = this.r, N = this.n;
  let near = from, dist = 1e9;
  for (let k = Math.max(0, from - 12), end = Math.min(N - 1, from + 12); k <= end; k++) {
    const i = Math.round(k), p = R[i].p, dx = p[0] - x, dz = p[2] - z, d = dx * dx + dz * dz;
    if (d < dist) { dist = d; near = i; }
  }
  // Only x and z steer the iteration; the other components are built once at the end.
  let s = near, lat, A, B, t, px, pz, fx, fz, lx, lz;
  for (let it = 0; it < 6; it++) {
    const e = Math.min(N - 1.001, Math.max(0, s)), i = Math.floor(e);
    t = e - i; A = R[i]; B = R[i + 1];
    const p = A.p, q = B.p, f = A.f, g = B.f, l = A.l, m = B.l;
    px = p[0] + (q[0] - p[0]) * t; pz = p[2] + (q[2] - p[2]) * t;
    fx = f[0] + (g[0] - f[0]) * t; fz = f[2] + (g[2] - f[2]) * t;
    lx = l[0] + (m[0] - l[0]) * t; lz = l[2] + (m[2] - l[2]) * t;
    const dx = x - px, dz = z - pz, len = Math.hypot(fx, fz);
    lat = (dx * lx + dz * lz) / Math.hypot(lx, lz);
    const curve = (f[2] * g[0] - f[0] * g[2]) / (len * len), along = (dx * fx + dz * fz) / len;
    if (Math.abs(along) < 1e-4) break;
    s = Math.min(N - 1.001, Math.max(0, s + Math.max(-1, Math.min(1, along / Math.max(0.35, 1 - curve * lat)))));
  }
  const p = A.p, q = B.p, f = A.f, g = B.f, l = A.l, m = B.l;
  return {
    s, lat,
    c: {
      p: [px, p[1] + (q[1] - p[1]) * t, pz],
      f: [fx, f[1] + (g[1] - f[1]) * t, fz],
      l: [lx, l[1] + (m[1] - l[1]) * t, lz],
      a: A, b: B, t,
    },
  };
}
