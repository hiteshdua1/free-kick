// Small things that fly: grass and soil from under the boot, and confetti.
import { add, mix, normalize, quatAxisAngle, radians } from './math.js';

const tumble = random => normalize([random() - 0.5, random() - 0.5, random() - 0.5]);

export class Particles {
  list = [];

  clear() {
    this.list = [];
  }

  // 60 blades of grass and 30 crumbs of soil, thrown roughly the way the ball went
  turf([x, , z], ballVelocity, random) {
    const way = normalize(ballVelocity);
    for (let i = 0; i < 90; i++) {
      const isGrass = i < 60;
      const sideways = (random() + random() - 1) * 1.5;
      const up = radians(18 + 50 * random());
      const speed = (0.6 + 3.4 * random() * random()) * (isGrass ? 1 : 0.7);
      const c = Math.cos(sideways);
      const s = Math.sin(sideways);
      this.list.push({
        pos: [x + (random() - 0.5) * 0.14, 0.02, z + 0.06 + (random() - 0.5) * 0.14],
        vel: [
          (way[0] * c - way[2] * s) * Math.cos(up) * speed,
          Math.sin(up) * speed,
          (way[2] * c + way[0] * s) * Math.cos(up) * speed,
        ],
        spin: (random() - 0.5) * 40,
        axis: tumble(random),
        angle: random() * 6,
        size: isGrass ? 0.0035 + 0.002 * random() : 0.003 + 0.004 * random(),
        long: isGrass ? 2 + 2.5 * random() : 1,
        color: isGrass ? [0.034 + 0.03 * random(), 0.085 + 0.045 * random(), 0.012] : [0.03, 0.018, 0.009],
        air: isGrass ? 2.6 : 1.2, // how quickly the air slows it down
        life: 1.6,
        age: 0,
      });
    }
  }

  confetti() {
    const { random } = Math;
    const white = [0.9, 0.92, 1];
    const blue = [0.08, 0.22, 1.2];
    for (let i = 0; i < 260; i++)
      this.list.push({
        pos: [(random() - 0.5) * 26, 7 + 9 * random(), -3 + 26 * random()],
        vel: [(random() - 0.5) * 2, -0.6 - random(), (random() - 0.5) * 2],
        spin: (random() - 0.5) * 14,
        axis: tumble(random),
        angle: random() * 6,
        size: 0.035 + 0.02 * random(),
        long: 1.6,
        color: i % 3 === 1 ? blue : white,
        air: 2.4,
        life: 9,
        age: 0,
        floats: true,
      });
  }

  // Moves everything on, and returns one row of numbers per particle for the renderer
  step(dt) {
    this.list = this.list.filter(p => {
      p.age += dt;
      if (p.age > p.life || (p.pos[1] < 0.004 && !p.floats)) return false;
      const slow = Math.exp(-p.air * dt);
      p.vel[0] *= slow;
      p.vel[2] *= slow;
      p.vel[1] = p.floats ? mix(-1.1, p.vel[1], slow) : p.vel[1] * slow - 9.81 * dt;
      if (p.pos[1] > 0.01) {
        p.pos = add(p.pos, p.vel, dt);
        if (p.floats) p.pos[0] += Math.sin(p.age * 3 + p.angle) * 0.4 * dt;
        p.angle += p.spin * dt;
      }
      return true;
    });
    return this.list.map(p => [...p.pos, p.size, ...quatAxisAngle(p.axis, p.angle), ...p.color, p.long]);
  }
}
