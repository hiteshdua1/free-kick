// The stadium, built from a few numbers while the page loads: stands, seats, roof, boards, floodlights, goal frame, and a
// place for every spectator. Nothing here is downloaded. Meters; the goal line is z = 0, the far goal is at z = 105.
import { add, cross, normalize, scale, seededRandom, sub } from './math.js';

export const FLOODLIGHTS = [
  [-46, 34, -30],
  [46, 34, -30],
  [46, 34, 96],
  [-46, 34, 96],
];
const HALF_WIDTH = 34;
const FAR_GOAL = 105;
const CORNER_RADIUS = 9;

const CONCRETE = [0.17, 0.175, 0.19, 1]; // the fourth number: how much of the light from the sky reaches it
const SEAT = [0.04, 0.06, 0.135, 1];
const ROOF = [0.3, 0.31, 0.33, 0.7];
const DARK = [0.03, 0.032, 0.04, 1];
const POST = [0.86, 0.87, 0.88, 1];

// ------------------------------------------------------------------------------------------------ building shapes

// Collects corners (place, direction, color: ten numbers) and triangles
export class Mesh {
  verts = [];
  indices = [];
  count = 0;

  corner(place, direction, color) {
    this.verts.push(...place, ...direction, ...color);
    return this.count++;
  }

  quad(a, b, c, d, direction, color) {
    const i = this.corner(a, direction, color);
    this.corner(b, direction, color);
    this.corner(c, direction, color);
    this.corner(d, direction, color);
    this.indices.push(i, i + 1, i + 2, i, i + 2, i + 3);
  }
}

// half: half its size. axes turns it: three directions for its own x, y and z.
export function addBox(mesh, center, half, color, axes) {
  const turned = ([x, y, z]) => (axes ? add(add(scale(axes[0], x), axes[1], y), axes[2], z) : [x, y, z]);
  for (const axis of [0, 1, 2])
    for (const side of [1, -1]) {
      const out = [0, 0, 0];
      const u = [0, 0, 0];
      const v = [0, 0, 0];
      out[axis] = side;
      u[(axis + 1) % 3] = 1;
      v[(axis + 2) % 3] = side;
      const corner = (p, q) =>
        add(center, turned([0, 1, 2].map(k => (out[k] + u[k] * p + v[k] * q) * half[k])));
      mesh.quad(corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1), turned(out), color);
    }
}

function addTube(mesh, from, to, radius, color, sides) {
  const along = normalize(sub(to, from));
  const across = normalize(cross(along, Math.abs(along[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]));
  const other = cross(along, across);
  const first = mesh.count;
  for (let i = 0; i <= sides; i++) {
    const angle = (i / sides) * 2 * Math.PI;
    const out = add(scale(across, Math.cos(angle)), other, Math.sin(angle));
    mesh.corner(add(from, out, radius), out, color);
    mesh.corner(add(to, out, radius), out, color);
  }
  for (let i = 0; i < sides; i++) {
    const k = first + i * 2;
    mesh.indices.push(k, k + 2, k + 1, k + 1, k + 2, k + 3);
  }
}

// The line that every row of seats follows: a rectangle with round corners, `outside` meters away from the pitch.
// Each point is [x, z, and the direction facing away from the pitch].
function outline(outside, pointsPerCorner = 6) {
  const radius = CORNER_RADIUS + outside;
  const x = HALF_WIDTH - CORNER_RADIUS;
  const points = [];
  for (const [centerX, centerZ, start] of [
    [-x, CORNER_RADIUS, 180],
    [x, CORNER_RADIUS, 270],
    [x, FAR_GOAL - CORNER_RADIUS, 0],
    [-x, FAR_GOAL - CORNER_RADIUS, 90],
  ])
    for (let i = 0; i <= pointsPerCorner; i++) {
      const angle = ((start + (90 * i) / pointsPerCorner) * Math.PI) / 180;
      const c = Math.cos(angle);
      const s = Math.sin(angle);
      points.push([centerX + radius * c, centerZ + radius * s, c, s]);
    }
  return points;
}

// Sweeps a line of [distance from the pitch, height] all the way round, like icing around a cake
function sweep(mesh, profile, color) {
  for (let k = 0; k + 1 < profile.length; k++) {
    const [insideDistance, insideY] = profile[k];
    const [outsideDistance, outsideY] = profile[k + 1];
    const inside = outline(insideDistance);
    const outside = outline(outsideDistance);
    for (let i = 0; i < inside.length; i++) {
      const j = (i + 1) % inside.length;
      const a = [inside[i][0], insideY, inside[i][1]];
      const b = [inside[j][0], insideY, inside[j][1]];
      const c = [outside[j][0], outsideY, outside[j][1]];
      const d = [outside[i][0], outsideY, outside[i][1]];
      // surfaces face up, walls face the pitch
      let direction = normalize(cross(sub(b, a), sub(d, a)));
      const [x, y, z] = direction;
      const isWall = Math.abs(y) < 0.01;
      const facesAway = x * inside[i][2] + z * inside[i][3] > 0;
      if (y < -0.01 || (isWall && facesAway)) direction = scale(direction, -1);
      mesh.quad(a, b, c, d, direction, color);
    }
  }
}

// ------------------------------------------------------------------------------------------------ stands and roof

// [distance from the pitch, height] of all 54 rows
const LOWER_TIER = Array.from({ length: 27 }, (_, i) => [7.6 + 0.8 * i, 1.35 + 0.43 * i]);
const UPPER_TIER = Array.from({ length: 27 }, (_, i) => [23.5 + 0.78 * i, 16.2 + 0.6 * i]);

export function bowl() {
  const mesh = new Mesh();
  const wall = (from, to, color) => sweep(mesh, [from, to], color);
  wall([6.9, 0], [6.9, 1.35], DARK);
  for (const tier of [LOWER_TIER, UPPER_TIER]) {
    const steps = tier.flatMap(([d, y]) => [
      [d - 0.4, y],
      [d + 0.4, y],
    ]);
    const [lastD, lastY] = tier[tier.length - 1];
    sweep(mesh, [...steps, [lastD + 0.4, lastY + 1.2]], CONCRETE);
    for (const [d, y] of tier) wall([d + 0.26, y + 0.4], [d + 0.34, y + 0.86], SEAT);
  }
  // front of the upper tier
  wall([22.9, 13.2], [22.9, 16.2], DARK);
  wall([22.9, 16.2], [23.1, 17.2], ROOF);
  wall([29, 13.2], [22.9, 13.2], DARK);
  // back wall and roof
  wall([46, 33], [46, 41], DARK);
  wall([46.5, 41], [15.5, 37.2], ROOF);
  wall([15.5, 37.2], [15.5, 38.6], ROOF);
  wall([15.5, 38.6], [46.5, 42.4], DARK);
  // the backs of the advertising boards
  for (const [[ax, az], [bx, bz], [nx, nz]] of BOARD_LINES) {
    const halfX = nx ? 0.1 : Math.abs(ax - bx) / 2 + 0.02;
    const halfZ = nz ? 0.1 : Math.abs(az - bz) / 2 + 0.02;
    addBox(mesh, [(ax + bx) / 2 - nx * 0.12, 0.5, (az + bz) / 2 - nz * 0.12], [halfX, 0.5, halfZ], DARK);
  }
  return mesh;
}

// ------------------------------------------------------------------------------------------------ boards, lamps, goal

// from, to, and the direction they face, all as [x, z]
const BOARD_LINES = [
  [
    [-30, -5.2],
    [30, -5.2],
    [0, 1],
  ],
  [
    [38.6, 0],
    [38.6, 105],
    [-1, 0],
  ],
  [
    [-38.6, 105],
    [-38.6, 0],
    [1, 0],
  ],
  [
    [30, 110.2],
    [-30, 110.2],
    [0, -1],
  ],
];

// The bright fronts of the LED boards. Per corner: place, where in the text it is, and which of the two texts.
export function boards() {
  const verts = [];
  const indices = [];
  const strip = ([ax, az], [bx, bz], bottom, top, metersPerText, text) => {
    const first = verts.length / 6;
    const long = Math.hypot(bx - ax, bz - az) / metersPerText;
    verts.push(ax, bottom, az, 0, 0, text);
    verts.push(bx, bottom, bz, long, 0, text);
    verts.push(bx, top, bz, long, 1, text);
    verts.push(ax, top, az, 0, 1, text);
    indices.push(first, first + 1, first + 2, first, first + 2, first + 3);
  };
  for (const [from, to] of BOARD_LINES) strip(from, to, 0.06, 1, 60, 0);
  const ring = outline(22.8, 8); // between the two tiers
  ring.forEach((point, i) => strip(point, ring[(i + 1) % ring.length], 13.9, 15.1, 76.8, 1));
  return { verts, indices };
}

// Small lamps under the edge of the roof, and four floodlights of 9 × 5 lamps. Instead of a brightness, the fourth
// color number says which light it is: 0 to 3 for the floodlights, 4 for the roof.
export function lamps() {
  const mesh = new Mesh();
  const edge = outline(15.2, 10);
  edge.forEach(([ax, az], i) => {
    const [bx, bz] = edge[(i + 1) % edge.length];
    const count = Math.max((Math.hypot(bx - ax, bz - az) / 1.6) | 0, 1);
    for (let k = 0; k < count; k++) {
      const u = (k + 0.5) / count;
      addBox(mesh, [ax + (bx - ax) * u, 37.9, az + (bz - az) * u], [0.42, 0.22, 0.42], [1, 1, 1, 4]);
    }
  });
  FLOODLIGHTS.forEach((place, number) => {
    const ahead = normalize(sub([0, 0, 38], place));
    const right = normalize(cross(ahead, [0, 1, 0]));
    const up = cross(right, ahead);
    for (let i = -4; i <= 4; i++)
      for (let j = -2; j <= 2; j++) {
        const center = add(add(place, right, i * 0.95), up, j * 0.95);
        addBox(mesh, center, [0.36, 0.36, 0.12], [1, 1, 1, number], [right, up, scale(ahead, -1)]);
      }
  });
  return mesh;
}

// 7.32 × 2.44 meters inside, with thin tubes at the back that hold the net
export function goalFrame() {
  const mesh = new Mesh();
  const r = 0.06;
  const x = 3.66 + r;
  const y = 2.44 + r;
  addTube(mesh, [-x, 0, 0], [-x, y, 0], r, POST, 22);
  addTube(mesh, [x, 0, 0], [x, y, 0], r, POST, 22);
  addTube(mesh, [-x - r, y, 0], [x + r, y, 0], r, POST, 22);
  for (const side of [-x, x]) {
    addTube(mesh, [side, y, 0], [side, 2.36, -2.1], 0.022, POST, 8);
    addTube(mesh, [side, 2.36, -2.1], [side, 0, -2.1], 0.022, POST, 8);
    addTube(mesh, [side, 0.03, 0], [side, 0.03, -2.1], 0.022, POST, 8);
  }
  return mesh;
}

// ------------------------------------------------------------------------------------------------ spectators

const SHIRTS = [
  // share of the crowd, color
  [0.2, [1.55, 1.55, 1.6]],
  [0.22, [0.62, 0.8, 1.6]],
  [0.14, [1.2, 1.22, 1.3]],
  [0.1, [1.45, 0.62, 0.6]],
  [0.12, [0.75, 0.76, 0.82]],
  [0.1, [1.2, 1.18, 1.12]],
  [0.08, [0.55, 0.66, 1.25]],
  [0.04, [1.35, 1.28, 1.15]],
];

// 20 bytes per spectator: his place as 3 floats, then 8 small numbers: when he moves, which of the 16 drawn people he is,
// how he moves (twice), the color of his shirt, and one spare. The spectators are sorted by stand: behind the goal,
// right, far end, left. Returns all of them, and how many there are in each stand.
export function crowdSeats(spacing, rows) {
  const random = seededRandom(7);
  const stands = [[], [], [], []];
  for (const [d, y] of [...LOWER_TIER, ...UPPER_TIER].slice(0, rows)) {
    const row = outline(d - 0.08, 8);
    row.forEach((a, i) => {
      const b = row[(i + 1) % row.length];
      const seats = (Math.hypot(b[0] - a[0], b[1] - a[1]) / spacing) | 0;
      for (let k = 0; k < seats; k++) {
        const u = (k + 0.5 + (random() - 0.5) * 0.3) / seats;
        const [x, z, outX, outZ] = a.map((value, n) => value + (b[n] - value) * u);
        if (random() < 0.05) continue; // an empty seat
        const stairs =
          ((Math.abs(x) + 6.6) % 17 < 1.1 && Math.abs(outZ) > 0.7) ||
          ((Math.abs(z - 52) + 6) % 17 < 1.1 && Math.abs(outX) > 0.7);
        if (stairs) continue;
        let share = random();
        const [, shirt] = SHIRTS.find(([part]) => (share -= part) <= 0) || SHIRTS[7];
        const brightness = (0.75 + 0.4 * random()) * 127.5 * 0.8;
        const stand = Math.abs(outZ) > Math.abs(outX) ? (outZ < 0 ? 0 : 2) : outX > 0 ? 1 : 3;
        stands[stand].push({
          place: [x, y, z],
          look: [
            random() * 255,
            ((random() * 16) | 0) * 17,
            random() * 255,
            random() * 255,
            ...shirt.map(c => Math.min(255, c * brightness)),
            255,
          ],
        });
      }
    });
  }
  const everybody = stands.flat();
  const bytes = new ArrayBuffer(everybody.length * 20);
  const floats = new Float32Array(bytes);
  const smallNumbers = new Uint8Array(bytes);
  everybody.forEach(({ place, look }, i) => {
    floats.set(place, i * 5);
    smallNumbers.set(look, i * 20 + 12);
  });
  return { bytes, counts: stands.map(stand => stand.length) };
}
