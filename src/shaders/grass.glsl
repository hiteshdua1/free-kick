// WORD 1 · Grass Instancing
// There is no model of grass anywhere. One small strip of triangles is drawn over 100,000 times, and this shader
// gives every copy its own place, height, lean, color and light. Renderer.drawGrass() picks the tiles in view.

#pragma vertex
#include "pitch.glsl"
layout(std140) uniform Chunks { vec4 tiles[1024]; };  // two tiles in each vec4
uniform vec4 uBlade;                                  // cell size, half width, height, segments
uniform vec4 uFade;                                   // fade in a,b  fade out a,b (meters from the lens)
uniform ivec2 uTiles;                                 // cells per side, lod
uniform vec4 uPress;                                  // the ball flattens the grass: x, z, radius, strength
out vec3 color;
out float depth;

void main() {
  // which blade is this, and where does it grow? The cell number seeds the luck, so a blade never moves
  int perTile = uTiles.x * uTiles.x, blade = gl_InstanceID % perTile, tile = gl_InstanceID / perTile;
  vec4 pair = tiles[tile >> 1];
  vec2 org = (tile & 1) == 0 ? pair.xy : pair.zw;
  ivec2 cell = ivec2(org) * uTiles.x + ivec2(blade % uTiles.x, blade / uTiles.x);
  vec3 a = random3(ivec3(cell, uTiles.y)), b = random3(ivec3(cell, uTiles.y + 17));
  vec2 spot = (vec2(cell) + a.xy) * uBlade.x;
  vec3 root = vec3(spot.x, 0., spot.y);
  vec3 V = eye.xyz - root;
  float dist = length(V);
  V /= dist;
  depth = dist;
  vec2 toEye = normalize(V.xz + 1e-4);
  // blades far from their level of detail shrink away, so the switch between levels cannot be seen
  float grown = wordAmount(GRASS, waveOn.x, spot);
  float overshoot = 1. + .55 * sin(PI * saturate(grown)) * step(grown, .999);
  float size = smoothstep(uFade.x, uFade.y, dist) * (1. - smoothstep(uFade.z, uFade.w, dist)) * grown * overshoot;
  if (size < .02 || abs(spot.x) > 44. || spot.y < -9.) {
    gl_Position = vec4(2., 2., 2., 1.);
    color = vec3(0.);
    return;
  }
  // this vertex: how far up the blade, and left or right
  float segments = uBlade.w;
  int corner = gl_VertexID;
  float up = min(float(corner >> 1) / segments, 1.);
  float side = float(corner & 1) * 2. - 1.;
  if (float(corner >> 1) >= segments) side = 0.;
  // stripes, white paint, size
  float band = mowingBand(spot, V.xz);
  float stripes = wordAmount(STRIPES, waveOn.y, spot);
  float bandZ = clamp(sin(spot.y / 5.5 * PI) * 14., -1., 1.),
        bandX = clamp(sin((spot.x + 2.75) / 5.5 * PI) * 14., -1., 1.);
  float paint = pitchLines(spot + (a.xy - .5) * .014, vec2(max(camForward.w * dist, .004))) * LINES;
  float height = uBlade.z * (.72 + .5 * b.x) * size * (1. - .62 * paint * smoothstep(4., 12., dist) - .25 * paint);
  float halfWidth = max(uBlade.y * (.7 + .6 * b.y), camForward.w * dist * .42);
  // turn each blade its own way, but mostly towards the eye so it never vanishes edge-on
  float angle = a.z * 2. * PI;
  vec2 across = vec2(cos(angle), sin(angle));
  vec2 faceEye = vec2(-toEye.y, toEye.x);
  across = normalize(mix(across, faceEye * sign(dot(across, faceEye) + 1e-4), .62));
  vec2 leanDir = vec2(-across.y, across.x) * (b.z * 2. - 1.);
  vec2 lean = leanDir * (.18 + .55 * b.x) + vec2(bandX * .16, -bandZ * .30) * stripes;
  // wind, then the ball
  float gust = texture(uNoise, spot * .012 + wind.xy * wind.w * .010).g - .5;
  lean += wind.xy * (gust * 1.6 + .12 * sin(wind.w * 3.1 + a.x * 6. + spot.x * 2.)) * wind.z;
  vec2 fromBall = spot - uPress.xy;
  float ballDist = length(fromBall);
  float pressed = uPress.w * (1. - smoothstep(uPress.z * .55, uPress.z, ballDist));
  lean += fromBall / (ballDist + .03) * pressed * 1.3;
  height *= 1. - .62 * pressed;
  // the blade bends more towards the tip
  float bend = pow(up, 1.7);
  vec3 point = root + vec3(across.x, 0., across.y) * (side * halfWidth * (1. - .35 * up * up)) +
               vec3(lean.x * bend, up * (1. - .16 * dot(lean, lean) * up), lean.y * bend) * height;
  gl_Position = viewProj * vec4(point, 1.);
  // color: dark roots, bright tips, a few dry blades
  float patches = texture(uNoise, spot * .06875).r;
  float far = smoothstep(9., 34., dist);
  vec3 rootColor = vec3(.020, .046, .0085), tipColor = vec3(.088, .200, .026);
  tipColor = mix(tipColor, vec3(.150, .235, .030), a.x * .5);
  tipColor = mix(tipColor, vec3(.045, .150, .022), b.y * .45);
  tipColor = mix(tipColor, vec3(.26, .24, .09), step(.978, b.z) * .6);
  tipColor = mix(tipColor, vec3(.083, .180, .025), far * .75);
  float stripe = 1. + .56 * band * stripes;
  tipColor *= (.78 + .42 * patches) * stripe;
  float dry = smoothstep(.55, .8, texture(uNoise, spot * .013 + .3).r) * .5;
  tipColor = mix(tipColor, tipColor * vec3(1.25, 1.02, .8), dry);
  float tipness = smoothstep(.02, .9, up + .10 * far);
  vec3 albedo = mix(rootColor * mix(1., 1.5, far), tipColor, tipness);
  paint *= smoothstep(.08, .4, up) * (.84 + .2 * a.z);
  albedo = mix(albedo, vec3(.80, .82, .78), paint * .94);
  vec3 through = mix(vec3(tipColor.r * 1.35, tipColor.g * 1.18, tipColor.b * .5) * smoothstep(.1, .8, up),
                     vec3(.25, .26, .22), paint) *
                 .8;
  // light: all four floodlights, plus some that shines through the blade
  float ballAo;
  vec2 shadowSpot = spot + lean * height * bend;
  vec4 shadow = floodlightShadow(shadowSpot) * ballShadow(shadowSpot, ballAo);
  float ao = mix(.34, 1., up * (.7 + .3 * up)) * mix(1., contactShadow(shadowSpot) * ballAo, .9);
  ao = mix(ao, mix(.62, 1., up), far);
  vec3 bladeNormal = normalize(vec3(-across.y, .30, across.x));
  if (dot(bladeNormal, V) < 0.) bladeNormal = vec3(-bladeNormal.x, bladeNormal.y, -bladeNormal.z);
  vec3 N = normalize(vec3(0, 1, 0) * .95 + bladeNormal * .62);
  vec3 light = vec3(0.);
  for (int i = 0; i < 4; i++) {
    vec3 L = lightPos[i].xyz - point;
    float d2 = dot(L, L);
    L *= inversesqrt(d2);
    vec3 E = lightColor[i].rgb / d2 * mix(1., shadow[i], .96) * mix(.45, 1., ao);
    float nl = dot(N, L);
    light += albedo * E * (.30 * L.y + .70 * saturate(nl));
    light += through * E * (.42 * saturate(-dot(bladeNormal, L)) * (.45 + .9 * pow(saturate(dot(-V, L)), 2.)));
    vec3 H = normalize(L + V);
    light += E * pow(saturate(dot(N, H)), 26.) * .055 * up * (1. - far * .6) * (1. - paint) * (.4 + b.x);
  }
  light += (albedo + through * .3) * ambient(vec3(0, 1, 0)) * ao;
  color = applyFog(uglyShade(light, albedo, vec3(0, 1, 0)), dist);
}

#pragma fragment
in vec3 color;
in float depth;
out vec4 o;
void main() { o = writeColor(color, depth); }
