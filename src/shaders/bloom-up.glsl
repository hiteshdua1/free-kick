// Bloom, second half: grow it back, adding the sharper step each time. Same source as bloom-down.glsl.

#pragma vertex
#include "fullscreen.glsl"

#pragma fragment
#include "hdr.glsl"
in vec2 uv;
uniform sampler2D uSource, uSharp;
uniform vec4 uTexel;  // one pixel xy, weight of the blurred step, weight of the sharp step
out vec4 o;
vec3 g(vec2 d) { return decodeHdr(texture(uSource, uv + d * uTexel.xy)).rgb; }
void main() {
  vec3 c = g(vec2(0)) * 4. + (g(vec2(1, 0)) + g(vec2(-1, 0)) + g(vec2(0, 1)) + g(vec2(0, -1))) * 2. + g(vec2(1, 1)) +
           g(vec2(-1, 1)) + g(vec2(1, -1)) + g(vec2(-1, -1));
  o = encodeHdr(vec4(decodeHdr(texture(uSharp, uv)).rgb * uTexel.w + c / 16. * uTexel.z, 1.));
}
