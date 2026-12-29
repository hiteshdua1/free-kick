// One triangle that covers the whole screen.

out vec2 uv;
void main() {
  vec2 q = vec2(gl_VertexID == 1 ? 3. : -1., gl_VertexID == 2 ? 3. : -1.);
  uv = q * .5 + .5;
  gl_Position = vec4(q, 0., 1.);
}
