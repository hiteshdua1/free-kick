// The haze and the thin streak around a floodlight.

#pragma vertex
uniform vec4 uLamp;
uniform vec4 uColor;
uniform vec4 uSize;
out vec2 q;
out vec4 c;
void main() {
  q = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2. - 1.;
  c = uColor;
  vec4 v = viewProj * vec4(uLamp.xyz, 1.);
  v.xy += q * uSize.xy * uLamp.w;
  v.z = v.w * .99999;
  gl_Position = v;
}

#pragma fragment
in vec2 q;
in vec4 c;
out vec4 o;
void main() {
  float r = length(q);
  float g = pow(max(1. - r, 0.), 3.2) + .35 * exp(-r * r * 60.);
  float s = exp(-abs(q.y) * 90.) * pow(max(1. - abs(q.x), 0.), 2.) * .55;
  vec3 k = c.rgb * (g + s * c.a);
#ifdef LDR
  k *= .5;
#endif
  o = vec4(k, 0.);
}
