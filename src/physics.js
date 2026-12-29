// One free kick as physics: how the ball flies, who is in its way, what the keeper decides, how it ends.
//
// It always moves in steps of 1/480 s, so the same kick gives the same result every time. Replays depend on that.
// Meters and seconds. The goal line is z = 0, the middle of the goal is x = 0, the kicker stands at positive z.
import {
  clamp,
  mix,
  smoothstep,
  add,
  sub,
  scale,
  dot,
  cross,
  normalize,
  length,
  quatMultiply,
  quatAxisAngle,
  quatNormalize,
  quatRotate,
  seededRandom,
} from './math.js';
import { newPose, blend, turn, mirror, getBone } from './skeleton.js';

const BALL_MASS = 0.43; // kg
const BALL_AREA = 0.038; // m², seen from the front
const AIR_DENSITY = 1.2; // kg/m³
const GRAVITY = 9.81;
export const BALL_RADIUS = 0.11;
export const STEP = 1 / 480;
export const WALL_DISTANCE = 9.15; // the ten yards the wall has to keep

// ------------------------------------------------------------------------------------------------ the ball in the air

// WORD 9 · Magnus Effect
// Air slows the ball down. If the ball spins, the air also pushes it sideways, along spin × velocity. That is the bend.
export function ballAcceleration(vel, spin, out) {
  const speed = Math.hypot(vel[0], vel[1], vel[2]) || 1e-6;
  const spinRate = Math.hypot(spin[0], spin[1], spin[2]);
  const spinRatio = (BALL_RADIUS * spinRate) / speed; // speed of the ball's surface compared with the ball itself
  const lift = 0.36 * (1 - Math.exp(-spinRatio / 0.14));
  const drag = 0.17 + 0.18 * Math.min(spinRatio, 0.6);
  const air = (0.5 * AIR_DENSITY * BALL_AREA * speed) / BALL_MASS;

  out[0] = -air * drag * vel[0];
  out[1] = -air * drag * vel[1] - GRAVITY;
  out[2] = -air * drag * vel[2];
  if (spinRate > 0.1) {
    const push = (air * speed * lift) / (spinRate * speed);
    out[0] += push * (spin[1] * vel[2] - spin[2] * vel[1]);
    out[1] += push * (spin[2] * vel[0] - spin[0] * vel[2]);
    out[2] += push * (spin[0] * vel[1] - spin[1] * vel[0]);
  }
  return out;
}

const accelNow = [0, 0, 0];
const accelHalfway = [0, 0, 0];
const velHalfway = [0, 0, 0];

// One small step. The forces change while the ball moves, so they are measured again halfway through the step.
export function moveBall(pos, vel, spin, dt = STEP) {
  ballAcceleration(vel, spin, accelNow);
  for (let k = 0; k < 3; k++) velHalfway[k] = vel[k] + (accelNow[k] * dt) / 2;
  ballAcceleration(velHalfway, spin, accelHalfway);
  for (let k = 0; k < 3; k++) {
    pos[k] += vel[k] * dt + (accelNow[k] * dt * dt) / 2;
    vel[k] += accelHalfway[k] * dt;
  }
}

// Flies an imaginary ball until it crosses the plane z = planeZ. The aiming line uses this, and so does the keeper.
// Returns where and when it crosses. With every > 0 it also returns the path, one point every few steps.
export function traceShot(from, startVel, spin, planeZ = 0, maxTime = 3, every = 0) {
  const pos = from.slice();
  const vel = startVel.slice();
  const dt = 1 / 240;
  const path = [];
  let t = 0;
  while (t < maxTime) {
    const [x, y, z] = pos;
    moveBall(pos, vel, spin, dt);
    if (pos[1] < BALL_RADIUS) {
      pos[1] = BALL_RADIUS;
      vel[1] = Math.abs(vel[1]) * 0.5;
      vel[0] *= 0.985;
      vel[2] *= 0.985;
    }
    t += dt;
    if (every && ((t / dt) | 0) % every === 0) path.push(pos.slice());
    if (pos[2] <= planeZ) {
      const u = (z - planeZ) / (z - pos[2]);
      return { x: mix(x, pos[0], u), y: mix(y, pos[1], u), t: t - dt + u * dt, path };
    }
  }
  return { x: pos[0], y: pos[1], t: 99, path }; // never got there
}

// ------------------------------------------------------------------------------------------------ the shot

const launchVelocity = (speed, azimuth, elevation) => [
  speed * Math.sin(azimuth) * Math.cos(elevation),
  speed * Math.sin(elevation),
  -speed * Math.cos(azimuth) * Math.cos(elevation),
];

// The curve the player draws (-1 to 1) becomes spin: up to 10.5 turns a second around an axis that leans a little.
const spinFromCurl = (azimuth, curl) => {
  const rate = 10.5 * curl * 2 * Math.PI;
  const right = [Math.cos(azimuth), 0, Math.sin(azimuth)];
  return scale(normalize(add([0, 1, 0], right, -0.2 * Math.sign(curl || 1))), rate);
};

// Works backwards: which launch sends the ball through the target, at this speed and with this much bend?
// Guess a direction, fly it, see how far off it is, correct, repeat. If it cannot get there, hit it harder.
export function solveShot(from, target, wantedSpeed, curl) {
  const distance = Math.hypot(target[0] - from[0], from[2]);
  const launch = (speed, azimuth, elevation) => ({
    vel: launchVelocity(speed, azimuth, elevation),
    spin: spinFromCurl(azimuth, curl),
    azimuth,
    speed,
  });
  let speed = wantedSpeed;
  let shot;
  for (let attempt = 0; attempt < 12; attempt++) {
    let azimuth = Math.atan2(target[0] - from[0], from[2]) + curl * 0.15;
    let elevation =
      Math.atan2(target[1] - from[1], distance) + ((0.5 * GRAVITY * distance) / (speed * speed)) * 1.1;
    elevation = Math.min(elevation, 0.7);
    let solved = false;
    const fly = (az, el) => traceShot(from, launchVelocity(speed, az, el), spinFromCurl(az, curl));
    for (let i = 0; i < 14; i++) {
      shot = fly(azimuth, elevation);
      if (shot.t > 90) {
        elevation = Math.min(elevation + 0.06, 0.8);
        speed *= 1.01;
        continue;
      }
      const offX = shot.x - target[0];
      const offY = shot.y - target[1];
      if (Math.abs(offX) < 0.004 && Math.abs(offY) < 0.004) {
        solved = true;
        break;
      }
      const higher = fly(azimuth, elevation + 0.01);
      const rise = higher.t > 90 ? distance : clamp((higher.y - shot.y) / 0.01, 4, 60); // meters up per radian
      azimuth -= offX / distance;
      elevation = clamp(elevation - clamp(offY / rise, -0.12, 0.12), -0.05, 0.8);
    }
    const closeEnough =
      shot.t < 90 && Math.abs(shot.x - target[0]) < 0.05 && Math.abs(shot.y - target[1]) < 0.06;
    if (solved || closeEnough) return launch(speed, azimuth, elevation);
    speed *= 1.05;
  }
  return launch(speed, Math.atan2(target[0] - from[0], from[2]), 0.3);
}

// The wall: men shoulder to shoulder, 9.15 m from the ball, covering the near post.
export function buildWall(ball, side = 0, count = 5) {
  const near = Math.abs(ball[0]) < 0.4 ? side || -1 : Math.sign(ball[0]);
  const spot = [ball[0], 0, ball[2]];
  const toPost = normalize(sub([near * 3.55, 0, 0], spot));
  const center = add(spot, toPost, WALL_DISTANCE);
  const along = [-toPost[2], 0, toPost[0]];
  const inward = Math.sign(-near * along[0]) || 1;
  const men = [];
  for (let i = 0; i < count; i++) {
    const p = add(center, along, (-1.12 + 0.47 * (count - 1 - i)) * inward);
    men.push({ x: p[0], z: p[2] });
  }
  return { men, near, center, yaw: Math.atan2(ball[0] - center[0], ball[2] - center[2]) };
}

// ------------------------------------------------------------------------------------------------ the whole kick

// Two moments in the diving clips: when the keeper pushes off, and when his hands arrive.
const PUSH_OFF = 0.18;
const HANDS_THERE = 0.9;

// The goal frame as three thick lines
const GOAL_FRAME = [
  [
    [-3.72, 0, 0],
    [-3.72, 2.5, 0],
  ],
  [
    [3.72, 0, 0],
    [3.72, 2.5, 0],
  ],
  [
    [-3.72, 2.5, 0],
    [3.72, 2.5, 0],
  ],
];

// clock                 seconds; 0 is the moment the boot meets the ball
// pos, vel, spin, rot   the ball
// setup                 ball: where it lies   on: which words are switched on   keeper: how good he is   seed, wall …
// launch                what solveShot() worked out
// keeper                x: where he stands now   x0: where he started   dive: the dive he has decided on
// events                everything worth a sound: { type, at, where, force }
// result                'goal', 'save', 'wall', 'post', 'over', 'wide' or 'short', once it is known
export class Kick {
  /** @param {import('./world.js').World} world */
  constructor(world) {
    this.world = world;
    this.poseA = newPose(); // scratch poses, reused so that nothing is thrown away sixty times a second
    this.poseB = newPose();
    this.poseC = newPose();
    this.poseD = newPose();
    this.poseE = newPose();
    this.poseKeeper = newPose();
    this.reset({ ball: [-3, BALL_RADIUS, 22] });
  }

  reset(setup) {
    this.setup = setup;
    this.clock = -9;
    this.pos = setup.ball.slice();
    this.vel = [0, 0, 0];
    this.spin = [0, 0, 0];
    this.rot = setup.ballTurn || [0, 0, 0, 1];
    this.events = [];
    this.result = null;
    this.doneAt = 0;
    this.live = false;
    this.inNet = false;
    this.path = [];
    this.hit = {}; // when the ball touched: keeper, wall, post, net
    this.random = seededRandom(setup.seed || 1);
    this.wall = setup.wall || buildWall(setup.ball);
    const x = clamp(-this.wall.near * 0.55, -1, 1);
    this.keeper = { x, x0: x, dive: null, plan: null };
    this.launch = setup.launch || null;
    this.caught = false;
    this.world.net.reset();
    this.capsulesAt = -1;
    return this;
  }

  advanceTo(clock) {
    let guard = 0;
    while (this.clock + STEP * 0.5 < clock && guard++ < 4000) this.step();
  }

  report(type, force, where = this.pos) {
    this.events.push({ type, at: this.clock, where: where.slice(), force });
  }

  settle(result) {
    if (this.result) return;
    this.result = result;
    this.doneAt = this.clock;
    this.report(result, length(this.vel));
  }

  // ---------------------------------------------------------------- where everybody is at a given moment

  // WORD 5 · Foot Locking and WORD 7 · Motion Warping
  // 'kickSliding' is the run-up as it comes out of the motion data: the feet skate. In 'kick' every planted foot has
  // been held still. on.lock blends from one to the other. Warping then turns and shifts the whole run-up, so that the
  // boot arrives exactly where the ball lies, wherever the free kick is.
  kickerPose(clock, out) {
    const { ball, on, idle } = this.setup;
    const { kick, kickSliding } = this.world.clips;
    const facingGoal = Math.atan2(-ball[0], ball[2]) + 0.01;
    const facing = this.launch
      ? mix(facingGoal, this.launch.azimuth, smoothstep(-1.3, -0.5, clock))
      : facingGoal;
    const waiting = -2.2 + 0.5 * Math.sin((idle ?? 0) * 0.7);
    const t = clock < -1.3 ? waiting : clock;
    const lock = +on.lock;
    const other = this.poseD;

    if (lock < 1) {
      kickSliding.at(t, out);
      if (clock >= -1.3) {
        // the same run, but with the body moving at one constant speed, which is what makes the feet skate
        kickSliding.at(-1.3, other);
        const [x0, , z0] = other.r;
        kickSliding.at(0.32, other);
        const u = (clock + 1.3) / 1.62;
        out.r[0] = mix(x0, other.r[0], clamp(u));
        out.r[2] = mix(z0, other.r[2], clamp(u)) - Math.max(0, u - 1) * 1.5;
      }
      if (lock > 0) blend(out, kick.at(t, other), lock, out);
    } else kick.at(t, out);

    if (clock >= -1.3 && clock < -1.08)
      blend(kick.at(waiting, other), out, smoothstep(-1.3, -1.08, clock), out);
    out.r[1] += 0.02 * (1 - on.ik);
    const miss = -0.42 * (1 - on.warp); // before the word, the boot swings 42 cm beside the ball
    turn(out, -(facing - kick.az), 0, 0, 0);
    out.r[0] += ball[0] + miss * Math.cos(facing);
    out.r[2] += ball[2] + miss * Math.sin(facing);
    return out;
  }

  wallPose(i, clock, out) {
    const man = this.wall.men[i];
    this.world.clips['wall' + i].at(Math.max(clock, 0), out);
    if (clock < 0) out.r[1] += 0.004 * Math.sin(clock * 2.1 + i); // breathing
    out.r[1] += [0.05, -0.03, 0.06, -0.04, 0.045][i] * (1 - this.setup.on.ik);
    turn(out, this.wall.yaw - 0.06, man.x, 0, man.z);
    return out;
  }

  // Seven dives were prepared: to the middle (low, middle, high), a step away (low, high) and full stretch (low, high).
  // Any dive in between is a blend of the nearest ones.
  keeperPose(clock, out) {
    const { clips } = this.world;
    const { on } = this.setup;
    const { x, dive } = this.keeper;
    if (!dive || clock < dive.start) {
      clips.diveFarHigh.at(0, out); // its first moment is the ready position
      out.r[1] += 0.018 * Math.sin(clock * 6.5) * (on.predict ? 1 : 0.4);
      if (dive && dive.across > 0) mirror(out);
      turn(out, 0, x, 0, 0);
      out.r[1] += 0.05 * (1 - on.ik);
      return out;
    }
    const t = Math.min(PUSH_OFF + (clock - dive.start) * dive.rate, 1.95);
    const reach = Math.abs(dive.across);
    const { poseA: a, poseB: b, poseC: closer, poseE: further } = this;
    const lowToHigh = (low, high, amount, to) => blend(low.at(t, a), high.at(t, b), amount, to);
    const near = to =>
      lowToHigh(clips.diveNearLow, clips.diveNearHigh, clamp((dive.height - 0.51) / 1.26, 0, 1.15), to);
    if (reach < 1.66) {
      if (dive.height < 1.25)
        lowToHigh(clips.diveMidLow, clips.diveMid, clamp((dive.height - 0.42) / 0.83, 0, 1.05), closer);
      else lowToHigh(clips.diveMid, clips.diveMidHigh, clamp((dive.height - 1.25) / 0.87, 0, 1.05), closer);
      blend(closer, near(further), reach / 1.66, out);
    } else {
      near(closer);
      lowToHigh(clips.diveFarLow, clips.diveFarHigh, clamp((dive.height - 0.51) / 1.26, 0, 1.15), further);
      blend(closer, further, clamp((reach - 1.66) / 1.24, 0, 1.06), out);
    }
    if (dive.across > 0) mirror(out); // the clips all dive to one side
    turn(out, 0, x, 0, 0);
    return out;
  }

  // WORD 6 · Inverse Kinematics
  // The dive gets the hands close. The arms then reach the last few centimeters to the ball itself.
  keeperReach(rig, pose, clock) {
    const { dive } = this.keeper;
    if (!dive || !dive.at || !this.setup.on.ik) return false;
    const { hit } = dive;
    const weight = smoothstep(hit - 0.3, hit - 0.02, clock) * (1 - smoothstep(hit + 0.03, hit + 0.35, clock));
    if (weight <= 0) return false;
    for (const [side, dx] of [
      ['R', -0.07],
      ['L', 0.07],
    ]) {
      const hand = rig.joint(side + ' Hand');
      const target = add(dive.at, [dx, 0, 0.02]);
      const way = sub(target, hand);
      const far = length(way);
      rig.reach(pose, side, far > 0.42 ? add(hand, way, 0.42 / far) : target, weight);
    }
    return true;
  }

  // The box men are simpler: the wall hops, the keeper drifts from side to side.
  boxHop(i, clock) {
    const u = (clock - (0.16 + 0.03 * i)) / 0.52;
    return u > 0 && u < 1 ? 4 * 0.36 * u * (1 - u) : 0;
  }
  boxKeep(clock) {
    return this.keeper.x0 + Math.sin(clock * 1.7 + 1) * 0.55;
  }

  // ---------------------------------------------------------------- the keeper

  // Decides on a dive that gets his hands to (across, height) at time `hit`, leaving as late as his speed allows.
  planDive(clock, across, height, hit, at) {
    const topRate = this.setup.keeper.speed * (1 + 0.8 * (1 - clamp(Math.abs(across) / 2.3)));
    const needed = (HANDS_THERE - PUSH_OFF) / topRate;
    const start = clock + Math.max(0, hit - clock - needed);
    const available = Math.max(hit - start, 0.08);
    this.keeper.dive = {
      start,
      across,
      height: clamp(height, 0.3, 2.35),
      rate: clamp((HANDS_THERE - PUSH_OFF) / available, 0.72, topRate),
      hit,
      at,
    };
  }

  // WORD 10 · Predictive Goalkeeping
  // Before the word he picks a side and hopes. With it, he flies the ball forward in his head with the same physics the
  // real ball uses, and goes to where it will be. How well he does it is in setup.keeper:
  //   react  seconds before he sees anything      read   how much of the spin he notices at first
  //   err    how far off his guess is, in meters  reach, speed, feet   what his body can do
  keeperThink(clock) {
    const { keeper: me } = this;
    const { on, keeper: skill } = this.setup;
    if (!on.predict) {
      if (me.plan || clock <= 0.42) return;
      me.plan = 'guess';
      if (this.random() < 0.62) {
        const across = (this.random() < 0.5 ? -1 : 1) * (0.7 + 1.2 * this.random());
        this.planDive(clock, across, 0.6 + this.random() * 1.2, clock + 0.75, null);
      }
      return;
    }
    if (clock < skill.react) return;

    const IN_FRONT = 0.47; // he meets the ball half a meter in front of the line
    if (me.dive && clock >= me.dive.start) {
      // already in the air: only the hands can still follow the ball
      if (me.dive.at && clock < me.dive.hit) {
        const seen = traceShot(this.pos, this.vel, this.spin, IN_FRONT);
        if (seen.t < 1 && Math.abs(seen.x - me.x - me.dive.across) < 0.55)
          me.dive.at = [seen.x, clamp(seen.y, 0.15, 2.5), IN_FRONT];
      }
      return;
    }
    const spinSeen = mix(skill.read, 1, clamp((clock - skill.react) / 0.9));
    const seen = traceShot(this.pos, this.vel, scale(this.spin, spinSeen), IN_FRONT);
    if (seen.t > 2) return;
    if (Math.abs(seen.x) > 4.6 || seen.y > 3.3) {
      me.plan = 'leave'; // going wide or over
      if (!me.dive) return;
    }
    const guessX = seen.x + skill.err[0];
    me.x = clamp(me.x + clamp(guessX - me.x, -1, 1) * STEP * 4 * skill.feet, -3, 3); // shuffle across first
    this.planDive(
      clock,
      clamp(guessX - me.x, -skill.reach, skill.reach),
      seen.y + skill.err[1],
      clock + seen.t,
      [seen.x + skill.err[0] * 0.5, clamp(seen.y + skill.err[1] * 0.5, 0.15, 2.45), IN_FRONT],
    );
  }

  // ---------------------------------------------------------------- what the ball can hit

  // Everybody near the ball, as capsules: a line from one joint to the next, and a thickness.
  buildCapsules(clock) {
    const { rigs } = this.world;
    const { real } = this.setup.on;
    const out = [];
    const limb = (rig, from, to, radius, tag) => out.push([rig.joint(from), rig.joint(to), radius, tag]);

    if (Math.abs(this.pos[2] - this.wall.center[2]) < 2.2)
      for (let i = 0; i < 5; i++) {
        if (!real) {
          const { x, z } = this.wall.men[i];
          const y = this.boxHop(i, clock);
          out.push([[x, 0.2 + y, z], [x, 1.68 + y, z], 0.23, 'wall']);
          continue;
        }
        const rig = rigs[1 + i];
        rig.fk(this.wallPose(i, clock, this.poseA));
        limb(rig, 'Pelvis', 'Neck', 0.165, 'wall');
        limb(rig, 'L UpperArm', 'R UpperArm', 0.1, 'wall');
        const head = rig.joint('Head');
        out.push([head, add(head, [0, 0.13, 0]), 0.115, 'wall']);
        for (const side of 'LR') {
          limb(rig, side + ' Thigh', side + ' Calf', 0.085, 'wall');
          limb(rig, side + ' Calf', side + ' Foot', 0.07, 'wall');
          limb(rig, side + ' UpperArm', side + ' Forearm', 0.055, 'wall');
        }
      }

    if (this.pos[2] < 3.2 && this.pos[2] > -1.2) {
      if (!real) {
        const x = this.boxKeep(clock);
        out.push(
          [[x, 0.2, 0.5], [x, 1.7, 0.5], 0.22, 'keeper'],
          [[x - 0.75, 1.32, 0.5], [x + 0.75, 1.32, 0.5], 0.09, 'keeper'],
        );
        return out;
      }
      const rig = rigs[6];
      const pose = this.keeperPose(clock, this.poseKeeper);
      rig.fk(pose);
      if (this.keeperReach(rig, pose, clock)) rig.fk(pose);
      limb(rig, 'Pelvis', 'Neck', 0.165, 'body');
      const head = rig.joint('Head');
      out.push([head, add(head, quatRotate(getBone(pose, 'Head'), [0, 0.13, 0])), 0.115, 'body']);
      for (const side of 'LR') {
        limb(rig, side + ' Thigh', side + ' Calf', 0.085, 'body');
        limb(rig, side + ' Calf', side + ' Foot', 0.07, 'body');
        limb(rig, side + ' UpperArm', side + ' Forearm', 0.06, 'body');
        limb(rig, side + ' Forearm', side + ' Hand', 0.055, 'body');
        const hand = rig.joint(side + ' Hand');
        const finger = rig.joint(side + ' Finger2');
        out.push([hand, add(hand, sub(finger, hand), 1.6), 0.088, 'hand']);
      }
    }
    return out;
  }

  // WORD 8 · Impulse Physics
  // Splits the ball's movement into the part going into the surface and the part along it. The first comes back
  // (bounciness), the second carries on (slip). Returns how hard the hit was.
  bounce(normal, bounciness, slip) {
    const into = dot(this.vel, normal);
    if (into >= 0) return 0;
    const along = sub(this.vel, scale(normal, into));
    this.vel = add(scale(along, slip), normal, -into * bounciness);
    this.spin = scale(this.spin, 0.3);
    return -into;
  }

  // Shortest way from a thick line to the ball: the direction to push, and how far apart they are.
  static away(from, to, point) {
    const line = sub(to, from);
    const toPoint = sub(point, from);
    const u = clamp(dot(toPoint, line) / (dot(line, line) || 1));
    const gap = sub(toPoint, scale(line, u));
    const far = length(gap);
    return { normal: scale(gap, 1 / (far || 1)), far };
  }

  hitGoalFrame(ball) {
    const { impulse, cloth } = this.setup.on;
    for (const [from, to] of GOAL_FRAME) {
      const { normal, far } = Kick.away(from, to, ball);
      if (far >= BALL_RADIUS + 0.06) continue;
      this.pos = add(ball, normal, BALL_RADIUS + 0.061 - far);
      const force = this.bounce(normal, impulse ? 0.62 : 0.1, impulse ? 0.95 : 0.3);
      if (force <= 0.6) continue;
      this.report('post', force, ball);
      this.hit.post = this.clock;
      if (cloth) this.world.net.push([ball[0], ball[1], -0.2], 1.6, [0, 0, -force * 0.1]); // the frame shakes the net
    }
  }

  // Returns true if the keeper held it.
  hitPeople() {
    const { clock } = this;
    const { impulse, ik } = this.setup.on;
    if (clock - this.capsulesAt > 1 / 130 || this.capsulesAt < 0) {
      this.capsules = this.buildCapsules(clock);
      this.capsulesAt = clock;
    }
    for (const [from, to, radius, tag] of this.capsules) {
      if (tag !== 'wall' && this.hit.keeper && clock - this.hit.keeper < 0.12) continue;
      const { normal, far } = Kick.away(from, to, this.pos);
      if (far >= BALL_RADIUS + radius) continue;
      this.pos = add(this.pos, normal, BALL_RADIUS + radius + 0.001 - far);
      const speed = length(this.vel);

      if (tag === 'wall') {
        const force = this.bounce(normal, impulse ? 0.42 : 0.02, impulse ? 0.62 : 0.1);
        if (force > 0.4) {
          this.report('wall', force);
          this.hit.wall ||= clock;
        }
        continue;
      }
      const firstTouch = !this.hit.keeper;
      const diving = this.keeper.dive?.across ?? 0;
      this.hit.keeper = clock;
      if (tag === 'hand' && speed < 19 && Math.abs(diving) < 1.3 && ik) {
        this.caught = true;
        this.vel = [0, 0, 0];
        this.spin = [0, 0, 0];
        this.report('catch', speed);
        this.settle('save');
        return true;
      }
      const fingertips = tag === 'hand' && -dot(this.vel, normal) < speed * 0.35;
      this.bounce(normal, impulse ? 0.34 : 0.02, fingertips ? 0.92 : 0.5);
      if (!fingertips && impulse)
        this.vel = add(this.vel, [
          Math.sign(diving || this.pos[0]) * (1.2 + 2 * this.random()),
          1.2 * this.random(),
          2.2 + 1.5 * this.random(),
        ]);
      if (firstTouch) this.report(tag === 'hand' ? 'glove' : 'block', speed);
    }
    return false;
  }

  // ---------------------------------------------------------------- one step of 1/480 s

  step() {
    const { on } = this.setup;
    if (this.clock < 0 && this.clock + STEP >= 0 && this.launch && !this.live) {
      this.vel = this.launch.vel.slice();
      this.spin = this.launch.spin.slice();
      this.live = true;
      this.events.push({ type: 'kick', at: 0, where: this.pos.slice(), force: this.launch.speed });
    }
    this.clock += STEP;
    if (!this.live) return;
    const n = Math.round(this.clock / STEP);
    if (this.caught) {
      if (n % 4 === 0) this.carryBall();
      return;
    }
    if (n % 4 === 0 && this.pos[2] > 0.4 && !this.hit.keeper) this.keeperThink(this.clock);

    const wasInFront = this.pos[2] > -BALL_RADIUS;
    this.fly(on.cloth);
    if (!on.cloth && this.inNet) this.stopInFlatNet();
    const ball = this.pos;
    if (n % 8 === 0) this.path.push(ball.slice());
    this.roll(ball);
    if (Math.abs(ball[2]) < 0.4 && ball[1] < 2.9) this.hitGoalFrame(ball);
    const nearWall = Math.abs(ball[2] - this.wall.center[2]) < 1.6;
    const nearKeeper = ball[2] < 2.2 && ball[2] > -0.6;
    if (n % 2 === 0 && !this.inNet && (nearWall || nearKeeper) && this.hitPeople()) return;
    this.judge(wasInFront);
  }

  fly(cloth) {
    const { net } = this.world;
    const [x, y, z] = this.pos;
    const atTheNet = z < 0.4 && z > -2.6 && Math.abs(x) < 4.1 && y < 2.9;
    if (atTheNet && cloth) {
      // WORD 11 · Cloth Simulation: here the net moves the ball and the ball moves the net, both in one solver
      const speed = length(this.vel);
      const ball = { pos: this.pos, vel: this.vel, radius: 0.118, mass: BALL_MASS };
      net.step(STEP / 2, ball);
      net.step(STEP / 2, ball);
      if (length(this.vel) < speed - 0.5 && !this.hit.net) {
        this.hit.net = 1;
        this.report('net', speed);
      }
      return;
    }
    moveBall(this.pos, this.vel, this.spin);
    if (cloth && net.awake > 0) net.step(STEP, null);
  }

  // Before the word the net is a box the ball stops in.
  stopInFlatNet() {
    const { pos, vel } = this;
    if (pos[2] < -1.95) {
      pos[2] = -1.95;
      vel[2] *= -0.04;
      vel[0] *= 0.2;
      if (!this.hit.net) {
        this.hit.net = 1;
        this.report('net', 10);
      }
    }
    if (Math.abs(pos[0]) > 3.5) {
      pos[0] = Math.sign(pos[0]) * 3.5;
      vel[0] *= -0.05;
    }
    if (pos[1] > 2.3) {
      pos[1] = 2.3;
      vel[1] = Math.min(vel[1], 0);
    }
  }

  // Turning, and meeting the grass.
  roll(ball) {
    const rate = length(this.spin);
    if (rate > 0.05) this.rot = quatNormalize(quatMultiply(quatAxisAngle(this.spin, rate * STEP), this.rot));
    if (ball[1] < BALL_RADIUS + 0.01)
      this.spin = add(scale(this.spin, 0.985), cross([0, 1, 0], this.vel), 0.015 / BALL_RADIUS);
    if (ball[1] >= BALL_RADIUS) return;

    ball[1] = BALL_RADIUS;
    const { vel } = this;
    const down = -vel[1];
    vel[1] = down > 0.5 ? down * 0.52 : 0;
    if (down > 0.5) {
      vel[0] *= 0.93;
      vel[2] *= 0.93;
      if (down > 1.2) this.report('bounce', down, ball);
    }
    const speed = Math.hypot(vel[0], vel[2]);
    const slowed = Math.max(0, speed - 1.6 * STEP) / (speed || 1);
    vel[0] *= slowed;
    vel[2] *= slowed;
  }

  // The keeper has it: keep the ball between his hands.
  carryBall() {
    const rig = this.world.rigs[6];
    rig.fk(this.keeperPose(this.clock, this.poseKeeper));
    const between = scale(add(rig.joint('L Hand'), rig.joint('R Hand')), 0.5);
    this.pos = add(this.pos, sub(add(between, [0, 0.02, 0.1]), this.pos), 0.25);
  }

  // Goal or not? And if the ball never gets there, when is it over?
  judge(wasInFront) {
    const { clock, hit } = this;
    const [x, y, z] = this.pos;
    if (!this.inNet && wasInFront && z <= -BALL_RADIUS) {
      const inside = Math.abs(x) < 3.66 && y < 2.44;
      if (inside || !this.result) this.cross = [x, y, clock];
      if (inside) {
        this.inNet = true;
        this.settle('goal');
      } else if (hit.keeper) this.settle('save');
      else if (hit.post) this.settle('post');
      else if (hit.wall) this.settle('wall');
      else this.settle(y > 2.44 && Math.abs(x) < 4.4 ? 'over' : 'wide');
    }
    if (!this.result) {
      const slow = length(this.vel) < 1.2;
      if (hit.keeper && clock - hit.keeper > 0.9) this.settle('save');
      else if (hit.post && clock - hit.post > 0.9) this.settle('post');
      else if (hit.wall && (clock - hit.wall > 1 || z > 13)) this.settle('wall');
      else if (clock > 3.2 || (slow && clock > 0.5)) this.settle(hit.wall ? 'wall' : 'short');
    }
    if (z < -4.8 && this.vel[2] < 0 && y < 1.1) {
      this.vel[2] *= -0.3; // the boards behind the goal
      this.pos[2] = -4.79;
    }
  }
}
