// Players: kit, skin and hair under four floodlights.

#pragma vertex
#include "skinning.glsl"
uniform int uGroup;
uniform vec4 uAtlas;
out vec3 p, n;
out vec2 uv;
out float ao;
out vec3 shadowUv;
void main() {
  skinVertex(p, n);
  uv = aUv;
  ao = aPosition.w / 32000.;
  vec4 s = selfShadow[uGroup] * vec4(p + n * .014, 1.);
  shadowUv = vec3((s.xy * .5 + .5) * uAtlas.xy + uAtlas.zw, s.z * .5 + .5);
  gl_Position = viewProj * vec4(p, 1.);
}

#pragma fragment
in vec3 p, n;
in vec2 uv;
in float ao;
in vec3 shadowUv;
out vec4 o;
uniform sampler2D uMap, uNormals, uMask;
uniform sampler2DShadow uSelfShadow;
uniform vec4 uMaterial;  // 0 kit, 1 head, 2 hair cards; bump strength; roughness; cloth sheen
uniform vec4 uKeyLight;  // index of the main lamp, self-shadow on, softness
void main() {
  vec4 tx = texture(uMap, uv);
  vec3 V = eye.xyz - p;
  float d = length(V);
  V /= d;
  bool card = uMaterial.x > 1.5;
  if (p.y > cut.x) discard;  // not built yet: a box man is still standing there
  if (card) {
    float a = (tx.a - .42) / max(fwidth(tx.a), .02) + .5;
    if (a < .5) discard;
  }
  vec3 N = normalize(n);
  if (!gl_FrontFacing && card) N = -N;
  vec3 albedo = tx.rgb;
  float skin = uMaterial.x > .5 && !card ? 1. : 0.;
  if (uMaterial.x < .5) skin = texture(uMask, uv).r;
  // bumps without stored tangents, after Christian Schüler, "Normal Mapping Without Precomputed Tangents"
  if (uMaterial.y > 0.) {
    vec3 t = texture(uNormals, uv).xyz * 2. - 1.;
    t.xy *= uMaterial.y;
    vec3 e1 = dFdx(p), e2 = dFdy(p);
    vec2 u1 = dFdx(uv), u2 = dFdy(uv);
    vec3 a = cross(e2, N), b = cross(N, e1);
    vec3 T = a * u1.x + b * u2.x, B = a * u1.y + b * u2.y;
    float m = inversesqrt(max(dot(T, T), dot(B, B)) + 1e-20);
    N = normalize(T * m * t.x + B * m * t.y + N * t.z);
  }
  // the head texture has skin and hair in one picture: tell them apart by color
  if (uMaterial.x > .5 && !card) {
    float l = dot(albedo, vec3(.3, .59, .11));
    float mxx = max(albedo.r, max(albedo.g, albedo.b)), mn = min(albedo.r, min(albedo.g, albedo.b));
    float sa = (mxx - mn) / (mxx + 1e-3);
    skin = smoothstep(.02, .07, l) * smoothstep(.25, .5, sa);
  }
  float hair = uMaterial.x > .5 ? 1. - skin : 0.;
  float rough = mix(mix(uMaterial.z, .86, hair), .46, skin);
  float sheen = uMaterial.w * (1. - skin);
  float A = mix(.25, 1., pow(ao, .8)) * mix(.55, 1., smoothstep(-.02, .35, p.y));
  float nv = max(dot(N, V), .04);
  float f0_ = mix(.024, .036, skin) * (1. - .45 * hair);
  // shadows a player throws on himself
  float s0 = 1.;
  if (uKeyLight.y > 0.) {
    float s = 0.;
    vec2 e = vec2(uKeyLight.z, uKeyLight.z * .6);
    s += texture(uSelfShadow, shadowUv + vec3(e.x, e.y, -.0022));
    s += texture(uSelfShadow, shadowUv + vec3(-e.x, -e.y, -.0022));
    s += texture(uSelfShadow, shadowUv + vec3(e.y, -e.x, -.0022));
    s += texture(uSelfShadow, shadowUv + vec3(-e.y, e.x, -.0022));
    s0 = s * .25;
  }
  vec3 c = vec3(0.);
  float a2 = rough * rough;
  a2 *= a2;
  for (int i = 0; i < 4; i++) {
    vec3 L = lightPos[i].xyz - p;
    float d2 = dot(L, L);
    L *= inversesqrt(d2);
    vec3 E = lightColor[i].rgb / d2;
    float nl = dot(N, L);
    float sh = i == int(uKeyLight.x) ? s0 : mix(1., smoothstep(.05, .75, ao), .75);
    float w = .22 * skin;
    float f = saturate((nl + w) / ((1. + w) * (1. + w))) * smoothstep(-.14, .12, dot(normalize(n), L) + .25 * skin);
    vec3 kd = albedo * f * sh;
    // light that enters the skin comes out red at the edge of a shadow
    kd += vec3(.26, .055, .028) * (saturate((nl + .38) / 1.38) * (1. - smoothstep(0., .55, nl)) * skin * .5 *
                                   (.35 + .65 * sh) * min(dot(albedo, vec3(1.2)), 1.));
    if (card) kd += albedo * .30 * saturate(-nl);
    if (nl > 0.) {
      vec3 H = normalize(L + V);
      float nh = saturate(dot(N, H)), vh = saturate(dot(V, H));
      float dd = nh * nh * (a2 - 1.) + 1.;
      float D = a2 / max(dd * dd, 1e-6);
      float k = rough * rough * .5;
      float G = 1. / ((nl * (1. - k) + k) * (nv * (1. - k) + k));
      kd += min(D * G * (f0_ + (1. - f0_) * pow5(1. - vh)) * .25, 20.) * nl * sh;
    }
    kd += (albedo * sheen + .02 * sheen) * pow(1. - nv, 3.) * saturate(nl * .7 + .3) * sh;
    c += kd * E;
  }
  vec3 am = ambient(N);
  c += albedo * am * A;
  vec3 R = reflect(-V, N);
  c += ambient(R) * (f0_ + (max(1. - rough, f0_) - f0_) * pow5(1. - nv)) * A * (1. - .5 * rough) * (1. - skin * .3);
  // the glowing edge while box men turn into players
  float ed = exp(-abs(p.y - cut.x) / .02);
  c += cutColor.rgb * ed;
  c = uglyShade(c, albedo, N);
  o = writeColor(applyFog(c, d), d);
}
