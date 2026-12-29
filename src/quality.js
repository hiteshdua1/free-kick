// Decides how much to draw. It starts from a guess about the graphics chip, then watches how long frames really take.
import { gl } from './gl.js';
import { clamp } from './math.js';

// 2 for a good graphics chip, 1 for phones and simple chips, 0 when there is no graphics chip at all
export function guessTier() {
  const info = gl.getExtension('WEBGL_debug_renderer_info');
  const chip = String(info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : '');
  if (/SwiftShader|llvmpipe|Basic Render/i.test(chip)) return 0;
  const phone = matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) < 820;
  const simple = /Intel|Mali|Adreno|PowerVR/i.test(chip) && !/Iris|Arc/i.test(chip);
  return phone || simple ? 1 : 2;
}

// Listens to the browser while the game is loading: how much time does it leave between two frames, at best?
// Returns a function that gives the answer in seconds.
export function listenForBeat() {
  const gaps = [];
  let last = 0;
  let listening = true;
  const listen = now => {
    if (last) gaps.push(now - last);
    last = now;
    if (listening) requestAnimationFrame(listen);
  };
  requestAnimationFrame(listen);
  return async () => {
    for (let i = 0; i < 14 && gaps.length < 8; i++) await new Promise(done => setTimeout(done, 30));
    listening = false;
    gaps.sort((a, b) => a - b);
    return clamp((gaps[gaps.length >> 2] || 1000 / 60) / 1000, 1 / 125, 1 / 24);
  };
}

export class Quality {
  constructor(renderer, beat) {
    this.renderer = renderer;
    this.beat = beat;
    this.maxPixels = [0.75e6, 1.35e6, 3.1e6][renderer.tier];
    this.scale = 1;
    this.frameTime = 1 / 60; // a running average
    this.frames = 0; // since the last change
    this.earlier = []; // the settings before every step down
  }

  pictureSize(width, height) {
    const k = Math.min(1, Math.sqrt(this.maxPixels / (width * height))) * this.scale;
    return [Math.max(64, Math.round(width * k)), Math.max(64, Math.round(height * k))];
  }

  // Call it with the length of every frame. When the game is too slow it goes one step down: fewer pixels, less grass.
  // But a browser on battery saver, or a phone in low-power mode, holds every page to 30 frames a second, and that must
  // not cost sharpness. So if two steps down made nothing faster, the browser is the limit and they are taken back.
  // Returns undefined, 'resize' or 'rebuild'.
  watch(dt) {
    if (dt > 0.25) return; // the page was in the background
    this.frameTime += (Math.min(dt, 0.1) - this.frameTime) * 0.06;
    if (++this.frames < 50) return;
    this.beat = Math.min(this.beat, this.frameTime);
    if (this.frameTime <= Math.max(1 / 43, this.beat * 1.32)) return;

    const { earlier, frameTime, renderer } = this;
    const twoAgo = earlier[earlier.length - 2];
    if (twoAgo && frameTime > twoAgo.frameTime * 0.94) {
      earlier.length -= 2;
      this.beat = frameTime;
      return this.use(twoAgo);
    }
    if (this.scale <= 0.5) return;
    const { grassDensity, msaa, tier } = renderer;
    earlier.push({ frameTime, scale: this.scale, grassDensity, msaa, tier });
    this.frameTime = 1 / 60;
    const scale = Math.max(0.5, this.scale * (frameTime > 1 / 36 ? 0.78 : 0.88));
    return this.use({
      scale,
      grassDensity: scale < 0.8 && grassDensity > 0.4 ? grassDensity * 0.7 : grassDensity,
      msaa: scale < 0.62 && tier < 2 ? 2 : msaa,
      tier: scale <= 0.5 ? Math.min(tier, 1) : tier,
    });
  }

  use({ scale, grassDensity, msaa, tier }) {
    const { renderer } = this;
    const rebuild = renderer.msaa !== msaa;
    this.scale = scale;
    this.frames = 0;
    renderer.tier = tier;
    renderer.msaa = msaa;
    if (renderer.grassDensity !== grassDensity) renderer.setGrassDensity(grassDensity);
    return rebuild ? 'rebuild' : 'resize';
  }
}
