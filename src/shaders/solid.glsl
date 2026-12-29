// Plain colored things: the goal frame, the stands, and with INST the box men.

#pragma vertex
layout(location = 0) in vec3 aPosition;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec4 aColor;
#ifdef INST
layout(location = 4) in vec4 row0;
layout(location = 5) in vec4 row1;
layout(location = 6) in vec4 row2;
layout(location = 7) in vec4 iColor;
#endif
out vec3 p, n;
out vec4 c;
void main() {
#ifdef INST
  vec4 v = vec4(aPosition, 1.);
  p = vec3(dot(row0, v), dot(row1, v), dot(row2, v));
  vec3 s = vec3(dot(row0.xyz, row0.xyz), dot(row1.xyz, row1.xyz), dot(row2.xyz, row2.xyz));
  vec3 c0 = vec3(row0.x, row1.x, row2.x), c1 = vec3(row0.y, row1.y, row2.y), c2 = vec3(row0.z, row1.z, row2.z);
  n = normalize(c0 * aNormal.x / dot(c0, c0) + c1 * aNormal.y / dot(c1, c1) + c2 * aNormal.z / dot(c2, c2));
  c = iColor;
#else
  p = aPosition;
  n = aNormal;
  c = aColor;
#endif
  gl_Position = viewProj * vec4(p, 1.);
}

#pragma fragment
in vec3 p, n;
in vec4 c;
out vec4 o;
uniform vec4 uMaterial;  // roughness, shine, 1 for the stands (dimmer light), dirt
uniform sampler2D uNoise;
uniform float uCut;
void main() {
  if (uCut > 0. && p.y < cut.x) discard;
  vec3 V = eye.xyz - p;
  float d = length(V);
  V /= d;
  vec3 N = normalize(n);
  if (dot(N, V) < 0. && uMaterial.w > 0.) N = -N;
  vec3 albedo = c.rgb;
#ifdef INST
  albedo *= mix(.42, 1., UGLY);
#endif
  if (uMaterial.w > 0.) {
    float z = texture(uNoise, p.xz * .11 + p.y * .23).r;
    albedo *= .65 + .7 * z;
  }
  float nv = max(dot(N, V), .04);
  vec3 light = vec3(0.);
  float r = uMaterial.x * uMaterial.x;
  r *= r;
  for (int i = 0; i < 4; i++) {
    vec3 L = lightPos[i].xyz - p;
    float d2 = dot(L, L);
    L *= inversesqrt(d2);
    vec3 E = lightColor[i].rgb / d2 * mix(1., lightColor[i].w, uMaterial.z);
    float nl = dot(N, L);
    if (nl <= 0.) continue;
    light += albedo * E * nl;
    if (uMaterial.y > 0.) {
      vec3 H = normalize(L + V);
      float nh = saturate(dot(N, H));
      float dd = nh * nh * (r - 1.) + 1.;
      light += E * nl *
               min(r / (dd * dd) * .25 * (uMaterial.y + (1. - uMaterial.y) * pow5(1. - saturate(dot(V, H)))) /
                       max(nv * nl, .05),
                   8.);
    }
  }
  light += albedo * ambient(N) * c.a * mix(1., .6, step(.5, uMaterial.z));
  if (uCut > 0.) light += cutColor.rgb * exp(-abs(p.y - cut.x) / .02);
  vec3 k = uglyShade(light, albedo, N);
  o = writeColor(applyFog(k, d), d);
}
