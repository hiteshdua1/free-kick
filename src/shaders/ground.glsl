// The turf under the blades, and everything further away than a blade can be seen.

#pragma vertex
out vec3 p;
void main() {
  vec2 q = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2. - 1.;
  p = vec3(q.x * 420., 0., 40. + q.y * 460.);
  gl_Position = viewProj * vec4(p, 1.);
}

#pragma fragment
#include "pitch.glsl"
in vec3 p;
out vec4 o;
void main() {
  vec3 V = eye.xyz - p;
  float d = length(V);
  V /= d;
  vec2 w = max(fwidth(p.xz), vec2(1e-4)) * .75;
  float g = wordAmount(GRASS, waveOn.x, p.xz);
  float macro = texture(uNoise, p.xz * .06875).r, mid = texture(uNoise, p.xz * .28).g,
        fine = texture(uNoise, p.xz * .6).b;
  float bd = mowingBand(p.xz, V.xz) * wordAmount(STRIPES, waveOn.y, p.xz);
  vec3 turf = vec3(.047, .108, .017) * (.76 + .46 * macro) * (1. + .58 * bd) *
              (.72 + .56 * mix(fine, .5, smoothstep(10., 34., d)));
  turf = mix(turf, turf * vec3(1.25, 1.02, .8), smoothstep(.55, .8, texture(uNoise, p.xz * .013 + .3).r) * .5);
  // up close you look between the blades at the soil; from far away the ground itself carries the color
  vec3 soil = vec3(.018, .040, .0085) * (.6 + .8 * mid) * (1. + .40 * bd);
  vec3 gr = mix(soil, turf, smoothstep(3., 16., d));
  vec3 flt = mix(vec3(.018, .085, .022), vec3(.050, .300, .050), UGLY);
  vec3 a = mix(flt, gr, g);
  float l = pitchLines(p.xz, w) * LINES;  // paint, a little worn
  float wear = mix(1., .80 + .3 * fine, g);
  a = mix(a, mix(vec3(.82), vec3(.62, .64, .60), g) * wear, l * (1. - .45 * g * (1. - smoothstep(4., 14., d))));
  float ba;
  vec4 sh = floodlightShadow(p.xz) * ballShadow(p.xz, ba);
  float ao = contactShadow(p.xz) * ba;
  vec3 c = vec3(0.);
  vec3 n = vec3(0, 1, 0);
  for (int i = 0; i < 4; i++) {
    vec3 L = lightPos[i].xyz - p;
    float d2 = dot(L, L);
    L *= inversesqrt(d2);
    vec3 E = lightColor[i].rgb / d2 * sh[i];
    c += a * E * L.y;
    vec3 H = normalize(L + V);
    float s = pow(saturate(dot(n, H)), 14.) * (.010 + .035 * pow5(1. - saturate(V.y))) * g * (1. + .5 * bd) *
              (1. - l);
    c += E * s;
  }
  c *= mix(1., ao, .55);
  c += a * ambient(n) * ao;
  c = uglyShade(c, a, n);
  o = writeColor(applyFog(c, d), d);
}
