// The pitch as seen by the ground and by every blade of grass: painted lines, mowing stripes, shadows.

uniform sampler2D uNoise, uShadows, uContact;
// How much of a pixel 2w wide a painted line covers. Exact coverage keeps thin lines clean in the distance.
float coverage(float d, float hw, float w) { return clamp((min(d + w, hw) - max(d - w, -hw)) / (2. * w), 0., 1.); }
float coveredSpan(float x, float a, float b, float w) {
  return clamp((min(x + w, b) - max(x - w, a)) / (2. * w), 0., 1.);
}
// The markings of a real pitch, 105 by 68 meters. The far half mirrors the near one.
float pitchLines(vec2 p, vec2 w) {
  float x = p.x, z = p.y, ax = abs(x), h = .06, L = 0.;
  w = max(w, vec2(.0015));
  float zz = z > 52.5 ? 105. - z : z;
  float inP = coveredSpan(ax, -1., 34. + h, w.x) * coveredSpan(z, -h, 105. + h, w.y);
  L = max(L, coverage(zz, h, w.y));        // goal lines
  L = max(L, coverage(ax - 34., h, w.x));  // touchlines
  L = max(L, coverage(z - 52.5, h, w.y));  // halfway line
  // penalty area, then the six-yard box
  L = max(L, coverage(ax - 20.16, h, w.x) * coveredSpan(zz, 0., 16.5 + h, w.y));
  L = max(L, coverage(zz - 16.5, h, w.y) * coveredSpan(ax, -1., 20.16 + h, w.x));
  L = max(L, coverage(ax - 9.16, h, w.x) * coveredSpan(zz, 0., 5.5 + h, w.y));
  L = max(L, coverage(zz - 5.5, h, w.y) * coveredSpan(ax, -1., 9.16 + h, w.x));
  // the arc and the penalty spot
  vec2 q = vec2(x, zz - 11.);
  float d = length(q);
  vec2 g = abs(q) / max(d, 1e-3);
  float wd = dot(g, w);
  L = max(L, coverage(d - 9.15, h, wd) * coveredSpan(zz, 16.5, 99., w.y));
  L = max(L, coveredSpan(d, -1., .11, wd));
  // center circle
  q = vec2(x, z - 52.5);
  d = length(q);
  g = abs(q) / max(d, 1e-3);
  L = max(L, coverage(d - 9.15, h, dot(g, w)));
  return L * inP;
}
// WORD 2 · Anisotropic Shading
// Mowed grass leans away from the mower, so a band looks light from one side and dark from the other. The answer
// therefore depends on v, the direction to the eye. A painted-on stripe texture would look the same from everywhere.
float mowingBand(vec2 p, vec2 v) {
  const float b = 5.5;
  float a = clamp(sin(p.y / b * PI) * 14., -1., 1.), c = clamp(sin((p.x + b * .5) / b * PI) * 14., -1., 1.);
  v = normalize(v + 1e-4);
  return .66 * a * clamp(v.y * 1.5, -1., 1.) + .40 * c * clamp(.55 + v.x * 1.4, -1., 1.);
}
// WORD 3 · Contact Shadows
// One shadow per floodlight, packed in the four channels of a single texture.
vec4 floodlightShadow(vec2 p) {
  vec2 u = (p - shadowArea.xy) * shadowArea.z * .5 + .5;
  vec2 e = abs(u - .5);
  float k = wordAmount(SHADOWS, waveOn.z, p) * (1. - smoothstep(.46, .5, max(e.x, e.y)));
  return 1. - texture(uShadows, u) * k;
}
// The small dark patch where a boot meets the ground.
float contactShadow(vec2 p) {
  vec2 u = (p - shadowArea.xy) * shadowArea.z * .5 + .5;
  vec2 e = abs(u - .5);
  return 1. - texture(uContact, u).r * wordAmount(CONTACT, waveOn.z, p) * (1. - smoothstep(.46, .5, max(e.x, e.y)));
}
// The ball's own shadows are worked out exactly, no texture, so they stay crisp in a close-up.
vec4 ballShadow(vec2 p, out float ao) {
  vec4 s = vec4(1.);
  ao = 1.;
  vec2 d0 = p - ball.xz;
  float k = wordAmount(SHADOWS, waveOn.z, p);
  if (dot(d0, d0) < 30. && k > 0.) {
    for (int i = 0; i < 4; i++) {
      vec3 l = normalize(lightPos[i].xyz - ball.xyz);
      vec2 h = l.xz / l.y;
      vec2 c = ball.xz - h * ball.y;
      vec2 q = p - c;
      vec2 u = normalize(l.xz);
      float a = dot(q, u) * l.y, b = dot(q, vec2(-u.y, u.x));
      float r = length(vec2(a, b));
      float so = .006 + ball.y * .05;
      s[i] = 1. - k * (1. - smoothstep(ball.w - so, ball.w + so, r));
    }
    float h = max(ball.y - ball.w, 0.);
    float r = length(d0) / ball.w;
    ao = 1. - k * CONTACT * .86 * exp(-r * r * 1.1) * exp(-h * 7.);
  }
  return s;
}
