// Flattens a point onto the ground along the ray from floodlight i, and marks which light it belongs to.

void projectToGround(vec3 p, int i, out vec4 pos, out vec4 m) {
  vec3 l = lightPos[i].xyz;
  p.y = max(p.y, 0.);
  vec2 g = l.xz + (p.xz - l.xz) * (l.y / (l.y - p.y));
  pos = vec4((g - shadowArea.xy) * shadowArea.z, 0., 1.);
  m = vec4(i == 0, i == 1, i == 2, i == 3);
}
