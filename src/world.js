// Puts everybody on the pitch for one moment in time: the seven players (or the box men they replace), the dark spots
// under their feet, and the advertising boards. It decides poses and places; render.js does the drawing.
import {
  clamp,
  mix,
  smoothstep,
  add,
  radians,
  quatAxisAngle,
  quatMultiply,
  quatRotate,
  quatLerp,
} from './math.js';
import { Clip, newPose, turn, getBone, setBone } from './skeleton.js';
import { Net } from './net.js';
import { Kick } from './physics.js';

// The moves in game.bin. The left-hand names are the short ones in the file.
const CLIPS = {
  kick: 'kick',
  kick0: 'kickSliding',
  cel: 'celebration',
  dL: 'diveFarLow',
  dH: 'diveFarHigh',
  mL: 'diveNearLow',
  mH: 'diveNearHigh',
  cL: 'diveMidLow',
  cM: 'diveMid',
  cH: 'diveMidHigh',
};

const KICKER = 0; // the three groups of people, as numbered in the renderer
const WALL = 1;
const KEEPER = 2;

export class World {
  /** @param {any} data @param {import('./render.js').Renderer} renderer */
  constructor({ header, numbers }, renderer) {
    this.renderer = renderer;
    this.clips = {};
    for (const name in header.clips) this.clips[CLIPS[name] || name] = new Clip(numbers, header.clips[name]);
    this.rigs = renderer.cast.map(person => person.rig); // 0 the kicker, 1 to 5 the wall, 6 the keeper
    this.net = new Net(numbers, header.net);
    this.kick = new Kick(this);
    this.tmpPose = newPose();
    this.tmpPose2 = newPose();
    renderer.uploadNet(this.net.pos);
  }

  // Poses everybody at `clock`. on: which words are switched on.
  // o (all optional)  cut: height up to which box men have already turned into players   cutColor: color of that edge
  //                   gaze: a point to look at instead of the ball   show: [kicker, wall, keeper]   both: draw both kinds
  //                   cel: seconds into the celebration, celAt: where it happens
  // Returns the boxes to draw, and the dark spots where feet touch the ground.
  pose(clock, on, o = {}) {
    const { renderer, kick, clips, tmpPose: pose } = this;
    const { cast } = renderer;
    const cut = o.cut ?? null;
    const show = o.show || [1, 1, 1];
    const people = on.real || cut !== null || o.both;
    const boxMen = !on.real || cut !== null || o.both;
    const blobs = [];
    const boxes = [];
    for (const person of cast) {
      person.on = !!(people && show[person.group]);
      person.cut = cut ?? 9;
      person.cutColor = o.cutColor || [0, 0, 0];
    }

    if (people) {
      // WORD 6 · Inverse Kinematics: heads follow the ball, as far as a neck can turn
      const lookAt = on.ik > 0 ? o.gaze || kick.pos : null;
      const watch = (rig, amount) => {
        if (!lookAt) return;
        rig.gaze(pose, lookAt, amount * on.ik);
        rig.fk(pose);
      };
      if (show[KICKER]) {
        const { rig } = cast[0];
        if (o.cel !== undefined) {
          clips.celebration.at(o.cel, pose);
          rig.fk(turn(pose, 0, o.celAt[0], 0, o.celAt[2]));
        } else {
          rig.fk(kick.kickerPose(clock, pose));
          // eyes on the ball, except for the moment of the kick itself, when the head is down anyway
          const free = clock < -0.35 ? 1 : 1 - smoothstep(-0.35, -0.12, clock) + smoothstep(0.35, 0.7, clock);
          watch(rig, free * 0.9);
        }
        footShadows(rig, blobs);
      }
      if (show[WALL])
        for (let i = 0; i < 5; i++) {
          const { rig } = cast[1 + i];
          rig.fk(kick.wallPose(i, clock, pose));
          if (on.ik < 1) {
            holdHeadStill(pose, on.ik);
            rig.fk(pose);
          }
          watch(rig, 0.9);
          footShadows(rig, blobs);
        }
      if (show[KEEPER]) {
        const { rig } = cast[6];
        const { dive } = kick.keeper;
        rig.fk(kick.keeperPose(clock, pose));
        if (kick.keeperReach(rig, pose, clock)) rig.fk(pose);
        if (!(dive && clock > dive.start)) watch(rig, 0.9);
        footShadows(rig, blobs);
      }
    }

    if (boxMen) {
      this.poseBoxMen(clock, on, show, boxes);
      if (!people)
        for (let i = 0; i < boxes.length; i += PARTS_PER_MAN) {
          const [x, z] = [boxes[i][3], boxes[i][11]];
          blobs.push([x, z, 0.3, 0.75], [x, z, 0.55, 0.3]);
        }
    }
    return { boxes, blobs };
  }

  // What "make it realistic" gives you: arms and legs that swing like a clock, a keeper on rails.
  poseBoxMen(clock, on, show, boxes) {
    const { kick } = this;
    const { ball } = kick.setup;
    if (show[KICKER]) {
      const facingGoal = Math.atan2(-ball[0], ball[2]) + 0.01;
      const facing = kick.launch
        ? mix(facingGoal, kick.launch.azimuth, smoothstep(-1.3, -0.5, clock))
        : facingGoal;
      const run = this.clips.kick;
      const [rx, , rz] = run.at(clock < -1.3 ? -2.2 : clock, this.tmpPose2).r;
      const miss = -0.42 * (1 - on.warp);
      const a = -(facing - run.az);
      const x = ball[0] + Math.cos(a) * rx + Math.sin(a) * rz + miss * Math.cos(facing);
      const z = ball[2] - Math.sin(a) * rx + Math.cos(a) * rz + miss * Math.sin(facing);
      const swing = clock < 0 ? Math.sin(clock * 9) * 42 * smoothstep(-1.4, -1.1, clock) : 0;
      const kicking =
        clock > -0.18 && clock < 0.5
          ? mix(-50, 85, smoothstep(-0.12, 0.1, clock)) * (1 - smoothstep(0.25, 0.5, clock))
          : swing;
      boxMan(boxes, [x, 0, z], 180 - facing * 57.3, KICKER_SHIRT, WHITE, 1, {
        legs: [-swing, kicking],
        arms: [swing * 0.8, -swing * 0.8],
        armsOut: [14, 14],
      });
    }
    if (show[WALL])
      kick.wall.men.forEach((man, i) =>
        boxMan(boxes, [man.x, kick.boxHop(i, clock), man.z], kick.wall.yaw * 57.3, WALL_SHIRT, BLACK, i, {
          armsOut: [6, 6],
        }),
      );
    if (show[KEEPER])
      boxMan(boxes, [kick.boxKeep(clock), 0, 0.5], 0, KEEPER_SHIRT, BLACK, 2, { armsOut: [82, 82] });
  }
}

// WORD 3 · Contact Shadows: a dark spot under the ankle and one under the toes, gone once the foot is 22 cm up,
// and a wide faint one under the body. Each is [x, z, size, strength].
function footShadows(rig, blobs) {
  for (const side of 'LR') {
    const ankle = rig.joint(side + ' Foot');
    const toe = rig.joint(side + ' Toe0');
    const height = Math.max(0, Math.min(ankle[1] - 0.09, toe[1] - 0.01));
    const strength = 1 - clamp(height / 0.22);
    if (strength > 0)
      blobs.push(
        [ankle[0] * 0.6 + toe[0] * 0.4, ankle[2] * 0.6 + toe[2] * 0.4, 0.115, 0.62 * strength],
        [toe[0], toe[2], 0.1, 0.55 * strength],
      );
  }
  const hips = rig.joint('Pelvis');
  blobs.push([hips[0], hips[2], 0.46, 0.34 * (1 - clamp((hips[1] - 0.5) / 1.3))]);
}

// Before word 6 heads are bolted to the chest.
function holdHeadStill(pose, ik) {
  const chest = getBone(pose, 'Spine2');
  setBone(pose, 'Head', quatLerp(chest, getBone(pose, 'Head'), ik));
  setBone(pose, 'Neck', quatLerp(chest, getBone(pose, 'Neck'), ik));
}

// ------------------------------------------------------------------------------------------------ box men

const WALL_SHIRT = [0.8, 0.05, 0.05];
const KICKER_SHIRT = [0.05, 0.15, 0.85];
const KEEPER_SHIRT = [0.95, 0.42, 0.04];
const WHITE = [0.92, 0.92, 0.92];
const BLACK = [0.06, 0.06, 0.07];
const SKIN_TONES = [
  [0.93, 0.72, 0.55],
  [0.55, 0.36, 0.24],
  [0.85, 0.62, 0.45],
  [0.42, 0.27, 0.18],
];
const PARTS_PER_MAN = 15;

// Adds one box man: a list of stretched cubes, each stored as three matrix rows and a color. Angles in degrees;
// for each limb the left one comes first.
function boxMan(out, place, facing, shirt, shorts, skin, { arms = [0, 0], armsOut, legs = [0, 0] }) {
  const about = (axis, degrees) => quatAxisAngle(axis, radians(degrees));
  const X = [1, 0, 0];
  const Z = [0, 0, 1];
  const straight = [0, 0, 0, 1];
  const body = about([0, 1, 0], facing);
  const skinColor = SKIN_TONES[skin % 4];
  const cube = (turned, center, size, color) => {
    const q = quatMultiply(body, turned);
    const a = quatRotate(q, [size[0], 0, 0]);
    const b = quatRotate(q, [0, size[1], 0]);
    const c = quatRotate(q, [0, 0, size[2]]);
    const o = add(place, quatRotate(body, center));
    out.push([a[0], b[0], c[0], o[0], a[1], b[1], c[1], o[1], a[2], b[2], c[2], o[2], ...color, 1]);
  };
  cube(straight, [0, 1.17, 0], [0.44, 0.56, 0.24], shirt);
  cube(straight, [0, 1.62, 0], [0.25, 0.27, 0.25], skinColor);
  for (const side of [-1, 1])
    cube(straight, [side * 0.06, 1.65, 0.128], [0.045, 0.06, 0.02], [0.03, 0.03, 0.03]);
  cube(straight, [0, 1.775, -0.01], [0.27, 0.07, 0.27], [0.1, 0.07, 0.05]);
  [1, -1].forEach((side, i) => {
    const hang = (turned, joint, down) => add(joint, quatRotate(turned, down));
    const arm = quatMultiply(about(Z, side * armsOut[i]), about(X, -arms[i]));
    const shoulder = [side * 0.29, 1.42, 0];
    cube(arm, hang(arm, shoulder, [0, -0.1, 0]), [0.13, 0.24, 0.15], shirt);
    cube(arm, hang(arm, shoulder, [0, -0.4, 0]), [0.11, 0.38, 0.12], skinColor);
    const leg = about(X, -legs[i]);
    const hip = [side * 0.115, 0.9, 0];
    cube(leg, hang(leg, hip, [0, -0.14, 0]), [0.19, 0.32, 0.21], shorts);
    cube(leg, hang(leg, hip, [0, -0.56, 0]), [0.15, 0.56, 0.16], skinColor);
    cube(leg, hang(leg, hip, [0, -0.86, 0.05]), [0.16, 0.1, 0.28], [0.05, 0.05, 0.05]);
  });
}

// ------------------------------------------------------------------------------------------------ boards

// Paints the words on the advertising boards. Bottom half: around the pitch. Top half: the ring between the stands.
export function drawBoards() {
  const canvas = document.createElement('canvas');
  canvas.width = 4096;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  ctx.textBaseline = 'alphabetic';
  const row = (y, items, background) => {
    ctx.fillStyle = background;
    ctx.fillRect(0, y, 4096, 64);
    ctx.font = '900 52px "Barlow Condensed",sans-serif';
    const widths = items.map(([text]) => ctx.measureText(text).width + 60);
    const total = widths.reduce((a, b) => a + b, 0);
    const repeats = Math.max(1, Math.floor(4096 / total));
    const pad = (4096 / repeats - total) / items.length;
    for (let x = 0, k = 0; x < 4090; k++) {
      const i = k % items.length;
      const [text, color, fill] = items[i];
      const width = widths[i] + pad;
      ctx.fillStyle = fill;
      ctx.fillRect(x, y, width + 1, 64);
      ctx.fillStyle = color;
      ctx.fillText(text, x + (width - widths[i] + 60) / 2, y + 51);
      x += width;
    }
  };
  row(
    64,
    [
      ['12 WORDS', '#fff', '#0822aa'],
      ['SPEAK LIKE A GAME DEV', '#080e28', '#ecf0fa'],
      ['@PRAGMATICCODER.AI', '#fff', '#060810'],
      ['ONE FREE KICK', '#fff', '#c4182c'],
    ],
    '#04081e',
  );
  row(
    0,
    [
      ['GOAL IS A VOCABULARY PROBLEM', '#fff', '#0a1e8c'],
      ['12 WORDS. ONE FREE KICK.', '#fff', '#080a18'],
    ],
    '#080a18',
  );
  return canvas;
}
