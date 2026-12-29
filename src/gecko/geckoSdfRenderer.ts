import { RENDER_PERF_PARAMS } from './geckoParams';
import type { GeckoPose } from './kinematics';
import type { GeckoMorph } from './morphs';
import type { GeckoBehavior } from './stateMachine';
import { VERT_SRC, FRAG_SRC, SCENE_FIELDS, GeckoScene, computeHeadLook3D, type RimStyle } from './geckoScene';

export type { RimStyle } from './geckoScene';
type StatusListener = (status: 'ready' | 'lost' | 'error') => void;

function compileShader(gl: WebGL2RenderingContext, type: number, src: string): WebGLShader {
  const shader = gl.createShader(type);
  if (!shader) throw new Error('Failed to create shader');
  gl.shaderSource(shader, src);
  gl.compileShader(shader);
  // LINK_STATUS validates both shaders. Reading COMPILE_STATUS here would stall.
  return shader;
}

function detectSoftwareWebGL(gl: WebGL2RenderingContext): boolean {
  try {
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const renderer = ext
      ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL))
      : String(gl.getParameter(gl.RENDERER));
    const lower = renderer.toLowerCase();
    return (
      lower.includes('swiftshader') ||
      lower.includes('llvmpipe') ||
      lower.includes('software') ||
      lower.includes('mesa offscreen')
    );
  } catch {
    return true;
  }
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

export class GeckoSdfEngine {
  readonly canvas: HTMLCanvasElement;
  readonly isSoftwareGl: boolean;
  private readonly gl: WebGL2RenderingContext;
  private program!: WebGLProgram;
  private vao: WebGLVertexArrayObject | null = null;
  private readonly scene = new GeckoScene();
  private readonly upload: (() => void)[] = [];
  private readonly palette: (() => void)[] = [];
  private lastMorph?: GeckoMorph;

  private stageWidth = 800;
  private stageHeight = 520;
  private boxW = 240;
  private boxH = 240;
  private dpr = 1;
  private closeupBlend = 0;
  private poll = 0;
  private disposed = false;
  private linked = false;
  get ready() { return this.linked && !this.disposed; }

  constructor(container: HTMLElement | null, private onStatus: StatusListener) {
    this.canvas = document.createElement('canvas');
    this.canvas.style.display = 'block';
    this.canvas.style.pointerEvents = 'none';
    this.canvas.style.position = 'absolute';
    this.canvas.style.left = '0';
    this.canvas.style.top = '0';
    this.canvas.style.willChange = 'transform';
    this.canvas.setAttribute('data-testid', 'gecko-sdf-canvas');

    const gl = this.canvas.getContext('webgl2', {
      alpha: true,
      antialias: false,
      depth: false,
      stencil: false,
      premultipliedAlpha: false,
      preserveDrawingBuffer: false,
      powerPreference: 'default',
    });
    if (!gl) {
      throw new Error('WebGL2 unavailable');
    }
    this.gl = gl;
    this.isSoftwareGl = detectSoftwareWebGL(gl);
    this.canvas.addEventListener('webglcontextlost', this.handleContextLost);
    this.canvas.addEventListener('webglcontextrestored', this.handleContextRestored);
    container?.appendChild(this.canvas);
    this.startLink();
  }

  /** Transfer the same canvas and program, including an in-flight shader link. */
  attach(container: HTMLElement, onStatus: StatusListener): boolean {
    if (this.disposed || this.gl.isContextLost() || (!this.linked && !this.poll)) return false;
    this.closeupBlend = 0;
    this.onStatus = onStatus;
    this.canvas.style.visibility = 'hidden';
    container.appendChild(this.canvas);
    return true;
  }

  detach(): void {
    this.onStatus = () => {};
    this.canvas.remove();
  }

  private startLink() {
    const gl = this.gl;
    try {
      const parallel = gl.getExtension('KHR_parallel_shader_compile');
      this.program = this.linkProgram(gl);
      // The canvas may still be detached while the UI loads. Submit now rather
      // than leaving the link queued until its first status check.
      gl.flush();
      const check = () => {
        this.poll = 0;
        if (this.disposed || gl.isContextLost()) return;
        if (parallel && !gl.getProgramParameter(this.program, parallel.COMPLETION_STATUS_KHR)) {
          this.poll = requestAnimationFrame(check);
          return;
        }
        if (!gl.getProgramParameter(this.program, gl.LINK_STATUS)) {
          console.warn('Gecko Cursor: 3D unavailable', gl.getProgramInfoLog(this.program));
          this.onStatus('error');
          return;
        }
        this.bindResources();
        this.linked = true;
        this.onStatus('ready');
      };
      this.poll = requestAnimationFrame(check);
    } catch {
      this.onStatus('error');
    }
  }

  private linkProgram(gl: WebGL2RenderingContext) {
    const vs = compileShader(gl, gl.VERTEX_SHADER, VERT_SRC);
    const fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAG_SRC);
    const prog = gl.createProgram();
    if (!prog) throw new Error('Failed to create program');
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    return prog;
  }

  private bindResources() {
    const gl = this.gl;
    const prog = this.program;
    this.vao = gl.createVertexArray();

    this.upload.length = 0;
    this.palette.length = 0;
    this.lastMorph = undefined;
    for (const {name, width} of SCENE_FIELDS) {
      const loc = gl.getUniformLocation(prog, name);
      if (loc === null) continue;
      const v = this.scene.uniforms[name];
      const writes = name.startsWith('uCol') || name === 'uPattern' ? this.palette : this.upload;
      switch (width) {
        case 1: writes.push(() => gl.uniform1fv(loc, v)); break;
        case 2: writes.push(() => gl.uniform2fv(loc, v)); break;
        case 3: writes.push(() => gl.uniform3fv(loc, v)); break;
        case 4: writes.push(() => gl.uniform4fv(loc, v)); break;
        case 9: writes.push(() => gl.uniformMatrix3fv(loc, false, v)); break;
      }
    }

    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    gl.clearColor(0, 0, 0, 0);

    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
  }

  private handleContextLost = (e: Event) => {
    e.preventDefault();
    cancelAnimationFrame(this.poll);
    this.linked = false;
    this.vao = null;
    this.canvas.style.visibility = 'hidden';
    this.onStatus('lost');
  };

  private handleContextRestored = () => {
    // Old programs, vertex arrays and every uniform location become invalid.
    if (!this.disposed) this.startLink();
  };

  resize(width: number, height: number): void {
    this.stageWidth = Math.max(1, Math.round(width));
    this.stageHeight = Math.max(1, Math.round(height));
  }

  private syncCanvasBacking(cssW: number, cssH: number, targetDpr: number): void {
    const bw = Math.max(1, Math.round(cssW * targetDpr));
    const bh = Math.max(1, Math.round(cssH * targetDpr));
    if (
      this.boxW === cssW &&
      this.boxH === cssH &&
      this.dpr === targetDpr &&
      this.canvas.width === bw &&
      this.canvas.height === bh
    ) {
      return;
    }
    this.boxW = cssW;
    this.boxH = cssH;
    this.dpr = targetDpr;
    this.canvas.style.width = `${cssW}px`;
    this.canvas.style.height = `${cssH}px`;
    this.canvas.width = bw;
    this.canvas.height = bh;
    this.gl.viewport(0, 0, bw, bh);
  }

  renderFrame(
    pose: GeckoPose,
    behavior: GeckoBehavior,
    morph: GeckoMorph,
    geneSeed: number,
    time: number,
    petX: number,
    petY: number,
    sizePx: number,
    closeupMode: boolean,
    dtSec: number,
    snapHeadImmediate = false,
    opacity = 1.0,
    rimStyle: RimStyle = 'soft',
  ): void {
    if (!this.ready) return;
    this.canvas.style.visibility = 'visible';

    const targetCloseup = closeupMode ? 1 : 0;
    const damp = 1 - Math.exp(-7.5 * Math.min(0.08, dtSec));
    this.closeupBlend += (targetCloseup - this.closeupBlend) * damp;
    if (Math.abs(this.closeupBlend - targetCloseup) < 0.002) {
      this.closeupBlend = targetCloseup;
    }

    this.scene.advanceHead(pose, behavior, dtSec, snapHeadImmediate);

    const drawX = petX * (1 - this.closeupBlend) + this.stageWidth * 0.5 * this.closeupBlend;
    const drawY = petY * (1 - this.closeupBlend) + this.stageHeight * 0.51 * this.closeupBlend;
    const baseScale = (sizePx / 92) * (1 + this.closeupBlend * 1.32);

    const q = RENDER_PERF_PARAMS.localCanvasQuantizePx;
    const rawBox = Math.ceil((RENDER_PERF_PARAMS.scaleToBoxFactor * baseScale) / q) * q;
    const boxCss = clamp(
      rawBox,
      RENDER_PERF_PARAMS.minBoxCss,
      Math.min(RENDER_PERF_PARAMS.maxBoxCss, Math.max(this.stageWidth, this.stageHeight)),
    );
    const targetDpr = this.isSoftwareGl
      ? 1
      : Math.min(
          window.devicePixelRatio || 1,
          this.closeupBlend > 0.2
            ? RENDER_PERF_PARAMS.closeupDprCap
            : RENDER_PERF_PARAMS.roamingDprCap,
        );
    this.syncCanvasBacking(boxCss, boxCss, targetDpr);

    const leftCss = Math.round(drawX - boxCss * 0.5);
    const topCss = Math.round(drawY - boxCss * 0.5);
    this.canvas.style.transform = `translate3d(${leftCss}px, ${topCss}px, 0)`;

    // Preserve exact subpixel pet center inside the local WebGL canvas!
    const centerPxX = (drawX - leftCss) * this.dpr;
    const centerPxY = (drawY - topCss) * this.dpr;

    this.draw(pose, behavior, morph, geneSeed, time, rimStyle, opacity,
      this.canvas.width, this.canvas.height, centerPxX, centerPxY, baseScale * this.dpr);
  }

  private draw(
    pose: GeckoPose, behavior: GeckoBehavior, morph: GeckoMorph, geneSeed: number,
    time: number, rimStyle: RimStyle, opacity: number, width: number, height: number,
    centerPxX: number, centerPxY: number, scale: number,
    head?: ReturnType<typeof computeHeadLook3D>,
  ) {
    const gl = this.gl;
    this.scene.prepare(pose, behavior, morph, geneSeed, time, rimStyle, opacity,
      width, height, centerPxX, centerPxY, scale, head);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(this.program);
    gl.bindVertexArray(this.vao);
    // The built-in morphs are immutable. Uniforms persist until the next link.
    if (morph !== this.lastMorph) {
      for (const write of this.palette) write();
      this.lastMorph = morph;
    }
    for (const write of this.upload) write();
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  /** Use the live program and a temporary render target. Never resize the stage for an export. */
  portrait(size: number, pose: GeckoPose, behavior: GeckoBehavior, time: number,
           morph: GeckoMorph, seed: number, fraction: number): HTMLCanvasElement | null {
    if (!this.ready) return null;
    const gl = this.gl;
    const target = gl.createFramebuffer();
    const pixels = gl.createRenderbuffer();
    try {
      if (!target || !pixels) return null;
      gl.bindFramebuffer(gl.FRAMEBUFFER, target);
      gl.bindRenderbuffer(gl.RENDERBUFFER, pixels);
      gl.renderbufferStorage(gl.RENDERBUFFER, gl.RGBA8, size, size);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, pixels);
      if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) return null;
      gl.viewport(0, 0, size, size);
      this.draw(pose, behavior, morph, seed, time, 'sticker', 1, size, size,
        size * 0.5, size * 0.54, size * fraction / 92, computeHeadLook3D(pose, behavior));
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = size;
      const ctx = canvas.getContext('2d');
      if (!ctx) return null;
      const rgba = new Uint8Array(size * size * 4);
      gl.readPixels(0, 0, size, size, gl.RGBA, gl.UNSIGNED_BYTE, rgba);
      if (gl.isContextLost() || gl.getError() !== gl.NO_ERROR) return null;
      const image = ctx.createImageData(size, size);
      const row = size * 4;
      for (let y = 0; y < size; y++) {
        image.data.set(rgba.subarray(y * row, (y + 1) * row), (size - y - 1) * row);
      }
      ctx.putImageData(image, 0, 0);
      return canvas;
    } finally {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.bindRenderbuffer(gl.RENDERBUFFER, null);
      gl.deleteRenderbuffer(pixels);
      gl.deleteFramebuffer(target);
      gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    }
  }

  clear(): void {
    this.canvas.style.visibility = 'hidden';
    if (!this.ready) return;
    this.gl.clear(this.gl.COLOR_BUFFER_BIT);
  }

  scheduleAfterDraw(cb: () => void, minDelayMs: number): { cancel: () => void } {
    const submitted = performance.now();
    let timerId = 0;
    let cancelled = false;
    const gl = this.gl;
    let sync =
      typeof gl.fenceSync === 'function' ? gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0) : null;
    if (sync) {
      gl.flush();
      const poll = () => {
        if (cancelled || !sync) return;
        if (!this.ready || gl.isContextLost()) {
          cb();
          return;
        }
        const status = gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (status === gl.UNSIGNALED) {
          timerId = window.setTimeout(poll, 5);
        } else {
          gl.deleteSync(sync);
          sync = null;
          // During active movement include time already spent rendering in
          // the interval. Keep a yield for input, and keep idle/sleep pacing.
          const delay = minDelayMs < 40
            ? Math.max(16, 45 - (performance.now() - submitted))
            : minDelayMs;
          timerId = window.setTimeout(cb, delay);
        }
      };
      timerId = window.setTimeout(poll, 5);
    } else {
      timerId = window.setTimeout(cb, Math.max(45, minDelayMs));
    }

    return {
      cancel: () => {
        cancelled = true;
        window.clearTimeout(timerId);
        if (sync && this.ready && !gl.isContextLost()) {
          try {
            gl.deleteSync(sync);
          } catch {
            // ignore already-deleted sync
          }
        }
      },
    };
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    cancelAnimationFrame(this.poll);
    this.canvas.removeEventListener('webglcontextlost', this.handleContextLost);
    this.canvas.removeEventListener('webglcontextrestored', this.handleContextRestored);
    if (this.vao) this.gl.deleteVertexArray(this.vao);
    if (this.program && !this.gl.isContextLost()) this.gl.deleteProgram(this.program);
    this.gl.getExtension('WEBGL_lose_context')?.loseContext();
    if (this.canvas.parentElement) {
      this.canvas.parentElement.removeChild(this.canvas);
    }
  }
}
