// Every spectator is one flat picture that turns to the camera. A goal ripples through the stands because each
// person reacts a moment after the last.

#pragma vertex
layout(location = 0) in vec3 aSeat;
layout(location = 1) in vec4 aLook;
layout(location = 2) in vec4 aShirt;
out vec2 uv;
out vec3 tint;
out float depth;
void main() {
  vec2 q = vec2(gl_VertexID & 1, gl_VertexID >> 1);
  float hype = HYPE, goal = GOAL_TIME, r1 = aLook.z, r2 = aLook.w;
  float am = .05 * hype * step(r1, .5 + .5 * hype);
  // 0 watching, 1 clapping, 2 arms up
  int pose = r2 < .42 - .2 * hype ? 0 : (r2 < .72 ? 1 : (r2 < .72 + .28 * hype ? 2 : 0));
  if (goal >= 0.) {
    float dl = .06 + .40 * fract(r1 * 7.3);
    float up = saturate((goal - dl) / .16) * (1. - smoothstep(5., 9., goal) * .6);
    if (up > .5 && r1 < .88) pose = 2;
    am += up * .20 * step(r1, .88);
  }
  float y = abs(sin(CLOCK * (1.6 + r2) * PI + aLook.x * 6.283)) * am;
  vec3 R = normalize(vec3(camRight.x, 0., camRight.z));
  float sc = .93 + .14 * fract(r2 * 5.1);
  float fl = fract(r1 * 13.7) < .5 ? q.x : 1. - q.x;
  vec3 p = aSeat + R * ((q.x - .5) * 1.125 * sc) + vec3(0., (q.y * 2.25 - .03) * sc + y, 0.);
  float av = floor(aLook.y * 15. + .5);
  uv = vec2((av + mix(.012, .988, fl)) / 16., (float(2 - pose) + mix(.006, .994, q.y)) / 3.);
  vec3 E = vec3(0.);
  for (int i = 0; i < 4; i++) {
    vec3 L = lightPos[i].xyz - aSeat;
    float d2 = dot(L, L);
    E += lightColor[i].rgb / d2 * lightColor[i].w;
  }
  E = E * (.45 + .75 * q.y) + ambientUp.rgb * .75;
  tint = E * aShirt.rgb * 2. * CROWD * mix(1., .62, smoothstep(12., 34., aSeat.y));
  depth = distance(eye.xyz, p);
  gl_Position = viewProj * vec4(p, 1.);
  if (CROWD <= .002) gl_Position = vec4(2., 2., 2., 1.);
}

#pragma fragment
in vec2 uv;
in vec3 tint;
in float depth;
uniform sampler2D uMap;
out vec4 o;
void main() {
  vec4 t = texture(uMap, uv, -.4);
  float a = (t.a - .45) / max(fwidth(t.a), .06) + .5;
  if (a < .08) discard;
  vec3 c = applyFog(t.rgb * tint, depth);
#ifdef LDR
  c = c / (1. + max(c.r, max(c.g, c.b)));
#endif
  o = vec4(c, saturate(a));
}
