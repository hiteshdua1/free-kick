// Put in front of every shader: the numbers that change once per frame, fog, light from the sky, a random function.
// Distances are meters. The goal line is z = 0 and the pitch runs towards +z.

#define PI 3.14159265

layout(std140) uniform Frame {
  mat4 viewProj;
  vec4 eye, camRight, camUp, camForward;          // camForward.w: size of one pixel at 1 m
  vec4 lightPos[4];                               // the four floodlights
  vec4 lightColor[4];                             // w: how much of it reaches the stands
  vec4 ambientUp, ambientDown, ambientSide, fog;  // fog.w: density
  vec4 skyTop, skyMid, skyGlow, uglySky;
  vec4 flags0, flags1, flags2;  // which words are on, see below
  vec4 wave, waveOn;            // a new word spreads from a point: center xz, radius, soft edge
  vec4 shadowArea;              // the patch of ground the shadow maps cover: center xz, 1 / half size
  vec4 ball;                    // center xyz, radius
  vec4 wind;                    // direction xz, strength, time
  vec4 uglyLight;               // one lamp for the "make it realistic" look
  vec4 cut;                     // people are drawn below cut.x, box men above it
  vec4 cutColor;
  vec4 ballTurn[3];    // the ball's rotation, one row each
  mat4 selfShadow[3];  // kicker, wall, keeper as seen from the key light
};
#define UGLY flags0.x     // 1: box men on flat green
#define GRASS flags0.y    // word 1
#define STRIPES flags0.z  // word 2
#define SHADOWS flags0.w  // word 3
#define CONTACT flags1.x  // word 3
#define LINES flags1.y
#define CROWD flags1.z      // word 12
#define BOARDS flags1.w     // word 12
#define HYPE flags2.x       // how excited the crowd is
#define GOAL_TIME flags2.y  // seconds since the goal, or -1
#define CLOCK flags2.w

float saturate(float x) { return clamp(x, 0., 1.); }
float pow5(float x) {
  float a = x * x;
  return a * a * x;
}
// Color plus distance, which the depth-of-field pass needs. LDR is for phones without float render targets.
vec4 writeColor(vec3 c, float d) {
#ifdef LDR
  c = max(c, 0.);
  return vec4(c / (1. + max(c.r, max(c.g, c.b))), 1. / (1. + d * .04));
#else
  return vec4(clamp(c, 0., 60.), d);
#endif
}
vec3 applyFog(vec3 c, float d) { return mix(c, fog.rgb, (1. - exp(-d * fog.w)) * (1. - UGLY)); }
vec3 ambient(vec3 n) {
  return mix(ambientDown.rgb, ambientUp.rgb, n.y * .5 + .5) + ambientSide.rgb * (1. - abs(n.y));
}
// How far a word is switched on at ground point p. While it spreads, k is 1 and only the ground inside the wave has it.
float wordAmount(float f, float k, vec2 p) {
  return f * mix(1., 1. - smoothstep(wave.z - wave.w, wave.z, distance(p, wave.xy)), k);
}
vec3 uglyShade(vec3 c, vec3 alb, vec3 n) {
  return mix(c, alb * (uglyLight.w + (1. - uglyLight.w) * max(dot(n, uglyLight.xyz), 0.)), UGLY);
}
// pcg3d, from Jarzynski and Olano, "Hash Functions for GPU Rendering" (2020)
uvec3 pcg(uvec3 v) {
  v = v * 1664525u + 1013904223u;
  v.x += v.y * v.z;
  v.y += v.z * v.x;
  v.z += v.x * v.y;
  v ^= v >> 16u;
  v.x += v.y * v.z;
  v.y += v.z * v.x;
  v.z += v.x * v.y;
  return v;
}
vec3 random3(ivec3 k) { return vec3(pcg(uvec3(k + ivec3(40000))) & uvec3(0xffffu)) / 65535.; }
