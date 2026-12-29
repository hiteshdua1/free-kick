// The ball: 12 black pentagons and 20 white hexagons on a sphere, all worked out here. No texture, so no blur.

#pragma vertex
layout(location = 0) in vec3 aPosition;
out vec3 p, q;
void main() {
  q = aPosition;
  p = ball.xyz +
      vec3(dot(ballTurn[0].xyz, aPosition), dot(ballTurn[1].xyz, aPosition), dot(ballTurn[2].xyz, aPosition)) *
          ball.w;
  gl_Position = viewProj * vec4(p, 1.);
}

#pragma fragment
in vec3 p, q;
out vec4 o;
uniform sampler2D uNoise;
const vec3 PENTAGONS[12] = vec3[12](
    vec3(0, .525731, .850651), vec3(0, -.525731, .850651), vec3(0, .525731, -.850651), vec3(0, -.525731, -.850651),
    vec3(.525731, .850651, 0), vec3(-.525731, .850651, 0), vec3(.525731, -.850651, 0), vec3(-.525731, -.850651, 0),
    vec3(.850651, 0, .525731), vec3(-.850651, 0, .525731), vec3(.850651, 0, -.525731), vec3(-.850651, 0, -.525731));
const vec3 HEXAGONS[20] = vec3[20](
    vec3(.57735), vec3(-.57735, .57735, .57735), vec3(.57735, -.57735, .57735), vec3(.57735, .57735, -.57735),
    vec3(-.57735, -.57735, .57735), vec3(-.57735, .57735, -.57735), vec3(.57735, -.57735, -.57735), vec3(-.57735),
    vec3(0, .934172, .356822), vec3(0, -.934172, .356822), vec3(0, .934172, -.356822), vec3(0, -.934172, -.356822),
    vec3(.934172, .356822, 0), vec3(-.934172, .356822, 0), vec3(.934172, -.356822, 0), vec3(-.934172, -.356822, 0),
    vec3(.356822, 0, .934172), vec3(-.356822, 0, .934172), vec3(.356822, 0, -.934172), vec3(-.356822, 0, -.934172));
void main() {
  vec3 od = normalize(q);
  vec3 n = normalize(vec3(dot(ballTurn[0].xyz, od), dot(ballTurn[1].xyz, od), dot(ballTurn[2].xyz, od)));
  vec3 V = eye.xyz - p;
  float d = length(V);
  V /= d;
  // the nearest panel owns this point; the second nearest tells how far the seam is
  float a = -9., b = -9., pent = 0.;
  vec3 na = vec3(0, 1, 0), nb = na;
  for (int i = 0; i < 12; i++) {
    float s = dot(od, PENTAGONS[i]) / 2.32744;
    if (s > a) {
      b = a;
      nb = na;
      a = s;
      na = PENTAGONS[i] / 2.32744;
      pent = 1.;
    } else if (s > b) {
      b = s;
      nb = PENTAGONS[i] / 2.32744;
    }
  }
  for (int i = 0; i < 20; i++) {
    float s = dot(od, HEXAGONS[i]) / 2.26728;
    if (s > a) {
      b = a;
      nb = na;
      a = s;
      na = HEXAGONS[i] / 2.26728;
      pent = 0.;
    } else if (s > b) {
      b = s;
      nb = HEXAGONS[i] / 2.26728;
    }
  }
  float seam = (a - b) * 2.29;
  vec3 sd = normalize(na - nb);
  float px = camForward.w * d / ball.w;
  float g = 1. - smoothstep(.004, .020 + px, seam);
  g *= 1. / (1. + px * 14.);
  vec3 c0 = mix(vec3(.80, .80, .785), vec3(.018, .019, .022), pent * smoothstep(-px, px * .6, seam + px * .3)) *
            (1. - .55 * g);
  vec3 ws = vec3(dot(ballTurn[0].xyz, sd), dot(ballTurn[1].xyz, sd), dot(ballTurn[2].xyz, sd));
  float sl = smoothstep(0., .010, seam) * (1. - smoothstep(.012, .045, seam)) / (1. + px * 30.);
  vec3 nz = texture(uNoise, od.xy * 3.1 + od.z * 1.7).rgb;
  n = normalize(n - ws * sl * .42 + (nz - .5) * .05 / (1. + px * 40.));
  float dirt = smoothstep(.55, .8, texture(uNoise, od.xy * .55 + od.z * .3).r);
  c0 = c0 * (1. - .13 * dirt) + vec3(.02, .03, .006) * .3 * dirt;
  vec3 fl = mix(vec3(.95), vec3(.05, .05, .06), pent);
  c0 = mix(c0, fl, UGLY);
  vec3 c = vec3(0.);
  float r2 = .35 * .35;
  r2 *= r2;
  float nv = max(dot(n, V), .04);
  float gd = mix(1., .35 + .65 * saturate((p.y - ball.y + ball.w) / (ball.w * 1.5)),
                 SHADOWS * exp(-max(ball.y - ball.w, 0.) * 6.));
  for (int i = 0; i < 4; i++) {
    vec3 L = lightPos[i].xyz - p;
    float d2 = dot(L, L);
    L *= inversesqrt(d2);
    vec3 E = lightColor[i].rgb / d2;
    float nl = dot(n, L);
    if (nl <= 0.) continue;
    vec3 H = normalize(L + V);
    float nh = saturate(dot(n, H));
    float dd = nh * nh * (r2 - 1.) + 1.;
    float k = .06;
    c += E * nl *
         (c0 * mix(.8, 1., gd) + min(r2 / (dd * dd) / ((nl * (1. - k) + k) * (nv * (1. - k) + k)) * .25 *
                                         (.045 + .955 * pow5(1. - saturate(dot(V, H)))),
                                     20.));
  }
  c += c0 * ambient(n) * gd + ambient(reflect(-V, n)) * (.045 + .6 * pow5(1. - nv)) * gd;
  c = uglyShade(c, c0, n);
  o = writeColor(applyFog(c, d), d);
}
