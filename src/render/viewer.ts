/**
 * Khung nhìn bản vẽ: WebGL vẽ nét + canvas 2D vẽ chữ, kết quả đo, kính lúp.
 * Xử lý cử chỉ chạm: kéo 1 ngón để di chuyển, chụm 2 ngón để phóng to, chạm đúp để xem toàn bộ.
 */
import RBush from 'rbush';
import { GLRenderer, type GLBatch } from './gl';
import { drawTexts, textRadius } from './text';
import { rgbFloat } from '../model/aci';
import type { Batch, Bounds, Drawing, Space, TextItem, Viewport } from '../model/types';
import { BaseIndex } from '../sketch/base';
import type { Mat } from '../geometry/math';
import { SnapIndex, arcAt, findSnapIn, type SnapResult, type SnapSource, type SnapType } from '../geometry/snap';
import { sweepOf } from '../geometry/math';

export interface Tool {
  /** Chạm nhanh (không kéo). */
  onTap?(sx: number, sy: number): void;
  /** Trả về true nếu công cụ muốn giữ ngón tay này (không di chuyển bản vẽ). */
  onPointerDown?(sx: number, sy: number): boolean;
  onPointerMove?(sx: number, sy: number): void;
  /** Trả về 'tap' nếu lần nhấn-nhả này chỉ là một cú nhấp (để xử lý như chạm / nhấp đúp). */
  onPointerUp?(sx: number, sy: number): void | 'tap';
  drawOverlay?(ctx: CanvasRenderingContext2D, v: Viewer): void;
  /** Điểm (toạ độ bản vẽ) cần phóng to trong kính lúp, hoặc null. */
  loupe?(): { x: number; y: number } | null;
  /** Vẽ thêm vào kính lúp (toạ độ màn hình của kính lúp). */
  drawLoupe?(ctx: CanvasRenderingContext2D, v: Viewer, map: (x: number, y: number) => [number, number]): void;
  /** Có cho chạm đúp để xem toàn bộ không. */
  allowDoubleTap?: boolean;
  /** Chạm đúp / nhấp đúp. Trả về true nếu công cụ đã xử lý. */
  onDoubleTap?(sx: number, sy: number): boolean;
  /** true khi đang dùng chuột (máy tính): đặt điểm bằng cú nhấp, không cần tay cầm/kính lúp. */
  fine?: boolean;
  /** Chuột di chuyển (không bấm). */
  onHover?(sx: number, sy: number): void;
  /** Chuột rời khỏi bản vẽ. */
  onHoverEnd?(): void;
  /** Nhấp chuột phải: kết thúc/huỷ như phím Enter trong CAD. */
  onSecondary?(sx: number, sy: number): void;
}

/** Lớp đối tượng vẽ thêm (PiCAD Pro) nằm trên bản vẽ gốc, vẽ bằng canvas 2D. */
export interface SketchLayer {
  /** map: toạ độ bản vẽ → px CSS; scale: px trên một đơn vị bản vẽ. */
  draw(ctx: CanvasRenderingContext2D, map: (x: number, y: number) => [number, number], scale: number, view?: Bounds): void;
  snapSources(): SnapSource[];
  bounds(): Bounds | null;
  /** Nền tối hay sáng (khi in luôn là nền trắng). */
  dark: boolean;
}

interface TextNode { minX: number; minY: number; maxX: number; maxY: number; t: TextItem }

interface SpaceGL {
  batches: GLBatch[];
  texts: RBush<TextNode>;
}

export interface ViewState { cx: number; cy: number; s: number }

const LOUPE_SIZE = 140;
const LOUPE_ZOOM = 4;

export class Viewer {
  root: HTMLElement;
  glCanvas: HTMLCanvasElement;
  ovCanvas: HTMLCanvasElement;
  gl: GLRenderer;
  ctx: CanvasRenderingContext2D;
  W = 1; H = 1; dpr = 1;

  drawing: Drawing | null = null;
  spaceIdx = 0;
  layerVisible: boolean[] = [];
  layerLocked: boolean[] = [];
  dark = true;
  boldLines = false;
  /** Khi in: bề dày nét (px thiết bị) theo màu – null = đều nét. */
  penPx: ((color: number) => number) | null = null;
  /** Vẽ chữ (có thể tắt để tăng tốc). */
  showText = true;
  /** Đang dựng ảnh để in: bỏ lớp công cụ, tô sáng, kính lúp. */
  printing = false;
  /** Nền đen tuyệt đối (thay cho xám đậm) khi dùng nền tối. */
  black = false;

  // camera
  cx = 0; cy = 0; s = 1;
  /** Phần màn hình bị thanh trên / dưới che (px), để "xem toàn bộ" căn giữa vùng còn lại. */
  insets: { top: number; bottom: number; left?: number } = { top: 0, bottom: 0 };
  /** Đang dùng chuột. */
  fine = false;
  /** Toạ độ bản vẽ dưới con trỏ chuột (máy tính). */
  hover: [number, number] | null = null;
  onHoverChange?: () => void;

  tool: Tool | null = null;
  /** Nét vẽ thêm (chỉ hiện trong Model). */
  layer: SketchLayer | null = null;
  highlight = -1;
  /** Đối tượng của Model đang bị ẩn (đã xoá hoặc đã chuyển thành đối tượng sửa được). */
  hidden: ReadonlySet<number> = new Set();
  private base: BaseIndex | null = null;
  private hlGeom: { segs: number[]; arcs: number[]; poly?: number[] } | null = null;
  onViewChange?: () => void;

  private spaceGL = new Map<number, SpaceGL>();
  private snapIdx = new Map<number, SnapIndex>();
  private raf = 0;
  private interacting = false;
  private settleTimer = 0;
  private lastTextCost = 0;

  constructor(root: HTMLElement) {
    this.root = root;
    this.glCanvas = document.createElement('canvas');
    this.ovCanvas = document.createElement('canvas');
    for (const c of [this.glCanvas, this.ovCanvas]) {
      c.style.position = 'absolute';
      c.style.inset = '0';
      c.style.width = '100%';
      c.style.height = '100%';
      c.style.touchAction = 'none';
      root.appendChild(c);
    }
    this.ovCanvas.style.pointerEvents = 'none';
    this.gl = new GLRenderer(this.glCanvas);
    this.ctx = this.ovCanvas.getContext('2d')!;
    new ResizeObserver(() => this.resize()).observe(root);
    this.resize();
    this.bindInput();
    this.glCanvas.addEventListener('webglcontextlost', (e) => e.preventDefault());
    this.glCanvas.addEventListener('webglcontextrestored', () => {
      this.gl = new GLRenderer(this.glCanvas);
      this.spaceGL.clear();
      this.requestRender();
    });
  }

  /* ---------------------------- Dữ liệu ---------------------------- */

  setDrawing(d: Drawing | null) {
    for (const g of this.spaceGL.values()) this.gl.free(g.batches);
    this.spaceGL.clear();
    this.snapIdx.clear();
    this.base = null;
    this.hidden = new Set();
    this.drawing = d;
    this.spaceIdx = 0;
    this.highlight = -1;
    this.hlGeom = null;
    this.layerVisible = d ? d.layers.map((l) => !l.off && !l.frozen) : [];
    this.layerLocked = d ? d.layers.map((l) => !!l.locked) : [];
    if (d) this.zoomExtents();
    this.requestRender();
  }

  get space(): Space | null {
    return this.drawing?.spaces[this.spaceIdx] ?? null;
  }

  setSpace(i: number) {
    if (!this.drawing || i < 0 || i >= this.drawing.spaces.length) return;
    this.spaceIdx = i;
    this.setHighlight(-1);
    this.zoomExtents();
  }

  private glFor(i: number): SpaceGL {
    let g = this.spaceGL.get(i);
    if (g) return g;
    const sp = this.drawing!.spaces[i];
    const mask = i === 0 && this.hidden.size > 0;
    const batches: GLBatch[] = sp.batches.map((b) => ({
      layer: b.layer,
      color: b.color,
      lineBuf: this.gl.upload(mask ? this.maskLines(b) : b.lines),
      lineCount: b.lines.length / 2,
      triBuf: this.gl.upload(mask ? this.maskTris(b) : b.tris),
      triCount: b.tris.length / 2,
    }));
    const texts = new RBush<TextNode>(16);
    texts.load(sp.texts.map((t) => {
      const r = textRadius(t);
      return { minX: t.x - r, minY: t.y - r, maxX: t.x + r, maxY: t.y + r, t };
    }));
    g = { batches, texts };
    this.spaceGL.set(i, g);
    return g;
  }

  /** Bảng tra đối tượng của Model (để chọn, sửa, ẩn đối tượng của bản vẽ gốc). */
  baseIndex(): BaseIndex | null {
    const d = this.drawing;
    if (!d) return null;
    if (!this.base) this.base = new BaseIndex(d.spaces[0], d.layers);
    return this.base;
  }

  /** Dữ liệu nét của một lô sau khi bỏ các đối tượng đang ẩn (thu về một điểm). */
  private maskLines(b: Batch): Float32Array {
    const out = b.lines.slice();
    const h = this.hidden, le = b.lineEnt;
    for (let i = 0; i < le.length; i++) {
      if (h.has(le[i])) { out[4 * i + 2] = out[4 * i]; out[4 * i + 3] = out[4 * i + 1]; }
    }
    return out;
  }

  private maskTris(b: Batch): Float32Array {
    const out = b.tris.slice();
    const h = this.hidden, te = b.triEnt;
    for (let i = 0; i < te.length; i++) {
      if (h.has(te[i])) for (let k = 2; k < 6; k += 2) { out[6 * i + k] = out[6 * i]; out[6 * i + k + 1] = out[6 * i + 1]; }
    }
    return out;
  }

  /** Đặt danh sách đối tượng bị ẩn của Model; chỉ cập nhật các lô WebGL bị ảnh hưởng. */
  setHidden(next: ReadonlySet<number>) {
    const prev = this.hidden;
    if (next === prev) return;
    this.hidden = next;
    const d = this.drawing;
    const g = this.spaceGL.get(0);
    if (d && g) {
      const idx = this.baseIndex()!;
      const dirty = new Set<number>();
      for (const e of next) if (!prev.has(e)) for (const b of idx.batchesOf(e)) dirty.add(b);
      for (const e of prev) if (!next.has(e)) for (const b of idx.batchesOf(e)) dirty.add(b);
      const sp = d.spaces[0];
      for (const bi of dirty) {
        const b = sp.batches[bi], gb = g.batches[bi];
        if (gb.lineBuf) this.gl.update(gb.lineBuf, this.maskLines(b));
        if (gb.triBuf) this.gl.update(gb.triBuf, this.maskTris(b));
      }
    }
    if (this.highlight >= 0 && this.spaceIdx === 0 && next.has(this.highlight)) this.setHighlight(-1);
    this.requestRender();
  }

  /** Chỉ mục bắt điểm của không gian hiện tại (tạo khi cần). */
  snapIndex(): SnapIndex | null {
    const sp = this.space;
    if (!sp) return null;
    let s = this.snapIdx.get(this.spaceIdx);
    if (!s) {
      s = new SnapIndex(sp.prims);
      this.snapIdx.set(this.spaceIdx, s);
    }
    return s;
  }

  /** Bắt điểm trên cả bản vẽ gốc lẫn nét vẽ thêm. */
  snap(x: number, y: number, o: { enabled: Record<SnapType, boolean>; radius: number; from?: [number, number] | null }): SnapResult {
    const sp = this.space, idx = this.snapIndex();
    const src: SnapSource[] = [];
    if (sp && idx) src.push({ prims: sp.prims, index: idx, entBase: 0, visible: this.entVisible });
    if (this.layer && this.spaceIdx === 0) src.push(...this.layer.snapSources());
    return findSnapIn(src, x, y, o);
  }

  entVisible = (ent: number): boolean => {
    const sp = this.space;
    if (!sp || ent < 0) return true;
    if (this.spaceIdx === 0 && this.hidden.has(ent)) return false;
    const e = sp.ents[ent];
    return !e || this.layerVisible[e.layer] !== false;
  };

  /** Đối tượng của bản vẽ gốc có nằm trên layer bị khoá không. */
  entLocked = (ent: number): boolean => {
    const e = this.space?.ents[ent];
    return !!e && this.layerLocked[e.layer] === true;
  };

  /** Màu hiển thị: đối tượng theo màu layer sẽ đổi theo khi người dùng đổi màu layer. */
  layerCol = (layer: number, color: number): number => {
    const l = this.drawing?.layers[layer];
    return l && l.color0 !== undefined && color === l.color0 ? l.color : color;
  };

  /** Đổi màu layer. */
  setLayerColor(i: number, color: number) {
    const l = this.drawing?.layers[i];
    if (!l) return;
    if (l.color0 === undefined) l.color0 = l.color;
    l.color = color;
    this.requestRender();
  }

  setHighlight(ent: number) {
    this.highlight = ent;
    this.hlGeom = null;
    const sp = this.space;
    if (sp && ent >= 0) {
      const p = sp.prims;
      const segs: number[] = [], arcs: number[] = [];
      for (let i = 0; i < p.segEnt.length; i++) if (p.segEnt[i] === ent) segs.push(p.segs[4 * i], p.segs[4 * i + 1], p.segs[4 * i + 2], p.segs[4 * i + 3]);
      for (let i = 0; i < p.arcEnt.length; i++) if (p.arcEnt[i] === ent) arcs.push(i);
      this.hlGeom = { segs, arcs, poly: !segs.length && !arcs.length ? sp.ents[ent]?.poly : undefined };
    }
    this.requestRender();
  }

  /* ---------------------------- Camera ---------------------------- */

  private resize() {
    const r = this.root.getBoundingClientRect();
    this.W = Math.max(1, r.width);
    this.H = Math.max(1, r.height);
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    for (const c of [this.glCanvas, this.ovCanvas]) {
      c.width = Math.round(this.W * this.dpr);
      c.height = Math.round(this.H * this.dpr);
    }
    if (this.autoFit && !this.printing && this.drawing) this.zoomExtents();
    this.requestRender();
  }

  toScreen(x: number, y: number): [number, number] {
    return [this.W / 2 + (x - this.cx) * this.s, this.H / 2 - (y - this.cy) * this.s];
  }

  toWorld(sx: number, sy: number): [number, number] {
    return [this.cx + (sx - this.W / 2) / this.s, this.cy - (sy - this.H / 2) / this.s];
  }

  /** Ma trận thế giới → màn hình. */
  get T(): Mat {
    return { a: this.s, b: 0, c: 0, d: -this.s, e: this.W / 2 - this.cx * this.s, f: this.H / 2 + this.cy * this.s };
  }

  zoomTo(b: Bounds, pad = 0.06) {
    this.autoFit = false;
    const w = Math.max(b.maxX - b.minX, 1e-9), h = Math.max(b.maxY - b.minY, 1e-9);
    const availH = Math.max(this.H - this.insets.top - this.insets.bottom, this.H * 0.4);
    // bảng nổi bên trái (máy tính) cũng che bản vẽ
    const left = Math.min(this.insets.left ?? 0, this.W * 0.5);
    const availW = this.W - left;
    this.s = Math.min(availW / (w * (1 + 2 * pad)), availH / (h * (1 + 2 * pad)));
    if (!isFinite(this.s) || this.s <= 0) this.s = 1;
    const yc = this.insets.top + availH / 2;
    const xc = left + availW / 2;
    this.cx = (b.minX + b.maxX) / 2 - (xc - this.W / 2) / this.s;
    this.cy = (b.minY + b.maxY) / 2 + (yc - this.H / 2) / this.s;
    this.changed();
  }

  /** Khung bao của không gian hiện tại, kể cả nét vẽ thêm. */
  extents(): Bounds | null {
    const sp = this.space;
    if (!sp) return null;
    const ok = (b: Bounds | null | undefined): b is Bounds => !!b && isFinite(b.minX) && isFinite(b.maxX) && b.maxX >= b.minX && b.maxY >= b.minY;
    const hasBase = sp.batches.length > 0 || sp.texts.length > 0;
    const a = hasBase && ok(sp.bounds) ? sp.bounds : null;
    const b = this.layer && this.spaceIdx === 0 ? this.layer.bounds() : null;
    if (a && ok(b)) return { minX: Math.min(a.minX, b.minX), minY: Math.min(a.minY, b.minY), maxX: Math.max(a.maxX, b.maxX), maxY: Math.max(a.maxY, b.maxY) };
    if (a) return a;
    if (ok(b)) {
      // một điểm hay một nét rất ngắn: nới ra cho dễ nhìn
      const m = Math.max(b.maxX - b.minX, b.maxY - b.minY);
      return m > 0 ? b : { minX: b.minX - 500, minY: b.minY - 500, maxX: b.maxX + 500, maxY: b.maxY + 500 };
    }
    // bản vẽ trống: khung mặc định 10 m × 7 m (đơn vị mm)
    return { minX: 0, minY: 0, maxX: 10000, maxY: 7000 };
  }

  /** Vừa "xem toàn bộ" xong và người dùng chưa kéo / phóng: đổi kích thước khung thì căn lại. */
  private autoFit = false;

  zoomExtents() {
    const b = this.extents();
    if (b) this.zoomTo(b);
    this.autoFit = true;
  }

  zoomAt(sx: number, sy: number, factor: number) {
    const [wx, wy] = this.toWorld(sx, sy);
    this.s = Math.min(Math.max(this.s * factor, 1e-12), 1e12);
    this.cx = wx - (sx - this.W / 2) / this.s;
    this.cy = wy + (sy - this.H / 2) / this.s;
    this.changed();
  }

  panBy(dx: number, dy: number) {
    this.cx -= dx / this.s;
    this.cy += dy / this.s;
    this.changed();
  }

  getView(): ViewState {
    return { cx: this.cx, cy: this.cy, s: this.s };
  }

  setView(v: ViewState) {
    if (!(v.s > 0)) return;
    this.cx = v.cx; this.cy = v.cy; this.s = v.s;
    this.changed();
  }

  private changed() {
    this.requestRender();
    this.onViewChange?.();
  }

  /* ---------------------------- Cử chỉ ---------------------------- */

  private bindInput() {
    const el = this.glCanvas;
    const pointers = new Map<number, { x: number; y: number; x0: number; y0: number; t0: number; tool: boolean; mid: boolean }>();
    let pinch: { d: number; mx: number; my: number } | null = null;
    let lastTap = { t: 0, x: 0, y: 0 };
    let moved = false;
    const pos = (e: PointerEvent) => {
      const r = el.getBoundingClientRect();
      return [e.clientX - r.left, e.clientY - r.top] as const;
    };

    el.addEventListener('pointerdown', (e) => {
      const [x, y] = pos(e);
      const mouse = e.pointerType === 'mouse';
      if (this.tool) this.tool.fine = mouse;
      this.fine = mouse;
      if (mouse && e.button === 2) {
        this.tool?.onSecondary?.(x, y);
        return;
      }
      el.setPointerCapture(e.pointerId);
      let toolGrab = false;
      // chuột giữa luôn là kéo bản vẽ
      if (pointers.size === 0 && this.tool?.onPointerDown && !(mouse && e.button === 1)) toolGrab = this.tool.onPointerDown(x, y);
      pointers.set(e.pointerId, { x, y, x0: x, y0: y, t0: performance.now(), tool: toolGrab, mid: mouse && e.button === 1 });
      if (pointers.size === 1) moved = false;
      if (pointers.size === 2) {
        const [a, b] = [...pointers.values()];
        pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2 };
        moved = true;
      }
      this.beginInteract();
    });

    el.addEventListener('pointermove', (e) => {
      const p = pointers.get(e.pointerId);
      const [x, y] = pos(e);
      if (!p) {
        if (e.pointerType === 'mouse') {
          this.fine = true;
          if (this.tool) this.tool.fine = true;
          this.hover = this.toWorld(x, y);
          this.tool?.onHover?.(x, y);
          this.onHoverChange?.();
        }
        return;
      }
      const dx = x - p.x, dy = y - p.y;
      p.x = x; p.y = y;
      if (Math.hypot(x - p.x0, y - p.y0) > 8) moved = true;
      if (pointers.size === 1) {
        if (p.tool) this.tool?.onPointerMove?.(x, y);
        else if (moved) this.panBy(dx, dy);
      } else if (pointers.size === 2 && pinch) {
        const [a, b] = [...pointers.values()];
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
        this.panBy(mx - pinch.mx, my - pinch.my);
        if (pinch.d > 0 && d > 0) this.zoomAt(mx, my, d / pinch.d);
        pinch = { d, mx, my };
      }
    });

    const end = (e: PointerEvent) => {
      const p = pointers.get(e.pointerId);
      if (!p) return;
      pointers.delete(e.pointerId);
      const [x, y] = pos(e);
      if (pointers.size < 2) pinch = null;
      let tap = !p.tool && pointers.size === 0 && !moved && e.type === 'pointerup' && performance.now() - p.t0 < 500;
      if (p.tool) tap = this.tool?.onPointerUp?.(x, y) === 'tap' && e.type === 'pointerup' && pointers.size === 0;
      if (tap) {
        const now = performance.now();
        const dbl = now - lastTap.t < 320 && Math.hypot(x - lastTap.x, y - lastTap.y) < 30;
        if (p.mid) {
          // nút giữa: nhấp đúp = xem toàn bộ (như AutoCAD); nhấp một lần không chọn, không đặt điểm
          if (dbl) this.zoomExtents();
          lastTap = { t: dbl ? 0 : now, x, y };
        } else if (dbl && this.tool?.onDoubleTap?.(x, y)) {
          lastTap = { t: 0, x, y };
        } else if (dbl && (this.tool?.allowDoubleTap ?? true)) {
          this.zoomExtents();
          lastTap = { t: 0, x, y };
        } else {
          lastTap = { t: now, x, y };
          this.tool?.onTap?.(x, y);
        }
      }
      if (pointers.size === 1) {
        // còn một ngón: tiếp tục kéo từ vị trí hiện tại
        moved = true;
      }
      if (pointers.size === 0) this.endInteract();
    };
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);

    el.addEventListener('wheel', (e) => {
      e.preventDefault();
      const [x, y] = [e.offsetX, e.offsetY];
      const k = e.deltaMode === 1 ? 0.05 : 0.0015;
      this.beginInteract();
      this.zoomAt(x, y, Math.exp(-e.deltaY * k));
      this.endInteract();
    }, { passive: false });
    el.addEventListener('contextmenu', (e) => e.preventDefault());
    el.addEventListener('pointerleave', (e) => {
      if (e.pointerType !== 'mouse' || pointers.size) return;
      this.hover = null;
      this.tool?.onHoverEnd?.();
      this.onHoverChange?.();
    });
    // Safari iPhone: chặn phóng to cả trang khi chụm 2 ngón
    for (const ev of ['gesturestart', 'gesturechange']) el.addEventListener(ev, (e) => e.preventDefault());
  }

  private beginInteract() {
    this.autoFit = false;
    this.interacting = true;
    clearTimeout(this.settleTimer);
  }

  private endInteract() {
    clearTimeout(this.settleTimer);
    this.settleTimer = window.setTimeout(() => {
      this.interacting = false;
      this.requestRender();
    }, 140);
  }

  /* ---------------------------- Vẽ ---------------------------- */

  requestRender() {
    if (this.raf) return;
    this.raf = requestAnimationFrame(() => {
      this.raf = 0;
      this.render();
    });
  }

  render() {
    const gl = this.gl.gl;
    const bg = this.dark && !this.printing ? (this.black ? [0, 0, 0] : [0.13, 0.15, 0.18]) : [1, 1, 1];
    gl.disable(gl.SCISSOR_TEST);
    gl.viewport(0, 0, this.glCanvas.width, this.glCanvas.height);
    gl.clearColor(bg[0], bg[1], bg[2], 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    const ctx = this.ctx;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.ovCanvas.width, this.ovCanvas.height);
    const sp = this.space;
    if (!sp || !this.drawing) return;

    const view = { x0: 0, y0: 0, w: this.W, h: this.H, cx: this.cx, cy: this.cy, s: this.s };
    const g = this.glFor(this.spaceIdx);
    this.drawBatches(g.batches, sp, view, null);

    // viewport trong layout: vẽ model space bên trong
    if (sp.paper && sp.viewports.length) {
      const mg = this.glFor(0);
      const ms = this.drawing.spaces[0];
      for (const vp of sp.viewports) this.drawViewport(vp, mg, ms, view);
    }

    // chữ
    if (this.showText) {
      const skip = this.interacting && this.lastTextCost > 28 && !this.printing;
      if (!skip) {
        const t0 = performance.now();
        const [x0, y1] = this.toWorld(0, 0);
        const [x1, y0] = this.toWorld(this.W, this.H);
        let items = g.texts.search({ minX: x0, minY: y0, maxX: x1, maxY: y1 }).map((n) => n.t);
        if (this.spaceIdx === 0 && this.hidden.size) items = items.filter((t) => !this.hidden.has(t.ent));
        drawTexts(ctx, items, this.T, this.dpr, { dark: this.dark, layerVisible: this.layerVisible, minPx: 2.5, highlight: this.highlight, colorOf: this.layerCol });
        if (sp.paper) this.drawViewportTexts(sp);
        this.lastTextCost = performance.now() - t0;
      }
    }

    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    if (this.layer && this.spaceIdx === 0) {
      const [wx0, wy1] = this.toWorld(0, 0), [wx1, wy0] = this.toWorld(this.W, this.H);
      this.layer.draw(ctx, (x, y) => this.toScreen(x, y), this.s, this.printing ? undefined : { minX: wx0, minY: wy0, maxX: wx1, maxY: wy1 });
    } else if (this.layer && sp.paper) this.drawViewportSketch(sp);
    if (this.printing) return;
    this.drawHighlight(ctx);
    this.tool?.drawOverlay?.(ctx, this);
    this.drawLoupe();
  }

  /** Vẽ các lô hình học với camera (cx,cy,s) trong khung (x0,y0,w,h) px CSS. */
  private drawBatches(
    batches: GLBatch[], sp: Space,
    view: { x0: number; y0: number; w: number; h: number; cx: number; cy: number; s: number },
    vp: { L: [number, number, number, number]; ox: number; oy: number } | null,
  ) {
    const R = this.gl;
    const gl = R.gl;
    const dpr = this.dpr;
    const vx = Math.round(view.x0 * dpr), vy = Math.round((this.H - view.y0 - view.h) * dpr);
    const vw = Math.round(view.w * dpr), vh = Math.round(view.h * dpr);
    gl.viewport(vx, vy, vw, vh);
    const kx = (2 * view.s) / view.w, ky = (2 * view.s) / view.h;
    let L: [number, number, number, number];
    let B: [number, number];
    if (!vp) {
      L = [kx, 0, 0, ky];
      B = [(sp.ox - view.cx) * kx, (sp.oy - view.cy) * ky];
    } else {
      // vp.L: ma trận (mat2 theo cột) đổi toạ độ tương đối model → giấy; vp.ox/oy: vị trí giấy của gốc model
      L = [vp.L[0] * kx, vp.L[1] * ky, vp.L[2] * kx, vp.L[3] * ky];
      B = [(vp.ox - view.cx) * kx, (vp.oy - view.cy) * ky];
    }
    gl.useProgram(R.prog);
    const offs: [number, number][] = this.boldLines ? [[0, 0], [1, 0], [0, 1]] : [[0, 0]];
    for (const b of batches) {
      if (this.layerVisible[b.layer] === false) continue;
      const [r, g, bl] = rgbFloat(this.layerCol(b.layer, b.color), this.dark);
      R.setColor(r, g, bl);
      if (b.triBuf) {
        R.setTransform(L, B);
        R.drawBuffer(b.triBuf, gl.TRIANGLES, b.triCount);
      }
      if (b.lineBuf) {
        const po = this.printing && this.penPx ? penOffsets(this.penPx(this.layerCol(b.layer, b.color))) : offs;
        for (const [ox, oy] of po) {
          R.setTransform(L, [B[0] + (ox * 2) / vw, B[1] + (oy * 2) / vh]);
          R.drawBuffer(b.lineBuf, gl.LINES, b.lineCount);
        }
      }
    }
  }

  /** Ma trận model → giấy của một viewport. */
  private vpMatrix(vp: Viewport) {
    const k = vp.h / vp.vh;
    const c = Math.cos(vp.twist) * k, s = Math.sin(vp.twist) * k;
    return { a: c, b: s, c: -s, d: c, k };
  }

  private drawViewport(vp: Viewport, mg: SpaceGL, ms: Space, view: { x0: number; y0: number; w: number; h: number; cx: number; cy: number; s: number }) {
    const gl = this.gl.gl;
    const m = this.vpMatrix(vp);
    // vị trí trên giấy của gốc model (ms.ox, ms.oy)
    const rx = ms.ox - vp.vx, ry = ms.oy - vp.vy;
    const ox = vp.cx + m.a * rx + m.c * ry;
    const oy = vp.cy + m.b * rx + m.d * ry;
    const [sx0, sy0] = this.toScreen(vp.cx - vp.w / 2, vp.cy + vp.h / 2);
    const [sx1, sy1] = this.toScreen(vp.cx + vp.w / 2, vp.cy - vp.h / 2);
    const dpr = this.dpr;
    const x = Math.max(0, Math.floor(sx0 * dpr)), y = Math.max(0, Math.floor((this.H - sy1) * dpr));
    const w = Math.min(this.glCanvas.width, Math.ceil(sx1 * dpr)) - x;
    const h = Math.min(this.glCanvas.height, Math.ceil((this.H - sy0) * dpr)) - y;
    if (w <= 0 || h <= 0) return;
    gl.enable(gl.SCISSOR_TEST);
    gl.scissor(x, y, w, h);
    this.drawBatches(mg.batches, ms, view, { L: [m.a, m.b, m.c, m.d], ox, oy });
    gl.disable(gl.SCISSOR_TEST);
  }

  private drawViewportTexts(sp: Space) {
    const ms = this.drawing!.spaces[0];
    const mg = this.glFor(0);
    const ctx = this.ctx;
    for (const vp of sp.viewports) {
      const m = this.vpMatrix(vp);
      // model → giấy → màn hình
      const P: Mat = { a: m.a, b: m.b, c: m.c, d: m.d, e: vp.cx - (m.a * vp.vx + m.c * vp.vy), f: vp.cy - (m.b * vp.vx + m.d * vp.vy) };
      const T = this.T;
      const M: Mat = {
        a: T.a * P.a + T.c * P.b, b: T.b * P.a + T.d * P.b,
        c: T.a * P.c + T.c * P.d, d: T.b * P.c + T.d * P.d,
        e: T.a * P.e + T.c * P.f + T.e, f: T.b * P.e + T.d * P.f + T.f,
      };
      const [sx0, sy0] = this.toScreen(vp.cx - vp.w / 2, vp.cy + vp.h / 2);
      const [sx1, sy1] = this.toScreen(vp.cx + vp.w / 2, vp.cy - vp.h / 2);
      const hw = vp.vh * (vp.w / vp.h) / 2 * 1.5, hh = vp.vh / 2 * 1.5;
      let items = mg.texts.search({ minX: vp.vx - hw, minY: vp.vy - hh, maxX: vp.vx + hw, maxY: vp.vy + hh }).map((n) => n.t);
      if (this.hidden.size) items = items.filter((t) => !this.hidden.has(t.ent));
      ctx.save();
      ctx.beginPath();
      ctx.rect(sx0 * this.dpr, sy0 * this.dpr, (sx1 - sx0) * this.dpr, (sy1 - sy0) * this.dpr);
      ctx.clip();
      drawTexts(ctx, items, M, this.dpr, { dark: this.dark, layerVisible: this.layerVisible, minPx: 2.5, colorOf: this.layerCol });
      ctx.restore();
    }
    void ms;
  }

  /** Vẽ các đối tượng sửa được của Model bên trong từng viewport của layout. */
  private drawViewportSketch(sp: Space) {
    const ctx = this.ctx;
    for (const vp of sp.viewports) {
      const m = this.vpMatrix(vp);
      const ex = vp.cx - (m.a * vp.vx + m.c * vp.vy), ey = vp.cy - (m.b * vp.vx + m.d * vp.vy);
      const map = (x: number, y: number): [number, number] => this.toScreen(m.a * x + m.c * y + ex, m.b * x + m.d * y + ey);
      const [sx0, sy0] = this.toScreen(vp.cx - vp.w / 2, vp.cy + vp.h / 2);
      const [sx1, sy1] = this.toScreen(vp.cx + vp.w / 2, vp.cy - vp.h / 2);
      ctx.save();
      ctx.beginPath();
      ctx.rect(sx0, sy0, sx1 - sx0, sy1 - sy0);
      ctx.clip();
      // chữ chỉ vẽ đúng khi viewport không xoay; nét thì luôn đúng
      this.layer!.draw(ctx, map, m.k * this.s);
      ctx.restore();
    }
  }

  private drawHighlight(ctx: CanvasRenderingContext2D) {
    const h = this.hlGeom;
    const sp = this.space;
    if (!h || !sp) return;
    ctx.save();
    ctx.strokeStyle = '#ff9f1a';
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.globalAlpha = 0.85;
    ctx.beginPath();
    for (let i = 0; i < h.segs.length; i += 4) {
      const [x1, y1] = this.toScreen(h.segs[i], h.segs[i + 1]);
      const [x2, y2] = this.toScreen(h.segs[i + 2], h.segs[i + 3]);
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
    }
    for (const i of h.arcs) {
      const a = arcAt(sp.prims, i);
      const [cx, cy] = this.toScreen(a.cx, a.cy);
      const sw = sweepOf(a.a0, a.a1);
      ctx.moveTo(cx + a.r * this.s * Math.cos(a.a0), cy - a.r * this.s * Math.sin(a.a0));
      ctx.arc(cx, cy, a.r * this.s, -a.a0, -(a.a0 + sw), true);
    }
    if (h.poly && h.poly.length >= 4) {
      const [x, y] = this.toScreen(h.poly[0], h.poly[1]);
      ctx.moveTo(x, y);
      for (let i = 2; i < h.poly.length; i += 2) ctx.lineTo(...this.toScreen(h.poly[i], h.poly[i + 1]));
      ctx.closePath();
    }
    ctx.stroke();
    ctx.restore();
  }

  /** Kính lúp: phóng to vùng quanh điểm đang chọn (ngón tay hay che mất điểm cần bắt). */
  private drawLoupe() {
    const p = this.tool?.loupe?.();
    const sp = this.space;
    if (!p || !sp) return;
    const [psx, psy] = this.toScreen(p.x, p.y);
    const size = LOUPE_SIZE, m = 12;
    // đặt kính lúp ở góc trên, tránh chỗ đang chạm
    let x0 = m;
    const y0 = m + 56;
    if (psx < size + 2 * m && psy < y0 + size + m) x0 = this.W - size - m;
    const view = { x0, y0, w: size, h: size, cx: p.x, cy: p.y, s: this.s * LOUPE_ZOOM };
    const gl = this.gl.gl;
    const dpr = this.dpr;
    gl.enable(gl.SCISSOR_TEST);
    gl.scissor(Math.round(x0 * dpr), Math.round((this.H - y0 - size) * dpr), Math.round(size * dpr), Math.round(size * dpr));
    const bg = this.dark ? [0.06, 0.07, 0.09] : [0.96, 0.97, 1];
    gl.clearColor(bg[0], bg[1], bg[2], 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    this.drawBatches(this.glFor(this.spaceIdx).batches, sp, view, null);
    gl.disable(gl.SCISSOR_TEST);

    const ctx = this.ctx;
    ctx.save();
    const map = (x: number, y: number): [number, number] =>
      [x0 + size / 2 + (x - p.x) * view.s, y0 + size / 2 - (y - p.y) * view.s];
    ctx.beginPath();
    ctx.rect(x0, y0, size, size);
    ctx.clip();
    if (this.layer && this.spaceIdx === 0) {
      const hw = size / 2 / view.s;
      this.layer.draw(ctx, map, view.s, { minX: p.x - hw, minY: p.y - hw, maxX: p.x + hw, maxY: p.y + hw });
    }
    this.tool?.drawLoupe?.(ctx, this, map);
    // chữ thập ở tâm
    ctx.strokeStyle = this.dark ? '#ffffff' : '#000000';
    ctx.globalAlpha = 0.6;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x0 + size / 2, y0);
    ctx.lineTo(x0 + size / 2, y0 + size);
    ctx.moveTo(x0, y0 + size / 2);
    ctx.lineTo(x0 + size, y0 + size / 2);
    ctx.stroke();
    ctx.restore();
    ctx.save();
    ctx.strokeStyle = '#e8413c';
    ctx.lineWidth = 2;
    ctx.strokeRect(x0, y0, size, size);
    ctx.fillStyle = '#e8413c';
    ctx.font = `bold 11px ${'system-ui, sans-serif'}`;
    ctx.fillText(`×${LOUPE_ZOOM}`, x0 + 5, y0 + size - 6);
    ctx.restore();
  }

  /**
   * Dựng ảnh một vùng bản vẽ để in: nền trắng, không có lớp công cụ.
   * `b` là vùng (toạ độ bản vẽ) ứng với cả ảnh; ảnh rộng pxW × pxH điểm; `k` = bề dày nét (điểm ảnh).
   * `each` được gọi lần lượt với từng mảnh (canvas dùng lại – phải đọc ngay).
   */
  renderTiles(b: Bounds, pxW: number, pxH: number, k: number, tile: number, each: (c: HTMLCanvasElement, x: number, y: number, w: number, h: number) => void, penPx: ((color: number) => number) | null = null) {
    const keep = { W: this.W, H: this.H, dpr: this.dpr, cx: this.cx, cy: this.cy, s: this.s, dark: this.dark, bold: this.boldLines, hl: this.highlight, layerDark: this.layer?.dark ?? this.dark };
    const out = document.createElement('canvas');
    const octx = out.getContext('2d')!;
    const sc = pxW / (b.maxX - b.minX);
    try {
      this.printing = true;
      this.penPx = penPx;
      this.dark = false;
      if (this.layer) this.layer.dark = false;
      this.boldLines = k >= 2;
      this.highlight = -1;
      this.dpr = k;
      for (let ty = 0; ty < pxH; ty += tile) {
        for (let tx = 0; tx < pxW; tx += tile) {
          const w = Math.min(tile, pxW - tx), h = Math.min(tile, pxH - ty);
          for (const c of [this.glCanvas, this.ovCanvas]) { c.width = w; c.height = h; }
          this.W = w / k;
          this.H = h / k;
          this.s = sc / k;   // s tính theo px CSS; px thiết bị = s × dpr
          this.cx = b.minX + (tx + w / 2) / sc;
          this.cy = b.maxY - (ty + h / 2) / sc;
          this.render();
          out.width = w;
          out.height = h;
          octx.fillStyle = '#fff';
          octx.fillRect(0, 0, w, h);
          octx.drawImage(this.glCanvas, 0, 0);
          octx.drawImage(this.ovCanvas, 0, 0);
          each(out, tx, ty, w, h);
        }
      }
    } finally {
      this.printing = false;
      this.penPx = null;
      this.dark = keep.dark;
      if (this.layer) this.layer.dark = keep.layerDark;
      this.boldLines = keep.bold;
      this.highlight = keep.hl;
      this.cx = keep.cx; this.cy = keep.cy; this.s = keep.s;
      this.resize();
      this.render();
    }
  }

  /** Chụp ảnh khung nhìn hiện tại (kèm kết quả đo). */
  async capture(): Promise<Blob | null> {
    this.render();
    const c = document.createElement('canvas');
    c.width = this.glCanvas.width;
    c.height = this.glCanvas.height;
    const x = c.getContext('2d')!;
    x.drawImage(this.glCanvas, 0, 0);
    x.drawImage(this.ovCanvas, 0, 0);
    x.font = `${12 * this.dpr}px system-ui, sans-serif`;
    x.fillStyle = this.dark ? 'rgba(255,255,255,0.6)' : 'rgba(0,0,0,0.55)';
    x.textAlign = 'right';
    x.fillText('PiCAD', c.width - 8 * this.dpr, c.height - 8 * this.dpr);
    return new Promise((res) => c.toBlob((b) => res(b), 'image/png'));
  }
}

const penCache = new Map<number, [number, number][]>();
/** Các độ lệch (px) để vẽ một nét dày `w` px bằng nhiều nét mảnh xếp thành hình tròn. */
function penOffsets(w: number): [number, number][] {
  const n = Math.max(1, Math.min(24, Math.round(w)));
  let o = penCache.get(n);
  if (o) return o;
  o = [];
  const r = (n - 1) / 2;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const x = i - r, y = j - r;
    if (x * x + y * y <= r * r + 0.3) o.push([x, y]);
  }
  if (!o.length) o.push([0, 0]);
  penCache.set(n, o);
  return o;
}
