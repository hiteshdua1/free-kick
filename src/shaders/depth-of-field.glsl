// WORD 12 · Broadcast Camera. A long lens keeps only one distance sharp.
// Spiral blur after Dennis Gustafsson, "Bokeh depth of field in a single pass" (2018).

#pragma vertex
#include "fullscreen.glsl"

#pragma fragment
#include "hdr.glsl"
in vec2 uv;
uniform sampler2D uSource;
uniform vec4 uTexel;  // one pixel xy, largest radius, number of samples
uniform vec4 uFocus;  // distance in focus, lens strength
out vec4 o;
float blurRadius(float z) { return min(uFocus.y * abs(1. / uFocus.x - 1. / max(z, .3)), uTexel.z); }
void main() {
  vec4 c = decodeHdr(texture(uSource, uv));
  float z = c.a, cc = blurRadius(z);
  vec3 a = min(c.rgb, vec3(24.));
  float t = 1.;
  float R = uTexel.z;
  // a different start angle per pixel (interleaved gradient noise, Jorge Jimenez) hides the spiral
  float an = fract(52.9829 * fract(.06711 * gl_FragCoord.x + .00584 * gl_FragCoord.y)) * 6.283;
  int N = int(uTexel.w);
  for (int i = 0; i < N; i++) {
    float r = sqrt((float(i) + .5) / float(N)) * R;
    an += 2.39996;
    vec4 s = decodeHdr(texture(uSource, uv + vec2(cos(an), sin(an)) * r * uTexel.xy));
    float cs = blurRadius(s.a);
    // something sharp in front must not smear over what is behind it
    if (s.a > z) cs = min(cs, cc * 2.);
    float m = smoothstep(r - 1., r + 1., cs);
    a += mix(a / t, min(s.rgb, vec3(24.)), m);
    t += 1.;
  }
  o = vec4(a / t, cc);
#ifdef LDR
  o = vec4(a / t / (1. + max(a.r, max(a.g, a.b)) / t), cc / uTexel.z);
#endif
}
