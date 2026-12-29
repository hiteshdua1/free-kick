// Draws one frame. In order:
//   1. shadows   everybody pressed flat onto the ground, once per floodlight (word 3)
//   2. scene     people, ball, goal, grass (word 1), ground with its stripes (word 2), stands, crowd, net, lines
//   3. finish    bloom, depth of field, film tones, grain (word 12)
// The screen can be split into two looks side by side. Each is drawn into its own part of the same picture.
import {
  HDR,
  MAX_SAMPLES,
  Program,
  UBO,
  addDepth,
  createBuffer,
  createDepthTarget,
  createMultisampleTarget,
  createTarget,
  createTexture,
  createVertexArray,
  deleteTarget,
  gl,
  textureFromImage,
  updateTexture,
} from './gl.js';
import {
  add,
  distance,
  dot,
  length,
  lookAt,
  matMultiply,
  normalize,
  orthographic,
  perspective,
  quatRotate,
  radians,
  scale,
  sub,
  viewMatrix,
} from './math.js';
import {
  Batch,
  ballMesh,
  boardMesh,
  bowlMesh,
  boxBatch,
  crowdMesh,
  goalMesh,
  lampMesh,
  noiseTexture,
} from './meshes.js';
import { Rig, setBones } from './skeleton.js';
import { FLOODLIGHTS } from './stadium.js';
import common from './shaders/common.glsl';
import ball from './shaders/ball.glsl';
import bloomDown from './shaders/bloom-down.glsl';
import bloomUp from './shaders/bloom-up.glsl';
import blur from './shaders/blur.glsl';
import boards from './shaders/boards.glsl';
import contactShadow from './shaders/contact-shadow.glsl';
import crowd from './shaders/crowd.glsl';
import depthOfField from './shaders/depth-of-field.glsl';
import final from './shaders/final.glsl';
import glow from './shaders/glow.glsl';
import grass from './shaders/grass.glsl';
import ground from './shaders/ground.glsl';
import lamp from './shaders/lamp.glsl';
import line from './shaders/line.glsl';
import net from './shaders/net.glsl';
import particle from './shaders/particle.glsl';
import person from './shaders/person.glsl';
import personDepth from './shaders/person-depth.glsl';
import personShadow from './shaders/person-shadow.glsl';
import sky from './shaders/sky.glsl';
import solid from './shaders/solid.glsl';
import solidShadow from './shaders/solid-shadow.glsl';

const MANY = '#define INST 1\n'; // draw many copies in one go
const SHADERS = {
  ball: [ball],
  bloomDown: [bloomDown],
  bloomUp: [bloomUp],
  blur: [blur],
  boards: [boards],
  boxes: [solid, MANY],
  boxShadow: [solidShadow, MANY],
  contactShadow: [contactShadow],
  crowd: [crowd],
  depthOfField: [depthOfField],
  final: [final],
  glow: [glow],
  grass: [grass],
  ground: [ground],
  lamp: [lamp],
  line: [line],
  net: [net],
  particle: [particle],
  person: [person],
  personDepth: [personDepth],
  personShadow: [personShadow],
  sky: [sky],
  solid: [solid],
  solidShadow: [solidShadow],
};

// The block of numbers every shader can read, in the order of shaders/common.glsl. OFFSET says where each one starts.
const OFFSET = {};
let frameSize = 0;
for (const [name, floats] of [
  ['viewProj', 16],
  ['eye', 4],
  ['camRight', 4],
  ['camUp', 4],
  ['camForward', 4],
  ['lightPos', 16],
  ['lightColor', 16],
  ['ambientUp', 4],
  ['ambientDown', 4],
  ['ambientSide', 4],
  ['fog', 4],
  ['skyTop', 4],
  ['skyMid', 4],
  ['skyGlow', 4],
  ['uglySky', 4],
  ['flags0', 4],
  ['flags1', 4],
  ['flags2', 4],
  ['wave', 4],
  ['waveOn', 4],
  ['shadowArea', 4],
  ['ball', 4],
  ['wind', 4],
  ['uglyLight', 4],
  ['cut', 4],
  ['cutColor', 4],
  ['ballTurn', 12],
  ['selfShadow', 48],
]) {
  OFFSET[name] = frameSize;
  frameSize += floats;
}

const NO_CUT = 9; // meters: higher than anybody's head
const MAX_TILES = 2048; // tiles of grass in one draw call
const BLOOM_STEPS = 6;

export class Renderer {
  // tier: 2 for a good graphics chip, 1 for phones, 0 for anything slower
  constructor({ header, images, numbers }, tier) {
    this.tier = tier;
    this.msaa = MAX_SAMPLES; // samples per pixel, for smooth edges
    setBones(header.bones);

    this.programs = {};
    for (const name in SHADERS) {
      const [{ vertex, fragment }, define] = SHADERS[name];
      this.programs[name] = new Program(name, common, vertex, fragment, define);
    }
    for (const name in this.programs) this.programs[name].finish();

    const uniformBuffer = bytes => createBuffer(bytes, gl.DYNAMIC_DRAW, gl.UNIFORM_BUFFER);
    this.frameData = new Float32Array(frameSize);
    this.frameBuffer = uniformBuffer(frameSize * 4);
    this.tileData = new Float32Array(MAX_TILES * 2);
    this.tileBuffer = uniformBuffer(MAX_TILES * 8);
    this.nothing = gl.createVertexArray(); // for shaders that make up their own corners

    this.textures = {};
    for (const name in images)
      this.textures[name] = textureFromImage(images[name], {
        color: !/_[mn]$/.test(name), // masks and bumps are numbers, not colors
        repeat: /^(k12|gk|vh|m30)/.test(name),
      });
    this.addPeople(header.chars, numbers);

    this.noise = noiseTexture();
    this.ball = ballMesh();
    this.goal = goalMesh();
    this.bowl = bowlMesh();
    this.lamps = lampMesh();
    this.boards = boardMesh();
    this.crowd = crowdMesh(tier > 1 ? 0.56 : tier ? 0.68 : 0.9, tier ? 54 : 40);
    this.boxes = boxBatch();
    this.lines = new Batch(3000, 12);
    this.particles = new Batch(700, 12);
    this.blobs = new Batch(64, 4);

    // The net: its cords never change, its knots move. The knots travel in a small texture.
    const cords = new Uint16Array(numbers, header.net.e, header.net.ne * 2);
    this.netCords = header.net.ne;
    this.netVao = createVertexArray([[0, createBuffer(cords), 2, gl.UNSIGNED_SHORT, false, 0, 0, 1, true]]);
    this.netData = new Float32Array(64 * 64 * 4);
    this.netTexture = createTexture(64, 64, gl.RGBA32F, { smooth: false });

    const shadowSize = tier > 1 ? 2048 : 1024;
    const flat = size => createTarget(size, size, gl.RGBA8);
    this.shadowMap = flat(shadowSize);
    this.shadowMap2 = flat(shadowSize);
    this.contactMap = flat(384);
    this.selfShadowSize = tier > 1 ? 1024 : 640;
    this.selfShadowMap = createDepthTarget(this.selfShadowSize * 3, this.selfShadowSize);

    this.setGrassDensity([0.55, 0.75, 1][Math.min(tier, 2)]);
    this.width = this.height = 0;
    this.selfShadowMatrices = [];
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  addPeople(people, numbers) {
    const { textures } = this;
    this.maxBones = Math.max(...people.map(p => p.bn.length));
    this.boneData = new Float32Array(this.maxBones * 12 * people.length);
    this.boneTexture = createTexture(this.maxBones * 3, people.length, gl.RGBA32F, { smooth: false });
    this.cast = people.map((data, i) => {
      const part = (offset, count, Type) => createBuffer(new Type(numbers, offset, count));
      const indices = new Uint16Array(numbers, data.idx, data.nt * 3);
      return {
        data,
        row: i, // his row in the bone texture
        group: i === 0 ? 0 : i < 6 ? 1 : 2, // the kicker, the wall, the keeper
        rig: new Rig(data),
        on: true,
        cut: NO_CUT,
        triangles: data.nt * 3,
        mask: textures[data.tb[0] === 'v' ? 'vh12_m' : data.tb + '_m'],
        bumps: textures[data.tb === 'k12' ? 'm300_n' : 'm301_n'],
        vao: createVertexArray(
          [
            [0, part(data.pos, data.n * 4, Int16Array), 4, gl.SHORT],
            [1, part(data.nor, data.n * 4, Int8Array), 4, gl.BYTE, true],
            [2, part(data.uv, data.n * 2, Uint16Array), 2, gl.UNSIGNED_SHORT, true],
            [3, part(data.wi, data.n * 4, Uint8Array), 4, gl.UNSIGNED_BYTE, false, 0, 0, 0, true],
            [4, part(data.w, data.n * 4, Uint8Array), 4, gl.UNSIGNED_BYTE, true],
          ],
          createBuffer(indices, gl.STATIC_DRAW, gl.ELEMENT_ARRAY_BUFFER),
        ),
      };
    });
  }

  // Four levels of detail. Each has tiles of its own size, filled with side × side blades, and a range of distances
  // from the lens in which it fades in and out again.
  setGrassDensity(density) {
    this.grassDensity = density;
    this.grassLevels = [
      { tile: 0.5, side: 30, halfWidth: 0.0019, height: 0.034, segments: 3, fade: [-2, -1, 2.6, 3.6] },
      { tile: 1, side: 34, halfWidth: 0.0031, height: 0.034, segments: 2, fade: [2.4, 3.5, 7, 9] },
      { tile: 2, side: 36, halfWidth: 0.0058, height: 0.034, segments: 1, fade: [6.5, 8.7, 17, 21] },
      { tile: 4, side: 34, halfWidth: 0.0125, height: 0.035, segments: 1, fade: [16, 20.5, 40, 50] },
    ].map(level => ({
      ...level,
      side: Math.max(8, Math.round(level.side * Math.sqrt(density))),
      halfWidth: level.halfWidth / Math.sqrt(density), // fewer blades, but wider ones
    }));
  }

  setBoards(canvas) {
    if (this.boardTexture) gl.deleteTexture(this.boardTexture.t);
    this.boardTexture = textureFromImage(canvas, { repeat: true });
  }

  // (Re)makes everything that has the size of the picture. Set width to 0 first to force it.
  resize(width, height) {
    if (width === this.width && height === this.height) return;
    this.width = width;
    this.height = height;
    [this.multisample, this.hdr, this.blurred, ...(this.bloomDown || []), ...(this.bloomUp || [])].forEach(
      deleteTarget,
    );

    this.multisample = this.msaa
      ? createMultisampleTarget(width, height, this.msaa) || createMultisampleTarget(width, height, 2)
      : null;
    const picture = (w, h) => createTarget(w, h, HDR ? gl.RGBA16F : gl.RGBA8);
    this.hdr = picture(width, height);
    if (!this.multisample) addDepth(this.hdr);
    this.bloomDown = [];
    this.bloomUp = [];
    let [w, h] = [width, height];
    for (let i = 0; i < BLOOM_STEPS; i++) {
      w = Math.max(2, w >> 1);
      h = Math.max(2, h >> 1);
      this.bloomDown.push(picture(w, h));
      this.bloomUp.push(picture(w, h));
    }
    this.blurred = picture(width >> 1, height >> 1);
  }

  uploadPoses() {
    const { boneData, maxBones, cast } = this;
    cast.forEach((person, i) => person.on && person.rig.skin(boneData, i * maxBones * 12));
    updateTexture(this.boneTexture, gl.RGBA32F, boneData);
  }

  uploadNet(knots) {
    for (let i = 0; i < knots.length / 3; i++)
      for (let k = 0; k < 3; k++) this.netData[i * 4 + k] = knots[i * 3 + k];
    updateTexture(this.netTexture, gl.RGBA32F, this.netData);
  }

  // ---------------------------------------------------------------- the numbers every shader reads

  setFrame(scene, look, cam) {
    const put = (name, values, at = 0) => this.frameData.set(values, OFFSET[name] + at);
    const aspect = this.width / this.height;
    const ty = Math.tan(radians(cam.fov) / 2);
    const { o, r, u, f } = lookAt(cam.o, cam.at);
    const pixel = (2 * ty) / this.height; // size of a pixel one meter away
    this.camera = { o, r, u, f, tx: ty * aspect, ty };
    put('viewProj', matMultiply(perspective(ty, aspect, 0.08, 420), viewMatrix(o, r, u, f)));
    put('eye', [...o, scene.time]);
    put('camRight', [...r, ty * aspect]);
    put('camUp', [...u, ty]);
    put('camForward', [...f, pixel]);

    look.lights.forEach(([place, [red, green, blue, power = 0], stands], i) => {
      const s = power * (look.lampsOn ? look.lampsOn[i] : 1);
      put('lightPos', [...place, 1], i * 4);
      put('lightColor', [red * s, green * s, blue * s, stands], i * 4);
    });
    for (const name of ['ambientUp', 'ambientDown', 'ambientSide', 'skyTop', 'skyMid', 'skyGlow'])
      put(name, [...look[name], 1]);
    put('fog', look.fog);
    put('uglySky', [0.36, 0.62, 0.96, 1]);
    put('uglyLight', [...normalize([0.4, 0.8, 0.45]), 0.55]);

    const { grass, stripe, shadow, ao, lines } = scene.pitch;
    put('flags0', [look.ugly ?? 0, grass, stripe, shadow]);
    put('flags1', [ao, lines, look.crowd, look.led]);
    put('flags2', [scene.hype, scene.goalTime, 0, scene.time]);
    put('wave', scene.wave);
    put('waveOn', scene.waveOn);
    put('shadowArea', scene.shadowArea);
    put('wind', [0.8, 0.6, scene.wind, scene.time]);
    put('cut', [NO_CUT, 0, 0, 0]);
    put('cutColor', [0, 0, 0, 0]);
    put('ball', [...scene.ball.pos, 0.11]);
    ballMatrix(scene.ball).forEach((row, i) => put('ballTurn', row, i * 4));
    this.selfShadowMatrices.forEach((matrix, i) => matrix && put('selfShadow', matrix, i * 16));

    gl.bindBuffer(gl.UNIFORM_BUFFER, this.frameBuffer);
    gl.bufferSubData(gl.UNIFORM_BUFFER, 0, this.frameData);
    gl.bindBufferBase(gl.UNIFORM_BUFFER, UBO.Frame, this.frameBuffer);
  }

  // While box men turn into players, a height divides the two. Changes only that part of the block.
  setCut(height, color = [0, 0, 0]) {
    const { frameData } = this;
    if (frameData[OFFSET.cut] === height && frameData[OFFSET.cutColor] === color[0]) return;
    frameData[OFFSET.cut] = height;
    frameData.set(color, OFFSET.cutColor);
    gl.bindBuffer(gl.UNIFORM_BUFFER, this.frameBuffer);
    gl.bufferSubData(gl.UNIFORM_BUFFER, OFFSET.cut * 4, frameData, OFFSET.cut, 8);
  }

  fillScreen() {
    gl.bindVertexArray(this.nothing);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  drawMesh({ vao, count }, type = gl.UNSIGNED_INT) {
    gl.bindVertexArray(vao);
    gl.drawElements(gl.TRIANGLES, count, type, 0);
  }

  // One flat strip per item in the batch
  drawStrips({ vao, count }) {
    gl.bindVertexArray(vao);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count);
  }

  // ---------------------------------------------------------------- 1. shadows

  // WORD 3 · Contact Shadows
  drawShadows(scene, look) {
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);
    gl.enable(gl.BLEND);
    this.drawFloodlightShadows(scene, look);
    this.drawContactShadows(scene);
    this.drawSelfShadows();
  }

  // Everybody is drawn four times in one go, flattened onto the ground away from each floodlight. Light number i is kept
  // in color channel i, so one picture holds all four shadows. Two blurs make the edges soft.
  drawFloodlightShadows(scene, look) {
    const { programs, shadowMap, shadowMap2 } = this;
    const lights = look.lights.filter(([, [, , , power = 0]]) => power > 0).length;
    gl.blendEquation(gl.MAX); // where two shadows of the same light overlap it does not get darker
    gl.blendFunc(gl.ONE, gl.ONE);
    openTarget(shadowMap);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    if (!(scene.pitch.shadow > 0)) return;

    const people = programs.personShadow.use().tex('uBones', this.boneTexture);
    for (const person of this.cast) {
      if (!person.on) continue;
      this.setCut(person.cut);
      people.set('uRow', person.row);
      gl.bindVertexArray(person.vao);
      gl.drawElementsInstanced(gl.TRIANGLES, person.triangles, gl.UNSIGNED_SHORT, 0, lights);
    }
    this.setCut(NO_CUT);
    programs.solidShadow.use();
    gl.bindVertexArray(this.goal.vao);
    gl.drawElementsInstanced(gl.TRIANGLES, this.goal.count, gl.UNSIGNED_INT, 0, lights);
    if (this.boxes.count) {
      const boxes = programs.boxShadow.use();
      this.setCut(scene.boxCut ?? NO_CUT);
      for (let i = 0; i < lights; i++) {
        boxes.set('uLight', i);
        this.drawBoxes();
      }
      this.setCut(NO_CUT);
    }

    gl.disable(gl.BLEND);
    gl.blendEquation(gl.FUNC_ADD);
    const pixel = 1 / shadowMap.w;
    for (const [from, to, step] of [
      [shadowMap, shadowMap2, [pixel, 0]],
      [shadowMap2, shadowMap, [0, pixel]],
    ]) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, to.f);
      programs.blur.use().tex('uSource', from).set('uStep', step);
      this.fillScreen();
    }
  }

  drawContactShadows(scene) {
    gl.blendEquation(gl.FUNC_ADD);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_COLOR);
    openTarget(this.contactMap);
    gl.clear(gl.COLOR_BUFFER_BIT);
    if (scene.pitch.ao > 0 && scene.blobs.length) {
      this.blobs.upload(scene.blobs);
      this.programs.contactShadow.use();
      this.drawStrips(this.blobs);
    }
    gl.disable(gl.BLEND);
  }

  // The shadow of an arm on a chest. One square each for the kicker, the wall and the keeper, side by side.
  drawSelfShadows() {
    const size = this.selfShadowSize;
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(true);
    gl.depthFunc(gl.LESS);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.selfShadowMap.f);
    gl.viewport(0, 0, size * 3, size);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.POLYGON_OFFSET_FILL);
    gl.polygonOffset(1.5, 2);
    const program = this.programs.personDepth.use().tex('uBones', this.boneTexture);
    for (const person of this.cast) {
      if (!person.on) continue;
      gl.viewport(person.group * size, 0, size, size);
      program.set('uRow', person.row).set('uGroup', person.group);
      gl.bindVertexArray(person.vao);
      gl.drawElements(gl.TRIANGLES, person.triangles, gl.UNSIGNED_SHORT, 0);
    }
    gl.disable(gl.POLYGON_OFFSET_FILL);
  }

  // How the main floodlight sees each group: a box just big enough to hold them.
  updateSelfShadows(look) {
    const [[light]] = look.lights;
    this.selfShadowMatrices = [0, 1, 2].map(group => {
      const hips = this.cast.filter(p => p.on && p.group === group).map(p => p.rig.joint('Pelvis'));
      if (!hips.length) return null;
      const center = scale(
        hips.reduce((a, b) => add(a, b), [0, 0, 0]),
        1 / hips.length,
      );
      const radius = Math.max(...hips.map(p => distance(p, center))) + 1.28;
      const { o, r, u, f } = lookAt(add(center, normalize(sub(light, center)), 8), center);
      return matMultiply(
        orthographic(radius, radius, 8 - radius - 0.4, 8 + radius + 0.4),
        viewMatrix(o, r, u, f),
      );
    });
  }

  // ---------------------------------------------------------------- 2. the scene

  drawScene(scene, look) {
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
    gl.disable(gl.CULL_FACE);
    const { programs, noise } = this;
    const ugly = !!look.ugly;

    if (this.cast.some(person => person.on)) this.drawPeople();
    if (this.boxes.count) {
      this.setCut(scene.boxCut ?? NO_CUT, scene.boxCutColor);
      programs.boxes
        .use()
        .tex('uNoise', noise)
        .set('uMaterial', [0.7, 0.02, 0, 0])
        .set('uCut', scene.boxCut !== undefined ? 1 : 0);
      this.drawBoxes();
      this.setCut(NO_CUT);
    }
    programs.ball.use().tex('uNoise', noise);
    this.drawMesh(this.ball, gl.UNSIGNED_SHORT);
    programs.solid.use().tex('uNoise', noise).set('uCut', 0).set('uMaterial', [0.28, 0.05, 0, 0]);
    this.drawMesh(this.goal);
    if (scene.pitch.grass > 0 && !ugly) this.drawGrass(scene);
    programs.ground
      .use()
      .tex('uNoise', noise)
      .tex('uShadows', this.shadowMap)
      .tex('uContact', this.contactMap);
    gl.bindVertexArray(this.nothing);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    if (!ugly) this.drawStadium(scene, look);
    programs.sky.use();
    this.fillScreen();
    if (scene.particles.length) {
      this.particles.upload(scene.particles);
      programs.particle.use();
      this.drawStrips(this.particles);
    }

    // see-through things last, and they do not hide each other
    gl.enable(gl.BLEND);
    gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);
    gl.depthMask(false);
    programs.net.use().tex('uKnots', this.netTexture).set('uCord', [0.0023, 1.0, 0, 0]);
    this.drawStrips({ vao: this.netVao, count: this.netCords });
    if (scene.lines.length) {
      const program = programs.line.use();
      this.lines.upload(scene.lines);
      program.set('uStyle', [1, 1.6, 0, 0]);
      this.drawStrips(this.lines);
      if (scene.xray) {
        gl.depthFunc(gl.GREATER); // once more, faintly, where something is in the way
        program.set('uStyle', [scene.xray, 1.6, 0, 0]);
        this.drawStrips(this.lines);
        gl.depthFunc(gl.LEQUAL);
      }
    }
    if (!ugly) this.drawGlow(look);
    gl.disable(gl.BLEND);
    gl.depthMask(true);
  }

  drawPeople() {
    const { textures } = this;
    const program = this.programs.person
      .use()
      .tex('uBones', this.boneTexture)
      .tex('uSelfShadow', this.selfShadowMap.t);
    for (const person of this.cast) {
      if (!person.on) continue;
      const { data, group } = person;
      this.setCut(person.cut, person.cutColor);
      program
        .set('uRow', person.row)
        .set('uGroup', group)
        .set('uAtlas', [1 / 3, 1, group / 3, 0])
        .set('uKeyLight', [0, 1, 1.1 / this.selfShadowSize / 1.5, 0]);
      gl.bindVertexArray(person.vao);
      const [body, head, hair] = data.cnt; // triangles of each part, one after the other
      program
        .tex('uMap', textures[data.tb])
        .tex('uNormals', person.bumps)
        .tex('uMask', person.mask)
        .set('uMaterial', [0, 0.9, 0.72, 0.35]);
      gl.drawElements(gl.TRIANGLES, body * 3, gl.UNSIGNED_SHORT, 0);
      program.tex('uMap', textures[data.th]).set('uMaterial', [1, 0, 0.5, 0.2]);
      gl.drawElements(gl.TRIANGLES, head * 3, gl.UNSIGNED_SHORT, body * 6);
      if (hair && data.op) {
        program.tex('uMap', textures[data.th + '_o']).set('uMaterial', [2, 0, 0.5, 0]);
        gl.drawElements(gl.TRIANGLES, hair * 3, gl.UNSIGNED_SHORT, (body + head) * 6);
      }
    }
    this.setCut(NO_CUT);
  }

  drawBoxes() {
    const { vao, corners, count } = this.boxes;
    gl.bindVertexArray(vao);
    gl.drawElementsInstanced(gl.TRIANGLES, corners, gl.UNSIGNED_SHORT, 0, count);
  }

  // WORD 1 · Grass Instancing
  // The ground is cut into square tiles. Near the lens the tiles are small and full of fine blades; further away they
  // are bigger and the blades wider. Only tiles the camera can see are sent, and each is just two numbers: the graphics
  // card grows the blades itself, in shaders/grass.glsl.
  drawGrass(scene) {
    const { o: eye, r: right, u: up, f: forward, tx, ty } = this.camera;
    const program = this.programs.grass
      .use()
      .tex('uNoise', this.noise)
      .tex('uShadows', this.shadowMap)
      .tex('uContact', this.contactMap);
    gl.bindVertexArray(this.nothing);
    this.blades = 0;
    this.grassLevels.forEach(({ tile, side, halfWidth, height, segments, fade }, level) => {
      const near = fade[0];
      const far = fade[3];
      if (eye[1] > far) return;
      const reach = Math.min(Math.sqrt(Math.max(far * far - eye[1] * eye[1], 0)), 60);
      const margin = tile * 0.75 + 0.1;
      const lastX = Math.ceil((eye[0] + reach) / tile);
      const lastZ = Math.ceil((eye[2] + reach) / tile);
      let count = 0;
      for (let z = Math.floor((eye[2] - reach) / tile); z < lastZ && count < MAX_TILES; z++)
        for (let x = Math.floor((eye[0] - reach) / tile); x < lastX && count < MAX_TILES; x++) {
          const centerX = (x + 0.5) * tile;
          const centerZ = (z + 0.5) * tile;
          if (Math.abs(centerX) > 44 + tile || centerZ < -9 - tile || centerZ > 114) continue; // off the pitch
          const way = [centerX - eye[0], -eye[1], centerZ - eye[2]];
          const away = length(way);
          if (away > far + margin || away < near - margin) continue; // another level's job
          const ahead = dot(way, forward);
          if (ahead < -margin) continue; // behind the camera
          const halfScreen = Math.max(ahead, 0);
          if (Math.abs(dot(way, right)) > halfScreen * tx + margin * 1.5) continue;
          if (Math.abs(dot(way, up)) > halfScreen * ty + margin * 1.5) continue;
          this.tileData[count * 2] = x;
          this.tileData[count * 2 + 1] = z;
          count++;
        }
      if (!count) return;
      gl.bindBuffer(gl.UNIFORM_BUFFER, this.tileBuffer);
      gl.bufferSubData(gl.UNIFORM_BUFFER, 0, this.tileData, 0, Math.ceil(count / 2) * 4);
      gl.bindBufferBase(gl.UNIFORM_BUFFER, UBO.Chunks, this.tileBuffer);
      program
        .set('uBlade', [tile / side, halfWidth, height, segments])
        .set('uFade', fade)
        .set('uTiles', [side, level])
        .set('uPress', scene.press);
      const blades = count * side * side;
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, segments * 2 + 1, blades);
      this.blades += blades;
    });
  }

  drawStadium(scene, look) {
    const { programs } = this;
    programs.boards
      .use()
      .tex('uMap', this.boardTexture)
      .set('uScroll', [scene.time * 0.008, 4096, 64, 0]);
    this.drawMesh(this.boards);
    programs.solid.use().set('uMaterial', [0.8, 0, 1, 1]);
    this.drawMesh(this.bowl);
    programs.lamp.use().set('uPower', look.lamp);
    this.drawMesh(this.lamps);
    if (look.crowd <= 0.002) return;

    programs.crowd.use().tex('uMap', this.textures.crowd);
    gl.colorMask(true, true, true, false);
    if (this.multisample) gl.enable(gl.SAMPLE_ALPHA_TO_COVERAGE); // clean outlines without sorting anybody
    const { o: eye, f: forward } = this.camera;
    const middles = [
      [0, 12, -22],
      [56, 12, 52],
      [0, 12, 127],
      [-56, 12, 52],
    ];
    this.crowd.forEach((stand, i) => {
      const facing = dot(normalize(sub(middles[i], eye)), forward);
      if (facing >= (i % 2 ? -0.35 : 0.05)) this.drawStrips(stand);
    });
    gl.disable(gl.SAMPLE_ALPHA_TO_COVERAGE);
    gl.colorMask(true, true, true, true);
  }

  drawGlow(look) {
    const { o: eye, tx, ty } = this.camera;
    const program = this.programs.glow.use();
    gl.blendFuncSeparate(gl.ONE, gl.ONE, gl.ZERO, gl.ONE);
    gl.bindVertexArray(this.nothing);
    FLOODLIGHTS.forEach((place, i) => {
      const power = look.lamp[i];
      if (power <= 0) return;
      program
        .set('uLamp', [...add(place, normalize(sub(eye, place)), 1.5), 24])
        .set('uSize', [1 / tx, 1 / ty, 0, 0])
        .set('uColor', [0.03 * power, 0.03 * power, 0.031 * power, 0.5]);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    });
  }

  // ---------------------------------------------------------------- the whole frame

  // sides: [{ look, pitch, x0, x1, people, boxes }]. x0 and x1 are the part of the screen it covers, 0 to 1. With
  // people or boxes set to false that side leaves them out.
  render(scene, sides, cam) {
    const { width, height } = this;
    const main = sides[sides.length - 1];
    this.boxes.upload(scene.boxes);
    this.uploadPoses();
    this.updateSelfShadows(main.look);
    this.setFrame({ ...scene, pitch: main.pitch }, main.look, cam);
    this.drawShadows({ ...scene, pitch: main.pitch }, main.look);

    openTarget({ ...(this.multisample || this.hdr), w: width, h: height });
    gl.clearColor(0, 0, 0, HDR ? 400 : 0.06); // alpha holds the distance: far away
    gl.clearDepth(1);
    gl.depthMask(true);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    eachSide(sides, width, height, side => {
      const on = this.cast.map(person => person.on);
      const { count } = this.boxes;
      if (side.people === false) this.cast.forEach(person => (person.on = false));
      if (side.boxes === false) this.boxes.count = 0;
      const own = { ...scene, pitch: side.pitch };
      this.setFrame(own, side.look, cam);
      this.drawScene(own, side.look);
      this.cast.forEach((person, i) => (person.on = on[i]));
      this.boxes.count = count;
    });
    if (this.multisample) {
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.multisample.f);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.hdr.f);
      gl.blitFramebuffer(0, 0, width, height, 0, 0, width, height, gl.COLOR_BUFFER_BIT, gl.NEAREST);
      gl.invalidateFramebuffer(gl.READ_FRAMEBUFFER, [gl.COLOR_ATTACHMENT0, gl.DEPTH_ATTACHMENT]);
    }
    this.finish(scene, sides, cam);
  }

  // ---------------------------------------------------------------- 3. finish

  // WORD 12 · Broadcast Camera
  finish(scene, sides, cam) {
    const { programs, width, height, hdr, bloomDown, bloomUp } = this;
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);

    // bloom: shrink the bright parts six times, then grow them back
    let source = hdr;
    programs.bloomDown.use();
    bloomDown.forEach((target, i) => {
      openTarget(target);
      programs.bloomDown.tex('uSource', source).set('uTexel', [1 / source.w, 1 / source.h, i ? 0 : 1.0, 40]);
      this.fillScreen();
      source = target;
    });
    programs.bloomUp.use();
    for (let i = BLOOM_STEPS - 2; i >= 0; i--) {
      openTarget(bloomUp[i]);
      programs.bloomUp
        .tex('uSource', source)
        .tex('uSharp', bloomDown[i])
        .set('uTexel', [1 / source.w, 1 / source.h, 1.25, 0.42]);
      this.fillScreen();
      source = bloomUp[i];
    }

    // depth of field at half size. cam.dof is { f: distance in focus, K: strength, mx: largest blur }
    const dof = this.tier > 0 ? cam.dof : null;
    const unit = height / 1920;
    if (dof) {
      openTarget(this.blurred);
      programs.depthOfField
        .use()
        .tex('uSource', hdr)
        .set('uTexel', [2 / width, 2 / height, dof.mx * unit * 0.5, this.tier > 1 ? 30 : 16])
        .set('uFocus', [dof.f, dof.K * unit * 0.5, 0, 0]);
      this.fillScreen();
    }

    // and everything together onto the screen
    openTarget({ f: null, w: gl.drawingBufferWidth, h: gl.drawingBufferHeight });
    const program = programs.final
      .use()
      .tex('uSource', hdr)
      .tex('uBloom', bloomUp[0])
      .tex('uBlurred', this.blurred)
      .set('uFrame', [dof ? 1 : 0, width, height, scene.fade || 0])
      .set('uFocus', dof ? [dof.f, dof.K * unit, dof.mx * unit * 0.5, 0] : [1, 0, 1, 0]);
    eachSide(sides, gl.drawingBufferWidth, gl.drawingBufferHeight, ({ look: { grade } }) => {
      program
        .set('uGrade', [grade.exposure, grade.saturation, grade.contrast, grade.vignette])
        .set('uEffects', [grade.grain, grade.bloom, grade.flat, grade.fringe * 2 * unit])
        .set('uLift', [...grade.lift, scene.frame % 997]);
      this.fillScreen();
    });
  }
}

// ------------------------------------------------------------------------------------------------ helpers

function openTarget({ f, w, h }) {
  gl.bindFramebuffer(gl.FRAMEBUFFER, f);
  gl.viewport(0, 0, w, h);
}

// Calls draw once per side, with drawing limited to that side's part of the screen
function eachSide(sides, width, height, draw) {
  for (const side of sides) {
    if (sides.length > 1) {
      const from = Math.round(side.x0 * width);
      const to = Math.round(side.x1 * width);
      if (to <= from) continue;
      gl.enable(gl.SCISSOR_TEST);
      gl.scissor(from, 0, to - from, height);
    }
    draw(side);
  }
  gl.disable(gl.SCISSOR_TEST);
}

// The ball's rotation as three rows. squash is [direction, amount]: for a few milliseconds after the kick the ball is
// flatter along its path and wider across it.
function ballMatrix({ rot, squash }) {
  const axes = [quatRotate(rot, [1, 0, 0]), quatRotate(rot, [0, 1, 0]), quatRotate(rot, [0, 0, 1])];
  const rows = [0, 1, 2].map(r => [axes[0][r], axes[1][r], axes[2][r], 0]);
  if (!squash) return rows;
  const n = normalize(squash);
  const amount = squash[3] ?? 0;
  const wider = 1 + amount * 0.5;
  const flatter = -amount * 1.5;
  const flatten = [0, 1, 2].map(r => [0, 1, 2].map(c => (r === c ? wider : 0) + flatter * n[r] * n[c]));
  return flatten.map(f => [
    ...[0, 1, 2].map(c => f[0] * rows[0][c] + f[1] * rows[1][c] + f[2] * rows[2][c]),
    0,
  ]);
}
