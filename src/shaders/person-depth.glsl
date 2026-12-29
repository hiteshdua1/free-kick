// Players seen from the main floodlight, so that an arm can throw a shadow on a chest.

#pragma vertex
#include "skinning.glsl"
uniform int uGroup;
void main() {
  vec3 p, n;
  skinVertex(p, n);
  gl_Position = selfShadow[uGroup] * vec4(p, 1.);
}

#pragma fragment
void main() {}
