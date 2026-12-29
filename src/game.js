// 12 Words, One Free Kick. This file runs the rounds; the other files do the work.
//
// The game is always in one of these phases:
//   title    the split screen                      wipe     the split line slides off the screen
//   aim      waiting for your shot                 run      he runs up
//   flight   the ball is on its way                after    it is decided, but the ball still rolls
//   film     a word is introduced, or a replay     menu     the end sheet is open
//
// clock is the time of the kick in seconds. 0 is the moment the boot meets the ball, so the run-up is negative.
import { Aim, PLAIN_SPEED } from './aim.js';
import { aimCamera, titleCamera } from './cameras.js';
import { loadAll } from './data.js';
import { addLine, celebrationFilm, replayFilm, unlockFilm } from './films.js';
import { initGL } from './gl.js';
import { LOOKS } from './looks.js';
import {
  add,
  clamp,
  cross,
  distance,
  dot,
  easeInOut,
  easeOut,
  mix,
  mixVec,
  normalize,
  quatAxisAngle,
  quatMultiply,
  radians,
  seededRandom,
  smoothstep,
  sub,
} from './math.js';
import { $, Page } from './page.js';
import { Particles } from './particles.js';
import { BALL_RADIUS, buildWall, solveShot, traceShot } from './physics.js';
import { Quality, guessTier, listenForBeat } from './quality.js';
import { Renderer } from './render.js';
import { saved } from './save.js';
import { Sound } from './sound.js';
import { FLAT_PITCH, NO_WORDS, WORDS, switches } from './words.js';
import { World, drawBoards } from './world.js';

// Where free kicks are taken from, [x, z] in meters. The first one is used until he can reach any ball (word 7).
const SPOTS = [
  [-3, 22],
  [3.6, 21.4],
  [-6.6, 21],
  [0.8, 24.4],
  [6.9, 22.4],
  [-9.4, 19.8],
  [9.8, 20.2],
  [-1.6, 26.6],
  [4.6, 25.8],
  [-4.8, 25],
];
const FIRST_SPOT = [-3, BALL_RADIUS, 22];
const UGLY_LOOK = { ...LOOKS.ugly, ugly: 1 };

const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const noStats = () => ({ shots: 0, goals: 0, fast: 0, bend: 0 });

export class Game {
  constructor() {
    const { lvl, best, taken, snd } = saved.get();
    this.unlocked = clamp(lvl | 0, 0, 12); // how many of the twelve words
    this.best = best | 0; // most goals in one run
    this.taken = taken | 0; // kicks it took to unlock the words
    this.switchedOff = {}; // words switched off by hand in the word list
    this.mode = 'title'; // then 'build', where goals unlock words, or 'free', where three misses end the run
    this.phase = 'title';
    this.time = 0; // seconds since the game started
    this.frameCount = 0;
    this.clock = -3;
    this.timeScale = 1; // below 1 is slow motion
    this.random = seededRandom(Date.now() & 0xffff);
    this.stats = noStats();
    this.missed = 0; // kicks in a row

    // what the picture needs to remember from one frame to the next
    this.particles = new Particles();
    this.shake = 0;
    this.pan = 0; // how far the picture has moved aside for the word list, 0 to 1
    this.split = null; // where the line on the title screen is, 0 to 1
    this.titleTarget = null; // the point the title camera follows
    this.pointerX = null; // where the mouse is, 0 to 1
    this.comparing = false; // "Hold to see before"
    this.celebrating = false; // all twelve words were unlocked just now

    this.sound = new Sound(snd !== 0);
  }

  // ?q=0, 1 or 2 in the address sets the quality. ?hold loads everything but does not start the clock, for tests.
  async start() {
    const options = new URLSearchParams(location.search);
    this.canvas = $('#picture');
    if (!initGL(this.canvas)) {
      $('#load').innerHTML =
        '<p>This game needs WebGL 2. Try a recent version of Chrome, Safari, Edge or Firefox.</p>';
      return;
    }
    this.canvas.addEventListener('webglcontextlost', e => {
      e.preventDefault();
      setTimeout(() => location.reload(), 300);
    });

    const beat = listenForBeat();
    const fonts = Promise.all(
      [
        '900 52px "Barlow Condensed"',
        '700 30px "Barlow Condensed"',
        '600 20px Geist',
        'italic 30px "Instrument Serif"',
      ].map(font => document.fonts.load(font)),
    ).catch(() => {}); // a missing font is no reason to stop
    const data = await loadAll(done => ($('#load i').style.transform = `scaleX(${done})`));
    await fonts;

    const measuredBeat = await beat();
    this.renderer = new Renderer(data, options.has('q') ? +options.get('q') : guessTier());
    this.renderer.setBoards(drawBoards());
    this.quality = new Quality(this.renderer, measuredBeat);
    this.world = new World(data, this.renderer);
    this.kick = this.world.kick;
    this.page = new Page(this);
    this.aim = new Aim(this);
    this.resize();
    if (window.ResizeObserver) new ResizeObserver(() => this.resize()).observe(this.canvas);
    else addEventListener('resize', () => this.resize());
    document.addEventListener('visibilitychange', () => {
      this.lastFrame = performance.now();
      this.sound.pause(document.hidden);
    });

    this.showTitle();
    this.paint(0);
    $('#load').classList.add('gone');
    document.body.classList.add('ready');
    if (options.has('hold')) return;
    this.lastFrame = performance.now();
    requestAnimationFrame(this.loop);
  }

  resize(rebuild) {
    const box = this.canvas.getBoundingClientRect();
    this.vw = box.width || innerWidth;
    this.vh = box.height || innerHeight;
    this.aspect = this.vw / this.vh;
    const density = Math.min(devicePixelRatio || 1, 3);
    const [width, height] = this.quality.pictureSize(this.vw * density, this.vh * density);
    if (this.canvas.width !== width || this.canvas.height !== height) {
      this.canvas.width = width;
      this.canvas.height = height;
    }
    if (rebuild) this.renderer.width = 0; // so that it does not think there is nothing to do
    this.renderer.resize(width, height);
    this.aim.resize(this.vw, this.vh, Math.min(density, 2));
    if (this.ballSpot) this.homeCam = aimCamera(this.aspect, this.ballSpot);
  }

  setPhase(phase) {
    this.phase = phase;
    document.body.dataset.phase = phase; // style.css shows and hides things with this
  }

  // ---------------------------------------------------------------- words

  // What is switched on with this many words, minus the ones switched off by hand
  features(unlocked = this.unlocked) {
    return switches(word => unlocked >= word && !this.switchedOff[word]);
  }

  // Switches one word on or off. Without a word: everything back on.
  switchWord(word) {
    if (word > this.unlocked) return;
    if (word) {
      this.switchedOff[word] = !this.switchedOff[word];
      this.sound.tick(this.switchedOff[word] ? 900 : 1700);
    } else this.switchedOff = {};
    const words = this.features();
    if (this.setup) this.setup.on = words.on;
    this.setAmbience(words);
    this.page.showWords();
  }

  setAmbience({ on, count }) {
    this.sound.level(on.cast ? 0.55 : 0, count ? 0.5 : 0);
  }

  // ---------------------------------------------------------------- title, building, free play

  showTitle() {
    document.body.classList.add('intitle');
    this.mode = 'title';
    this.setPhase('title');
    this.ballSpot = FIRST_SPOT;
    this.homeCam = aimCamera(this.aspect, this.ballSpot);
    this.stageDemo(this.features(12).on);
    this.setup = this.kick.setup;
    this.clock = -2.6;
    this.page.showTitle();
  }

  leaveTitle(mode) {
    this.leavingTo = mode;
    this.leaveTime = this.time;
    this.setPhase('wipe');
    document.body.classList.add('leaving');
  }

  // Every goal unlocks the next word
  startBuilding(unlocked = 0) {
    this.mode = 'build';
    this.unlocked = unlocked;
    this.switchedOff = {};
    document.body.classList.remove('intitle', 'free');
    document.body.classList.toggle('real', unlocked > 0);
    $('#cheap').classList.toggle('gone', unlocked > 0);
    this.page.showProgress();
    this.nextKick();
  }

  startOver() {
    this.stats = noStats();
    this.taken = 0;
    this.page.showCheapScore(0);
    this.startBuilding(0);
  }

  // All twelve words, and three misses
  startFreePlay() {
    this.mode = 'free';
    this.unlocked = 12;
    saved.set({ lvl: 12 });
    this.run = { goals: 0, left: 3 };
    document.body.classList.add('real', 'free');
    document.body.classList.remove('intitle');
    this.page.showScore();
    this.page.showProgress();
    this.nextKick(true);
  }

  allUnlocked() {
    this.celebrating = true;
    this.startFreePlay();
    this.particles.confetti();
    this.setPhase('menu');
    this.page.showEnd(
      'You built <i>it.</i>',
      `Same free kick, twelve words later. It took you <b>${this.taken}</b> shots.`,
      'Play the finished game',
    );
  }

  gameOver() {
    const { goals } = this.run;
    const { bend, fast } = this.stats;
    const newBest = goals > this.best;
    if (newBest) {
      this.best = goals;
      saved.set({ best: goals });
    }
    const facts = [`Best run <b>${this.best}</b>`];
    if (fast) facts.push(`fastest <b>${Math.round(fast)}</b> km/h`);
    if (bend > 0.3) facts.push(`biggest bend <b>${bend.toFixed(1)}</b> m`);
    this.setPhase('menu');
    this.page.showEnd(
      `${goals} goal${goals === 1 ? '' : 's'}${newBest ? ' <i>new best</i>' : ''}`,
      facts.join(' <em></em> '),
      'Go again',
    );
    this.kick.reset({ ...this.setup });
    this.clock = -3;
    this.homeCam = aimCamera(this.aspect, this.ballSpot);
    this.sound.play('s_whistle', 0.4);
  }

  // ---------------------------------------------------------------- one free kick

  // Puts ball, wall and keeper in place and waits for your shot.
  nextKick(fromFirstSpot = this.unlocked < 7) {
    const words = this.features();
    const { random } = this;
    let spot = 0;
    if (words.on.warp && !fromFirstSpot) {
      do spot = (random() * SPOTS.length) | 0;
      while (spot === this.spot);
    }
    this.spot = spot;
    const [x, z] = SPOTS[spot];
    this.ballSpot = [x, BALL_RADIUS, z];
    this.setup = {
      ball: this.ballSpot,
      on: words.on,
      wall: buildWall(this.ballSpot, random() < 0.5 ? -1 : 1),
      keeper: this.keeper(random),
      seed: (random() * 1e6) | 0,
      ballTurn: quatMultiply(
        quatAxisAngle([0, 1, 0], random() * 6),
        quatAxisAngle([1, 0, 0.4], 0.5 + random()),
      ),
      idle: 0,
    };
    this.kick.reset(this.setup);

    this.setPhase('aim');
    this.clock = -3;
    this.aimTime = 0;
    this.timeScale = 1;
    this.eventsSeen = 0;
    this.replayed = false;
    this.homeCam = aimCamera(this.aspect, this.ballSpot);
    this.arriveTime = this.time;
    this.particles.clear();
    this.aim.reset();
    this.aim.showHand = this.stats.shots < 1 || (this.unlocked === 9 && !this.aim.hasBent);
    this.page.showHint();
    if (this.unlocked) this.sound.play('s_whistle', 0.32, { delay: 0.1 });
    this.setAmbience(words);
  }

  // How good the keeper is. This is the place to make the game easier or harder.
  // In free play he starts beatable and gets better with every goal, up to 22. While you are still unlocking words he
  // is weak, and weaker after every miss, so nobody gets stuck.
  keeper(random) {
    const skill =
      this.mode === 'free'
        ? Math.min(1, (this.run.goals / 22) ** 1.15)
        : Math.max(0, 0.22 - 0.08 * this.missed);
    const about = () => (random() + random() + random() - 1.5) / 1.5; // -1 to 1, mostly close to 0
    const fooled = random() < mix(0.32, 0.05, skill); // sometimes he guesses wrong
    return {
      react: mix(0.52, 0.19, skill), // seconds before he moves
      read: mix(0.05, 0.85, skill), // how much of the bend he sees coming
      speed: mix(0.74, 1.32, skill), // of the dive
      reach: mix(1.3, 3.05, skill), // meters
      feet: mix(0, 1.25, skill), // meters he walks before he dives
      err: [about() * mix(0.85, 0.15, skill) + (fooled ? (random() < 0.5 ? -1 : 1) * 1.7 : 0), about() * 0.2],
    };
  }

  // target: [x, y] on the goal line, curve: -1 to 1, speed: meters per second
  shoot({ target, curve, speed }) {
    const { ballSpot, setup, sound, stats } = this;
    const { on } = setup;
    const launch = solveShot(ballSpot, target, on.impulse ? speed : PLAIN_SPEED, on.magnus ? curve : 0);
    launch.kmh = launch.speed * 3.6;
    launch.bend = Math.abs(traceShot(ballSpot, launch.vel, [0, 0, 0]).x - target[0]); // compared with no spin at all
    this.kick.launch = launch;
    setup.idle = this.aimTime;
    this.setPhase('run');
    this.clock = -1.3;
    stats.shots++;
    if (this.mode === 'build') saved.set({ taken: ++this.taken });
    this.aim.showHand = false;
    this.page.hideHint();
    if (on.cast) this.rise = sound.play('s_rise', 0.5);
    if (this.unlocked)
      [0.18, 0.52, 0.82].forEach((delay, i) =>
        sound.play('s_step', 0.22 + 0.1 * i, { delay, rate: 0.95 + 0.1 * i }),
      );
  }

  // Everything that happened to the ball since the last frame: sounds, shakes, flying grass.
  playEvents() {
    const { events } = this.kick;
    while (this.eventsSeen < events.length) this.playEvent(events[this.eventsSeen++]);
  }

  playEvent({ type, at, where, force }) {
    const { random, sound } = this;
    const crowd = this.setup.on.cast;
    const live = this.phase !== 'film';
    const volume = live ? 1 : 0.7;
    const pan = clamp(where[0] / 7, -1, 1) * 0.6; // left or right in the headphones
    const vibrate = pattern => live && navigator.vibrate?.(pattern);
    if (type === 'kick') {
      this.shake = Math.max(this.shake, 0.25);
      if (this.features().pitch.grass) this.particles.turf(where, this.kick.launch.vel, random);
      vibrate(18);
    }
    if (type === 'post') {
      this.shake = 1;
      vibrate([10, 20, 30]);
    }

    // box men get beeps
    if (!this.unlocked) {
      if (type === 'kick') sound.tone(180, 520, 0.16, 0.1);
      if (type === 'post') sound.tone(1400, 1300, 0.1);
      if (type === 'wall') sound.tone(120, 60, 0.12);
      if (type === 'glove' || type === 'block' || type === 'catch') sound.tone(160, 90, 0.14);
      if (type === 'goal')
        [523, 659, 784, 1047].forEach((note, i) => sound.tone(note, note, 0.09, 0.08, 'square', i * 0.09));
      return;
    }
    switch (type) {
      case 'kick':
        sound.play('s_kick' + (this.stats.shots % 3), volume * mix(0.6, 1, clamp((force - 18) / 16)));
        break;
      case 'post':
        sound.play('s_post', volume * clamp(force / 12, 0.3, 1), { pan });
        if (crowd) sound.play('s_ooh', 0.9 * volume);
        break;
      case 'wall':
        sound.play('s_thud', volume * clamp(force / 10, 0.3, 0.9), { pan });
        break;
      case 'glove':
      case 'block':
      case 'catch':
        sound.play('s_glove', volume, { pan });
        if (type !== 'glove') sound.play('s_thud', 0.4 * volume);
        if (crowd) sound.play('s_ooh', volume);
        break;
      case 'net':
        sound.play('s_net', volume * clamp(force / 16, 0.35, 1), { pan });
        break;
      case 'bounce':
        if (at > 0.1) sound.play('s_kick0', 0.1 * clamp(force / 4), { lowpass: 500 });
        break;
      case 'goal':
        if (crowd) sound.play('s_roar', volume);
    }
  }

  // It is decided: goal, save, wall, post, over, wide or short.
  finish() {
    const { kick, mode, stats } = this;
    const { launch, result } = kick;
    const { on } = this.setup;
    const goal = result === 'goal';
    this.setPhase('after');
    this.afterTime = 0;
    this.missed = goal ? 0 : this.missed + 1;
    if (goal) {
      stats.goals++;
      if (on.impulse) stats.fast = Math.max(stats.fast, launch.kmh);
      if (on.magnus) stats.bend = Math.max(stats.bend, launch.bend);
    }
    if (mode === 'free') {
      if (goal) this.run.goals++;
      else this.run.left--;
      this.page.showScore(goal ? 'g' : 'm');
    }
    this.rise?.stop(0.5);
    this.rise = null;
    if (on.cast && ['wall', 'over', 'wide', 'short'].includes(result)) this.sound.play('s_ooh', 0.55);
    this.page.showResult(kick);
    this.page.showCheapScore(stats.goals);
  }

  // What comes after the kick: the next word, a replay, the end, or simply the next kick
  proceed() {
    const goal = this.kick.result === 'goal';
    this.page.hideResult();
    if (this.mode === 'build' && goal) return this.unlock(this.unlocked + 1);
    if (this.mode === 'free') {
      if (goal && !this.replayed) return this.playReplay();
      if (this.run.left <= 0) return this.gameOver();
    }
    this.nextKick(false);
  }

  // ---------------------------------------------------------------- films

  // The kick that the title and the unlock films show. Always the same one, into the top left corner.
  stageDemo(on) {
    this.kick.reset({
      ball: FIRST_SPOT,
      on,
      wall: buildWall(FIRST_SPOT, -1),
      keeper: { react: 0.18, read: 0.72, speed: 1.16, reach: 2.86, feet: 0.5, err: [0, 0] },
      launch: solveShot(FIRST_SPOT, [-3.05, 2.04], 28, 0.92),
      seed: 5,
      idle: 0,
    });
    this.eventsSeen = 0;
  }

  startFilm(word) {
    this.setPhase('film');
    this.filmWord = word; // 0 for a replay
    this.filmTime = 0;
    this.filmSounds = {}; // the ones that have been played
  }

  unlock(word) {
    const { kick, page, sound } = this;
    this.unlocked = word;
    saved.set({ lvl: word });
    this.startFilm(word);
    this.stageDemo(this.features().on);
    kick.clock = -0.001;
    if (word < 10) kick.keeper.plan = 'stay';
    if (word > 10) {
      // the last two films start when the ball is nearly in the net, or already there
      kick.advanceTo(word === 12 ? 1.9 : 0.69);
      this.eventsSeen = kick.events.length;
    }
    this.film = unlockFilm(word, this);
    sound.play('s_unlock', word === 12 ? 0.5 : 0.9);
    sound.level(word === 12 ? 0.75 : 0, 0.5);
    document.body.classList.add('real');
    $('#cheap').classList.add('gone');
    page.showCard(word);
    page.showProgress();
    page.hideHint();
    this.aim.showHand = false;
  }

  // The goal once more, from somewhere else. Every fourth goal he celebrates instead.
  playReplay() {
    const { kick } = this;
    const { goals } = this.run;
    this.replayed = true;
    this.startFilm(0);
    if (goals % 4 === 0) {
      this.film = celebrationFilm(this);
      return;
    }
    const { cross: crossing, launch, setup } = kick;
    kick.reset(setup);
    Object.assign(kick, { launch, cross: crossing, clock: -0.001 });
    this.film = replayFilm((goals + 1) % 3, this);
    kick.advanceTo(this.film.start);
    this.eventsSeen = kick.events.length;
    $('#replay').classList.add('in');
  }

  endFilm() {
    const word = this.filmWord;
    this.film = null;
    this.page.hideFilmExtras();
    if (word === 12) return this.allUnlocked();
    if (!word && this.run.left <= 0) return this.gameOver();
    this.nextKick(word > 0 && word < 7);
    const tip = word && WORDS[word - 1][2];
    if (tip) this.page.toast(tip);
  }

  // A tap, a click or a key moves on. Returns true if there was something to skip.
  skip() {
    if (this.phase === 'film' && this.filmTime > 0.5) this.endFilm();
    else if (this.phase === 'after' && this.afterTime > 0.55) this.proceed();
    else return false;
    return true;
  }

  // ---------------------------------------------------------------- one frame

  loop = now => {
    requestAnimationFrame(this.loop);
    if (document.hidden) return;
    const dt = (now - this.lastFrame) / 1000;
    if (dt < 0.0075) return; // 120 pictures a second are enough
    this.lastFrame = now;
    const change = this.quality.watch(dt);
    if (change) this.resize(change === 'rebuild');
    this.step(Math.min(dt, 0.05));
  };

  step(dt) {
    this.dt = dt;
    this.time += dt;
    this.frameCount++;
    this.update(dt);
    this.paint(dt);
  }

  // Moves the clock on, and from one phase to the next.
  update(dt) {
    const { kick } = this;
    const towards = (value, speed) => (this.timeScale += (value - this.timeScale) * Math.min(1, dt * speed));
    const letTheBallFly = () => {
      kick.advanceTo(this.clock);
      this.playEvents();
    };
    switch (this.phase) {
      case 'title':
      case 'wipe':
        this.updateTitle(dt);
        break;
      case 'aim':
        this.aimTime += dt;
        this.setup.idle = this.aimTime;
        this.clock = -2.5;
        kick.clock = -0.001;
        break;
      case 'run':
        this.clock += dt * 1.18;
        if (this.clock < 0) break;
        this.setPhase('flight');
        kick.clock = -0.0001;
        letTheBallFly();
        break;
      case 'flight': {
        // a television director would slow this down: the last meters before the goal
        const nearGoal = kick.pos[2] < 5.5 && kick.pos[2] > -0.2;
        towards(this.setup.on.cast && !kick.result && nearGoal ? 0.42 : 1, 14);
        this.clock += dt * this.timeScale;
        letTheBallFly();
        if (kick.result) this.finish();
        break;
      }
      case 'after': {
        this.afterTime += dt;
        towards(1, 4);
        this.clock += dt * this.timeScale;
        letTheBallFly();
        const goal = kick.result === 'goal';
        if (this.afterTime > (goal ? (this.mode === 'build' ? 1.35 : 1.5) : 1.55)) this.proceed();
        break;
      }
      case 'menu':
        this.clock = -2.5;
        this.setup.idle += dt; // people keep breathing
    }
  }

  // The same kick over and over, slightly slower while the ball is in the air
  updateTitle(dt) {
    const { kick } = this;
    this.clock += dt * (this.clock > -0.05 && this.clock < 0.95 ? 0.72 : 1);
    if (this.clock > 3.4) {
      kick.reset(kick.setup);
      this.clock = -2.3;
    }
    if (this.clock > 0) kick.advanceTo(this.clock);
    else kick.clock = this.clock;
    this.setup.idle += dt;
    if (this.phase === 'wipe' && this.time - this.leaveTime >= 0.85) {
      document.body.classList.remove('leaving');
      if (this.leavingTo === 'free') this.startFreePlay();
      else this.startBuilding(this.unlocked);
    }
  }

  // ---------------------------------------------------------------- one picture

  // Everything that will be visible is gathered in `view`, then handed to the renderer.
  paint(dt) {
    const { kick, world, renderer, time, ballSpot } = this;
    const inTitle = this.phase === 'title' || this.phase === 'wipe';
    const words = this.features(inTitle ? 12 : this.unlocked);
    const view = {
      on: words.on,
      pitch: words.pitch,
      look: words.count === 0 ? UGLY_LOOK : words.on.cast ? LOOKS.tv : LOOKS.dev,
      clock: this.clock,
      cam: null,
      labels: [],
      people: { both: inTitle }, // what World.pose() wants to know
      scene: {
        time,
        hype: 0.3,
        goalTime: -1,
        wave: [0, 0, 999, 1],
        waveOn: [0, 0, 0, 0],
        xray: 0.3,
        lines: [],
        shadowArea: [ballSpot[0] * 0.5, (ballSpot[2] + 1) / 2, 1 / Math.max(15.5, ballSpot[2] / 2 + 3.5), 0],
      },
    };
    if (this.phase !== 'film') this.addPlay(view);
    else if (!this.addFilm(view, dt)) {
      this.endFilm();
      return this.paint(0);
    }
    this.makeRoomForWordList(view, dt);
    this.addShake(view, dt);
    if (this.comparing && this.phase !== 'title' && this.unlocked) showBefore(view);

    // a film can show people differently from how the kick was set up
    const { scene, on, look, pitch, cam } = view;
    const { setup } = kick;
    const setupOn = setup.on;
    setup.on = on;
    Object.assign(scene, world.pose(view.clock, on, view.people));
    setup.on = setupOn;
    if (world.net.dirty) {
      renderer.uploadNet(world.net.pos);
      world.net.dirty = false;
    }
    const pos = view.ballLift ? add(kick.pos, [0, view.ballLift, 0]) : kick.pos;
    Object.assign(scene, {
      pitch,
      ball: { pos, rot: kick.rot, squash: view.squash },
      particles: this.particles.step(dt),
      frame: this.frameCount,
      press: [pos[0], pos[2], 0.2, pos[1] < 0.16 ? 0.85 : 0], // the ball pushes the grass down
      wind: reducedMotion ? 0.03 : 0.11,
    });
    this.camera = cam;
    if (inTitle) this.renderSplit(scene, cam, dt);
    else renderer.render(scene, [{ look, pitch, x0: 0, x1: 1 }], cam);
    this.page.showLabels(view.labels);
    this.aim.draw();
  }

  // The normal view: behind the ball, and after it once it flies.
  addPlay(view) {
    const { kick, phase } = this;
    const { on, scene } = view;
    const waiting = phase === 'aim' || phase === 'run';
    const flying = phase === 'flight' || phase === 'after';
    if (phase === 'title' || phase === 'wipe') view.cam = this.titleShot();
    else view.cam = this.followBall(flying ? smoothstep(0, 1.1, this.clock) : 0);

    scene.hype = phase === 'aim' ? 0.28 : phase === 'run' ? 0.5 : 0.75;
    scene.goalTime = this.celebrating && phase === 'menu' ? 1.5 : this.sinceGoal(on);
    if (phase === 'aim') view.labels = this.aim.preview(scene.lines);
    if (flying && this.unlocked) this.addTrail(scene.lines);
    if (on.cast && phase !== 'title') {
      // WORD 12 · Broadcast Camera: focus on the wall while you aim, then on the ball
      const focus = waiting ? 17 : Math.max(6, distance(view.cam.o, kick.pos));
      view.cam.dof = { f: focus, K: waiting ? 16 : 34, mx: 9 };
    }
  }

  // share: 0 is behind the ball, 1 is as far after it as the camera goes
  followBall(share) {
    const { homeCam: home, time } = this;
    const [x, y, z] = this.kick.pos;
    const moving = reducedMotion ? 0 : 1;
    const breath = [Math.sin(time * 0.7) * 0.05 * moving, Math.sin(time * 0.9 + 1) * 0.03 * moving, 0];
    const arriving = 1 - easeOut((time - (this.arriveTime ?? -9)) / 0.9);
    const back = normalize(sub(home.o, home.at));
    const lean = [((this.pointerX ?? 0.5) - 0.5) * 0.5 * moving, 0, 0]; // a little depth from moving the mouse
    const towardsBall = [
      mix(home.at[0], x, 0.35),
      mix(home.at[1], Math.max(y, 1.2), 0.35),
      Math.min(home.at[2], Math.max(z, 0)),
    ];
    return {
      o: add(add(add(home.o, breath), back, arriving * 1.6 - share * 3.2), lean),
      at: add(mixVec(home.at, towardsBall, share), breath, 0.4),
      fov: home.fov * mix(1, 0.86, share),
    };
  }

  // Follows the kicker on the title screen, then moves behind the ball while the split line slides away.
  titleShot() {
    const { tmpPose2, clips } = this.world;
    const [x, , z] = clips.kick.at(clamp(this.clock, -2.2, 0.9), tmpPose2).r;
    const kicker = [FIRST_SPOT[0] + x, 0, FIRST_SPOT[2] + z];
    const seen = (this.titleTarget ||= kicker.slice());
    const step = 1 - Math.exp(-(this.dt || 0.016) * 3);
    for (const i of [0, 2]) seen[i] += (kicker[i] - seen[i]) * step;
    const cam = titleCamera(this.aspect, this.time, seen);
    if (this.phase === 'title') return cam;
    const u = easeInOut((this.time - this.leaveTime) / 0.85);
    const { o, at, fov } = aimCamera(this.aspect, FIRST_SPOT);
    return { o: mixVec(cam.o, o, u), at: mixVec(cam.at, at, u), fov: mix(cam.fov, fov, u) };
  }

  // A fading line behind the ball
  addTrail(lines) {
    const { path } = this.kick;
    const n = path.length;
    const strength = 0.5 * (1 - smoothstep(0, 0.5, this.phase === 'after' ? this.afterTime : 0));
    const width = age => 0.035 * (1 - age / 28);
    for (let i = Math.max(1, n - 26); i < n; i++) {
      const age = n - i;
      addLine(
        lines,
        path[i - 1],
        path[i],
        width(age),
        [0.8, 0.95, 1.3],
        strength * (1 - age / 26),
        width(age - 1),
      );
    }
  }

  // Seconds since the goal, for the crowd. Before word 12 there is no crowd.
  sinceGoal(on) {
    return on.cast && this.kick.result === 'goal' ? this.kick.clock - this.kick.doneAt : -1;
  }

  // One moment of an unlock film or a replay; films.js explains the fields. Returns false when it is over.
  addFilm(view, dt) {
    const { kick, film, filmWord } = this;
    const { on, scene, people } = view;
    this.filmTime += dt;
    const u = this.filmTime;
    if (u >= film.seconds) return false;
    view.clock = film.at(u).clock;
    if (view.clock > 0) kick.advanceTo(view.clock);
    else if (filmWord) kick.clock = -0.001;
    if (filmWord) kick.setup.idle = u;
    const shot = film.at(u); // asked again, now that the ball is where it should be
    this.playEvents();
    for (const [when, name, volume] of shot.sounds || []) {
      if (u < when || this.filmSounds[when]) continue;
      this.filmSounds[when] = true;
      this.sound.play(name, volume);
    }

    view.cam = shot.cam;
    view.labels = shot.labels || [];
    view.squash = shot.squash;
    view.ballLift = shot.ballY;
    for (const word of ['lock', 'ik', 'warp']) if (shot[word] !== undefined) on[word] = shot[word];
    for (const key of ['gaze', 'show', 'cel', 'celAt', 'cut', 'cutColor']) people[key] = shot[key];
    for (const key of ['xray', 'wave', 'shadowArea', 'lines']) if (shot[key]) scene[key] = shot[key];
    if (shot.waveOn) scene.waveOn = [...shot.waveOn, 0];
    if (shot.cut != null) {
      scene.boxCut = shot.cut;
      scene.boxCutColor = shot.cutColor;
    }
    scene.fade = shot.black;
    scene.hype = shot.hype ?? (filmWord ? 0.3 : 0.8);
    scene.goalTime = shot.goalTime ?? this.sinceGoal(on);
    if (shot.lampsOn) view.look = floodlightsComingOn(view.look, shot.lampsOn, u);
    if (shot.hideCard) $('#card').classList.remove('in');
    $('#caption').classList.toggle('in', !!shot.caption && filmWord === 12);
    return true;
  }

  // With the word list open, slide the picture into the part of the screen that is still free.
  makeRoomForWordList(view, dt) {
    const open = document.body.classList.contains('panel') && this.phase !== 'title' ? 1 : 0;
    this.pan += (open - this.pan) * (1 - Math.exp(-dt * 7));
    if (this.pan <= 0.003) return;
    const { cam } = view;
    const narrow = this.vw < 760; // on phones the list comes up from below, otherwise from the right
    const wider = narrow ? mix(1, 1.75, this.pan) : mix(1, 1.12, this.pan);
    const dx = narrow ? 0 : (400 / this.vw) * this.pan;
    const dy = narrow ? 0.6 * this.pan : 0;
    const ty = Math.tan(radians(cam.fov / 2)) * wider;
    const forward = normalize(sub(cam.at, cam.o));
    const right = normalize(cross(forward, [0, 1, 0]));
    const up = cross(right, forward);
    const way = normalize(add(add(forward, right, dx * ty * this.aspect), up, -dy * ty));
    view.cam = {
      ...cam,
      at: add(cam.o, way, distance(cam.o, cam.at)),
      fov: (2 * Math.atan(ty) * 180) / Math.PI,
    };
  }

  addShake(view, dt) {
    if (this.shake <= 0.001 || reducedMotion) return;
    const s = this.shake * 0.035;
    const { cam } = view;
    view.cam = { ...cam, o: add(cam.o, [Math.sin(this.time * 71) * s, Math.sin(this.time * 83 + 1) * s, 0]) };
    this.shake *= Math.exp(-dt * 7);
  }

  // The title: box men on the left, the finished game on the right, the line between them following the kicker and the
  // mouse. When you press Play it slides off the screen.
  renderSplit(scene, cam, dt) {
    const { renderer, time } = this;
    renderer.setFrame(scene, LOOKS.tv, cam); // so that project() knows this camera
    const [x, , z] = this.titleTarget;
    let line = clamp(this.project([x, 1.1, z])[0] / this.vw - 0.012, 0.2, 0.85) + 0.02 * Math.sin(time * 0.5);
    if (this.pointerX !== null && matchMedia('(hover: hover)').matches) line = mix(line, this.pointerX, 0.5);
    this.split ??= line;
    this.split += (line - this.split) * (1 - Math.exp(-dt * 5));
    let at = this.split;
    if (this.phase === 'wipe') {
      const toBoxMen = this.leavingTo === 'build' && this.unlocked === 0;
      at = mix(at, toBoxMen ? 1 : 0, easeInOut((time - this.leaveTime) / 0.8));
    }
    $('#split').style.transform = `translateX(${at * this.vw}px)`;
    renderer.render(
      scene,
      [
        { look: UGLY_LOOK, pitch: FLAT_PITCH, x0: 0, x1: at, people: false },
        { look: LOOKS.tv, pitch: scene.pitch, x0: at, x1: 1, boxes: false },
      ],
      cam,
    );
  }

  // ---------------------------------------------------------------- between screen and pitch

  // Point in the stadium -> [x, y] on the screen, and how far in front of the camera it is
  project(point) {
    const { o, r, u, f, tx, ty } = this.renderer.camera;
    const way = sub(point, o);
    const depth = dot(way, f);
    return [
      ((dot(way, r) / (depth * tx)) * 0.5 + 0.5) * this.vw,
      (0.5 - (dot(way, u) / (depth * ty)) * 0.5) * this.vh,
      depth,
    ];
  }

  // Point on the screen -> the point on the goal line behind it, or null if there is none
  pointOnGoal(x, y) {
    const { o, r, u, f, tx, ty } = this.renderer.camera;
    const nx = (x / this.vw) * 2 - 1;
    const ny = 1 - (y / this.vh) * 2;
    const way = add(add(f, r, nx * tx), u, ny * ty);
    const t = -o[2] / way[2];
    if (!(t > 0)) return null;
    return [clamp(o[0] + way[0] * t, -8, 8), clamp(o[1] + way[1] * t, BALL_RADIUS, 6), 0];
  }
}

// "Hold to see before": the same moment without any words
function showBefore(view) {
  view.on = { ...NO_WORDS };
  view.pitch = FLAT_PITCH;
  view.look = UGLY_LOOK;
  view.people = {};
  view.labels = [];
  view.scene.waveOn = [0, 0, 0, 0];
  view.scene.boxCut = undefined;
  view.cam = { ...view.cam, dof: null };
}

// WORD 12 · Broadcast Camera: the floodlights come on one after the other. power[i] goes from 0 to 1, with a flash.
function floodlightsComingOn(look, power, u) {
  const lit = power.reduce((sum, p) => sum + Math.min(p, 1), 0) / 4;
  const ambient = name => look[name].map((v, i) => mix(LOOKS.dev[name][i] * 0.4, v, lit));
  return {
    ...look,
    lampsOn: power,
    lamp: [...look.lamp.slice(0, 4).map((l, i) => l * power[i]), look.lamp[4] * Math.min(1, power[2])],
    led: look.led * smoothstep(1.1, 1.3, u),
    crowd: 1,
    ambientUp: ambient('ambientUp'),
    ambientDown: ambient('ambientDown'),
    ambientSide: ambient('ambientSide'),
  };
}

const game = new Game();
window.G = game; // so you can look around from the browser's console
game.start().catch(error => {
  console.error(error);
  $('#load').classList.remove('gone');
  $('#load').innerHTML = '<p>Something went wrong while loading. Reload to try again.</p>';
});
