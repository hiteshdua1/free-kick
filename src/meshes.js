// Puts shapes on the graphics card: the ball, the goal, the stands, the crowd, and the cube that box men are made of.
import { gl, createBuffer, createTexture, createVertexArray } from './gl.js';
import { mix, seededRandom } from './math.js';
import { addBox, boards, bowl, crowdSeats, goalFrame, lamps, Mesh } from './stadium.js';

const vertices = numbers => createBuffer(new Float32Array(numbers));
const triangles = indices => createBuffer(indices, gl.STATIC_DRAW, gl.ELEMENT_ARRAY_BUFFER);

// 48 × 28 patches. The black and white panels are painted by the shader.
export function ballMesh() {
  const around = 48;
  const down = 28;
  const points = [];
  const indices = [];
  for (let j = 0; j <= down; j++)
    for (let i = 0; i <= around; i++) {
      const u = (i / around) * 2 * Math.PI;
      const v = (j / down) * Math.PI;
      points.push(Math.sin(v) * Math.cos(u), Math.cos(v), Math.sin(v) * Math.sin(u));
    }
  for (let j = 0; j < down; j++)
    for (let i = 0; i < around; i++) {
      const k = j * (around + 1) + i;
      indices.push(k, k + 1, k + around + 1, k + 1, k + around + 2, k + around + 1);
    }
  return {
    vao: createVertexArray([[0, vertices(points), 3]], triangles(new Uint16Array(indices))),
    count: indices.length,
  };
}

// Place, direction and color for every corner: ten numbers, forty bytes
function solidMesh(mesh) {
  const v = vertices(mesh.verts);
  return {
    vao: createVertexArray(
      [
        [0, v, 3, gl.FLOAT, false, 40, 0],
        [1, v, 3, gl.FLOAT, false, 40, 12],
        [2, v, 4, gl.FLOAT, false, 40, 24],
      ],
      triangles(new Uint32Array(mesh.indices)),
    ),
    count: mesh.indices.length,
  };
}
export const goalMesh = () => solidMesh(goalFrame());
export const bowlMesh = () => solidMesh(bowl());

export function lampMesh() {
  const mesh = lamps();
  const v = vertices(mesh.verts);
  return {
    vao: createVertexArray(
      [
        [0, v, 3, gl.FLOAT, false, 40, 0],
        [1, v, 1, gl.FLOAT, false, 40, 36], // which floodlight this lamp belongs to
      ],
      triangles(new Uint32Array(mesh.indices)),
    ),
    count: mesh.indices.length,
  };
}

export function boardMesh() {
  const { verts, indices } = boards();
  const v = vertices(verts);
  return {
    vao: createVertexArray(
      [
        [0, v, 3, gl.FLOAT, false, 24, 0],
        [1, v, 2, gl.FLOAT, false, 24, 12],
        [2, v, 1, gl.FLOAT, false, 24, 20],
      ],
      triangles(new Uint32Array(indices)),
    ),
    count: indices.length,
  };
}

// One vertex array per stand, so stands behind the camera can be left out
export function crowdMesh(spacing, rows) {
  const { bytes, counts } = crowdSeats(spacing, rows);
  const seats = createBuffer(bytes);
  let first = 0;
  return counts.map(count => {
    const vao = createVertexArray([
      [0, seats, 3, gl.FLOAT, false, 20, first * 20, 1],
      [1, seats, 4, gl.UNSIGNED_BYTE, true, 20, first * 20 + 12, 1],
      [2, seats, 4, gl.UNSIGNED_BYTE, true, 20, first * 20 + 16, 1],
    ]);
    first += count;
    return { vao, count };
  });
}

// Things whose number changes every frame: room for `max` of them, each `floats` numbers long
export class Batch {
  // shape: what every copy looks like, for things that are more than a flat strip
  constructor(max, floats, { from = 0, shape = [], indices = null, corners = 4 } = {}) {
    this.max = max;
    this.floats = floats;
    this.data = new Float32Array(max * floats);
    this.buffer = createBuffer(this.data.byteLength, gl.DYNAMIC_DRAW);
    const rows = [];
    for (let i = 0; i < floats / 4; i++)
      rows.push([from + i, this.buffer, 4, gl.FLOAT, false, floats * 4, i * 16, 1]);
    this.vao = createVertexArray([...shape, ...rows], indices);
    this.corners = corners;
    this.count = 0;
  }

  upload(list = []) {
    this.count = Math.min(list.length, this.max);
    for (let i = 0; i < this.count; i++) this.data.set(list[i], i * this.floats);
    if (!this.count) return;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.data, 0, this.count * this.floats);
  }
}

export function boxBatch() {
  const cube = new Mesh();
  addBox(cube, [0, 0, 0], [0.5, 0.5, 0.5], [1, 1, 1, 1]);
  const v = vertices(cube.verts);
  return new Batch(700, 16, {
    from: 4,
    shape: [
      [0, v, 3, gl.FLOAT, false, 40, 0],
      [1, v, 3, gl.FLOAT, false, 40, 12],
    ],
    indices: triangles(new Uint16Array(cube.indices)),
    corners: cube.indices.length,
  });
}

// Soft random patterns in three sizes, one per color channel. They repeat without a visible seam.
export function noiseTexture() {
  const size = 256;
  const random = seededRandom(11);
  const layer = cells => {
    const values = Float32Array.from({ length: cells * cells }, random);
    const value = (i, j) => values[(j % cells) * cells + (i % cells)];
    return (x, y) => {
      const i = ((x * cells) / size) | 0;
      const j = ((y * cells) / size) | 0;
      let u = (x * cells) / size - i;
      let v = (y * cells) / size - j;
      u = u * u * (3 - 2 * u);
      v = v * v * (3 - 2 * v);
      return mix(mix(value(i, j), value(i + 1, j), u), mix(value(i, j + 1), value(i + 1, j + 1), u), v);
    };
  };
  const [large, small] = [
    [8, 16, 32],
    [32, 64, 128],
  ].map(cells => cells.map(layer));
  const single = layer(64);
  const blend = ([a, b, c], x, y) => 0.55 * a(x, y) + 0.28 * b(x, y) + 0.17 * c(x, y);
  const pixels = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++)
      pixels.set(
        [255 * blend(large, x, y), 255 * blend(small, x, y), 255 * single(x, y), 255],
        (y * size + x) * 4,
      );
  return createTexture(size, size, gl.RGBA8, { data: pixels, repeat: true, mipmaps: true });
}
