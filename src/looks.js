// The three looks of the game. Colors are linear light, not the values you would type into CSS.
//   lights     position, [red, green, blue, power], how much of it reaches the stands
//   ambient…   light from above, from the grass below, and from the sides
//   fog        color, density
//   lamp       how bright the four floodlights and the roof lights look themselves
//   led, crowd brightness of the boards and of the spectators
//   grade      the film look: lift tints the shadows, fringe is color fringing in pixels, flat skips the film tones
import { FLOODLIGHTS } from './stadium.js';

export const LOOKS = {
  // what "make it realistic" gives you: one flat light, blue sky, no film tones
  ugly: {
    lights: [
      [[-24, 30, -30], [0, 0, 0], 0],
      [[34, 26, 40], [0, 0, 0], 0],
      [[-30, 24, 46], [0, 0, 0], 0],
      [[0, 40, 40], [0, 0, 0], 0],
    ],
    ambientUp: [0.04, 0.05, 0.07],
    ambientDown: [0.02, 0.03, 0.01],
    ambientSide: [0.02, 0.02, 0.02],
    fog: [0.01, 0.014, 0.022, 0.0],
    skyTop: [0.004, 0.006, 0.012],
    skyMid: [0.012, 0.017, 0.03],
    skyGlow: [0.02, 0.026, 0.04],
    lamp: [0, 0, 0, 0, 0],
    led: 0,
    crowd: 0,
    grade: {
      exposure: 1,
      saturation: 1.02,
      contrast: 1,
      vignette: 0,
      grain: 0,
      bloom: 0,
      flat: 1,
      lift: [0, 0, 0],
      fringe: 0,
    },
  },
  // while the words are being unlocked: the floodlights of an empty training ground
  dev: {
    lights: [
      [[-24, 30, -30], [1, 0.96, 0.88, 8000], 0.1],
      [[22, 23, 58], [0.78, 0.87, 1, 3500], 0.1],
      [[-34, 24, 40], [0.8, 0.88, 1, 1900], 0.1],
      [[30, 34, -34], [0.7, 0.82, 1, 2200], 0.06],
    ],
    ambientUp: [0.046, 0.06, 0.09],
    ambientDown: [0.02, 0.038, 0.014],
    ambientSide: [0.018, 0.022, 0.03],
    fog: [0.01, 0.014, 0.023, 0.0042],
    skyTop: [0.0035, 0.0055, 0.012],
    skyMid: [0.012, 0.018, 0.034],
    skyGlow: [0.018, 0.026, 0.044],
    lamp: [11, 0, 0, 0, 0.0],
    led: 0.16,
    crowd: 0,
    grade: {
      exposure: 1.18,
      saturation: 1.1,
      contrast: 1.06,
      vignette: 0.3,
      grain: 0.022,
      bloom: 0.055,
      flat: 0,
      lift: [0.0015, 0.002, 0.004],
      fringe: 0.45,
    },
  },
  // word 12: a full house on a match night
  tv: {
    lights: [
      [FLOODLIGHTS[0], [1, 0.985, 0.95, 5900], 0.3],
      [FLOODLIGHTS[1], [1, 0.985, 0.95, 5310], 0.3],
      [FLOODLIGHTS[2], [1, 0.985, 0.95, 5900], 0.3],
      [FLOODLIGHTS[3], [1, 0.985, 0.95, 6490], 0.3],
    ],
    ambientUp: [0.095, 0.105, 0.125],
    ambientDown: [0.055, 0.1, 0.032],
    ambientSide: [0.065, 0.07, 0.082],
    fog: [0.03, 0.036, 0.048, 0.0022],
    skyTop: [0.004, 0.006, 0.013],
    skyMid: [0.014, 0.019, 0.032],
    skyGlow: [0.03, 0.036, 0.05],
    lamp: [15, 15, 15, 15, 10],
    led: 1.0,
    crowd: 1,
    grade: {
      exposure: 1.16,
      saturation: 1.12,
      contrast: 1.03,
      vignette: 0.16,
      grain: 0.016,
      bloom: 0.085,
      flat: 0,
      lift: [0.003, 0.0035, 0.005],
      fringe: 0.35,
    },
  },
};
