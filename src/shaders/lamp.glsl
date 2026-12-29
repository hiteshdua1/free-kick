// The floodlights and the roof lights themselves.

#pragma vertex
layout(location = 0) in vec3 aPosition;
layout(location = 1) in float aLamp;
uniform float uPower[5];
out float power;
out float depth;
void main() {
  power = uPower[int(aLamp)];
  depth = distance(eye.xyz, aPosition);
  gl_Position = viewProj * vec4(aPosition, 1.);
}

#pragma fragment
in float power, depth;
out vec4 o;
void main() { o = writeColor(vec3(1., .985, .95) * power + vec3(.01, .012, .016), depth); }
