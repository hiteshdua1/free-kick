// A thin layer over WebGL 2: the context, shader programs, textures, and pictures that can be drawn into.
export let gl;
export let HDR = true; // can this machine draw into textures that hold very bright values?
export let MAX_SAMPLES = 4; // for smooth edges
let anisotropy; // the extension that keeps textures sharp when they are seen at a flat angle

// Returns false if the browser cannot do it.
export function initGL(canvas) {
  gl = canvas.getContext('webgl2', {
    antialias: false,
    alpha: false,
    depth: false,
    stencil: false,
    powerPreference: 'high-performance',
  });
  if (!gl) return false;
  gl.getExtension('EXT_color_buffer_float');
  gl.getExtension('EXT_color_buffer_half_float');
  gl.getExtension('OES_texture_float_linear');
  anisotropy = gl.getExtension('EXT_texture_filter_anisotropic');

  // try it out: some phones say yes and then cannot
  const test = createTarget(4, 4, gl.RGBA16F);
  HDR = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  deleteTarget(test);
  const samples = gl.getInternalformatParameter(gl.RENDERBUFFER, HDR ? gl.RGBA16F : gl.RGBA8, gl.SAMPLES);
  MAX_SAMPLES = samples?.length ? Math.min(4, samples[0]) : 0;
  while (gl.getError());
  return true;
}

// ------------------------------------------------------------------------------------------------ shaders

// Blocks of numbers that several shaders share: their names, and the slot each one is connected to
export const UBO = { Frame: 0, Chunks: 1 };

// One vertex shader and one fragment shader. program.use().tex('uMap', texture).set('uColor', [1, 0, 0, 1])
export class Program {
  constructor(name, common, vertex, fragment, define = '') {
    this.name = name;
    this.program = gl.createProgram();
    this.uniforms = {};
    const head =
      '#version 300 es\nprecision highp float;precision highp int;precision highp sampler2D;precision highp sampler2DShadow;\n' +
      (HDR ? '' : '#define LDR 1\n') +
      define +
      common;
    this.shaders = [
      [gl.VERTEX_SHADER, vertex],
      [gl.FRAGMENT_SHADER, fragment],
    ].map(([type, code]) => {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, head + code);
      gl.compileShader(shader);
      gl.attachShader(this.program, shader);
      return shader;
    });
    gl.linkProgram(this.program);
  }

  // Call this after all programs have been started, so the driver can compile them side by side.
  finish() {
    const { program, uniforms } = this;
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      const log = this.shaders.map(shader => gl.getShaderInfoLog(shader)).join('\n');
      throw new Error(`shader ${this.name}\n${log}${gl.getProgramInfoLog(program)}`);
    }
    for (const block in UBO) {
      const index = gl.getUniformBlockIndex(program, block);
      if (index !== gl.INVALID_INDEX) gl.uniformBlockBinding(program, index, UBO[block]);
    }
    gl.useProgram(program);
    let unit = 0;
    for (let i = 0; i < gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS); i++) {
      const { name, type } = gl.getActiveUniform(program, i);
      const place = gl.getUniformLocation(program, name);
      if (!place) continue; // it is in one of the shared blocks
      const isTexture = type === gl.SAMPLER_2D || type === gl.SAMPLER_2D_SHADOW;
      if (isTexture) gl.uniform1i(place, unit);
      uniforms[name.replace(/\[0\]$/, '')] = isTexture ? { place, unit: unit++ } : { place, type };
    }
  }

  use() {
    gl.useProgram(this.program);
    return this;
  }

  // Uniforms that a shader does not use in the end are thrown out by the compiler, so both of these allow for that.
  tex(name, texture) {
    const uniform = this.uniforms[name];
    if (!uniform) return this;
    gl.activeTexture(gl.TEXTURE0 + uniform.unit);
    gl.bindTexture(gl.TEXTURE_2D, texture.t || texture);
    return this;
  }

  // value: a number or a list of numbers
  set(name, value) {
    const uniform = this.uniforms[name];
    if (!uniform) return this;
    const { place, type } = uniform;
    const list = value.length === undefined ? [value] : value;
    if (type === gl.FLOAT) gl.uniform1fv(place, list);
    else if (type === gl.FLOAT_VEC2) gl.uniform2fv(place, list);
    else if (type === gl.FLOAT_VEC3) gl.uniform3fv(place, list);
    else if (type === gl.FLOAT_VEC4) gl.uniform4fv(place, list);
    else if (type === gl.INT) gl.uniform1iv(place, list);
    else if (type === gl.INT_VEC2) gl.uniform2iv(place, list);
    else throw new Error(`${this.name}: ${name} has a type that set() does not know`);
    return this;
  }
}

// ------------------------------------------------------------------------------------------------ textures

const levels = (w, h) => Math.floor(Math.log2(Math.max(w, h))) + 1;

// smooth: blend between pixels, repeat: start again at the edge, mipmaps: smaller copies for when it is far away
function textureStyle({ smooth, repeat, mipmaps }) {
  const near = smooth ? gl.LINEAR : gl.NEAREST;
  const wrap = repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE;
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mipmaps ? gl.LINEAR_MIPMAP_LINEAR : near);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, near);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
  if (!mipmaps || !anisotropy) return;
  const most = gl.getParameter(anisotropy.MAX_TEXTURE_MAX_ANISOTROPY_EXT);
  gl.texParameterf(gl.TEXTURE_2D, anisotropy.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(8, most));
}

export function createTexture(
  w,
  h,
  format,
  { data = null, smooth = true, repeat = false, mipmaps = false } = {},
) {
  const t = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texStorage2D(gl.TEXTURE_2D, mipmaps ? levels(w, h) : 1, format, w, h);
  if (data) updateTexture({ t, w, h }, format, data);
  if (mipmaps) gl.generateMipmap(gl.TEXTURE_2D);
  textureStyle({ smooth, repeat, mipmaps });
  return { t, w, h };
}

export function updateTexture({ t, w, h }, format, data) {
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  const type = format === gl.RGBA32F ? gl.FLOAT : gl.UNSIGNED_BYTE;
  gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, w, h, gl.RGBA, type, data);
}

// color: false for pictures that hold numbers, such as masks and bumps
export function textureFromImage(image, { color = true, repeat = false } = {}) {
  const { width: w, height: h } = image;
  const t = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
  gl.texStorage2D(gl.TEXTURE_2D, levels(w, h), color ? gl.SRGB8_ALPHA8 : gl.RGBA8, w, h);
  gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, image);
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  textureStyle({ smooth: true, repeat, mipmaps: true });
  return { t, w, h };
}

// ------------------------------------------------------------------------------------------------ targets

// A target is something to draw into: { f: framebuffer, t: texture with the result, w, h, extra: other buffers }

export function createTarget(w, h, format) {
  const texture = createTexture(w, h, format);
  const f = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, f);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture.t, 0);
  return { ...texture, f, extra: [] };
}

// Only distances, no colors. Used for shadows: a shader can ask it "is this point further away?"
export function createDepthTarget(w, h) {
  const t = gl.createTexture();
  const f = gl.createFramebuffer();
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, w, h);
  textureStyle({ smooth: true });
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL);
  gl.bindFramebuffer(gl.FRAMEBUFFER, f);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, t, 0);
  gl.drawBuffers([gl.NONE]);
  gl.readBuffer(gl.NONE);
  return { t, f, w, h, extra: [] };
}

// Several samples per pixel, for smooth edges. Has no texture: the result is copied into another target.
// Returns null if the machine cannot do it.
export function createMultisampleTarget(w, h, samples) {
  const f = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, f);
  const attach = (place, format) => {
    const buffer = gl.createRenderbuffer();
    gl.bindRenderbuffer(gl.RENDERBUFFER, buffer);
    gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, format, w, h);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, place, gl.RENDERBUFFER, buffer);
    return buffer;
  };
  const extra = [
    attach(gl.COLOR_ATTACHMENT0, HDR ? gl.RGBA16F : gl.RGBA8),
    attach(gl.DEPTH_ATTACHMENT, gl.DEPTH_COMPONENT24),
  ];
  const target = { f, w, h, extra };
  if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE) return target;
  deleteTarget(target);
  return null;
}

// Lets things hide each other in this target
export function addDepth(target) {
  const depth = gl.createRenderbuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, target.f);
  gl.bindRenderbuffer(gl.RENDERBUFFER, depth);
  gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, target.w, target.h);
  gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depth);
  target.extra.push(depth);
}

export function deleteTarget(target) {
  if (!target) return;
  if (target.t) gl.deleteTexture(target.t);
  gl.deleteFramebuffer(target.f);
  target.extra.forEach(buffer => gl.deleteRenderbuffer(buffer));
}

// ------------------------------------------------------------------------------------------------ shapes

// data: a typed array, or a size in bytes
export function createBuffer(data, usage = gl.STATIC_DRAW, type = gl.ARRAY_BUFFER) {
  const buffer = gl.createBuffer();
  gl.bindBuffer(type, buffer);
  gl.bufferData(type, data, usage);
  return buffer;
}

// Tells the graphics card how to read the numbers in the buffers. One entry per shader input:
// [location, buffer, how many numbers, type, turn into 0 to 1?, bytes from one to the next, bytes before the first one,
//  1 to move on once per copy instead of once per corner, whole numbers?]
export function createVertexArray(inputs, indices) {
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  for (const [
    at,
    buffer,
    size,
    type = gl.FLOAT,
    unit = false,
    stride = 0,
    first = 0,
    each = 0,
    whole,
  ] of inputs) {
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.enableVertexAttribArray(at);
    if (whole) gl.vertexAttribIPointer(at, size, type, stride, first);
    else gl.vertexAttribPointer(at, size, type, unit, stride, first);
    if (each) gl.vertexAttribDivisor(at, each);
  }
  if (indices) gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indices);
  gl.bindVertexArray(null);
  return vao;
}
