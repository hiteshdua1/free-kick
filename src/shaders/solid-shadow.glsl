// WORD 3 · Contact Shadows. The goal frame, and with INST the box men, pressed flat on the ground.

#pragma vertex
#include "ground-projection.glsl"
layout(location = 0) in vec3 aPosition;
#ifdef INST
layout(location = 4) in vec4 row0;
layout(location = 5) in vec4 row1;
layout(location = 6) in vec4 row2;
#endif
uniform int uLight;
flat out vec4 lamp;
out float height;
void main() {
  vec3 p = aPosition;
  int i = gl_InstanceID;
#ifdef INST
  vec4 v = vec4(aPosition, 1.);
  p = vec3(dot(row0, v), dot(row1, v), dot(row2, v));
  i = uLight;
#endif
  height = p.y;
  projectToGround(p, i, gl_Position, lamp);
}

#pragma fragment
flat in vec4 lamp;
in float height;
out vec4 o;
void main() {
#ifdef INST
  if (height < cut.x && cut.x < 4.) discard;
#else
  if (height > cut.x) discard;
#endif
  o = lamp;
}
