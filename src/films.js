// How each of the twelve words is introduced, and the replays. None of it is video: every shot is the game itself,
// seen through a moving camera.
//
// A film is { seconds, at(u) }. at(u) describes the moment u seconds into it. Only clock and cam are always there.
//   clock       time of the kick, 0 = the boot meets the ball. A film can slow it down, stop it, or start late.
//   cam         { o: its place, at: the point it looks at, fov, dof }
//               dof is the blur: { f: distance in focus, K: strength, mx: largest blur }
//   lines       glowing lines on the pitch, xray: how visible they are behind things
//   labels      [{ at, name, value, alpha, red }]
//   sounds      [[when, name, volume]]
//   wave        a ring that runs out from the ball, waveOn: what it brings along, [grass, stripes, shadows]
//   cut         up to this height box men have already turned into players, cutColor: color of that edge
//   lock, ik, warp    0 to 1, how far words 5, 6 and 7 are switched on
//   gaze        a point everybody looks at, instead of the ball
//   ballY       lifts the ball, squash: flattens it, [...direction, amount]
//   shadowArea  the part of the pitch that gets floodlight shadows, [x, z, 1 / half its size, 0]
//   lampsOn     brightness of the four floodlights
//   show, cel, celAt    see World.pose()
//   hype        how lively the crowd is, goalTime: seconds since the goal
//   black       fades the picture out, caption: shows the lower third, hideCard: hides the word on screen
import {
  add,
  clamp,
  cross,
  distance,
  easeInOut,
  easeOut,
  mix,
  mixVec,
  normalize,
  scale,
  smoothstep,
  sub,
} from './math.js';
import { BALL_RADIUS, traceShot } from './physics.js';

export const BLUE = [0.16, 0.42, 1.55];
export const WHITE = [1.15, 1.2, 1.3];

const BALL = [-3, BALL_RADIUS, 22]; // where the ball lies in all twelve films
const UP = [0, 1, 0];

// ------------------------------------------------------------------------------------------------ tools

// A smooth curve through [[u, a, b, ...], ...]. It never swings past a key, so a camera that should stop, stops.
function track(keys) {
  const last = keys.length - 1;
  const slope = (j, c) => {
    if (j <= 0 || j >= last) return 0;
    const before = (keys[j][c] - keys[j - 1][c]) / (keys[j][0] - keys[j - 1][0]);
    const after = (keys[j + 1][c] - keys[j][c]) / (keys[j + 1][0] - keys[j][0]);
    return before * after <= 0 ? 0 : (2 * before * after) / (before + after);
  };
  return u => {
    if (u <= keys[0][0]) return keys[0].slice(1);
    if (u >= keys[last][0]) return keys[last].slice(1);
    let i = 0;
    while (keys[i + 1][0] < u) i++;
    const h = keys[i + 1][0] - keys[i][0];
    const x = (u - keys[i][0]) / h;
    const out = [];
    for (let c = 1; c < keys[0].length; c++)
      out.push(
        (2 * x ** 3 - 3 * x * x + 1) * keys[i][c] +
          (x ** 3 - 2 * x * x + x) * h * slope(i, c) +
          (-2 * x ** 3 + 3 * x * x) * keys[i + 1][c] +
          (x ** 3 - x * x) * h * slope(i + 1, c),
      );
    return out;
  };
}

// [[u, place, point it looks at, fov], ...]
const cameraTrack = keys => {
  const values = track(keys.map(([u, o, at, fov]) => [u, ...o, ...at, fov]));
  return u => {
    const v = values(u);
    return { o: v.slice(0, 3), at: v.slice(3, 6), fov: v[6] };
  };
};

// Straight from key to key. Used for clocks: [[u, clock], ...]
const timing = keys => u => {
  if (u <= keys[0][0]) return keys[0][1];
  for (let i = 0; i + 1 < keys.length; i++)
    if (u <= keys[i + 1][0])
      return mix(keys[i][1], keys[i + 1][1], (u - keys[i][0]) / (keys[i + 1][0] - keys[i][0]));
  return keys[keys.length - 1][1];
};

// For cameras that follow something. Gives the share of the way to go since the last frame, 0 to 1, whatever the frame
// rate. Asked twice for the same moment, the second answer is 0.
function follower(speed) {
  let last;
  return u => {
    const step = last === undefined ? 1 : 1 - Math.exp(-speed * Math.max(0, u - last));
    last = u;
    return step;
  };
}

const label = (at, name, value = '', alpha = 1, red = false) => ({ at, name, value, alpha, red });

export const addLine = (lines, a, b, width, color, alpha = 1, endWidth = width) =>
  lines.push([...a, width, ...b, endWidth, ...color, alpha]);

export function addCircle(lines, center, radius, width, color, alpha = 1, axis = UP, parts = 40) {
  const u = normalize(cross(axis, Math.abs(axis[0]) < 0.9 ? [1, 0, 0] : [0, 0, 1]));
  const v = cross(axis, u);
  let before;
  for (let i = 0; i <= parts; i++) {
    const angle = (i / parts) * 2 * Math.PI;
    const point = add(add(center, u, Math.cos(angle) * radius), v, Math.sin(angle) * radius);
    if (before) addLine(lines, before, point, width, color, alpha);
    before = point;
  }
}

// A ring on the grass that starts at the ball at time `start` and gets faster: [x, z, radius, softness]
const wave = (u, start, speed = 3) => {
  const t = Math.max(u - start, 0);
  return t <= 0
    ? [BALL[0], BALL[2], 0.01, 0.01]
    : [BALL[0], BALL[2], 0.3 + 9 * t ** 1.7 * speed, 0.4 + 3 * t];
};

const middleOfFoot = (rig, side) => {
  const heel = rig.joint(side + ' Foot');
  const toe = rig.joint(side + ' Toe0');
  return [(heel[0] + toe[0]) / 2, 0.02, (heel[2] + toe[2]) / 2];
};

// ------------------------------------------------------------------------------------------------ the twelve words

// Every film is made for wide screens and for phones held upright: fov(tall, wide) picks the lens.
export function unlockFilm(word, game) {
  const wide = game.aspect > 0.9;
  return FILMS[word - 1](game, (tall, other) => (wide ? other : tall), wide);
}

// WORD 1 · Grass Instancing: a ring runs over bare green, and blades grow behind it
function grassInstancing({ renderer }, fov) {
  const camera = cameraTrack([
    [0, [-2.5, 0.36, 23.8], [-3.0, 0.52, 20.4], fov(48, 36)],
    [2.3, [-2.55, 0.52, 24.4], [-2.75, 0.8, 19.0], fov(46, 34)],
    [4.6, [-2.7, 1.9, 28.4], [-1.7, 1.55, 9], fov(40, 30)],
  ]);
  return {
    seconds: 4.6,
    at: u => {
      const blades = Math.round(renderer.blades * easeOut((u - 0.55) / 1.7, 2)).toLocaleString('en-US');
      const visible = smoothstep(0.7, 1, u) * (1 - smoothstep(4.1, 4.5, u));
      return {
        clock: -2.4 - u,
        cam: { ...camera(u), dof: { f: 3.6 + u, K: 9, mx: 14 } },
        black: 1 - smoothstep(0.1, 0.22, u),
        wave: wave(u, 0.5),
        waveOn: [1, 0, 0],
        labels: [label([-2.7, 0.02, 22.45], 'blades', blades, visible)],
        sounds: [[0.12, 's_clunk', 0.8]],
      };
    },
  };
}

// WORD 2 · Anisotropic Shading: up into the stands, where the stripes are easy to see
function anisotropicShading(game, fov) {
  const camera = cameraTrack([
    [0, [-4.3, 2.6, 30.4], [-1.4, 1.0, 9], fov(38, 28)],
    [1.6, [-4.6, 9.0, 35], [-0.9, 2.3, 7], fov(40, 30)],
    [4, [-3.2, 12.0, 36], [-0.5, 2.7, 6], fov(40, 30)],
  ]);
  return {
    seconds: 4.0,
    at: u => ({ clock: -2.4 - u, cam: camera(u), wave: wave(u, 0.7, 1.6), waveOn: [0, 1, 0] }),
  };
}

// WORD 3 · Contact Shadows: the ball hovers, drops, and the shadow under it makes it land
function contactShadows(game, fov) {
  const camera = cameraTrack([
    [0, [-1.55, 0.4, 23.35], [-3.0, 0.15, 22], fov(31, 24)],
    [2.2, [-1.72, 0.33, 23.55], [-3.0, 0.13, 22], fov(28, 22)],
    [4.2, [-1.7, 4.6, 29.5], [-2.1, 1.3, 14], fov(40, 30)],
  ]);
  const landing = 1.0;
  const height = u => {
    if (u < landing) return (0.05 + 0.01 * Math.sin(u * 7)) * (1 - smoothstep(landing - 0.1, landing, u));
    const t = u - landing;
    return 0.022 * Math.max(0, Math.sin(t * 14)) * Math.exp(-t * 6);
  };
  return {
    seconds: 4.2,
    at: u => {
      const gap = height(u);
      const visible = (1 - smoothstep(1.9, 2.2, u)) * smoothstep(0.15, 0.4, u);
      const focus = {
        f: 2.0 + Math.max(0, u - 2.2) * 4,
        K: 7 * (1 - smoothstep(2.4, 3.2, u)) + 0.01,
        mx: 14,
      };
      return {
        clock: -2.4 - u,
        cam: { ...camera(u), dof: focus },
        ballY: gap,
        wave: wave(u, landing - 0.04, 1.6),
        waveOn: [0, 0, 1],
        shadowArea: [-3, 21, 1 / 8, 0],
        labels: [label([-2.86, 0.27, 22], 'gap', (gap * 100).toFixed(0) + ' cm', visible, u < landing)],
      };
    },
  };
}

// WORD 4 · Motion Matching: a line moves up the kicker and turns the box man into a runner
function motionMatching({ world }, fov, wide) {
  const time = timing([
    [0, -1.28],
    [1.0, -1.04],
    [3.5, -0.1],
    [4.3, 0.22],
    [4.8, 0.5],
  ]);
  const follow = follower(7);
  let kicker;
  return {
    seconds: 4.8,
    at: u => {
      const run = world.clips.kick.at(Math.min(time(u), 0.3), world.tmpPose2).r;
      const place = [BALL[0] + run[0], 0, BALL[2] + run[2]];
      const step = follow(u);
      kicker = kicker ? mixVec(kicker, place, step) : place;
      const p = u / 4.8;
      const glow = 2.4 * (1 - smoothstep(1.95, 2.1, u)) * smoothstep(0.6, 0.8, u);
      return {
        clock: time(u),
        cam: {
          o: add(kicker, [mix(-3.7, -3.2, p), mix(1.15, 0.95, p), mix(-1.9, -2.6, p)]),
          at: add(kicker, [0.05, wide ? 0.98 : 1.28, -0.12]),
          fov: fov(43, 29),
          dof: { f: 4.2, K: 14, mx: 16 },
        },
        cut: u > 2.12 ? null : mix(-0.1, 2.35, easeInOut((u - 0.75) / 1.35)),
        cutColor: scale([0.1, 0.34, 1.4], glow),
        shadowArea: [-3.5, 19, 1 / 9, 0],
      };
    },
  };
}

// WORD 5 · Foot Locking: rings mark the foot that should stand still, and from then on it does
const FOOT_ON_GROUND = [
  // side, from, until (clock of the kick)
  ['L', -1.34, -0.66],
  ['R', -0.63, -0.37],
  ['L', -0.105, 0.12],
];
function footLocking({ renderer }, fov) {
  const time = timing([
    [0, -1.26],
    [1.4, -0.98],
    [4.4, -0.02],
    [4.8, 0.06],
  ]);
  const follow = follower(6);
  let below;
  return {
    seconds: 4.6,
    at: u => {
      const clock = time(u);
      const lock = smoothstep(0.85, 1.35, u);
      const { rig } = renderer.cast[0];
      const [x, , z] = rig.joint('Pelvis');
      const step = follow(u);
      below = below ? mixVec(below, [x, 0.17, z], step) : [x, 0.17, z];

      const lines = [];
      const labels = [];
      for (const [side, from, until] of FOOT_ON_GROUND) {
        if (clock <= from || clock >= until) continue;
        const foot = middleOfFoot(rig, side);
        const visible =
          lock * smoothstep(from, from + 0.05, clock) * (1 - smoothstep(until - 0.05, until, clock));
        const landing = 1 + 0.6 * (1 - smoothstep(from, from + 0.1, clock));
        addCircle(lines, foot, 0.17 * landing, 0.006, BLUE, visible);
        addCircle(lines, foot, 0.27 * landing, 0.004, BLUE, visible);
        addCircle(lines, foot, 0.42 * landing, 0.003, BLUE, visible);
        addLine(lines, foot, add(foot, [0, 0.5, 0]), 0.004, BLUE, visible * 0.8);
        labels.push(label(add(foot, [0.3, 0.1, 0]), 'foot slide', '0 cm', visible));
      }
      if (lock < 0.5) {
        const visible = (1 - lock * 2) * smoothstep(0.2, 0.4, u);
        labels.push(label(add(below, [0.35, 0.1, 0]), 'foot slide', '41 cm', visible, true));
      }
      return {
        clock,
        lock,
        cam: {
          o: add(below, [-1.75, 0.2, -0.95 - 0.2 * u]),
          at: add(below, [0.05, -0.02, -0.12]),
          fov: fov(40, 27),
          dof: { f: 2.0, K: 8, mx: 16 },
        },
        lines,
        xray: 0.35,
        shadowArea: [below[0], below[2], 1 / 5, 0],
        labels,
      };
    },
  };
}

// WORD 6 · Inverse Kinematics: the wall's feet come down to the ground, then five heads follow one point
function inverseKinematics({ kick, renderer }, fov) {
  const { center } = kick.wall;
  const middle = [center[0] - 0.05, 0, center[2]];
  const toBall = normalize([BALL[0] - middle[0], 0, BALL[2] - middle[2]]);
  const along = [toBall[2], 0, -toBall[0]];
  // a point in front of the wall: meters towards the ball, meters along the wall, height
  const point = (ahead, side, y) => add(add(add(middle, toBall, ahead), along, side), [0, y, 0]);
  const camera = cameraTrack([
    [0, point(2.7, 1.9, 0.38), point(0, 0.3, 0.42), fov(46, 34)],
    [1.7, point(2.9, 1.6, 0.42), point(0, 0.2, 0.45), fov(46, 34)],
    [3.0, point(3.9, 0.9, 1.55), point(0, 0.1, 1.52), fov(46, 32)],
    [4.4, point(4.1, 0.5, 1.66), point(0, 0.1, 1.52), fov(46, 32)],
  ]);
  return {
    seconds: 4.4,
    at: u => {
      const ik = smoothstep(0.8, 1.25, u);
      const gaze =
        u < 2.2 ? null : add(BALL, [Math.sin((u - 2.2) * 2.2) * 2.4, 0.9 + 0.4 * Math.sin(u * 3), -3]);
      const lines = [];
      for (let i = 1; i <= 5; i++) {
        const { rig } = renderer.cast[i];
        const ring = 0.13 + 0.16 * (1 - smoothstep(0.9, 1.35, u));
        for (const side of 'LR')
          addCircle(
            lines,
            middleOfFoot(rig, side),
            ring,
            0.0045,
            BLUE,
            ik * (1 - smoothstep(1.7, 2.2, u)),
            UP,
            26,
          );
        if (!gaze) continue;
        const head = add(rig.joint('Head'), [0, 0.08, 0]);
        const way = normalize(sub(gaze, head));
        const reach = 0.16 + 1.5 * smoothstep(2.2, 2.7, u);
        addLine(
          lines,
          add(head, way, 0.16),
          add(head, way, reach),
          0.01,
          BLUE,
          smoothstep(2.2, 2.6, u),
          0.002,
        );
      }
      const floating = u < 1;
      const visible = smoothstep(0.2, 0.4, u) * (1 - smoothstep(1.8, 2.1, u));
      return {
        clock: -2.4 - u,
        ik,
        gaze,
        cam: { ...camera(u), dof: { f: 3.3, K: 10, mx: 14 } },
        lines,
        xray: 0.3,
        shadowArea: [center[0], center[2], 1 / 5, 0],
        labels: [
          label(
            point(0.25, 0.95, 0.16),
            floating ? 'floating' : 'grounded',
            floating ? '5 cm' : '0 cm',
            visible,
            floating,
          ),
        ],
      };
    },
  };
}

// WORD 7 · Motion Warping: his run bends until the boot meets the ball
function motionWarping(game, fov) {
  const { rig } = game.renderer.cast[0];
  const time = timing([
    [0, -0.62],
    [1.2, -0.26],
    [3.0, 0],
    [3.7, 0.05],
    [4.4, 0.5],
  ]);
  const camera = cameraTrack([
    [0, [-1.45, 0.46, 20.35], [-3.15, 0.34, 22.1], fov(40, 27)],
    [3, [-1.72, 0.32, 20.7], [-3.08, 0.22, 22.05], fov(36, 24)],
    [4.4, [-1.6, 0.6, 20.0], [-2.9, 0.4, 21.6], fov(42, 30)],
  ]);
  const trail = [];
  return {
    seconds: 4.4,
    at: u => {
      const clock = time(u);
      const warp = smoothstep(0.5, 2.5, u);
      const lines = [];
      const toe = rig.joint('R Toe0');
      if (clock < 0.01 && (!trail.length || distance(trail[trail.length - 1], toe) > 0.05))
        trail.push(toe.slice());
      for (let i = 1; i < trail.length; i++) {
        const visible = smoothstep(0, trail.length, i) * 0.9 * (1 - smoothstep(3.2, 3.8, u));
        addLine(lines, trail[i - 1], trail[i], 0.008, BLUE, visible);
      }
      const visible = smoothstep(0.3, 0.7, u) * (1 - smoothstep(3.1, 3.5, u));
      const towardsLens = normalize(sub(game.camera.o, BALL));
      addCircle(lines, BALL, 0.2, 0.006, BLUE, visible, towardsLens);
      addCircle(lines, BALL, 0.28, 0.0035, BLUE, visible * 0.7, towardsLens);
      const off = Math.round(42 * (1 - warp)) + ' cm';
      return {
        clock,
        warp,
        cam: { ...camera(u), dof: { f: 2.1, K: 8, mx: 16 } },
        lines,
        xray: 0.5,
        shadowArea: [-3, 21.6, 1 / 5, 0],
        labels: [label(add(BALL, [0.36, 0.16, 0]), 'off by', off, visible, warp < 0.5)],
      };
    },
  };
}

// WORD 8 · Impulse Physics: a few thousandths of a second, stretched to more than one
function impulsePhysics({ kick }, fov) {
  const time = timing([
    [0, -0.09],
    [1.3, -0.004],
    [2.5, 0.034],
    [3.1, 0.13],
    [4.4, 0.95],
  ]);
  const camera = cameraTrack([
    [0, [-1.75, 0.3, 20.75], [-3.05, 0.22, 22.05], fov(36, 25)],
    [2.35, [-1.95, 0.24, 20.7], [-3.0, 0.2, 21.9], fov(36, 25)],
    [2.75, [-1.15, 0.42, 21.7], [-2.6, 0.62, 18.6], fov(48, 36)],
    [3.3, [-1.0, 0.95, 24.2], [-1.75, 1.5, 9], fov(46, 34)],
    [4.4, [-1.3, 1.5, 26.2], [-1.4, 1.9, 6], fov(38, 28)],
  ]);
  return {
    seconds: 4.4,
    at: u => {
      const clock = time(u);
      const way = normalize(kick.launch.vel);
      const lines = [];
      if (clock > 0) {
        const axis = normalize(add(way, [0, 0.2, 0]));
        const visible = Math.exp(-clock * 26);
        addCircle(lines, BALL, 0.11 + clock * 11, 0.01, BLUE, visible, axis, 48);
        addCircle(lines, BALL, 0.11 + clock * 11 * 1.7, 0.006, BLUE, visible, axis, 48);
        addCircle(lines, BALL, 0.11 + clock * 11 * 2.5, 0.003, BLUE, visible, axis, 48);
      }
      const touching = clock > -0.002 && clock < 0.06;
      const speed = Math.round(kick.launch.speed * 3.6 * smoothstep(-0.002, 0.03, clock)) + ' km/h';
      const visible = smoothstep(1.2, 1.5, u) * (1 - smoothstep(3.9, 4.3, u));
      return {
        clock,
        squash: touching ? [...way, 0.17 * Math.exp(-(((clock - 0.01) / 0.013) ** 2))] : null,
        cam: { ...camera(u), dof: { f: 1.95, K: 8 * (1 - smoothstep(2.6, 3.2, u)), mx: 16 } },
        lines,
        shadowArea: [-3, 19, 1 / 9, 0],
        labels: [label(add(kick.pos, [0.3, 0.22, 0]), 'ball speed', speed, visible)],
      };
    },
  };
}

// WORD 9 · Magnus Effect: fly behind the ball. White is where it would go without spin, blue is where it goes.
function magnusEffect({ kick }, fov, wide) {
  const time = timing([
    [0, -0.1],
    [0.45, 0],
    [3.9, 0.84],
    [4.8, 1.3],
  ]);
  const { vel, spin } = kick.launch;
  const straight = traceShot(BALL, vel, [0, 0, 0], 0, 3, 5).path;
  const bent = traceShot(BALL, vel, spin, 0, 3, 5).path;
  const follow = follower(9);
  let place;
  let camera;
  return {
    seconds: 4.8,
    at: u => {
      const clock = time(u);
      const { pos } = kick;
      const way = normalize(clock > 0.02 ? kick.vel : vel);
      const lines = [];
      const visible = smoothstep(0.1, 0.5, u);
      for (let i = 2; i < straight.length; i += 2)
        addLine(lines, straight[i - 1], straight[i], 0.01, WHITE, 0.5 * visible);
      for (let i = 1; i < bent.length; i++)
        if (bent[i][2] < pos[2] - 0.15) addLine(lines, bent[i - 1], bent[i], 0.014, BLUE, 0.95 * visible);

      const flying = pos[2] > 0.4; // once the ball is in, the camera stays where it is
      if (flying) place = add(add(add(pos, way, -2.5), [0, 0.62, 0]), cross(way, UP), 0.55);
      place[1] = Math.max(place[1], 0.42);
      const at = flying
        ? add(add(pos, way, 4.5), [0, wide ? 0 : 0.28, 0])
        : [pos[0], pos[1] + (wide ? 0 : 0.2), pos[2]];
      const step = follow(u);
      camera = camera
        ? { o: mixVec(camera.o, place, step), at: mixVec(camera.at, at, 1 - Math.pow(1 - step, 0.65)) }
        : { o: place, at };

      const i = clamp(Math.round(clock * 48), 0, Math.min(straight.length, bent.length) - 1);
      const bend = Math.abs(straight[i][0] - bent[i][0]).toFixed(1) + ' m';
      const labelVisible = smoothstep(1.3, 1.7, u) * (1 - smoothstep(4.3, 4.7, u));
      return {
        clock,
        cam: { ...camera, fov: fov(46, 34), dof: { f: 2.8, K: 9 * (1 - smoothstep(3.2, 4, u)), mx: 12 } },
        lines,
        xray: 0.25,
        labels: [label(add(pos, [-0.1, 0.3, 0]), 'bends', bend, labelVisible)],
      };
    },
  };
}

// WORD 10 · Predictive Goalkeeping: a target closes in on the spot where the ball will be, and the keeper goes there
function predictiveGoalkeeping({ kick }, fov, wide) {
  const time = timing([
    [0, -0.25],
    [0.6, 0.05],
    [3.5, 0.88],
    [4.6, 1.25],
  ]);
  const camera = cameraTrack([
    [0, [-1.0, 1.65, wide ? 9.6 : 12.4], [-1.25, wide ? 1.4 : 2.25, 0], fov(46, 32)],
    [4.6, [-1.45, 1.4, wide ? 8.4 : 10.6], [-1.65, wide ? 1.4 : 2.1, 0], fov(44, 30)],
  ]);
  const { vel, spin } = kick.launch;
  const crossing = traceShot(BALL, vel, spin, 0);
  const target = [crossing.x, crossing.y, 0.02];
  const { path } = traceShot(BALL, vel, spin, 0, 3, 5);
  return {
    seconds: 4.6,
    at: u => {
      const clock = time(u);
      const sure = easeInOut((u - 0.9) / 1.1);
      const radius = mix(0.95, 0.17, sure);
      const color = sure > 0.5 ? BLUE : WHITE;
      const visible = smoothstep(0.5, 0.8, u) * (1 - smoothstep(3.6, 3.9, u));
      const lines = [];
      addCircle(lines, target, radius, 0.01, color, visible, [0, 0, 1], 48);
      addCircle(lines, target, radius * 1.45, 0.005, color, visible * 0.5, [0, 0, 1], 48);
      for (const [x, y] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ])
        addLine(
          lines,
          add(target, [x * radius * 0.75, y * radius * 0.75, 0]),
          add(target, [x * radius * 1.8, y * radius * 1.8, 0]),
          0.009,
          color,
          visible,
        );
      for (let i = 1; i < path.length; i++)
        if (path[i][2] < kick.pos[2]) addLine(lines, path[i - 1], path[i], 0.012, BLUE, 0.6 * visible);
      const left = Math.max(0, crossing.t - clock).toFixed(2) + ' s';
      return {
        clock,
        cam: { ...camera(u), dof: { f: 9, K: 16, mx: 10 } },
        lines,
        xray: 0.5,
        shadowArea: [0, 4, 1 / 9, 0],
        labels: [label(add(target, [0.42, -0.05, 0]), 'lands here in', left, visible * sure)],
      };
    },
  };
}

// WORD 11 · Cloth Simulation: from behind the goal, slowly
function clothSimulation(game, fov) {
  const time = timing([
    [0, 0.7],
    [0.7, 0.925],
    [3.8, 1.24],
    [4.6, 1.9],
  ]);
  const camera = cameraTrack([
    [0, [-4.6, 1.25, -4.9], [-2.9, 1.65, -0.9], fov(50, 34)],
    [4.6, [-3.6, 1.35, -5.1], [-2.8, 1.45, -0.9], fov(48, 32)],
  ]);
  return {
    seconds: 4.6,
    at: u => ({
      clock: time(u),
      cam: { ...camera(u), dof: { f: 3.2, K: 12, mx: 16 } },
      shadowArea: [-1, 3, 1 / 9, 0],
    }),
  };
}

// WORD 12 · Broadcast Camera: the floodlights come on over a full house, then he celebrates
const LAMP_TIMES = [0.45, 0.8, 1.15, 1.45];
const CELEBRATION = [-3.4, 0, 3.4];
function broadcastCamera({ world }, fov, wide) {
  const crane = cameraTrack([
    [0, [0.4, 1.5, 17], [0, 7.5, -14], fov(50, 40)],
    [1.6, [0.3, 2.2, 21], [0, 7.0, -14], fov(50, 38)],
    [4.2, [0.6, 9.4, 45], [-1.6, 2.2, 6], fov(34, 26)],
  ]);
  // a long lens from the side of the pitch, moving along with him
  const closeUp = t => {
    const [x, y, z] = world.clips.celebration.at(t * 0.92, world.tmpPose2).r;
    const him = [CELEBRATION[0] + x, y, CELEBRATION[2] + z];
    const o = [him[0] * 0.6 - 0.75, 1.05, him[2] + (wide ? 6.4 : 7.4) - 0.7 * smoothstep(0, 1.6, t)];
    return {
      o,
      at: [him[0] + (wide ? -0.7 : 0.04), 0.98, him[2]],
      fov: wide ? 20 : mix(20.5, 19, smoothstep(0, 2, t)),
      dof: { f: distance(o, him), K: 40, mx: 16 },
    };
  };
  // each lamp flashes as it comes on
  const lamp = (u, i) => (u < LAMP_TIMES[i] ? 0 : 1 + 1.4 * Math.exp(-(u - LAMP_TIMES[i]) / 0.07));
  const lights = {
    clock: 1.9,
    sounds: [...LAMP_TIMES.map(t => [t, 's_clunk', 0.9]), [1.5, 's_roar', 1]],
  };
  return {
    seconds: 7.6,
    at: u => {
      const crowd = {
        lampsOn: [2, 3, 0, 1].map(i => lamp(u, i)),
        hype: 0.6 + 0.4 * smoothstep(1.4, 2, u),
        goalTime: u > 1.5 ? u - 1.5 : -1,
      };
      const t = u - 4.2;
      if (t <= 0) return { ...lights, ...crowd, cam: crane(u) };
      return {
        ...crowd,
        clock: 2.4,
        show: [1, 0, 1],
        cel: t * 0.92,
        celAt: CELEBRATION,
        cam: closeUp(t),
        shadowArea: [-3, 6, 1 / 9, 0],
        caption: smoothstep(0.25, 0.5, t),
        hideCard: true,
      };
    },
  };
}

const FILMS = [
  grassInstancing,
  anisotropicShading,
  contactShadows,
  motionMatching,
  footLocking,
  inverseKinematics,
  motionWarping,
  impulsePhysics,
  magnusEffect,
  predictiveGoalkeeping,
  clothSimulation,
  broadcastCamera,
];

// ------------------------------------------------------------------------------------------------ replays

// The kick you just took, from three other places. start is the clock of the kick at which the replay begins.
const REPLAYS = [behindTheNet, withTheBall, besideTheGoal];

export function replayFilm(number, game) {
  const wide = game.aspect > 0.9;
  const [x, y, clock] = game.kick.cross || [0, 1.2, 1]; // where and when the ball crossed the line
  const goal = { x, y, clock, side: Math.sign(x || 1) };
  return REPLAYS[number](game, goal, (tall, other) => (wide ? other : tall));
}

function behindTheNet(game, goal, fov) {
  const { side } = goal;
  const x = clamp(goal.x, -3, 3);
  const time = timing([
    [0, goal.clock - 0.16],
    [0.35, goal.clock + 0.02],
    [2.3, goal.clock + 0.26],
    [2.9, goal.clock + 0.7],
  ]);
  const camera = cameraTrack([
    [0, [x - side * 1.6, 1.2, -4.9], [x * 0.96, Math.max(goal.y, 0.7), -0.9], fov(50, 34)],
    [2.9, [x - side * 0.6, 1.3, -5.1], [x * 0.92, Math.max(goal.y - 0.15, 0.6), -0.9], fov(48, 32)],
  ]);
  return {
    seconds: 2.8,
    start: goal.clock - 0.16,
    at: u => ({
      clock: time(u),
      cam: { ...camera(u), dof: { f: 3.3, K: 12, mx: 16 } },
      shadowArea: [0, 3, 1 / 9, 0],
    }),
  };
}

function withTheBall({ kick }, goal, fov) {
  const time = timing([
    [0, -0.05],
    [0.15, 0],
    [2.4, goal.clock - 0.02],
    [3.0, goal.clock + 0.35],
  ]);
  const follow = follower(9);
  let camera;
  return {
    seconds: 2.9,
    start: -0.05,
    at: u => {
      const step = follow(u);
      const { pos } = kick;
      const way = normalize(kick.clock > 0.02 ? kick.vel : kick.launch.vel);
      const place = add(add(add(pos, way, -2.3), [0, 0.55, 0]), cross(way, UP), 0.5 * -goal.side);
      const at = add(pos, way, 4);
      camera = camera
        ? { o: mixVec(camera.o, place, step), at: mixVec(camera.at, at, step * 0.75) }
        : { o: place, at };
      const dof = { f: 2.7, K: 9 * (1 - smoothstep(2, 2.5, u)), mx: 12 };
      return { clock: time(u), cam: { ...camera, fov: fov(46, 34), dof } };
    },
  };
}

function besideTheGoal(game, goal, fov) {
  const time = timing([
    [0, goal.clock - 0.55],
    [2.0, goal.clock],
    [3, goal.clock + 0.5],
  ]);
  return {
    seconds: 2.8,
    start: goal.clock - 0.55,
    at: u => ({
      clock: time(u),
      cam: {
        o: [-goal.side * 4.9, 1.5, 3.4 - 0.3 * u],
        at: [mix(0, goal.x, 0.5), 1.2, 0.2],
        fov: fov(50, 36),
        dof: { f: 6, K: 14, mx: 12 },
      },
      shadowArea: [0, 4, 1 / 9, 0],
    }),
  };
}

// The celebration from word 12, for every fourth goal in a row
export function celebrationFilm(game) {
  const film = unlockFilm(12, game);
  return {
    seconds: 2.9,
    at: u => ({
      ...film.at(4.21 + u),
      clock: game.kick.clock,
      lampsOn: null,
      caption: smoothstep(0.2, 0.45, u),
    }),
  };
}
