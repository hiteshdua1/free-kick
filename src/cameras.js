// Where the camera stands while you play. A camera is { o: its place, at: the point it looks at, fov: degrees from
// top to bottom }. The cameras for the unlocks and the replays are in films.js.
import { add, clamp, length, mix, normalize, radians, scale, sub } from './math.js';

// Behind the ball. On every screen shape the ball should be low in the picture with the whole goal above it, so the
// height of the camera is worked out from that.
export function aimCamera(aspect, ball) {
  const wide = clamp((aspect - 0.7) / 0.7); // 0 for a phone held upright, 1 for a monitor
  const fov = aspect < 0.7 ? mix(41, 36, clamp((aspect - 0.42) / 0.28)) : mix(36, 26, wide);
  const behind = mix(8.5, 9.6, wide); // meters between camera and ball
  const spot = [ball[0], 0, ball[2]];
  const back = normalize([ball[0], 0, ball[2] + 0.001]);
  const toGoal = length(spot);

  // wanted places in the picture: -1 is the bottom edge, 1 the top edge
  const ballY = mix(-0.6, -0.62, wide);
  const crossbarY = mix(0.2, 0.3, wide);
  const t = Math.tan(radians(fov / 2));
  const wantedAngle = Math.atan(crossbarY * t) - Math.atan(ballY * t);
  let low = 1;
  let high = 6;
  for (let i = 0; i < 30; i++) {
    const h = (low + high) / 2;
    const angle = Math.atan((h - 0.11) / behind) - Math.atan((h - 2.5) / (behind + toGoal));
    if (angle < wantedAngle) low = h;
    else high = h;
  }
  const height = low;

  const right = [back[2], 0, -back[0]];
  const o = add(add([spot[0], height, spot[2]], back, behind), right, mix(0.05, 0.25, wide));
  const down = Math.atan((height - 0.11) / behind) + Math.atan(ballY * t);
  const middle = [o[0], height - Math.tan(down) * (behind + toGoal * 0.64), o[2]];
  return { o, at: add(middle, sub(scale(spot, 0.36), [o[0], 0, o[2]])), fov };
}

// The title: close to the kicker, swaying a little.
export function titleCamera(aspect, time, [x, , z]) {
  const sway = Math.sin(time * 0.21) * 0.16;
  return aspect > 0.9
    ? { o: [x + 0.1 + sway * 2.0, 1.55, z + 4.7], at: [x - 0.74 + sway * 0.3, 0.98, z], fov: 34 }
    : { o: [x + 0.1 + sway * 2.0, 1.55, z + 5.0], at: [x - 0.07 + sway * 0.1, 0.46, z], fov: 47 };
}
