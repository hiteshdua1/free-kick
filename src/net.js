// WORD 11 · Cloth Simulation
// The net is about 4,000 knots joined by 8,000 cords. Every step does two things: let each knot fall freely, then go through
// the cords one by one and pull any that got too long back to length, moving both ends. Done often enough, that
// behaves like a net. The ball is part of the same loop: a cord that touches it is pushed away, and pushes back.
// The method is called position-based dynamics (Müller and others, 2007; Macklin and others, 2016).
export class Net {
  constructor(numbers, data) {
    this.count = data.nv;
    this.rest = new Float32Array(numbers, data.rest, data.nv * 3).slice(); // where each knot hangs when nothing happens
    this.edges = new Uint16Array(numbers, data.e, data.ne * 2).slice(); // the two knots of each cord
    this.edgeCount = data.ne;
    const tied = new Uint8Array(numbers, data.pin, data.nv); // knots fixed to the goal frame or the ground
    this.invMass = Float32Array.from(tied, t => (t ? 0 : 1 / 0.0035)); // 0 means it cannot move
    this.restLength = new Float32Array(data.ne);
    const { rest, edges } = this;
    for (let e = 0; e < data.ne; e++) {
      const p = edges[e * 2] * 3;
      const q = edges[e * 2 + 1] * 3;
      this.restLength[e] =
        Math.hypot(rest[p] - rest[q], rest[p + 1] - rest[q + 1], rest[p + 2] - rest[q + 2]) * 1.012; // a bit of slack
    }
    this.pos = rest.slice();
    this.vel = new Float32Array(rest.length);
    this.prev = new Float32Array(rest.length);
    this.awake = 0; // seconds of movement left; a still net costs nothing
    this.dirty = true; // the picture needs the new positions
  }

  reset() {
    if (this.awake > 0 || this.moved) {
      this.pos.set(this.rest);
      this.vel.fill(0);
      this.dirty = true;
    }
    this.awake = 0;
    this.moved = false;
  }

  // Shakes the knots within `radius` of a point, for a ball that hits the post.
  push(point, radius, velocity) {
    const { pos, vel } = this;
    for (let i = 0; i < this.count; i++) {
      if (!this.invMass[i]) continue;
      const k = i * 3;
      const far = Math.hypot(pos[k] - point[0], pos[k + 1] - point[1], pos[k + 2] - point[2]);
      if (far >= radius) continue;
      const amount = (1 - far / radius) ** 2;
      vel[k] += velocity[0] * amount;
      vel[k + 1] += velocity[1] * amount;
      vel[k + 2] += velocity[2] * amount;
    }
    this.awake = Math.max(this.awake, 2.5);
    this.moved = true;
  }

  // ball: { pos, vel, radius, mass }, moved together with the net, or null when it is somewhere else
  step(dt, ball) {
    if (this.awake <= 0 && !ball) return;
    this.awake -= dt;
    this.moved = this.dirty = true;
    const { pos, vel, prev, edges, restLength, invMass, edgeCount, count } = this;
    prev.set(pos);

    // 1. everything falls
    const fall = 9.81 * dt;
    const damping = Math.pow(0.9915, dt * 960);
    let ballX, ballY, ballZ, startX, startY, startZ;
    if (ball) {
      [startX, startY, startZ] = ball.pos;
      ball.vel[1] -= fall;
      ballX = startX + ball.vel[0] * dt;
      ballY = startY + ball.vel[1] * dt;
      ballZ = startZ + ball.vel[2] * dt;
    }
    for (let i = 0, k = 0; i < count; i++, k += 3) {
      if (!invMass[i]) continue;
      vel[k + 1] -= fall;
      vel[k] *= damping;
      vel[k + 1] *= damping;
      vel[k + 2] *= damping;
      pos[k] += vel[k] * dt;
      pos[k + 1] += vel[k + 1] * dt;
      pos[k + 2] += vel[k + 2] * dt;
    }

    // 2. cord by cord: back to length, then off the ball
    const give = 3e-7 / (dt * dt); // how stretchy the cord is
    const ballInvMass = ball ? 1 / ball.mass : 0;
    const ballRadius = ball ? ball.radius : 0;
    let touched = false;
    for (let e = 0; e < edgeCount; e++) {
      const i = edges[e * 2];
      const j = edges[e * 2 + 1];
      const wi = invMass[i];
      const wj = invMass[j];
      const p = i * 3;
      const q = j * 3;
      let dx = pos[p] - pos[q];
      let dy = pos[p + 1] - pos[q + 1];
      let dz = pos[p + 2] - pos[q + 2];
      const lengthSq = dx * dx + dy * dy + dz * dz;
      const rest = restLength[e];
      if (lengthSq > rest * rest && wi + wj > 0) {
        // too long. Shorter is fine: a cord can hang loose
        const length = Math.sqrt(lengthSq);
        const s = -(length - rest) / (wi + wj + give) / length;
        pos[p] += wi * s * dx;
        pos[p + 1] += wi * s * dy;
        pos[p + 2] += wi * s * dz;
        pos[q] -= wj * s * dx;
        pos[q + 1] -= wj * s * dy;
        pos[q + 2] -= wj * s * dz;
      }
      if (!ball) continue;

      const ax = pos[p];
      const ay = pos[p + 1];
      const az = pos[p + 2];
      const toX = ballX - ax;
      const toY = ballY - ay;
      const toZ = ballZ - az;
      if (toX > 0.3 || toX < -0.3 || toY > 0.3 || toY < -0.3 || toZ > 0.3 || toZ < -0.3) continue;
      dx = pos[q] - ax;
      dy = pos[q + 1] - ay;
      dz = pos[q + 2] - az;
      let t = (toX * dx + toY * dy + toZ * dz) / (dx * dx + dy * dy + dz * dz + 1e-12);
      t = t < 0 ? 0 : t > 1 ? 1 : t; // the point of the cord that is nearest to the ball
      const nx = toX - t * dx;
      const ny = toY - t * dy;
      const nz = toZ - t * dz;
      const far = Math.sqrt(nx * nx + ny * ny + nz * nz);
      if (far >= ballRadius || far <= 1e-6) continue;
      touched = true;
      const u = 1 - t;
      const s = (ballRadius - far) / (wi * u * u + wj * t * t + ballInvMass) / far;
      ballX += ballInvMass * s * nx;
      ballY += ballInvMass * s * ny;
      ballZ += ballInvMass * s * nz;
      pos[p] -= wi * u * s * nx;
      pos[p + 1] -= wi * u * s * ny;
      pos[p + 2] -= wi * u * s * nz;
      pos[q] -= wj * t * s * nx;
      pos[q + 1] -= wj * t * s * ny;
      pos[q + 2] -= wj * t * s * nz;
    }

    // 3. how far everything really moved is its new speed
    const perSecond = 1 / dt;
    for (let i = 0, k = 0; i < count; i++, k += 3) {
      if (!invMass[i]) continue;
      if (pos[k + 1] < 0.004) pos[k + 1] = 0.004;
      vel[k] = (pos[k] - prev[k]) * perSecond;
      vel[k + 1] = (pos[k + 1] - prev[k + 1]) * perSecond;
      vel[k + 2] = (pos[k + 2] - prev[k + 2]) * perSecond;
    }
    if (!ball) return;
    const onGround = ballY < 0.11;
    if (onGround) ballY = 0.11;
    ball.vel[0] = (ballX - startX) * perSecond;
    ball.vel[1] = (ballY - startY) * perSecond;
    ball.vel[2] = (ballZ - startZ) * perSecond;
    ball.pos[0] = ballX;
    ball.pos[1] = ballY;
    ball.pos[2] = ballZ;
    if (onGround) {
      ball.vel[0] *= 0.9992;
      ball.vel[2] *= 0.9992;
      if (ball.vel[1] < 0) ball.vel[1] *= -0.45;
    }
    if (touched) this.awake = 2.6;
  }
}
