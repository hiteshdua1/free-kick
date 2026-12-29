// Turns the line you draw into a shot.
//   where it ends         where the ball should cross the goal line
//   how much it curves    how much the ball bends (word 9)
//   how fast you draw     how hard he hits it (word 8)
// It also reads the keyboard, and draws the blue path on the pitch, your line, and the finger that shows new players
// what to do.
import { addCircle, addLine, WHITE } from './films.js';
import { $ } from './page.js';
import { add, clamp, easeInOut, mix, mixVec, smoothstep } from './math.js';
import { BALL_RADIUS, solveShot, traceShot } from './physics.js';

export const PLAIN_SPEED = 23.5; // meters per second, for every shot until word 8 is unlocked

const KEYS = {
  // left or right, up or down, bend
  ArrowLeft: [-1, 0, 0],
  ArrowRight: [1, 0, 0],
  ArrowUp: [0, 1, 0],
  ArrowDown: [0, -1, 0],
  a: [0, 0, -1],
  d: [0, 0, 1],
  q: [0, 0, -1],
  e: [0, 0, 1],
};

export class Aim {
  constructor(game) {
    this.game = game;
    this.canvas = $('#ink');
    this.ctx = this.canvas.getContext('2d');
    this.stroke = null; // the line being drawn: { points: [[x, y, time], ...], pointer, startedAt, lift }
    this.keyboard = null; // or the keys: { target, curve, held, chargingSince }
    this.fading = null; // the line that was just drawn
    this.showHand = false;
    this.listenToPointer();
    this.listenToKeys();
  }

  reset() {
    this.stroke = null;
    this.keyboard = null;
  }

  resize(width, height, density) {
    this.canvas.width = width * density;
    this.canvas.height = height * density;
    this.ctx.setTransform(density, 0, 0, density, 0, 0);
  }

  // ---------------------------------------------------------------- mouse and touch

  listenToPointer() {
    const { game, canvas } = this;
    const point = e => [e.clientX, e.clientY, performance.now()];

    addEventListener('pointermove', e => (game.pointerX = e.clientX / game.vw));

    canvas.addEventListener('pointerdown', e => {
      game.sound.start(); // browsers only allow sound after a click or a tap
      if (game.skip()) return;
      const listCoversPitch = document.body.classList.contains('panel') && innerWidth < 760;
      if (game.phase !== 'aim' || listCoversPitch) return;
      try {
        canvas.setPointerCapture(e.pointerId);
      } catch {}
      this.stroke = {
        points: [point(e)],
        pointer: e.pointerId,
        startedAt: 0,
        lift: e.pointerType === 'touch' ? 46 : 0, // aim above the finger, or it would hide the goal
      };
      this.keyboard = null;
      this.showHand = false;
    });

    canvas.addEventListener('pointermove', e => {
      const { stroke } = this;
      if (!stroke || stroke.pointer !== e.pointerId) return;
      const { points } = stroke;
      const events = e.getCoalescedEvents ? e.getCoalescedEvents() : [];
      for (const event of events.length ? events : [e]) {
        const p = point(event);
        const [x, y] = points[points.length - 1];
        if (Math.hypot(p[0] - x, p[1] - y) >= 2) points.push(p);
      }
      const [x, y] = points[0];
      if (!stroke.startedAt && Math.hypot(e.clientX - x, e.clientY - y) > 10)
        stroke.startedAt = performance.now();
    });

    const finish = e => {
      const { stroke } = this;
      if (!stroke || stroke.pointer !== e.pointerId) return;
      this.stroke = null;
      if (game.phase !== 'aim') return;
      const shot = this.readStroke(stroke);
      if (e.type === 'pointercancel' || !shot || !shot.ok) {
        this.showHand = game.stats.shots < 1;
        return;
      }
      this.fading = { ...stroke, since: game.time };
      if (Math.abs(shot.curve) > 0.3) this.hasBent = true;
      game.shoot(shot);
    };
    canvas.addEventListener('pointerup', finish);
    canvas.addEventListener('pointercancel', finish);
  }

  // Line on the screen -> { target, curve, speed, ok }. ok is false while the line is too short or does not go forward.
  readStroke(stroke) {
    const { game } = this;
    const { points, lift, startedAt } = stroke;
    if (points.length < 3) return null;
    const first = points[0];
    const last = points[points.length - 1];
    const target = game.pointOnGoal(last[0], last[1] - lift);
    if (!target) return null;

    // Bend: the area between the line and the straight way from its start to its end. A shaky hand cancels itself out,
    // and a bend that is too small to be meant counts as none.
    const long = Math.hypot(last[0] - first[0], last[1] - first[1]);
    const ux = (last[0] - first[0]) / (long || 1);
    const uy = (last[1] - first[1]) / (long || 1);
    let area = 0;
    let lastAlong = 0;
    let lastAside = 0;
    for (const [px, py] of points) {
      const x = px - first[0];
      const y = py - first[1];
      const along = x * ux + y * uy;
      const aside = -x * uy + y * ux;
      area += ((aside + lastAside) / 2) * (along - lastAlong);
      lastAlong = along;
      lastAside = aside;
    }
    const bow = (1.5 * area) / (long * long || 1) / 0.17;
    const curve = Math.abs(bow) < 0.1 ? 0 : clamp(bow - Math.sign(bow) * 0.1, -1, 1);

    // Speed: 34.5 m/s for a flick, down to 18.5 m/s for a slow line
    const drawing = this.stroke === stroke;
    const now = drawing ? performance.now() : last[2];
    const seconds = startedAt ? (now - startedAt) / 1000 : drawing ? 0 : 0.2;
    const speed = mix(18.5, 34.5, Math.exp(-Math.max(0, Math.max(seconds, 0.1) - 0.16) / 0.62));

    const [, ballY] = game.project(game.ballSpot);
    return { target, curve, speed, ok: long > 46 && last[1] - lift < ballY - 26 };
  }

  // ---------------------------------------------------------------- keyboard

  listenToKeys() {
    const { game } = this;
    addEventListener('keydown', e => {
      const { key } = e;
      const confirms = key === ' ' || key === 'Enter';
      if (confirms && e.target.closest?.('button,a,[role=switch]')) return; // that button is meant, not the game
      if (key === 'Escape') {
        game.page.toggleSheet('#words', false);
        this.keyboard = null;
        return;
      }
      if (confirms && game.phase === 'title') {
        e.preventDefault();
        $('#play').click();
        return;
      }
      if (confirms && game.phase === 'film') {
        if (game.skip()) e.preventDefault();
        return;
      }
      if (game.phase !== 'aim' || !(KEYS[key] || key === ' ')) return;
      e.preventDefault();
      game.sound.start();
      if (!this.keyboard && !this.toldKeys) {
        this.toldKeys = true;
        game.page.toast('Arrows aim, A and D bend, hold Space to kick');
      }
      this.keyboard ||= { target: [this.farSide() * 2, 1.6, 0], curve: 0, held: {}, chargingSince: 0 };
      this.showHand = false;
      if (KEYS[key]) this.keyboard.held[key] = KEYS[key];
      else this.keyboard.chargingSince ||= game.time;
    });
    addEventListener('keyup', e => {
      const keys = this.keyboard;
      if (!keys) return;
      delete keys.held[e.key];
      if (e.key !== ' ' || !keys.chargingSince) return;
      const { target, curve } = keys;
      const speed = this.keyboardSpeed();
      this.keyboard = null;
      if (game.phase === 'aim') game.shoot({ target, curve, speed });
    });
  }

  // Swings between soft and hard for as long as Space is held
  keyboardSpeed() {
    const u = ((this.game.time - this.keyboard.chargingSince) / 1.1) % 2;
    return mix(19, 34, u < 1 ? u : 2 - u);
  }

  // Which side of the goal is further away from the ball? -1 is left, 1 is right
  farSide() {
    return Math.sign(-this.game.ballSpot[0] || 1);
  }

  // ---------------------------------------------------------------- what you see while you aim

  currentShot() {
    if (this.stroke && this.stroke.points.length > 2) {
      const shot = this.readStroke(this.stroke);
      return shot && shot.ok ? shot : null;
    }
    const keys = this.keyboard;
    if (!keys) return null;
    const { dt } = this.game;
    for (const [x, y, bend] of Object.values(keys.held)) {
      keys.curve = clamp(keys.curve + bend * dt * 1.4, -1, 1);
      keys.target = [
        clamp(keys.target[0] + x * dt * 3.2, -4.6, 4.6),
        clamp(keys.target[1] + y * dt * 2.2, BALL_RADIUS, 3.4),
        0,
      ];
    }
    return { target: keys.target, curve: keys.curve, speed: keys.chargingSince ? this.keyboardSpeed() : 27 };
  }

  // Adds the path of the ball and a target ring to `lines`, and returns the label with the speed.
  // The path stops halfway: the end is for you to judge.
  preview(lines) {
    const { game } = this;
    const shot = this.currentShot();
    if (!shot) return [];
    const { on } = game.setup;
    const [x, y] = shot.target;
    const speed = on.impulse ? shot.speed : PLAIN_SPEED;
    const { vel, spin } = solveShot(game.ballSpot, shot.target, speed, on.magnus ? shot.curve : 0);
    const { path } = traceShot(game.ballSpot, vel, spin, 0, 3, 3);

    const shown = Math.max(3, Math.floor(path.length * (game.mode === 'free' ? 0.42 : 0.66)));
    const color = on.impulse
      ? mixVec([0.12, 0.55, 1.5], [1.7, 0.3, 0.1], smoothstep(26, 34, speed)) // blue is soft, red is hard
      : [0.16, 0.42, 1.55];
    for (let i = 1; i < shown; i++)
      addLine(lines, path[i - 1], path[i], 0.02, color, 0.95 * (1 - (i / shown) ** 2.2));

    const center = [x, y, 0.03];
    const onTarget = Math.abs(x) < 3.6 && y < 2.4;
    const ringColor = onTarget ? WHITE : [1.4, 0.25, 0.2];
    addCircle(lines, center, 0.19, 0.013, ringColor, 0.95, [0, 0, 1], 36);
    addCircle(lines, center, 0.055, 0.016, ringColor, 0.95, [0, 0, 1], 16);
    if (!on.impulse) return [];
    return [
      { at: add(center, [0.36, 0.22, 0]), name: '', value: Math.round(speed * 3.6) + ' km/h', alpha: 1 },
    ];
  }

  // Your own line, on a flat canvas above the 3D picture
  draw() {
    const { ctx, game, stroke, fading } = this;
    if (!stroke && !fading && !this.showHand && !this.drewSomething) return;
    ctx.clearRect(0, 0, game.vw, game.vh);
    ctx.lineCap = ctx.lineJoin = 'round';
    this.drewSomething = false;
    if (stroke) this.drawStroke(stroke, 0.75);
    if (fading) {
      const left = 1 - (game.time - fading.since) / 0.45;
      if (left > 0) this.drawStroke(fading, left * 0.75);
      else this.fading = null;
      this.drewSomething = true;
    }
    if (this.showHand && game.phase === 'aim' && !this.keyboard && game.aimTime > 0.6)
      this.drawHand((game.aimTime - 0.6) % 2.4);
  }

  drawStroke({ points, lift }, alpha) {
    if (points.length < 3) return;
    this.drawGlowingLine(
      points.map(([x, y], i) => [x, y - lift * clamp(i / 6)]),
      [
        [14, '91,140,255', 0.16 * alpha],
        [6, '150,185,255', 0.55 * alpha],
        [2.4, '255,255,255', 0.95 * alpha],
      ],
    );
  }

  // A finger that draws a line from the ball to the goal, over and over. From word 9 on it draws a bent one.
  drawHand(t) {
    const { ctx, game } = this;
    const side = this.farSide();
    const { magnus } = game.setup.on;
    const from = game.project(game.ballSpot);
    const to = game.project(magnus ? [2.7 * side, 1.9, 0] : [2.4 * side, 1.6, 0]);
    const bow = magnus ? 0.16 * Math.hypot(to[0] - from[0], to[1] - from[1]) : 0;
    const at = s => [mix(from[0], to[0], s) + bow * side * 4 * s * (1 - s), mix(from[1], to[1], s)];

    const u = t / 2.4;
    const drawn = easeInOut(clamp(u / 0.5));
    const alpha = 1 - smoothstep(0.62, 0.85, u);
    this.drawGlowingLine(
      Array.from({ length: 31 }, (_, i) => at((drawn * i) / 30)),
      [
        [12, '91,140,255', 0.18 * alpha],
        [3, '255,255,255', 0.9 * alpha],
      ],
    );
    ctx.beginPath();
    ctx.arc(...at(drawn), 15, 0, 7);
    ctx.fillStyle = `rgba(255,255,255,${0.28 * alpha})`;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = `rgba(255,255,255,${0.95 * alpha})`;
    ctx.stroke();
  }

  drawGlowingLine(points, layers) {
    const { ctx } = this;
    ctx.beginPath();
    points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    for (const [width, color, alpha] of layers) {
      ctx.lineWidth = width;
      ctx.strokeStyle = `rgba(${color},${alpha})`;
      ctx.stroke();
    }
    this.drewSomething = true;
  }
}
