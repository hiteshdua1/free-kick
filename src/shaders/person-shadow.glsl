// WORD 3 · Contact Shadows. Players pressed flat on the ground, once per floodlight.

#pragma vertex
#include "skinning.glsl"
#include "ground-projection.glsl"
flat out vec4 lamp;
out float height;
void main() {
  vec3 p, n;
  skinVertex(p, n);
  height = p.y;
  projectToGround(p, gl_InstanceID, gl_Position, lamp);
}

#pragma fragment
flat in vec4 lamp;
in float height;
out vec4 o;
void main() {
  if (height > cut.x) discard;
  o = lamp;
}
