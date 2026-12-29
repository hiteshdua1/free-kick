// Phones that cannot store bright values squeeze them on the way in and stretch them on the way out.

#ifdef LDR
vec4 decodeHdr(vec4 c) {
  return vec4(c.rgb / max(1. - max(c.r, max(c.g, c.b)), .004), (1. / max(c.a, .02) - 1.) * 25.);
}
vec4 encodeHdr(vec4 c) { return vec4(c.rgb / (1. + max(c.r, max(c.g, c.b))), c.a); }
#else
vec4 decodeHdr(vec4 c) { return c; }
vec4 encodeHdr(vec4 c) { return c; }
#endif
