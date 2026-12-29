// Bloom, first half: shrink the bright parts step by step.
// 13-tap filter from Jorge Jimenez, "Next Generation Post Processing in Call of Duty: Advanced Warfare" (2014).

#pragma vertex
#include "fullscreen.glsl"

#pragma fragment
#include "hdr.glsl"
in vec2 uv;
uniform sampler2D uSource;
uniform vec4 uTexel;  // one pixel xy, brightness where bloom starts, brightest value allowed
out vec4 o;
vec3 g(vec2 d) {
  vec3 c = max(decodeHdr(texture(uSource, uv + d * uTexel.xy)).rgb, 0.);
  if (uTexel.z > 0.) {
    float l = max(c.r, max(c.g, c.b));
    c *= clamp((l - uTexel.z) / (l + 1e-4), 0., 1.);
    c = min(c, vec3(uTexel.w));
  }
  return c;
}
void main() {
  vec3 a = g(vec2(-1, -1)) + g(vec2(1, -1)) + g(vec2(-1, 1)) + g(vec2(1, 1));
  vec3 b = g(vec2(-2, -2)) + g(vec2(2, -2)) + g(vec2(-2, 2)) + g(vec2(2, 2));
  vec3 c = g(vec2(0, -2)) + g(vec2(0, 2)) + g(vec2(-2, 0)) + g(vec2(2, 0));
  vec3 m = g(vec2(0));
  o = encodeHdr(vec4(a * .125 + b * .03125 + c * .0625 + m * .125, 1.));
}
