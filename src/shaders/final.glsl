// WORD 12 · Broadcast Camera. The last pass: focus, bloom, film-like tones, color, grain.

#pragma vertex
#include "fullscreen.glsl"

#pragma fragment
#include "hdr.glsl"
in vec2 uv;
uniform sampler2D uSource, uBloom, uBlurred;
uniform vec4 uGrade;    // exposure, saturation, contrast, vignette
uniform vec4 uEffects;  // grain, bloom, 1 to skip the film tones, color fringe in pixels
uniform vec4 uLift;     // shadow tint rgb, grain seed
uniform vec4 uFrame;    // depth of field on, width, height, fade to black
uniform vec4 uFocus;    // as in depth-of-field.glsl
out vec4 o;
// ACES film curve, fitted by Stephen Hill (@self_shadow), from BakingLab, MIT License
vec3 acesTonemap(vec3 x) {
  vec3 a = vec3(.59719 * x.r + .35458 * x.g + .04823 * x.b, .07600 * x.r + .90834 * x.g + .01566 * x.b,
                .02840 * x.r + .13383 * x.g + .83777 * x.b);
  vec3 n = a * (a + .0245786) - .000090537, d = a * (a * .983729 + .4329510) + .238081;
  a = n / d;
  return vec3(1.60475 * a.r - .53108 * a.g - .07367 * a.b, -.10208 * a.r + 1.10813 * a.g - .00605 * a.b,
              -.00327 * a.r - .07276 * a.g + 1.07602 * a.b);
}
vec3 linearToSrgb(vec3 c) {
  c = clamp(c, 0., 1.);
  return mix(12.92 * c, 1.055 * pow(c, vec3(1. / 2.4)) - .055, step(.0031308, c));
}
vec3 g(vec2 u) {
  vec4 s = decodeHdr(texture(uSource, u));
  vec3 c = s.rgb;
  if (uFrame.x > 0.) {
    vec4 b = texture(uBlurred, u);
#ifdef LDR
    float cc = b.a * uFocus.z;
    b.rgb = b.rgb / max(1. - max(b.r, max(b.g, b.b)), .004);
#else
    float cc = b.a;
#endif
    float own = uFocus.y * abs(1. / uFocus.x - 1. / max(s.a, .3));
    c = mix(c, b.rgb, smoothstep(.35, 1.4, max(own, cc * .85)));
  }
  return c;
}
void main() {
  vec2 e = uv * 2. - 1.;
  float r2 = dot(e * e, vec2(.6, .8));
  vec2 ca = e * r2 * uEffects.w / uFrame.yz;
  vec3 c = g(uv);
  if (uEffects.w > 0.) {
    c.r = g(uv + ca).r;
    c.b = g(uv - ca).b;
  }
  vec3 fl = c;
  vec3 l = (c + decodeHdr(texture(uBloom, uv)).rgb * uEffects.y) * uGrade.x;
  l *= 1. - uGrade.w * smoothstep(.25, 1.5, r2);
  vec3 t = acesTonemap(l);
  t = mix(t, fl, uEffects.z);
  float Y = dot(t, vec3(.2126, .7152, .0722));
  t = Y + (t - Y) * uGrade.y;
  t = linearToSrgb(t + uLift.rgb * (1. - t));
  t = (t - .45) * uGrade.z + .45;
  // grain: strongest in the mid tones, like film
  uvec3 h = uvec3(uint(gl_FragCoord.x), uint(gl_FragCoord.y), uint(uLift.w));
  h = h * 1664525u + 1013904223u;
  h.x += h.y * h.z;
  h.y += h.z * h.x;
  h.z += h.x * h.y;
  h ^= h >> 16u;
  h.x += h.y * h.z;
  h.y += h.z * h.x;
  float n = (float(h.x & 0xffffu) + float(h.y & 0xffffu)) / 65535. - 1.;
  Y = dot(t, vec3(.2126, .7152, .0722));
  t += n * uEffects.x * (.35 + .65 * (1. - abs(2. * saturate(Y) - .9)));
  o = vec4(t * (1. - uFrame.w) + n / 255. * .5, 1.);
}
