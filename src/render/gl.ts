/** Bộ vẽ WebGL tối giản: chỉ vẽ đoạn thẳng và tam giác đơn sắc theo lô. */

const VS = `
attribute vec2 p;
uniform mat2 uL;
uniform vec2 uB;
void main() {
  gl_Position = vec4(uL * p + uB, 0.0, 1.0);
}`;

const FS = `
precision mediump float;
uniform vec4 uColor;
void main() { gl_FragColor = uColor; }`;

export interface GLBatch {
  layer: number;
  color: number;
  lineBuf: WebGLBuffer | null;
  lineCount: number;
  triBuf: WebGLBuffer | null;
  triCount: number;
}

export class GLRenderer {
  gl: WebGLRenderingContext;
  prog: WebGLProgram;
  aP: number;
  uL: WebGLUniformLocation;
  uB: WebGLUniformLocation;
  uColor: WebGLUniformLocation;

  constructor(public canvas: HTMLCanvasElement) {
    const gl = canvas.getContext('webgl', {
      antialias: true, alpha: false, preserveDrawingBuffer: false, powerPreference: 'high-performance',
    }) as WebGLRenderingContext | null;
    if (!gl) throw new Error('Trình duyệt không hỗ trợ WebGL.');
    this.gl = gl;
    const prog = gl.createProgram()!;
    gl.attachShader(prog, this.shader(gl.VERTEX_SHADER, VS));
    gl.attachShader(prog, this.shader(gl.FRAGMENT_SHADER, FS));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog) ?? 'link');
    this.prog = prog;
    gl.useProgram(prog);
    this.aP = gl.getAttribLocation(prog, 'p');
    this.uL = gl.getUniformLocation(prog, 'uL')!;
    this.uB = gl.getUniformLocation(prog, 'uB')!;
    this.uColor = gl.getUniformLocation(prog, 'uColor')!;
    gl.enableVertexAttribArray(this.aP);
    gl.disable(gl.DEPTH_TEST);
  }

  private shader(type: number, src: string) {
    const gl = this.gl;
    const s = gl.createShader(type)!;
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? 'shader');
    return s;
  }

  upload(data: Float32Array): WebGLBuffer | null {
    if (!data.length) return null;
    const gl = this.gl;
    const b = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, b);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    return b;
  }

  /** Ghi đè dữ liệu của một bộ đệm đã có. */
  update(b: WebGLBuffer, data: Float32Array) {
    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, b);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
  }

  free(b: GLBatch[]) {
    for (const x of b) {
      if (x.lineBuf) this.gl.deleteBuffer(x.lineBuf);
      if (x.triBuf) this.gl.deleteBuffer(x.triBuf);
    }
  }

  setTransform(L: [number, number, number, number], B: [number, number]) {
    // mat2 theo cột: [L00, L10, L01, L11]
    this.gl.uniformMatrix2fv(this.uL, false, L);
    this.gl.uniform2f(this.uB, B[0], B[1]);
  }

  setColor(r: number, g: number, b: number, a = 1) {
    this.gl.uniform4f(this.uColor, r, g, b, a);
  }

  drawBuffer(buf: WebGLBuffer, mode: number, count: number) {
    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.vertexAttribPointer(this.aP, 2, gl.FLOAT, false, 0, 0);
    gl.drawArrays(mode, 0, count);
  }
}
