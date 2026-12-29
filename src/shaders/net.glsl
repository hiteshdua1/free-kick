// WORD 11 · Cloth Simulation. Draws the net. src/net.js moves the knots, and this turns each cord into a thin ribbon.

#pragma vertex
layout(location = 0) in uvec2 aCord;
uniform sampler2D uKnots;
uniform vec4 uCord;  // radius, smallest width in pixels
out vec3 p;
out float a;
out float s;
out vec3 t;
void main() {
  ivec2 e = ivec2(aCord);
  vec3 A = texelFetch(uKnots, ivec2(e.x & 63, e.x >> 6), 0).xyz,
       B = texelFetch(uKnots, ivec2(e.y & 63, e.y >> 6), 0).xyz;
  float k = float(gl_VertexID >> 1);
  s = float(gl_VertexID & 1) * 2. - 1.;
  p = mix(A, B, k);
  t = normalize(B - A + 1e-6);
  vec3 V = eye.xyz - p;
  float d = length(V);
  vec3 x = normalize(cross(t, V));
  float w = camForward.w * d;
  float r = max(uCord.x, w * uCord.y * .5);
  a = min(uCord.x / r, 1.);  // thinner than a pixel: keep it a pixel wide and fade it instead
  p += x * s * r;
  gl_Position = viewProj * vec4(p, 1.);
}

#pragma fragment
in vec3 p, t;
in float a, s;
out vec4 o;
void main() {
  vec3 V = eye.xyz - p;
  float d = length(V);
  V /= d;
  vec3 x = normalize(cross(t, V));
  vec3 N = normalize(cross(x, t) * sqrt(max(1. - s * s, .05)) + x * s);
  if (dot(N, V) < 0.) N = -N;
  vec3 albedo = vec3(.78, .79, .80);
  vec3 c = vec3(0.);
  for (int i = 0; i < 4; i++) {
    vec3 L = lightPos[i].xyz - p;
    float d2 = dot(L, L);
    L *= inversesqrt(d2);
    vec3 E = lightColor[i].rgb / d2;
    float nl = dot(N, L);
    c += albedo * E * (saturate(nl) + .25 * saturate(-nl));
  }
  c += albedo * ambient(N);
  c = uglyShade(c, vec3(.9), vec3(0, 1, 0));
  c = applyFog(c, d);
#ifdef LDR
  c = c / (1. + max(c.r, max(c.g, c.b)));
#endif
  o = vec4(c, a * mix(.95, .55, UGLY));
}
