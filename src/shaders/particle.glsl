// Bits of turf and confetti: small tumbling squares.

#pragma vertex
layout(location = 0) in vec4 aPosition;
layout(location = 1) in vec4 aRotation;
layout(location = 2) in vec4 aColor;
out vec3 c;
out float depth;
void main() {
  vec2 q = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2. - 1.;
  vec4 Q = aRotation;
  vec3 v = vec3(q.x * aPosition.w, q.y * aPosition.w * aColor.w, 0.);
  vec3 t = 2. * cross(Q.xyz, v);
  v = v + Q.w * t + cross(Q.xyz, t);
  vec3 p = aPosition.xyz + v;
  vec3 n = vec3(0, 0, 1);
  t = 2. * cross(Q.xyz, n);
  n = n + Q.w * t + cross(Q.xyz, t);
  vec3 E = vec3(0.);
  for (int i = 0; i < 4; i++) {
    vec3 L = lightPos[i].xyz - p;
    float d2 = dot(L, L);
    E += lightColor[i].rgb / d2 * (.25 + .75 * abs(dot(n, normalize(L))));
  }
  c = aColor.rgb * (E + ambientUp.rgb);
  c = mix(c, aColor.rgb, UGLY);
  depth = distance(eye.xyz, p);
  gl_Position = viewProj * vec4(p, 1.);
}

#pragma fragment
in vec3 c;
in float depth;
out vec4 o;
void main() { o = writeColor(applyFog(c, depth), depth); }
