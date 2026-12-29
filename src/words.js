// The twelve words: name, what it does, and a tip for the next kick where there is something new to try.
export const WORDS = [
  ['Grass Instancing', 'Thousands of individual <i>blades</i> of grass.', ''],
  ['Anisotropic Shading', 'Those beautiful <i>stripes</i> on a football pitch.', ''],
  ['Contact Shadows', 'The ball <i>finally</i> touches the ground.', ''],
  ['Motion Matching', 'Players actually <i>run</i> like humans.', ''],
  ['Foot Locking', 'No more <i>ice-skating.</i>', ''],
  ['Inverse Kinematics', 'Every foot <i>adapts</i> to the ground.', ''],
  ['Motion Warping', 'His boot connects <i>perfectly</i> with the ball.', 'Kicks now come from anywhere'],
  ['Impulse Physics', 'Every kick has <i>weight</i> and power.', 'Draw faster to hit it harder'],
  ['Magnus Effect', 'Now make that ball <i>bend</i> around the wall.', 'Bend the line to bend the ball'],
  [
    'Predictive Goalkeeping',
    'The keeper dives where the ball is <i>going.</i>',
    'He reads you now. Find the corners',
  ],
  ['Cloth Simulation', 'The net stretches, ripples and <i>snaps</i> back.', ''],
  ['Broadcast Camera', 'Suddenly, you\u2019re watching Sunday night <i>football.</i>', ''],
];

// Turns "which words do you have?" into the switches the rest of the game looks at. Some of them are numbers from
// 0 to 1, because the film that introduces a word fades it in.
export function switches(has) {
  return {
    count: WORDS.filter((_, i) => has(i + 1)).length,
    pitch: { grass: +has(1), stripe: +has(2), shadow: +has(3), ao: +has(3), lines: 1 },
    on: {
      real: has(4), // people instead of box men
      lock: +has(5),
      ik: +has(6),
      warp: +has(7),
      impulse: has(8),
      magnus: has(9),
      predict: has(10),
      cloth: has(11),
      cast: has(12), // floodlights, crowd, television camera
    },
  };
}
const nothing = switches(() => false);
export const FLAT_PITCH = nothing.pitch;
export const NO_WORDS = nothing.on;
