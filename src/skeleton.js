// Skeletons: reading moves from clips, blending and mirroring them, and bending limbs so that hands and heads go where
// they should.
//
// A pose is { q, r }. q holds one rotation (x, y, z, w) per bone, r says where the hips are. The rotations are in world
// space, not relative to the parent bone, which keeps blending and reaching simple. Poses are filled in place, because
// new ones sixty times a second for seven players would keep the garbage collector busy.
import {
  add,
  clamp,
  cross,
  dot,
  length,
  normalize,
  quatFromBasis,
  quatFromTo,
  quatLerp,
  quatMultiply,
  quatRotate,
  scale,
  sub,
} from './math.js';

let boneCount = 0; // bones that move: 22. Fingers and faces follow them.
let boneIndex = {};
let mirrorOf = []; // the same bone on the other side of the body

export function setBones(names) {
  boneCount = names.length;
  boneIndex = Object.fromEntries(names.map((name, i) => [name, i]));
  const otherSide = { L: 'R', R: 'L' };
  mirrorOf = names.map(name => boneIndex[name[1] === ' ' ? otherSide[name[0]] + name.slice(1) : name]);
}

// ------------------------------------------------------------------------------------------------ poses

export const newPose = () => ({ q: new Float32Array(boneCount * 4), r: new Float32Array(3) });

function copyPose(from, to) {
  to.q.set(from.q);
  to.r.set(from.r);
  return to;
}

export function getBone({ q }, name) {
  const k = boneIndex[name] * 4;
  return [q[k], q[k + 1], q[k + 2], q[k + 3]];
}

export function setBone({ q }, name, rotation) {
  q.set(rotation, boneIndex[name] * 4);
}

// WORD 4 · Motion Matching
// Players move like people because people were recorded. A big game keeps hundreds of these clips and searches them many
// times a second for the one that fits best right now. One free kick needs one run-up, so there is nothing to search here.
// A clip is one move from game.bin, 30 poses a second.
export class Clip {
  constructor(numbers, { q, r, n, t0, dt, az }) {
    this.rotations = new Int16Array(numbers, q, n * boneCount * 4);
    this.roots = new Float32Array(numbers, r, n * 3);
    this.count = n;
    this.start = t0;
    this.interval = dt;
    this.az = az; // for run-ups: the direction of the kick they end in
  }

  // Fills `out` with the pose at time t, between two stored ones if need be
  at(t, out) {
    const frame = clamp((t - this.start) / this.interval, 0, this.count - 1.0001);
    const i = frame | 0;
    const u = frame - i;
    const v = 1 - u;
    const { rotations: d, roots } = this;
    const { q, r } = out;
    const a = i * boneCount * 4;
    const b = a + boneCount * 4;
    for (let k = 0; k < boneCount * 4; k += 4) {
      const x = d[a + k] * v + d[b + k] * u;
      const y = d[a + k + 1] * v + d[b + k + 1] * u;
      const z = d[a + k + 2] * v + d[b + k + 2] * u;
      const w = d[a + k + 3] * v + d[b + k + 3] * u;
      const s = 1 / Math.hypot(x, y, z, w);
      q[k] = x * s;
      q[k + 1] = y * s;
      q[k + 2] = z * s;
      q[k + 3] = w * s;
    }
    for (let k = 0; k < 3; k++) r[k] = roots[i * 3 + k] * v + roots[i * 3 + 3 + k] * u;
    return out;
  }
}

// Mixes two poses: 0 is a, 1 is b. Each bone takes the short way round.
export function blend(a, b, t, out) {
  if (t <= 0) return a === out ? out : copyPose(a, out);
  if (t >= 1) return copyPose(b, out);
  const { q: A } = a;
  const { q: B } = b;
  const { q } = out;
  const v = 1 - t;
  for (let k = 0; k < boneCount * 4; k += 4) {
    const alike = A[k] * B[k] + A[k + 1] * B[k + 1] + A[k + 2] * B[k + 2] + A[k + 3] * B[k + 3];
    const u = alike < 0 ? -t : t;
    const x = A[k] * v + B[k] * u;
    const y = A[k + 1] * v + B[k + 1] * u;
    const z = A[k + 2] * v + B[k + 2] * u;
    const w = A[k + 3] * v + B[k + 3] * u;
    const s = 1 / (Math.hypot(x, y, z, w) || 1);
    q[k] = x * s;
    q[k + 1] = y * s;
    q[k + 2] = z * s;
    q[k + 3] = w * s;
  }
  for (let k = 0; k < 3; k++) out.r[k] = a.r[k] * v + b.r[k] * t;
  return out;
}

// Turns a pose about the vertical, then moves it
export function turn(pose, yaw, dx = 0, dy = 0, dz = 0) {
  const { q, r } = pose;
  if (yaw) {
    const s = Math.sin(yaw / 2);
    const c = Math.cos(yaw / 2);
    for (let k = 0; k < boneCount * 4; k += 4) {
      const x = q[k];
      const y = q[k + 1];
      const z = q[k + 2];
      const w = q[k + 3];
      q[k] = c * x + s * z;
      q[k + 1] = c * y + s * w;
      q[k + 2] = c * z - s * x;
      q[k + 3] = c * w - s * y;
    }
  }
  const s = Math.sin(yaw);
  const c = Math.cos(yaw);
  const [x, , z] = r;
  r[0] = c * x + s * z + dx;
  r[1] += dy;
  r[2] = -s * x + c * z + dz;
  return pose;
}

// Swaps left and right, so one dive serves both corners
let before;
export function mirror(pose) {
  const { q, r } = pose;
  before ||= new Float32Array(boneCount * 4);
  before.set(q);
  for (let i = 0; i < boneCount; i++) {
    const from = mirrorOf[i] * 4;
    const to = i * 4;
    q[to] = before[from];
    q[to + 1] = -before[from + 1];
    q[to + 2] = -before[from + 2];
    q[to + 3] = before[from + 3];
  }
  r[0] = -r[0];
  return pose;
}

// ------------------------------------------------------------------------------------------------ one player's body

// His own bone lengths, and where each of his 80 joints is right now
export class Rig {
  // bn: names of his joints, bp: parent of each, bh: where each is when he stands with his arms out, fing: how the
  // fingers are bent, compared with the hand
  constructor({ bn: names, bp: parents, bh: places, fing: fingers }) {
    const n = names.length;
    this.count = n;
    this.index = Object.fromEntries(names.map((name, i) => [name, i]));
    this.standing = new Float32Array(places.flat());
    this.parent = Int16Array.from(parents);
    this.poseBone = Int16Array.from(names, name => boneIndex[name] ?? -1);
    this.finger = names.map(name => fingers[name] || null);
    this.hand = names.map(name => this.index[name[0] + ' Hand'] ?? -1);
    this.rot = new Float32Array(n * 4);
    this.pos = new Float32Array(n * 3);

    // parents before children
    const order = new Set();
    while (order.size < n) parents.forEach((p, i) => (p < 0 || order.has(p)) && order.add(i));
    this.order = Int16Array.from(order);

    // from each joint's parent to the joint
    this.offset = new Float32Array(n * 3);
    parents.forEach((p, i) => {
      if (p < 0) return;
      for (let k = 0; k < 3; k++)
        this.offset[i * 3 + k] = this.standing[i * 3 + k] - this.standing[p * 3 + k];
    });
  }

  // Forward kinematics: from the rotations of a pose to the place of every joint
  fk({ q, r }) {
    const { rot, pos, offset, parent, poseBone, finger, hand } = this;
    for (const i of this.order) {
      const p = parent[i];
      const k = i * 4;
      if (poseBone[i] >= 0) {
        const from = poseBone[i] * 4;
        rot[k] = q[from];
        rot[k + 1] = q[from + 1];
        rot[k + 2] = q[from + 2];
        rot[k + 3] = q[from + 3];
      } else if (finger[i]) {
        const h = hand[i] * 4;
        const x = rot[h];
        const y = rot[h + 1];
        const z = rot[h + 2];
        const w = rot[h + 3];
        const f = finger[i];
        rot[k] = w * f[0] + x * f[3] + y * f[2] - z * f[1];
        rot[k + 1] = w * f[1] - x * f[2] + y * f[3] + z * f[0];
        rot[k + 2] = w * f[2] + x * f[1] - y * f[0] + z * f[3];
        rot[k + 3] = w * f[3] - x * f[0] - y * f[1] - z * f[2];
      } else if (p >= 0) {
        const from = p * 4;
        rot[k] = rot[from];
        rot[k + 1] = rot[from + 1];
        rot[k + 2] = rot[from + 2];
        rot[k + 3] = rot[from + 3];
      } else {
        rot[k] = rot[k + 1] = rot[k + 2] = 0;
        rot[k + 3] = 1;
      }

      const t = i * 3;
      if (p < 0) {
        pos[t] = r[0];
        pos[t + 1] = r[1];
        pos[t + 2] = r[2];
        continue;
      }
      // parent's place + the bone, turned by the parent's rotation
      const x = rot[p * 4];
      const y = rot[p * 4 + 1];
      const z = rot[p * 4 + 2];
      const w = rot[p * 4 + 3];
      const vx = offset[t];
      const vy = offset[t + 1];
      const vz = offset[t + 2];
      const tx = 2 * (y * vz - z * vy);
      const ty = 2 * (z * vx - x * vz);
      const tz = 2 * (x * vy - y * vx);
      pos[t] = pos[p * 3] + vx + w * tx + y * tz - z * ty;
      pos[t + 1] = pos[p * 3 + 1] + vy + w * ty + z * tx - x * tz;
      pos[t + 2] = pos[p * 3 + 2] + vz + w * tz + x * ty - y * tx;
    }
    return this;
  }

  joint(name) {
    const i = this.index[name] * 3;
    return [this.pos[i], this.pos[i + 1], this.pos[i + 2]];
  }

  boneLength(from, to) {
    const { standing: s, index } = this;
    const a = index[from] * 3;
    const b = index[to] * 3;
    return Math.hypot(s[a] - s[b], s[a + 1] - s[b + 1], s[a + 2] - s[b + 2]);
  }

  // The matrices that move the skin with the bones: three rows of four numbers per joint, written to `out` from `at` on
  skin(out, at) {
    const { rot, pos, standing } = this;
    for (let i = 0; i < this.count; i++) {
      const x = rot[i * 4];
      const y = rot[i * 4 + 1];
      const z = rot[i * 4 + 2];
      const w = rot[i * 4 + 3];
      const sx = standing[i * 3];
      const sy = standing[i * 3 + 1];
      const sz = standing[i * 3 + 2];
      const row = (a, b, c, place) => {
        out[at++] = a;
        out[at++] = b;
        out[at++] = c;
        out[at++] = place - (a * sx + b * sy + c * sz);
      };
      row(1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w), pos[i * 3]);
      row(2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w), pos[i * 3 + 1]);
      row(2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y), pos[i * 3 + 2]);
    }
  }

  // WORD 6 · Inverse Kinematics
  // Ordinary animation says how far each joint is bent. This works the other way round: you say where the hand should
  // be, and the law of cosines says how far to bend the elbow. The elbow stays on the side it was on. (A foot and its
  // knee would work the same way.) side: 'L' or 'R'. weight: 0 leaves the hand where it is, 1 brings it to the target.
  reach(pose, side, target, weight = 1) {
    const [upper, lower, end] = ['UpperArm', 'Forearm', 'Hand'].map(name => `${side} ${name}`);
    const shoulder = this.joint(upper);
    const elbow = this.joint(lower);
    const hand = this.joint(end);
    let goal = weight < 1 ? add(hand, sub(target, hand), weight) : target;

    const upperLength = this.boneLength(upper, lower);
    const lowerLength = this.boneLength(lower, end);
    const longest = (upperLength + lowerLength) * 0.998; // never quite straight
    let way = sub(goal, shoulder);
    let far = length(way);
    if (far > longest) {
      way = scale(way, longest / far);
      far = longest;
      goal = add(shoulder, way);
    }
    if (far < 1e-4) return;
    way = scale(way, 1 / far);

    // which way does the elbow stick out?
    let out = sub(elbow, shoulder);
    out = sub(out, scale(way, dot(out, way)));
    if (length(out) < 1e-4) out = [0, 0, 1];
    out = normalize(out);

    const sides = upperLength * upperLength + far * far - lowerLength * lowerLength;
    const c = clamp(sides / (2 * upperLength * far), -1, 1); // cosine of the angle at the shoulder
    const s = Math.sqrt(Math.max(1 - c * c, 0));
    const newElbow = add(add(shoulder, way, upperLength * c), out, upperLength * s);

    const turnUpper = quatFromTo(sub(elbow, shoulder), sub(newElbow, shoulder));
    const turnLower = quatFromTo(sub(hand, elbow), sub(goal, newElbow));
    setBone(pose, upper, quatMultiply(turnUpper, getBone(pose, upper)));
    setBone(pose, lower, quatMultiply(turnLower, getBone(pose, lower)));
    setBone(pose, end, quatMultiply(turnLower, getBone(pose, end)));
  }

  // Turns head and neck towards a point, but no further than a neck can go
  gaze(pose, point, weight = 1) {
    const furthest = 1.15; // radians, 66 degrees
    const chest = getBone(pose, 'Spine2');
    const up = quatRotate(chest, [0, 1, 0]);
    const ahead = quatRotate(chest, [0, 0, 1]);
    const eyes = add(this.joint('Head'), up, 0.1);
    let way = normalize(sub(point, eyes));
    const angle = Math.acos(clamp(dot(way, ahead), -1, 1));
    if (angle > furthest)
      way = normalize(add(scale(ahead, Math.sin(angle - furthest)), way, Math.sin(furthest)));

    const across = normalize(cross(up, way));
    const looking = quatFromBasis(across, cross(way, across), way);
    const head = quatLerp(getBone(pose, 'Head'), looking, weight);
    setBone(pose, 'Head', head);
    setBone(pose, 'Neck', quatLerp(chest, head, 0.45));
  }
}
