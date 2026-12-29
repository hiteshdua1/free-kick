// Moves a vertex with the bones it hangs on, up to four of them. Bone matrices come from a texture, one row per person.

layout(location = 0) in vec4 aPosition;
layout(location = 1) in vec4 aNormal;
layout(location = 2) in vec2 aUv;
layout(location = 3) in uvec4 aBones;
layout(location = 4) in vec4 aWeights;
uniform sampler2D uBones;
uniform int uRow;
void skinVertex(out vec3 p, out vec3 n) {
  vec4 v = vec4(aPosition.xyz / 12000., 1.);  // stored as whole numbers, 1/12 mm each
  vec4 r0 = vec4(0.), r1 = r0, r2 = r0;
  for (int i = 0; i < 4; i++) {
    float w = aWeights[i];
    if (w <= 0.) continue;
    int b = int(aBones[i]) * 3;
    r0 += w * texelFetch(uBones, ivec2(b, uRow), 0);
    r1 += w * texelFetch(uBones, ivec2(b + 1, uRow), 0);
    r2 += w * texelFetch(uBones, ivec2(b + 2, uRow), 0);
  }
  p = vec3(dot(r0, v), dot(r1, v), dot(r2, v));
  vec4 m = vec4(aNormal.xyz, 0.);
  n = normalize(vec3(dot(r0, m), dot(r1, m), dot(r2, m)));
}
