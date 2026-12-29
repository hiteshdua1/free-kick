// The LED boards. Up close you can see the lamps they are made of.

#pragma vertex
layout(location = 0) in vec3 aPosition;
layout(location = 1) in vec2 aUv;
layout(location = 2) in float aStrip;
out vec2 uv;
out float depth, strip;
void main() {
  uv = aUv;
  strip = aStrip;
  depth = distance(eye.xyz, aPosition);
  gl_Position = viewProj * vec4(aPosition, 1.);
}

#pragma fragment
in vec2 uv;
in float depth, strip;
uniform sampler2D uMap;
uniform vec4 uScroll;
out vec4 o;
void main() {
  vec2 u = vec2(uv.x + uScroll.x, (uv.y + strip) * .5);
  vec3 e = texture(uMap, u).rgb;
  vec2 r = vec2(uv.x * uScroll.y, uv.y * uScroll.z);
  vec2 f = fract(r) - .5;
  float px = max(fwidth(r.x), fwidth(r.y));
  float dm = mix(1.7 * (1. - smoothstep(.16, .28, dot(f, f))), 1., smoothstep(.16, .5, px));
  o = writeColor(applyFog(e * BOARDS * dm * mix(1., .72, strip) + vec3(.006, .007, .01), depth), depth);
}
