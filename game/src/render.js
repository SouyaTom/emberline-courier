// WebGL renderer: one lambert + hemisphere shader with warm dusk fog, a sky
// dome shader with sun glow, and a small geometry builder every prop uses.
// No library, no textures: all colour is vertex colour, all light is analytic.

import { clamp, cross, hexColor, normalize, sub } from './math.js';

export const PALETTE = {
  meadow: hexColor('#67934c'), meadowDry: hexColor('#a89a58'), forest: hexColor('#2e5d43'),
  forestDeep: hexColor('#1f4636'), rock: hexColor('#7a6a72'), rockWarm: hexColor('#96755f'),
  snow: hexColor('#f6e8dd'), sand: hexColor('#d9b57e'), water: hexColor('#1e7d86'),
  cream: hexColor('#f7ead2'), coral: hexColor('#f4572e'), coralDeep: hexColor('#c93a1e'),
  teal: hexColor('#15917f'), ink: hexColor('#232038'), amber: hexColor('#ffb35c'),
  gold: hexColor('#ffc94d'), white: hexColor('#fffaf0'), roof: hexColor('#8a4a3a'),
  roofSlate: hexColor('#4a4a66'), trunk: hexColor('#5a4030'), glass: hexColor('#1d2b3d'),
};

const VERT = `
attribute vec3 aPos; attribute vec3 aNormal; attribute vec3 aColor; attribute float aEmissive;
uniform mat4 uMVP; uniform mat4 uModel;
varying vec3 vColor; varying vec3 vNormal; varying vec3 vWorld; varying float vEmissive;
void main(){
  vec4 world = uModel * vec4(aPos, 1.0);
  vWorld = world.xyz;
  vNormal = normalize(mat3(uModel[0].xyz, uModel[1].xyz, uModel[2].xyz) * aNormal);
  vColor = aColor; vEmissive = aEmissive;
  gl_Position = uMVP * vec4(aPos, 1.0);
}`;

const FRAG = `
precision mediump float;
varying vec3 vColor; varying vec3 vNormal; varying vec3 vWorld; varying float vEmissive;
uniform vec3 uSunDir; uniform vec3 uCam; uniform vec3 uFogColor; uniform float uAlpha;
void main(){
  vec3 n = normalize(vNormal);
  float sun = max(dot(n, uSunDir), 0.0);
  float hemi = 0.5 + 0.5 * n.y;
  vec3 lit = vColor * (0.34 + 0.30 * hemi) + vColor * vec3(1.25, 0.78, 0.52) * sun * 0.95;
  // Warm bounce off the valley floor on downward faces.
  lit += vColor * vec3(0.30, 0.16, 0.10) * max(-n.y, 0.0);
  vec3 col = mix(lit, vColor * 1.55, clamp(vEmissive, 0.0, 1.0));
  float d = distance(uCam, vWorld);
  float fog = 1.0 - exp(-d * 0.000105);
  col = mix(col, uFogColor, clamp(fog, 0.0, 0.92));
  gl_FragColor = vec4(col, uAlpha);
}`;

const SKY_VERT = `
attribute vec2 aPos; varying vec2 vUv;
void main(){ vUv = aPos; gl_Position = vec4(aPos, 0.9999, 1.0); }`;

const SKY_FRAG = `
precision mediump float;
varying vec2 vUv;
uniform vec3 uCamFwd; uniform vec3 uCamRight; uniform vec3 uCamUp;
uniform vec3 uSunDir; uniform float uAspect; uniform float uTime;
float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
void main(){
  vec3 dir = normalize(uCamFwd + uCamRight * vUv.x * uAspect * 0.72 + uCamUp * vUv.y * 0.72);
  float h = clamp(dir.y, -0.25, 1.0);
  vec3 zenith = vec3(0.16, 0.20, 0.42);
  vec3 mid = vec3(0.55, 0.36, 0.52);
  vec3 horizon = vec3(1.0, 0.55, 0.30);
  vec3 col = mix(horizon, mid, smoothstep(0.0, 0.22, h));
  col = mix(col, zenith, smoothstep(0.18, 0.75, h));
  float sunAmt = max(dot(dir, uSunDir), 0.0);
  col += vec3(1.0, 0.52, 0.22) * pow(sunAmt, 6.0) * 0.55;
  col += vec3(1.0, 0.72, 0.42) * pow(sunAmt, 90.0) * 0.9;
  col += vec3(1.0, 0.88, 0.66) * smoothstep(0.9993, 0.9997, sunAmt) * 1.6;
  // First stars in the upper sky, away from the sun.
  vec2 sp = floor(dir.xz / max(0.02, 1.0 - dir.y) * 40.0);
  float star = step(0.997, hash(sp)) * smoothstep(0.35, 0.8, h) * (1.0 - pow(sunAmt, 3.0));
  col += vec3(0.9, 0.93, 1.0) * star * (0.5 + 0.5 * sin(uTime * 2.0 + hash(sp + 7.0) * 40.0));
  gl_FragColor = vec4(col, 1.0);
}`;

function compile(gl, type, src) {
  const sh = gl.createShader(type);
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    throw new Error('shader: ' + gl.getShaderInfoLog(sh));
  }
  return sh;
}
function program(gl, vert, frag) {
  const p = gl.createProgram();
  gl.attachShader(p, compile(gl, gl.VERTEX_SHADER, vert));
  gl.attachShader(p, compile(gl, gl.FRAGMENT_SHADER, frag));
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error('link failed');
  const locs = {};
  const nAttr = gl.getProgramParameter(p, gl.ACTIVE_ATTRIBUTES);
  for (let i = 0; i < nAttr; i++) {
    const info = gl.getActiveAttrib(p, i);
    locs[info.name] = gl.getAttribLocation(p, info.name);
  }
  const nUni = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < nUni; i++) {
    const info = gl.getActiveUniform(p, i);
    locs[info.name] = gl.getUniformLocation(p, info.name);
  }
  return { p, locs };
}

// Accumulates flat-shaded triangles: position, normal, colour, emissive.
export class Builder {
  constructor() { this.data = []; }
  tri(a, b, c, color, emissive = 0) {
    const n = normalize(cross(sub(b, a), sub(c, a)));
    for (const v of [a, b, c]) this.data.push(v[0], v[1], v[2], n[0], n[1], n[2], color[0], color[1], color[2], emissive);
  }
  quad(a, b, c, d, color, emissive = 0) { this.tri(a, b, c, color, emissive); this.tri(a, c, d, color, emissive); }
  // Axis-aligned box, optionally yawed around its centre.
  box(cx, cy, cz, sx, sy, sz, color, yaw = 0, emissive = 0) {
    const hx = sx / 2, hy = sy / 2, hz = sz / 2;
    const cos = Math.cos(yaw), sin = Math.sin(yaw);
    const corner = (x, y, z) => [cx + x * cos + z * sin, cy + y, cz - x * sin + z * cos];
    const c = [
      corner(-hx, -hy, -hz), corner(hx, -hy, -hz), corner(hx, hy, -hz), corner(-hx, hy, -hz),
      corner(-hx, -hy, hz), corner(hx, -hy, hz), corner(hx, hy, hz), corner(-hx, hy, hz),
    ];
    this.quad(c[0], c[1], c[2], c[3], color, emissive); // north
    this.quad(c[5], c[4], c[7], c[6], color, emissive); // south
    this.quad(c[4], c[0], c[3], c[7], color, emissive); // west
    this.quad(c[1], c[5], c[6], c[2], color, emissive); // east
    this.quad(c[3], c[2], c[6], c[7], color, emissive); // top
    this.quad(c[4], c[5], c[1], c[0], color, emissive); // bottom
  }
  // Gabled roof prism sitting on top of a box of the same footprint.
  roof(cx, cy, cz, sx, sy, sz, color, yaw = 0) {
    const hx = sx / 2, hz = sz / 2;
    const cos = Math.cos(yaw), sin = Math.sin(yaw);
    const pt = (x, y, z) => [cx + x * cos + z * sin, cy + y, cz - x * sin + z * cos];
    const a = pt(-hx, 0, -hz), b = pt(hx, 0, -hz), c = pt(hx, 0, hz), d = pt(-hx, 0, hz);
    const e = pt(-hx, sy, 0), f = pt(hx, sy, 0);
    this.quad(a, b, f, e, color);
    this.quad(c, d, e, f, color);
    this.tri(b, c, f, color);
    this.tri(d, a, e, color);
  }
  cone(cx, cy, cz, radius, height, color, segments = 7, emissive = 0) {
    const apex = [cx, cy + height, cz];
    for (let i = 0; i < segments; i++) {
      const a0 = i / segments * Math.PI * 2, a1 = (i + 1) / segments * Math.PI * 2;
      this.tri(
        [cx + Math.cos(a0) * radius, cy, cz + Math.sin(a0) * radius],
        [cx + Math.cos(a1) * radius, cy, cz + Math.sin(a1) * radius],
        apex, color, emissive);
    }
  }
  cylinder(cx, cy, cz, r0, r1, height, color, segments = 10, emissive = 0) {
    for (let i = 0; i < segments; i++) {
      const a0 = i / segments * Math.PI * 2, a1 = (i + 1) / segments * Math.PI * 2;
      const p = (r, y, a) => [cx + Math.cos(a) * r, cy + y, cz + Math.sin(a) * r];
      this.quad(p(r0, 0, a0), p(r0, 0, a1), p(r1, height, a1), p(r1, height, a0), color, emissive);
    }
  }
  // Flattened ellipsoid (clouds, bushes, rocks).
  blob(cx, cy, cz, rx, ry, rz, color, emissive = 0) {
    const rings = 5, segs = 9;
    const pt = (ring, seg) => {
      const phi = ring / rings * Math.PI;
      const theta = seg / segs * Math.PI * 2;
      return [cx + Math.sin(phi) * Math.cos(theta) * rx, cy + Math.cos(phi) * ry, cz + Math.sin(phi) * Math.sin(theta) * rz];
    };
    for (let r = 0; r < rings; r++) {
      for (let s = 0; s < segs; s++) {
        this.quad(pt(r, s), pt(r, s + 1), pt(r + 1, s + 1), pt(r + 1, s), color, emissive);
      }
    }
  }
  build(gl) {
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(this.data), gl.STATIC_DRAW);
    return { buf, count: this.data.length / 10 };
  }
}

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    const gl = canvas.getContext('webgl', { antialias: true, alpha: false });
    if (!gl) throw new Error('WebGL unavailable');
    this.gl = gl;
    this.solid = program(gl, VERT, FRAG);
    this.sky = program(gl, SKY_VERT, SKY_FRAG);
    // Sun low in the west-northwest: long light across the valley.
    this.sunDir = normalize([-0.72, 0.30, -0.42]);
    this.fogColor = [0.93, 0.58, 0.42];
    const quad = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, quad);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    this.skyQuad = quad;
    this.resize();
  }
  resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.floor(innerWidth * dpr), h = Math.floor(innerHeight * dpr);
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w; this.canvas.height = h;
    }
    this.aspect = w / h;
    this.gl.viewport(0, 0, w, h);
  }
  drawSky(camFwd, camRight, camUp, time) {
    const gl = this.gl, { p, locs } = this.sky;
    gl.disable(gl.DEPTH_TEST);
    gl.depthMask(false);
    gl.useProgram(p);
    for (let i = 0; i < 8; i++) if (i !== locs.aPos) gl.disableVertexAttribArray(i);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.skyQuad);
    gl.enableVertexAttribArray(locs.aPos);
    gl.vertexAttribPointer(locs.aPos, 2, gl.FLOAT, false, 0, 0);
    gl.uniform3fv(locs.uCamFwd, camFwd);
    gl.uniform3fv(locs.uCamRight, camRight);
    gl.uniform3fv(locs.uCamUp, camUp);
    gl.uniform3fv(locs.uSunDir, this.sunDir);
    gl.uniform1f(locs.uAspect, this.aspect);
    gl.uniform1f(locs.uTime, time);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.depthMask(true);
    gl.enable(gl.DEPTH_TEST);
  }
  beginScene(viewProj, camPos) {
    const gl = this.gl, { p, locs } = this.solid;
    gl.useProgram(p);
    gl.uniform3fv(locs.uSunDir, this.sunDir);
    gl.uniform3fv(locs.uCam, camPos);
    gl.uniform3fv(locs.uFogColor, this.fogColor);
    gl.uniform1f(locs.uAlpha, 1);
    this.viewProj = viewProj;
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
  }
  draw(mesh, model, alpha = 1) {
    const gl = this.gl, { locs } = this.solid;
    // MVP = viewProj * model, computed here so callers pass plain matrices.
    const mvp = multiplyMat(this.viewProj, model);
    gl.uniformMatrix4fv(locs.uMVP, false, mvp);
    gl.uniformMatrix4fv(locs.uModel, false, model);
    gl.uniform1f(locs.uAlpha, alpha);
    gl.bindBuffer(gl.ARRAY_BUFFER, mesh.buf);
    const stride = 10 * 4;
    gl.enableVertexAttribArray(locs.aPos);
    gl.vertexAttribPointer(locs.aPos, 3, gl.FLOAT, false, stride, 0);
    gl.enableVertexAttribArray(locs.aNormal);
    gl.vertexAttribPointer(locs.aNormal, 3, gl.FLOAT, false, stride, 12);
    gl.enableVertexAttribArray(locs.aColor);
    gl.vertexAttribPointer(locs.aColor, 3, gl.FLOAT, false, stride, 24);
    gl.enableVertexAttribArray(locs.aEmissive);
    gl.vertexAttribPointer(locs.aEmissive, 1, gl.FLOAT, false, stride, 36);
    if (alpha < 1) gl.depthMask(false);
    gl.drawArrays(gl.TRIANGLES, 0, mesh.count);
    if (alpha < 1) gl.depthMask(true);
  }
}

function multiplyMat(a, b) {
  const o = new Float32Array(16);
  for (let c = 0; c < 4; c++) {
    for (let r = 0; r < 4; r++) {
      o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
    }
  }
  return o;
}

export const IDENTITY = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
export function translated(x, y, z, s = 1) {
  return new Float32Array([s, 0, 0, 0, 0, s, 0, 0, 0, 0, s, 0, x, y, z, 1]);
}
export { clamp };
