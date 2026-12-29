// Small maths helpers. Vectors are [x, y, z], quaternions are [x, y, z, w], matrices are 16 numbers, column by column.
export const clamp = (x, a = 0, b = 1) => (x < a ? a : x > b ? b : x);
export const mix = (a, b, t) => a + (b - a) * t;
// 0 below a, 1 above b, a soft S in between
export const smoothstep = (a, b, x) => {
  x = clamp((x - a) / (b - a));
  return x * x * (3 - 2 * x);
};
export const easeOut = (x, p = 3) => 1 - Math.pow(1 - clamp(x), p);
export const easeInOut = x => {
  x = clamp(x);
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
};
export const radians = d => (d * Math.PI) / 180;
// a + b × s
export const add = (a, b, s = 1) => [a[0] + b[0] * s, a[1] + b[1] * s, a[2] + b[2] * s];
export const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const scale = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a, b) => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
export const length = a => Math.hypot(a[0], a[1], a[2]);
export const normalize = a => {
  const l = length(a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
export const mixVec = (a, b, t) => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];
export const distance = (a, b) => length(sub(a, b));
export const quatAxisAngle = (ax, t) => {
  const a = normalize(ax),
    s = Math.sin(t / 2);
  return [a[0] * s, a[1] * s, a[2] * s, Math.cos(t / 2)];
};
export const quatMultiply = (a, b) => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
  a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
  a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
];
export const quatRotate = (q, v) => {
  const x = q[0],
    y = q[1],
    z = q[2],
    w = q[3],
    tx = 2 * (y * v[2] - z * v[1]),
    ty = 2 * (z * v[0] - x * v[2]),
    tz = 2 * (x * v[1] - y * v[0]);
  return [v[0] + w * tx + y * tz - z * ty, v[1] + w * ty + z * tx - x * tz, v[2] + w * tz + x * ty - y * tx];
};
export const quatNormalize = q => {
  const l = Math.hypot(q[0], q[1], q[2], q[3]) || 1;
  return [q[0] / l, q[1] / l, q[2] / l, q[3] / l];
};
export const quatLerp = (a, b, t) => {
  const s = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3] < 0 ? -1 : 1,
    u = 1 - t;
  return quatNormalize([
    a[0] * u + b[0] * t * s,
    a[1] * u + b[1] * t * s,
    a[2] * u + b[2] * t * s,
    a[3] * u + b[3] * t * s,
  ]);
};
// The shortest turn that takes direction a to direction b
export const quatFromTo = (a, b) => {
  a = normalize(a);
  b = normalize(b);
  const c = dot(a, b);
  if (c < -0.99999)
    return quatAxisAngle(Math.abs(a[0]) < 0.9 ? cross(a, [1, 0, 0]) : cross(a, [0, 1, 0]), Math.PI);
  const v = cross(a, b);
  return quatNormalize([v[0], v[1], v[2], 1 + c]);
};
// From three axes that stand at right angles to each other
export const quatFromBasis = (x, y, z) => {
  const m00 = x[0],
    m11 = y[1],
    m22 = z[2],
    t = m00 + m11 + m22;
  let q;
  if (t > 0) {
    const s = Math.sqrt(t + 1) * 2;
    q = [(y[2] - z[1]) / s, (z[0] - x[2]) / s, (x[1] - y[0]) / s, 0.25 * s];
  } else if (m00 > m11 && m00 > m22) {
    const s = Math.sqrt(1 + m00 - m11 - m22) * 2;
    q = [0.25 * s, (y[0] + x[1]) / s, (z[0] + x[2]) / s, (y[2] - z[1]) / s];
  } else if (m11 > m22) {
    const s = Math.sqrt(1 + m11 - m00 - m22) * 2;
    q = [(y[0] + x[1]) / s, 0.25 * s, (z[1] + y[2]) / s, (z[0] - x[2]) / s];
  } else {
    const s = Math.sqrt(1 + m22 - m00 - m11) * 2;
    q = [(z[0] + x[2]) / s, (z[1] + y[2]) / s, 0.25 * s, (x[1] - y[0]) / s];
  }
  return quatNormalize(q);
};
export const matMultiply = (a, b) => {
  const o = new Float32Array(16);
  for (let c = 0; c < 4; c++)
    for (let r = 0; r < 4; r++)
      o[c * 4 + r] =
        a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
  return o;
};
export const perspective = (ty, asp, n, f) => {
  const o = new Float32Array(16);
  o[0] = 1 / (ty * asp);
  o[5] = 1 / ty;
  o[10] = -(f + n) / (f - n);
  o[11] = -1;
  o[14] = (-2 * f * n) / (f - n);
  return o;
};
export const orthographic = (hw, hh, n, f) => {
  const o = new Float32Array(16);
  o[0] = 1 / hw;
  o[5] = 1 / hh;
  o[10] = -2 / (f - n);
  o[14] = -(f + n) / (f - n);
  o[15] = 1;
  return o;
};
export const viewMatrix = (o, r, u, f) => {
  const m = new Float32Array(16);
  for (let i = 0; i < 3; i++) {
    m[i * 4] = r[i];
    m[i * 4 + 1] = u[i];
    m[i * 4 + 2] = -f[i];
  }
  m[12] = -dot(r, o);
  m[13] = -dot(u, o);
  m[14] = dot(f, o);
  m[15] = 1;
  return m;
};
// A camera at o looking at a point: { o, r: right, u: up, f: forward }
export const lookAt = (o, at, roll = 0) => {
  const f = normalize(sub(at, o));
  let r = normalize(cross(f, [0, 1, 0])),
    u = cross(r, f);
  if (roll) {
    const c = Math.cos(roll),
      s = Math.sin(roll),
      r2 = add(scale(r, c), u, s);
    u = add(scale(u, c), r, -s);
    r = r2;
  }
  return { o, r, u, f };
};
// A random function that always gives the same numbers for the same seed (mulberry32 by Tommy Ettinger, public domain)
export const seededRandom = s => () => {
  s |= 0;
  s = (s + 0x6d2b79f5) | 0;
  let t = Math.imul(s ^ (s >>> 15), 1 | s);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
