// WORD 3 · Contact Shadows. A soft dark spot under each foot, darker the closer the foot is to the ground.

#pragma vertex
layout(location = 0) in vec4 aBlob;
out vec2 q;
out float s;
void main() {
  q = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2. - 1.;
  s = aBlob.w;
  vec2 w = aBlob.xy + q * aBlob.z * 2.1;
  gl_Position = vec4((w - shadowArea.xy) * shadowArea.z, 0., 1.);
}

#pragma fragment
in vec2 q;
in float s;
out vec4 o;
void main() {
  float r = dot(q, q) * 4.41;
  o = vec4(s * exp(-r * 1.15) * (1. - smoothstep(3.6, 4.4, r)));
}
