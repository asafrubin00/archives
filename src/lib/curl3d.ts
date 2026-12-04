// The rolled page (WebGL). The page picture is laid on a fine grid; past the curl line, every point wraps round a
// cylinder and then lies flat on top of the page, face down. The front of the curl shows the print, the back shows paper
// with the print faintly through it, shaded by how far round the roll it is. Going back a page, the sheet coming
// down is the real previous page (shown by the book itself), so only the roll (paper) and the uncovered part of the
// current page are drawn.

type Pt = { x: number; y: number };

const VS = `
attribute vec2 aPos;
uniform vec2 uSize;
uniform vec2 uLine;
uniform vec2 uN;
uniform float uR;
uniform mediump float uFlat;
varying vec2 vUV;
varying float vA;
varying float vDist;
const float PI = 3.14159265;
void main() {
  vec2 p = aPos;
  float dist = dot(p - uLine, uN);
  vec2 q = p;
  float z = 0.0;
  float a = 0.0;
  if (uFlat < 0.5 && dist > 0.0) {
    vec2 base = p - uN * dist;
    if (dist < PI * uR) {
      a = dist / uR;
      q = base + uN * (uR * sin(a));
      z = uR * (1.0 - cos(a));
    } else {
      a = PI;
      q = base - uN * (dist - PI * uR);
      z = 2.0 * uR;
    }
  }
  vUV = aPos / uSize;
  vA = a;
  vDist = dist;
  vec2 c = uSize * 0.5;
  vec2 s = c + (q - c) * (1.0 + z * 0.0008);
  gl_Position = vec4(s.x / uSize.x * 2.0 - 1.0, 1.0 - s.y / uSize.y * 2.0, uFlat > 0.5 ? 0.9 : -z / 2000.0, 1.0);
}`;

const FS = `
precision mediump float;
uniform sampler2D uTex;
uniform vec3 uPaper;
uniform float uMode;   // 0 = turning forward (the sheet is this page), 1 = turning back (the sheet is the real previous page)
uniform float uFlat;   // 1 = a flat picture (left page, or what's still uncovered)
uniform float uClip;   // with uFlat: 1 = only the corner side of the line
varying vec2 vUV;
varying float vA;
varying float vDist;
const float PI = 3.14159265;
void main() {
  vec4 tex = texture2D(uTex, vUV);
  if (uFlat > 0.5) {
    if (uClip > 0.5 && vDist <= 0.0) discard;
    gl_FragColor = vec4(tex.rgb, 1.0);
    return;
  }
  if (uMode > 0.5 && vDist <= 0.0) discard;   // going back: the flat part of the sheet is the real page underneath
  float a = vA;
  vec3 col;
  if (a < PI * 0.5) {
    float b = mix(1.0, 0.7, a / (PI * 0.5));
    col = (uMode < 0.5 ? tex.rgb : uPaper) * b;
  } else {
    float k = (a - PI * 0.5) / (PI * 0.5);
    float b = mix(0.74, 0.98, k) + 0.1 * exp(-pow((a - 1.95) * 3.0, 2.0));
    col = mix(uPaper, tex.rgb, uMode < 0.5 ? 0.055 : 0.0) * b;
  }
  gl_FragColor = vec4(col, 1.0);
}`;

const SVS = `
attribute vec2 aPos;
attribute float aAlpha;
uniform vec2 uSize;
varying float vAlpha;
void main() {
  vAlpha = aAlpha;
  gl_Position = vec4(aPos.x / uSize.x * 2.0 - 1.0, 1.0 - aPos.y / uSize.y * 2.0, 0.5, 1.0);
}`;
const SFS = `
precision mediump float;
varying float vAlpha;
void main() { gl_FragColor = vec4(0.0, 0.0, 0.0, vAlpha); }`;

function compile(gl: WebGLRenderingContext, vs: string, fs: string) {
  const p = gl.createProgram()!;
  for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]] as const) {
    const sh = gl.createShader(type)!;
    gl.shaderSource(sh, src); gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(sh) ?? 'shader');
    gl.attachShader(p, sh);
  }
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) ?? 'link');
  return p;
}

const hexRgb = (c: string): [number, number, number] => {
  const m = c.match(/\d+(\.\d+)?/g);
  if (c.startsWith('rgb') && m) return [Number(m[0]) / 255, Number(m[1]) / 255, Number(m[2]) / 255];
  const h = c.replace('#', '');
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255) as [number, number, number];
};

export interface RollState { dir: 'next' | 'prev'; C: Pt; F: Pt; L: number; R: number }

export class Roll {
  private gl: WebGLRenderingContext;
  private prog: WebGLProgram;
  private sprog: WebGLProgram;
  private tex: WebGLTexture;
  private grid: WebGLBuffer; private gridIdx: WebGLBuffer; private gridCount = 0;
  private quad: WebGLBuffer;
  private shadow: WebGLBuffer;
  private texFor: HTMLCanvasElement | null = null;
  private gridKey = '';

  /** Throws if WebGL isn't available; the caller falls back to the flat fold. */
  constructor(private canvas: HTMLCanvasElement) {
    const gl = canvas.getContext('webgl', { premultipliedAlpha: true, alpha: true, antialias: true, depth: true });
    if (!gl) throw new Error('no webgl');
    this.gl = gl;
    this.prog = compile(gl, VS, FS);
    this.sprog = compile(gl, SVS, SFS);
    this.tex = gl.createTexture()!;
    this.grid = gl.createBuffer()!; this.gridIdx = gl.createBuffer()!;
    this.quad = gl.createBuffer()!; this.shadow = gl.createBuffer()!;
  }

  private ensureGrid(L: number, R: number, H: number) {
    const key = `${L}|${R}|${H}`;
    if (key === this.gridKey) return;
    this.gridKey = key;
    const gl = this.gl;
    const nx = 48, ny = 64;
    const v: number[] = [];
    for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) v.push(L + (R - L) * i / nx, H * j / ny);
    const idx: number[] = [];
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const a = j * (nx + 1) + i, b = a + 1, c = a + nx + 1, d = c + 1;
      idx.push(a, b, c, b, d, c);
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, this.grid); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(v), gl.STATIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.gridIdx); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(idx), gl.STATIC_DRAW);
    this.gridCount = idx.length;
  }

  private upload(snap: HTMLCanvasElement) {
    if (this.texFor === snap) return;
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, this.tex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, snap);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    this.texFor = snap;
  }

  clear() { const gl = this.gl; gl.viewport(0, 0, this.canvas.width, this.canvas.height); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); }

  private setCommon(W: number, H: number) {
    const gl = this.gl, p = this.prog;
    gl.useProgram(p);
    gl.uniform2f(gl.getUniformLocation(p, 'uSize'), W, H);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.tex);
    gl.uniform1i(gl.getUniformLocation(p, 'uTex'), 0);
  }

  private drawQuad(x0: number, x1: number, H: number, clip: boolean) {
    const gl = this.gl, p = this.prog;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quad);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([x0, 0, x1, 0, x0, H, x1, 0, x1, H, x0, H]), gl.DYNAMIC_DRAW);
    const loc = gl.getAttribLocation(p, 'aPos');
    gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    gl.uniform1f(gl.getUniformLocation(p, 'uFlat'), 1);
    gl.uniform1f(gl.getUniformLocation(p, 'uClip'), clip ? 1 : 0);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
  }

  /** The whole page picture, flat (while the real book catches up). */
  full(snap: HTMLCanvasElement, W: number, H: number) {
    this.upload(snap); this.clear(); this.setCommon(W, H);
    const gl = this.gl;
    gl.disable(gl.DEPTH_TEST);
    gl.uniform2f(gl.getUniformLocation(this.prog, 'uLine'), -1e5, 0);
    gl.uniform2f(gl.getUniformLocation(this.prog, 'uN'), 1, 0);
    this.drawQuad(0, W, H, false);
  }

  render(st: RollState, snap: HTMLCanvasElement, W: number, H: number, paper: string, spread: boolean, shadowAlpha: number) {
    const gl = this.gl, p = this.prog;
    this.upload(snap); this.ensureGrid(st.L, st.R, H); this.clear(); this.setCommon(W, H);
    // Where the curl line goes so the tip of the rolled-over paper lands under the finger
    const dx = st.C.x - st.F.x, dy = st.C.y - st.F.y;
    const s = Math.hypot(dx, dy) || 0.0001;
    const n = { x: dx / s, y: dy / s };
    const r = Math.min((st.R - st.L) * 0.09, s / 4.5);
    const a = (s - Math.PI * r) / 2;
    const line = { x: st.F.x + n.x * a, y: st.F.y + n.y * a };
    gl.uniform2f(gl.getUniformLocation(p, 'uLine'), line.x, line.y);
    gl.uniform2f(gl.getUniformLocation(p, 'uN'), n.x, n.y);
    gl.uniform1f(gl.getUniformLocation(p, 'uR'), Math.max(r, 0.5));
    gl.uniform1f(gl.getUniformLocation(p, 'uMode'), st.dir === 'next' ? 0 : 1);
    gl.uniform3fv(gl.getUniformLocation(p, 'uPaper'), hexRgb(paper));
    gl.disable(gl.DEPTH_TEST);
    // Flat pictures underneath: the left page going forward; the still-uncovered part of this page going back
    if (spread && st.dir === 'next') this.drawQuad(0, st.L, H, false);
    if (st.dir === 'prev') this.drawQuad(st.L, st.R, H, true);
    // Shadow the roll throws on the page in front of it
    this.drawShadow(line, n, r, W, H, st, shadowAlpha);
    // The sheet itself
    gl.useProgram(p);
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL);
    gl.uniform1f(gl.getUniformLocation(p, 'uFlat'), 0);
    gl.uniform1f(gl.getUniformLocation(p, 'uClip'), 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.grid);
    const loc = gl.getAttribLocation(p, 'aPos');
    gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.gridIdx);
    gl.drawElements(gl.TRIANGLES, this.gridCount, gl.UNSIGNED_SHORT, 0);
  }

  private drawShadow(line: Pt, n: Pt, r: number, W: number, H: number, st: RollState, alpha: number) {
    const gl = this.gl, p = this.sprog;
    gl.useProgram(p);
    gl.uniform2f(gl.getUniformLocation(p, 'uSize'), W, H);
    const t = { x: -n.y, y: n.x }, far = Math.hypot(W, H) * 2;
    const w = Math.max(6, Math.min(40, r * 1.6 + 8));
    const at = (k: number) => ({ x: line.x + n.x * (r + k), y: line.y + n.y * (r + k) });
    const a0 = at(-r * 0.6), a1 = at(w);
    const pts = [
      [a0.x + t.x * far, a0.y + t.y * far, alpha], [a0.x - t.x * far, a0.y - t.y * far, alpha], [a1.x + t.x * far, a1.y + t.y * far, 0],
      [a0.x - t.x * far, a0.y - t.y * far, alpha], [a1.x - t.x * far, a1.y - t.y * far, 0], [a1.x + t.x * far, a1.y + t.y * far, 0],
    ].flat();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.shadow);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(pts), gl.DYNAMIC_DRAW);
    const lp = gl.getAttribLocation(p, 'aPos'), la = gl.getAttribLocation(p, 'aAlpha');
    gl.enableVertexAttribArray(lp); gl.vertexAttribPointer(lp, 2, gl.FLOAT, false, 12, 0);
    gl.enableVertexAttribArray(la); gl.vertexAttribPointer(la, 1, gl.FLOAT, false, 12, 8);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.enable(gl.SCISSOR_TEST);
    const d = this.canvas.width / W;
    gl.scissor(Math.round(st.L * d), 0, Math.round((st.R - st.L) * d), this.canvas.height);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
    gl.disable(gl.SCISSOR_TEST); gl.disable(gl.BLEND);
    gl.disableVertexAttribArray(la);
  }
}
