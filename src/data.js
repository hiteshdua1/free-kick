// Loads everything the game needs: from files next to the page, or from inside the page itself in the offline copy.
//
// game.bin is gzipped: 4 bytes with the length of a JSON header, the header, then raw numbers. The header says at which
// byte each thing starts:
//   chars   the seven players: corners, triangles, bones, and how much each corner follows which bone
//   clips   the moves: one rotation per bone and frame, and where the hips are
//   bones   the names of the 22 bones that move
//   net     the knots and cords of the goal net
import { gunzipSync } from 'fflate';

const FOLDER = 'a/';
const IMAGES = [
  // shirts, shorts and socks: the kicker, the keeper, and the five men in the wall
  'k12',
  'gk',
  'vh12',
  'vh16',
  'vh10',
  'vh08',
  'vh09',
  // faces, and the hair that goes with some of them
  'Sports_Male_03',
  'Male_Adult_12',
  'Male_Adult_16',
  'Male_Adult_10',
  'Male_Adult_08',
  'Male_Adult_09',
  'Male_Adult_20',
  'Sports_Male_03_o',
  'Male_Adult_10_o',
  'Male_Adult_08_o',
  'Male_Adult_09_o',
  // masks (_m) and bumps (_n)
  'k12_m',
  'vh12_m',
  'gk_m',
  'm300_n',
  'm301_n',
  // sixteen spectators, seen from the pitch
  'crowd',
];

const inPage = name => window.__EMB?.[name]; // base64, written there by build.mjs

export async function loadBytes(name) {
  const text = inPage(name);
  if (text) return Uint8Array.from(atob(text), c => c.charCodeAt(0));
  const response = await fetch(FOLDER + name);
  if (!response.ok) throw new Error(`${name} ${response.status}`);
  return new Uint8Array(await response.arrayBuffer());
}

function loadImage(name) {
  return new Promise((done, failed) => {
    const image = new Image();
    image.onload = async () => {
      await image.decode().catch(() => {});
      done(image);
    };
    image.onerror = () => failed(new Error(name));
    const text = inPage(name);
    image.src = text ? `data:image/webp;base64,${text}` : FOLDER + name;
  });
}

// Calls progress() with a number from 0 to 1 while it works.
export async function loadAll(progress) {
  const total = IMAGES.length + 5; // game.bin is as large as five images
  let loaded = 0;
  const step = amount => progress(Math.min(1, (loaded += amount) / total));
  const images = {};
  const [bytes] = await Promise.all([
    loadBytes('game.bin').then(gzipped => {
      step(5);
      return gunzipSync(gzipped);
    }),
    ...IMAGES.map(async name => {
      images[name] = await loadImage(name + '.webp');
      step(1);
    }),
  ]);
  const { buffer, byteOffset, byteLength } = bytes;
  const start = 4 + new DataView(buffer, byteOffset).getUint32(0, true);
  const header = JSON.parse(new TextDecoder().decode(bytes.subarray(4, start)));
  return { header, images, numbers: buffer.slice(byteOffset + start, byteOffset + byteLength) };
}
