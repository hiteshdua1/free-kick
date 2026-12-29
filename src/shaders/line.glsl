// Glowing lines: the aim, the ball's trail, the rings and arrows in the unlock films.

#pragma vertex
layout(location = 0) in vec4 aStart;
layout(location = 1) in vec4 aEnd;
layout(location = 2) in vec4 aColor;
uniform vec4 uStyle;
out vec4 c;
out float s;
void main() {
  float k = float(gl_VertexID >> 1);
  s = float(gl_VertexID & 1) * 2. - 1.;
  vec3 t = normalize(aEnd.xyz - aStart.xyz + 1e-6);
  vec3 p = mix(aStart.xyz, aEnd.xyz, k);
  float r0 = mix(aStart.w, aEnd.w, k);
  vec3 V = eye.xyz - p;
  float d = length(V);
  vec3 x = normalize(cross(t, V));
  float w = camForward.w * d;
  float r = max(r0, w * uStyle.y * .5);
  c = aColor;
  c.a *= min(r0 / r + .35, 1.);
  p += x * s * r + t * (k * 2. - 1.) * r * .35;
  gl_Position = viewProj * vec4(p, 1.);
}

#pragma fragment
in vec4 c;
in float s;
uniform vec4 uStyle;
out vec4 o;
void main() {
  float e = 1. - abs(s);
  float a = smoothstep(0., max(fwidth(s) * 1.5, .25), e);
  vec3 k = c.rgb;
#ifdef LDR
  k = k / (1. + max(k.r, max(k.g, k.b)));
#endif
  o = vec4(k, c.a * a * uStyle.x);
}
