// Softens the shadow maps, sideways and then up and down.

#pragma vertex
#include "fullscreen.glsl"

#pragma fragment
in vec2 uv;
uniform sampler2D uSource;
uniform vec2 uStep;
out vec4 o;
void main() {
  o = texture(uSource, uv) * .30 + (texture(uSource, uv + uStep * 1.35) + texture(uSource, uv - uStep * 1.35)) * .24 +
      (texture(uSource, uv + uStep * 3.1) + texture(uSource, uv - uStep * 3.1)) * .11;
}
