// Night sky, or plain blue for the box men.

#pragma vertex
out vec2 q;
void main() {
  q = vec2(gl_VertexID == 1 ? 3. : -1., gl_VertexID == 2 ? 3. : -1.);
  gl_Position = vec4(q, 1., 1.);
}

#pragma fragment
in vec2 q;
out vec4 o;
void main() {
  vec3 d = normalize(camForward.xyz + camRight.xyz * q.x * camRight.w + camUp.xyz * q.y * camUp.w);
  float y = max(d.y, 0.);
  vec3 s = mix(skyTop.rgb, skyMid.rgb, saturate(exp(-y * 7.))) + skyGlow.rgb * exp(-y * 18.);
  s = mix(s, uglySky.rgb, UGLY);
  o = writeColor(s, 400.);
}
