/**
 * Chuyển dữ liệu DwgDatabase (do LibreDWG đọc từ DWG/DXF) sang mô hình chung của PiCAD:
 * - "Nổ" toàn bộ block (kể cả block lồng nhau, mirror, mảng MINSERT) ra toạ độ thật.
 * - Làm mịn cung/elip/spline thành đoạn thẳng để vẽ bằng WebGL.
 * - Giữ hình học độ chính xác kép (đoạn, cung, điểm) để bắt điểm và đo.
 */
import earcut from 'earcut';
import { aciColor } from '../model/aci';
import {
  FG_COLOR, PtKind,
  type Bounds, type Drawing, type EntInfo, type LayerInfo, type Space, type TextItem, type Viewport, type Batch,
} from '../model/types';
import {
  IDENTITY, TAU, apply, applyVec, arcSegments, bulgeArc, bulgePolygonArea, bulgePolylineLength, catmullRom, det,
  isSimilarity, mul, normAngle, nurbsPolyline, ocsMatrix, pointInPolygon, polygonArea, polylineLength, rotate,
  scale, scaleOf, sweepOf, translate, type Mat,
} from '../geometry/math';
import { parseMText, plainText, runsToString } from '../text/mtext';
import { encOfFont, setSourceCodepage, type VnEnc } from '../text/vn';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = any;

export interface BuildOptions {
  /** 'auto' = nhận theo font; hoặc ép một bảng mã cho mọi chữ. */
  vnEnc?: 'auto' | VnEnc;
  /** Số đoạn thẳng tối đa cho mẫu hatch trong một đối tượng. */
  hatchLimit?: number;
  /** File đời cũ (trước 2007): chữ lưu theo codepage này, ví dụ ANSI_1258. */
  legacyCodepage?: string;
}

interface Ctx {
  m: Mat;
  /** Layer kế thừa từ block cha (cho đối tượng nằm trên layer "0"), -1 nếu không có. */
  layer: number;
  /** Màu kế thừa (ByBlock). */
  color: number;
  /** Ép mọi đối tượng con dùng chung một số hiệu (ví dụ các nét của DIMENSION). */
  ent: number;
  block?: string;
  /** Số hiệu lần chèn block ngoài cùng (để chọn cả block như một khối). */
  group?: number;
  depth: number;
}

interface Style { enc: VnEnc; wf: number; h: number }

const MAX_DEPTH = 24;

class SpaceBuilder {
  batchMap = new Map<number, { layer: number; color: number; l: number[]; t: number[]; le: number[]; te: number[] }>();
  /** Đối tượng đang được vẽ (để biết mỗi nét, mỗi tam giác thuộc đối tượng nào). */
  curEnt = -1;
  segs: number[] = []; segEnt: number[] = []; segKind: number[] = [];
  arcs: number[] = []; arcEnt: number[] = [];
  pts: number[] = []; ptKind: number[] = []; ptEnt: number[] = [];
  texts: TextItem[] = [];
  ents: EntInfo[] = [];
  viewports: Viewport[] = [];
  minX = Infinity; minY = Infinity; maxX = -Infinity; maxY = -Infinity;

  constructor(public name: string, public paper: boolean) {}

  private batch(layer: number, color: number) {
    const key = layer * 0x2000000 + color;
    let b = this.batchMap.get(key);
    if (!b) {
      b = { layer, color, l: [], t: [], le: [], te: [] };
      this.batchMap.set(key, b);
    }
    return b;
  }

  ext(x: number, y: number) {
    if (!isFinite(x) || !isFinite(y)) return;
    if (x < this.minX) this.minX = x;
    if (x > this.maxX) this.maxX = x;
    if (y < this.minY) this.minY = y;
    if (y > this.maxY) this.maxY = y;
  }

  /** Mở rộng khung bao theo khung ước lượng của chữ (để "xem toàn bộ" không cắt chữ). */
  textExt(t: TextItem) {
    let chars = 0;
    for (const l of t.lines) chars = Math.max(chars, l.reduce((s, r) => s + r.t.length, 0));
    let w = t.fit ?? chars * t.h * 0.8 * (t.wf || 1);
    if (t.wrap > 0) w = Math.min(w, t.wrap);
    const n = t.lines.length;
    const H = (n - 1) * t.lineH + t.h;
    const x0 = t.ha === 0 ? 0 : t.ha === 1 ? -w / 2 : -w;
    let y0: number;
    if (t.m) y0 = t.va === 3 ? -H : t.va === 2 ? -H / 2 : 0;
    else y0 = t.va === 0 ? -0.25 * t.h : t.va === 1 ? 0 : t.va === 2 ? -t.h / 2 : -t.h;
    const c = Math.cos(t.rot), s = Math.sin(t.rot);
    for (const [u, v] of [[x0, y0], [x0 + w, y0], [x0, y0 + H], [x0 + w, y0 + H]]) {
      this.ext(t.x + u * c - v * s, t.y + u * s + v * c);
    }
  }

  addEnt(e: EntInfo): number {
    this.ents.push(e);
    return this.ents.length - 1;
  }

  /** Vẽ một đoạn thẳng (không thêm vào dữ liệu bắt điểm). */
  drawLine(x1: number, y1: number, x2: number, y2: number, layer: number, color: number) {
    if (!isFinite(x1 + y1 + x2 + y2)) return;
    const b = this.batch(layer, color);
    b.l.push(x1, y1, x2, y2);
    b.le.push(this.curEnt);
    this.ext(x1, y1);
    this.ext(x2, y2);
  }

  /** Vẽ đường gấp khúc (toạ độ phẳng x,y,...). */
  drawPolyline(p: ArrayLike<number>, layer: number, color: number) {
    for (let i = 0; i + 3 < p.length; i += 2) this.drawLine(p[i], p[i + 1], p[i + 2], p[i + 3], layer, color);
  }

  drawTri(p: ArrayLike<number>, layer: number, color: number) {
    const b = this.batch(layer, color);
    for (let i = 0; i < p.length; i += 2) {
      b.t.push(p[i], p[i + 1]);
      this.ext(p[i], p[i + 1]);
    }
    for (let i = 0; i + 5 < p.length; i += 6) b.te.push(this.curEnt);
  }

  seg(x1: number, y1: number, x2: number, y2: number, ent: number, kind: number) {
    if (!isFinite(x1 + y1 + x2 + y2)) return;
    this.segs.push(x1, y1, x2, y2);
    this.segEnt.push(ent);
    this.segKind.push(kind);
  }

  arc(cx: number, cy: number, r: number, a0: number, a1: number, ent: number) {
    this.arcs.push(cx, cy, r, a0, a1);
    this.arcEnt.push(ent);
  }

  pt(x: number, y: number, kind: PtKind, ent: number) {
    if (!isFinite(x + y)) return;
    this.pts.push(x, y);
    this.ptKind.push(kind);
    this.ptEnt.push(ent);
  }

  finish(): Space {
    let b: Bounds;
    if (this.minX > this.maxX) b = { minX: 0, minY: 0, maxX: 100, maxY: 100 };
    else b = { minX: this.minX, minY: this.minY, maxX: this.maxX, maxY: this.maxY };
    // gốc toạ độ: làm tròn để trừ chính xác
    const ox = roundOrigin((b.minX + b.maxX) / 2);
    const oy = roundOrigin((b.minY + b.maxY) / 2);
    const batches: Batch[] = [];
    for (const v of this.batchMap.values()) {
      const lines = new Float32Array(v.l.length);
      for (let i = 0; i < v.l.length; i += 2) {
        lines[i] = v.l[i] - ox;
        lines[i + 1] = v.l[i + 1] - oy;
      }
      const tris = new Float32Array(v.t.length);
      for (let i = 0; i < v.t.length; i += 2) {
        tris[i] = v.t[i] - ox;
        tris[i + 1] = v.t[i + 1] - oy;
      }
      batches.push({ layer: v.layer, color: v.color, lines, tris, lineEnt: Int32Array.from(v.le), triEnt: Int32Array.from(v.te) });
    }
    return {
      name: this.name,
      paper: this.paper,
      bounds: b,
      ox, oy,
      batches,
      texts: this.texts,
      prims: {
        segs: Float64Array.from(this.segs),
        segEnt: Int32Array.from(this.segEnt),
        segKind: Uint8Array.from(this.segKind),
        arcs: Float64Array.from(this.arcs),
        arcEnt: Int32Array.from(this.arcEnt),
        pts: Float64Array.from(this.pts),
        ptKind: Uint8Array.from(this.ptKind),
        ptEnt: Int32Array.from(this.ptEnt),
      },
      ents: this.ents,
      viewports: this.viewports,
    };
  }
}

function roundOrigin(v: number): number {
  if (!isFinite(v)) return 0;
  const mag = Math.pow(10, Math.max(0, Math.floor(Math.log10(Math.abs(v) + 1)) - 2));
  return Math.round(v / mag) * mag;
}

const pt2 = (p: Any): [number, number] => [num(p?.x), num(p?.y)];
const num = (v: Any, d = 0): number => (typeof v === 'number' && isFinite(v) ? v : d);

export class DrawingBuilder {
  layers: LayerInfo[] = [];
  layerIdx = new Map<string, number>();
  styles = new Map<string, Style>();
  blocks = new Map<string, Any>();
  blocksByHandle = new Map<string, Any>();
  skipped: Record<string, number> = {};
  warnings: string[] = [];
  tol = 0.01;
  arrow = 2.5;
  leafCount = 0;
  groupSeq = 0;
  sb!: SpaceBuilder;
  vnEnc: 'auto' | VnEnc;
  hatchLimit: number;

  constructor(private db: Any, opts: BuildOptions = {}) {
    this.vnEnc = opts.vnEnc ?? 'auto';
    this.hatchLimit = opts.hatchLimit ?? 40000;
    this.initTables();
  }

  private initTables() {
    const db = this.db;
    for (const l of db.tables?.LAYER?.entries ?? []) {
      const ci = num(l.colorIndex, 7);
      let color: number;
      if (ci >= 1 && ci <= 255) color = aciColor(ci);
      else if (ci <= -1 && ci >= -255) color = aciColor(-ci);
      else color = typeof l.color === 'number' ? l.color & 0xffffff : FG_COLOR;
      if (color === 0xffffff) color = FG_COLOR;
      this.addLayer(String(l.name ?? '0'), color, !!l.off || ci < 0, !!l.frozen);
    }
    if (!this.layerIdx.has('0')) this.addLayer('0', FG_COLOR, false, false);
    for (const s of db.tables?.STYLE?.entries ?? []) {
      const font = s.font || s.extendedFont || s.name;
      let enc = encOfFont(s.font);
      if (enc === 'none') enc = encOfFont(s.extendedFont);
      if (enc === 'none') enc = encOfFont(s.name);
      // font không rõ bảng mã (Arial, romans.shx…): tự đoán theo nội dung chữ
      if (enc === 'none') enc = 'detect';
      this.styles.set(String(s.name).toLowerCase(), { enc, wf: num(s.widthFactor, 1) || 1, h: num(s.fixedTextHeight) });
      void font;
    }
    for (const b of db.tables?.BLOCK_RECORD?.entries ?? []) {
      this.blocks.set(String(b.name).toLowerCase(), b);
      if (b.handle) this.blocksByHandle.set(String(b.handle), b);
    }
    const h = db.header ?? {};
    const a = num(h.DIMASZ, 0) * (num(h.DIMSCALE, 1) || 1);
    this.arrow = a > 0 ? a : 2.5;
  }

  addLayer(name: string, color: number, off: boolean, frozen: boolean) {
    const key = name.toLowerCase();
    if (this.layerIdx.has(key)) return this.layerIdx.get(key)!;
    this.layers.push({ name, color, off, frozen });
    this.layerIdx.set(key, this.layers.length - 1);
    return this.layers.length - 1;
  }

  layerOf(e: Any, ctx: Ctx): number {
    const name = String(e.layer ?? '0');
    if (name === '0' && ctx.layer >= 0) return ctx.layer;
    const i = this.layerIdx.get(name.toLowerCase());
    return i ?? this.addLayer(name, FG_COLOR, false, false);
  }

  colorOf(e: Any, layer: number, ctx: Ctx): number {
    if (typeof e.color === 'number' && e.color >= 0) {
      const c = e.color & 0xffffff;
      return c === 0xffffff ? FG_COLOR : c;
    }
    const ci = e.colorIndex ?? 256;
    if (ci === 256 || ci > 256 || ci < -255) return this.layers[layer].color;
    if (ci === 0) return ctx.color;
    return aciColor(ci);
  }

  styleOf(name: Any): Style {
    return this.styles.get(String(name ?? 'standard').toLowerCase()) ?? { enc: 'detect', wf: 1, h: 0 };
  }

  encFor(style: Style): VnEnc {
    return this.vnEnc === 'auto' ? style.enc : this.vnEnc;
  }

  skip(t: string) {
    this.skipped[t] = (this.skipped[t] ?? 0) + 1;
  }

  /* ---------------------------- Không gian ---------------------------- */

  buildSpaces(): Space[] {
    const db = this.db;
    this.tol = this.chordTol();
    const spaces: Space[] = [];

    // Model space
    const msBlock = [...this.blocks.values()].find((b) => /^\*model_space$/i.test(b.name));
    let msEntities: Any[] = msBlock?.entities ?? [];
    if (!msEntities.length && db.entities?.length) {
      const h = msBlock?.handle;
      msEntities = db.entities.filter((e: Any) => !e.isInPaperSpace && (!h || e.ownerBlockRecordSoftId === h) && e.type !== 'ATTRIB');
    }
    spaces.push(this.buildSpace('Model', false, msEntities));

    // Layout (paper space)
    const layouts = [...(db.objects?.LAYOUT ?? [])].sort((a: Any, b: Any) => num(a.tabOrder) - num(b.tabOrder));
    for (const lo of layouts) {
      if (/^model$/i.test(lo.layoutName)) continue;
      const blk = this.blocksByHandle.get(String(lo.paperSpaceTableId));
      const ents: Any[] = blk?.entities ?? [];
      const meaningful = ents.some((e) => !(e.type === 'VIEWPORT' && isPaperViewport(e)));
      if (!meaningful) continue;
      spaces.push(this.buildSpace(String(lo.layoutName), true, ents));
    }
    return spaces;
  }

  private chordTol(): number {
    const h = this.db.header ?? {};
    const a = h.EXTMIN, b = h.EXTMAX;
    let d = 0;
    if (a && b) d = Math.hypot(num(b.x) - num(a.x), num(b.y) - num(a.y));
    if (!(d > 0) || d > 1e9) d = 1e4;
    return d * 1e-5;
  }

  buildSpace(name: string, paper: boolean, entities: Any[]): Space {
    this.sb = new SpaceBuilder(name, paper);
    const ctx: Ctx = { m: IDENTITY, layer: -1, color: FG_COLOR, ent: -1, depth: 0 };
    for (const e of entities) {
      try {
        this.entity(e, ctx);
      } catch (err) {
        this.skip((e?.type ?? '?') + ' (lỗi)');
        if (this.warnings.length < 20) this.warnings.push(`Lỗi đọc ${e?.type}: ${(err as Error).message}`);
      }
    }
    return this.sb.finish();
  }

  /** Số hiệu đối tượng cho một lá (hoặc số hiệu bị ép của DIMENSION). */
  newEnt(ctx: Ctx, t: string, layer: number, p?: EntInfo['p'], poly?: number[]): number {
    if (ctx.ent >= 0) { this.sb.curEnt = ctx.ent; return ctx.ent; }
    this.leafCount++;
    const info: EntInfo = { t, layer };
    if (ctx.block) info.b = ctx.block;
    if (ctx.group !== undefined) info.g = ctx.group;
    if (p) info.p = p;
    if (poly) info.poly = poly;
    return (this.sb.curEnt = this.sb.addEnt(info));
  }

  /* ---------------------------- Đối tượng ---------------------------- */

  entity(e: Any, ctx: Ctx) {
    if (!e || e.isVisible === false) return;
    const t: string = e.type;
    switch (t) {
      case 'LINE': return this.line(e, ctx);
      case 'CIRCLE': return this.circle(e, ctx, true);
      case 'ARC': return this.circle(e, ctx, false);
      case 'ELLIPSE': return this.ellipse(e, ctx);
      case 'LWPOLYLINE': return this.lwpolyline(e, ctx);
      case 'POLYLINE2D': return this.polyline2d(e, ctx);
      case 'POLYLINE3D': return this.polyline3d(e, ctx);
      case 'SPLINE': return this.spline(e, ctx);
      case 'TEXT': return this.text(e, e, ctx, 'TEXT');
      case 'MTEXT': return this.mtext(e, ctx);
      case 'ATTRIB': return; // vẽ cùng INSERT
      case 'INSERT': return this.insert(e, ctx);
      case 'DIMENSION': return this.anonBlock(e, ctx, 'DIMENSION');
      case 'ACAD_TABLE': return this.anonBlock(e, ctx, 'TABLE');
      case 'HATCH': return this.hatch(e, ctx);
      case 'SOLID':
      case 'TRACE': return this.solid(e, ctx);
      case 'POINT': return this.point(e, ctx);
      case 'LEADER': return this.leader(e, ctx);
      case 'MULTILEADER': return this.mleader(e, ctx);
      case 'VIEWPORT': return this.viewport(e, ctx);
      case 'ATTDEF': return;
      default:
        this.skip(t);
    }
  }

  line(e: Any, ctx: Ctx) {
    const layer = this.layerOf(e, ctx);
    const color = this.colorOf(e, layer, ctx);
    const [x1, y1] = apply(ctx.m, num(e.startPoint?.x), num(e.startPoint?.y));
    const [x2, y2] = apply(ctx.m, num(e.endPoint?.x), num(e.endPoint?.y));
    const dx = x2 - x1, dy = y2 - y1;
    const ent = this.newEnt(ctx, 'LINE', layer, {
      len: Math.hypot(dx, dy), dx, dy, ang: deg(Math.atan2(dy, dx)),
    });
    this.sb.drawLine(x1, y1, x2, y2, layer, color);
    this.sb.seg(x1, y1, x2, y2, ent, 0);
  }

  /**
   * Vẽ cung (cx,cy,r,a0→a1 ngược chiều kim đồng hồ, toạ độ cục bộ) qua ma trận m.
   * Nếu m là phép đồng dạng: giữ là cung thật để bắt tâm/trung điểm.
   * Nếu không (block co giãn không đều): làm mịn thành đường cong.
   */
  emitArc(m: Mat, cx: number, cy: number, r: number, a0: number, a1: number, layer: number, color: number, ent: number, full: boolean) {
    let sweep = full ? TAU : sweepOf(a0, a1);
    if (isSimilarity(m)) {
      const [wx, wy] = apply(m, cx, cy);
      const wr = r * scaleOf(m);
      let b0: number, b1: number;
      if (full) {
        b0 = 0; b1 = TAU;
      } else {
        const v0 = applyVec(m, Math.cos(a0), Math.sin(a0));
        const v1 = applyVec(m, Math.cos(a1), Math.sin(a1));
        b0 = normAngle(Math.atan2(v0[1], v0[0]));
        b1 = normAngle(Math.atan2(v1[1], v1[0]));
        if (det(m) < 0) [b0, b1] = [b1, b0];
        sweep = sweepOf(b0, b1);
      }
      const n = arcSegments(wr, sweep, this.tol);
      let prevX = wx + wr * Math.cos(b0), prevY = wy + wr * Math.sin(b0);
      for (let i = 1; i <= n; i++) {
        const a = b0 + (sweep * i) / n;
        const x = wx + wr * Math.cos(a), y = wy + wr * Math.sin(a);
        this.sb.drawLine(prevX, prevY, x, y, layer, color);
        prevX = x; prevY = y;
      }
      this.sb.arc(wx, wy, wr, full ? 0 : b0, full ? TAU : b1, ent);
      this.sb.pt(wx, wy, PtKind.Center, ent);
      return;
    }
    const s = scaleOf(m);
    const n = arcSegments(r * Math.max(s, 1e-9), sweep, this.tol) ;
    const pts: number[] = [];
    for (let i = 0; i <= n; i++) {
      const a = a0 + (sweep * i) / n;
      const [x, y] = apply(m, cx + r * Math.cos(a), cy + r * Math.sin(a));
      pts.push(x, y);
    }
    this.curve(pts, layer, color, ent, full);
    const [wx, wy] = apply(m, cx, cy);
    this.sb.pt(wx, wy, PtKind.Center, ent);
  }

  /** Đường cong đã làm mịn: vẽ + thêm mảnh cong vào dữ liệu bắt điểm + điểm đầu/cuối. */
  curve(pts: number[], layer: number, color: number, ent: number, closed: boolean) {
    this.sb.drawPolyline(pts, layer, color);
    for (let i = 0; i + 3 < pts.length; i += 2) this.sb.seg(pts[i], pts[i + 1], pts[i + 2], pts[i + 3], ent, 1);
    if (!closed && pts.length >= 4) {
      this.sb.pt(pts[0], pts[1], PtKind.End, ent);
      this.sb.pt(pts[pts.length - 2], pts[pts.length - 1], PtKind.End, ent);
    }
  }

  circle(e: Any, ctx: Ctx, full: boolean) {
    const layer = this.layerOf(e, ctx);
    const color = this.colorOf(e, layer, ctx);
    const m = mul(ctx.m, ocsMatrix(e.extrusionDirection));
    const r = num(e.radius);
    if (!(r > 0)) return;
    const s = isSimilarity(m) ? scaleOf(m) : NaN;
    const a0 = num(e.startAngle), a1 = num(e.endAngle);
    const sweep = full ? TAU : sweepOf(a0, a1);
    const wr = r * s;
    const p: EntInfo['p'] = full
      ? { r: wr, dia: 2 * wr, len: TAU * wr, area: Math.PI * wr * wr }
      : { r: wr, len: sweep * wr, arcang: deg(sweep) };
    const [cx, cy] = apply(m, num(e.center?.x), num(e.center?.y));
    p.x = cx; p.y = cy;
    let poly: number[] | undefined;
    if (full && isFinite(wr)) {
      const n = arcSegments(wr, TAU, this.tol);
      poly = [];
      for (let i = 0; i < n; i++) poly.push(cx + wr * Math.cos((TAU * i) / n), cy + wr * Math.sin((TAU * i) / n));
    }
    const ent = this.newEnt(ctx, full ? 'CIRCLE' : 'ARC', layer, p, poly);
    this.emitArc(m, num(e.center?.x), num(e.center?.y), r, a0, a1, layer, color, ent, full);
  }

  ellipse(e: Any, ctx: Ctx) {
    const layer = this.layerOf(e, ctx);
    const color = this.colorOf(e, layer, ctx);
    const cx = num(e.center?.x), cy = num(e.center?.y);
    const mx = num(e.majorAxisEndPoint?.x), my = num(e.majorAxisEndPoint?.y);
    const ratio = num(e.axisRatio, 1);
    const nz = num(e.extrusionDirection?.z, 1);
    const sgn = nz < 0 ? -1 : 1;
    const ix = -my * ratio * sgn, iy = mx * ratio * sgn;
    let t0 = num(e.startAngle), t1 = num(e.endAngle, TAU);
    const full = Math.abs(sweepOf(t0, t1) - TAU) < 1e-9;
    let sweep = full ? TAU : normAngle(t1 - t0);
    if (sweep === 0) sweep = TAU;
    t1 = t0 + sweep;
    const R = Math.hypot(mx, my) * scaleOf(ctx.m);
    const n = arcSegments(R, sweep, this.tol);
    const pts: number[] = [];
    for (let i = 0; i <= n; i++) {
      const t = t0 + (sweep * i) / n;
      const [x, y] = apply(ctx.m, cx + mx * Math.cos(t) + ix * Math.sin(t), cy + my * Math.cos(t) + iy * Math.sin(t));
      pts.push(x, y);
    }
    const len = polylineLength(pts);
    const [wx, wy] = apply(ctx.m, cx, cy);
    const ent = this.newEnt(ctx, 'ELLIPSE', layer,
      full ? { len, area: Math.abs(polygonArea(pts)), x: wx, y: wy } : { len, x: wx, y: wy },
      full ? pts.slice(0, -2) : undefined);
    this.curve(pts, layer, color, ent, full);
    this.sb.pt(wx, wy, PtKind.Center, ent);
  }

  /**
   * Polyline 2D có bulge và bề rộng.
   * verts: [x, y, bulge, ...] trong hệ OCS; widths: [w0, w1] cho từng đỉnh (tuỳ chọn).
   */
  polyline(verts: number[], widths: number[] | null, closed: boolean, m: Mat, e: Any, ctx: Ctx, type: string) {
    const layer = this.layerOf(e, ctx);
    const color = this.colorOf(e, layer, ctx);
    let n = verts.length / 3;
    if (n < 1) return;
    // điểm cuối trùng điểm đầu → coi như kín
    if (n > 2 && !closed && verts[0] === verts[3 * n - 3] && verts[1] === verts[3 * n - 2]) {
      closed = true;
      verts = verts.slice(0, 3 * n - 3);
      n--;
    }
    if (n === 1) {
      const [x, y] = apply(m, verts[0], verts[1]);
      this.sb.pt(x, y, PtKind.Node, this.newEnt(ctx, type, layer));
      return;
    }
    const sim = isSimilarity(m);
    const s = scaleOf(m);
    // đa giác làm mịn (toạ độ thế giới)
    const flat: number[] = [];
    const segCount = closed ? n : n - 1;
    for (let i = 0; i < segCount; i++) {
      const j = (i + 1) % n;
      const x1 = verts[3 * i], y1 = verts[3 * i + 1], b = verts[3 * i + 2];
      const x2 = verts[3 * j], y2 = verts[3 * j + 1];
      if (b && Math.abs(b) > 1e-12) {
        const a = bulgeArc(x1, y1, x2, y2, b);
        const sw = sweepOf(a.a0, a.a1);
        const k = arcSegments(a.r * s, sw, this.tol);
        // đi đúng chiều từ đỉnh i sang đỉnh j
        for (let q = 0; q < k; q++) {
          const ang = b > 0 ? a.a0 + (sw * q) / k : a.a1 - (sw * q) / k;
          flat.push(...apply(m, a.cx + a.r * Math.cos(ang), a.cy + a.r * Math.sin(ang)));
        }
      } else {
        flat.push(...apply(m, x1, y1));
      }
    }
    if (!closed) flat.push(...apply(m, verts[3 * n - 3], verts[3 * n - 2]));

    const p: EntInfo['p'] = { nv: n, closed: closed ? 1 : 0 };
    if (sim) p.len = bulgePolylineLength(verts, closed) * s;
    else p.len = polylineLength(flat, closed);
    let poly: number[] | undefined;
    if (closed && n >= 2) {
      p.area = sim ? Math.abs(bulgePolygonArea(verts)) * Math.abs(det(m)) : Math.abs(polygonArea(flat));
      poly = flat;
    }
    const ent = this.newEnt(ctx, type, layer, p, poly);

    // vẽ + dữ liệu bắt điểm
    for (let i = 0; i < segCount; i++) {
      const j = (i + 1) % n;
      const x1 = verts[3 * i], y1 = verts[3 * i + 1], b = verts[3 * i + 2];
      const x2 = verts[3 * j], y2 = verts[3 * j + 1];
      if (b && Math.abs(b) > 1e-12) {
        const a = bulgeArc(x1, y1, x2, y2, b);
        this.emitArc(m, a.cx, a.cy, a.r, a.a0, a.a1, layer, color, ent, false);
      } else {
        const [wx1, wy1] = apply(m, x1, y1);
        const [wx2, wy2] = apply(m, x2, y2);
        this.sb.drawLine(wx1, wy1, wx2, wy2, layer, color);
        this.sb.seg(wx1, wy1, wx2, wy2, ent, 0);
      }
    }
    if (widths) this.wideBand(verts, widths, closed, m, layer, color);
  }

  /** Vẽ nét có bề rộng (polyline width) thành tam giác. */
  wideBand(verts: number[], widths: number[], closed: boolean, m: Mat, layer: number, color: number) {
    const n = verts.length / 3;
    const segCount = closed ? n : n - 1;
    const s = scaleOf(m);
    for (let i = 0; i < segCount; i++) {
      const j = (i + 1) % n;
      const w0 = widths[2 * i], w1 = widths[2 * i + 1];
      if (!(w0 > 0 || w1 > 0)) continue;
      const x1 = verts[3 * i], y1 = verts[3 * i + 1], b = verts[3 * i + 2];
      const x2 = verts[3 * j], y2 = verts[3 * j + 1];
      // điểm giữa dọc theo đoạn (cục bộ) và pháp tuyến
      const path: [number, number, number, number][] = []; // x, y, nx, ny
      if (b && Math.abs(b) > 1e-12) {
        const a = bulgeArc(x1, y1, x2, y2, b);
        const sw = sweepOf(a.a0, a.a1);
        const k = arcSegments(a.r * s, sw, this.tol);
        for (let q = 0; q <= k; q++) {
          const ang = b > 0 ? a.a0 + (sw * q) / k : a.a1 - (sw * q) / k;
          path.push([a.cx + a.r * Math.cos(ang), a.cy + a.r * Math.sin(ang), Math.cos(ang), Math.sin(ang)]);
        }
      } else {
        const L = Math.hypot(x2 - x1, y2 - y1) || 1;
        const nx = -(y2 - y1) / L, ny = (x2 - x1) / L;
        path.push([x1, y1, nx, ny], [x2, y2, nx, ny]);
      }
      const tri: number[] = [];
      for (let q = 0; q + 1 < path.length; q++) {
        const ta = q / (path.length - 1), tb = (q + 1) / (path.length - 1);
        const ha = (w0 + (w1 - w0) * ta) / 2, hb = (w0 + (w1 - w0) * tb) / 2;
        const [ax, ay, anx, any] = path[q];
        const [bx, by, bnx, bny] = path[q + 1];
        const A1 = apply(m, ax + anx * ha, ay + any * ha), A2 = apply(m, ax - anx * ha, ay - any * ha);
        const B1 = apply(m, bx + bnx * hb, by + bny * hb), B2 = apply(m, bx - bnx * hb, by - bny * hb);
        tri.push(...A1, ...A2, ...B1, ...A2, ...B2, ...B1);
      }
      this.sb.drawTri(tri, layer, color);
    }
  }

  lwpolyline(e: Any, ctx: Ctx) {
    const m = mul(ctx.m, ocsMatrix(e.extrusionDirection));
    const verts: number[] = [];
    let widths: number[] | null = null;
    const cw = num(e.constantWidth);
    const vs: Any[] = e.vertices ?? [];
    vs.forEach((v, i) => {
      verts.push(num(v.x), num(v.y), num(v.bulge));
      const sw = cw > 0 ? cw : num(v.startWidth), ew = cw > 0 ? cw : num(v.endWidth);
      if (sw > 0 || ew > 0) {
        if (!widths) widths = new Array(vs.length * 2).fill(0);
        widths[2 * i] = sw;
        widths[2 * i + 1] = ew;
      }
    });
    // LibreDWG giữ cờ kiểu DWG: 512 = kín (khác DXF: 1 = kín)
    this.polyline(verts, widths, (num(e.flag) & 512) !== 0, m, e, ctx, 'POLYLINE');
  }

  polyline2d(e: Any, ctx: Ctx) {
    const flag = num(e.flag);
    if (flag & 64 || flag & 16) {
      this.skip('POLYFACE/MESH');
      return;
    }
    const m = mul(ctx.m, ocsMatrix(e.extrusionDirection));
    let vs: Any[] = e.vertices ?? [];
    if (flag & 6) vs = vs.filter((v) => !(num(v.flag) & 16));
    const verts: number[] = [];
    let widths: number[] | null = null;
    const dsw = num(e.startWidth), dew = num(e.endWidth);
    vs.forEach((v, i) => {
      verts.push(num(v.x), num(v.y), flag & 6 ? 0 : num(v.bulge));
      const sw = num(v.startWidth, dsw), ew = num(v.endWidth, dew);
      if (sw > 0 || ew > 0) {
        if (!widths) widths = new Array(vs.length * 2).fill(0);
        widths[2 * i] = sw;
        widths[2 * i + 1] = ew;
      }
    });
    this.polyline(verts, widths, (flag & 1) === 1, m, e, ctx, 'POLYLINE');
  }

  polyline3d(e: Any, ctx: Ctx) {
    const flag = num(e.flag);
    let vs: Any[] = e.vertices ?? [];
    if (flag & 4) vs = vs.filter((v) => !(num(v.flag) & 16));
    const verts: number[] = [];
    for (const v of vs) verts.push(num(v.x), num(v.y), 0);
    this.polyline(verts, null, (flag & 1) === 1, ctx.m, e, ctx, 'POLYLINE3D');
  }

  spline(e: Any, ctx: Ctx) {
    const layer = this.layerOf(e, ctx);
    const color = this.colorOf(e, layer, ctx);
    const ctrl: number[] = [];
    for (const p of e.controlPoints ?? []) ctrl.push(num(p.x), num(p.y));
    let local: number[];
    if (ctrl.length >= 4 && (e.knots?.length ?? 0) > 0) {
      const nSeg = Math.min(Math.max((ctrl.length / 2) * 10, 24), 600);
      local = nurbsPolyline(num(e.degree, 3), e.knots, ctrl, e.weights, nSeg);
    } else {
      const fit: number[] = [];
      for (const p of e.fitPoints ?? []) fit.push(num(p.x), num(p.y));
      if (fit.length < 4) {
        if (ctrl.length >= 4) local = ctrl;
        else return;
      } else local = catmullRom(fit, 12);
    }
    const pts: number[] = [];
    for (let i = 0; i < local.length; i += 2) pts.push(...apply(ctx.m, local[i], local[i + 1]));
    const closed = (num(e.flag) & 1) === 1;
    const ent = this.newEnt(ctx, 'SPLINE', layer, { len: polylineLength(pts) });
    this.curve(pts, layer, color, ent, closed);
  }

  /* ------------------------------ Chữ ------------------------------ */

  /** TEXT hoặc ATTRIB (tb = phần dữ liệu chữ). */
  text(e: Any, tb: Any, ctx: Ctx, type: string) {
    const layer = this.layerOf(e, ctx);
    const color = this.colorOf(e, layer, ctx);
    const style = this.styleOf(tb.styleName);
    const str = plainText(String(tb.text ?? ''), this.encFor(style));
    if (!str.trim()) return;
    const m = mul(ctx.m, ocsMatrix(tb.extrusionDirection));
    let h = num(tb.textHeight);
    if (!(h > 0)) h = style.h > 0 ? style.h : 2.5;
    const halign = num(tb.halign), valign = num(tb.valign);
    let ha = 0, va = valign;
    let anchor = pt2(tb.startPoint);
    let rot = num(tb.rotation);
    let fit: number | undefined;
    if (halign === 0 && valign === 0) {
      // căn trái, chân chữ
    } else if (halign === 3 || halign === 5) {
      const end = pt2(tb.endPoint);
      const L = Math.hypot(end[0] - anchor[0], end[1] - anchor[1]);
      if (L > 0) {
        rot = Math.atan2(end[1] - anchor[1], end[0] - anchor[0]);
        fit = L;
      }
      va = 0;
    } else {
      anchor = pt2(tb.endPoint);
      ha = halign === 4 ? 1 : Math.min(halign, 2);
      if (halign === 4) va = 2;
    }
    const [x, y] = apply(m, anchor[0], anchor[1]);
    const v = applyVec(m, Math.cos(rot), Math.sin(rot));
    const sx = Math.hypot(v[0], v[1]);
    const up = applyVec(m, -Math.sin(rot), Math.cos(rot));
    const sy = Math.hypot(up[0], up[1]);
    const wf = (num(tb.xScale, 0) || style.wf || 1) * (sy > 0 ? sx / sy : 1);
    const ent = this.newEnt(ctx, type, layer, { text: str, h: h * sy, x, y });
    this.sb.texts.push({
      x, y, rot: Math.atan2(v[1], v[0]), h: h * sy,
      lines: [[{ t: str, h: h * sy }]],
      ha, va, wrap: 0, lineH: h * sy * 5 / 3, wf,
      fit: fit !== undefined ? fit * sx : undefined,
      layer, color, ent,
    });
    this.sb.textExt(this.sb.texts[this.sb.texts.length - 1]);
    this.sb.pt(x, y, PtKind.Insert, ent);
  }

  mtext(e: Any, ctx: Ctx) {
    const layer = this.layerOf(e, ctx);
    const color = this.colorOf(e, layer, ctx);
    const style = this.styleOf(e.styleName);
    let h = num(e.textHeight);
    if (!(h > 0)) h = style.h > 0 ? style.h : 2.5;
    const s = scaleOf(ctx.m) || 1;
    const lines = parseMText(String(e.text ?? ''), h * s, this.encFor(style));
    const plain = runsToString(lines);
    if (!plain.trim()) return;
    const [x, y] = apply(ctx.m, num(e.insertionPoint?.x), num(e.insertionPoint?.y));
    const dx = num(e.direction?.x), dy = num(e.direction?.y);
    let rot = dx || dy ? Math.atan2(dy, dx) : num(e.rotation);
    const v = applyVec(ctx.m, Math.cos(rot), Math.sin(rot));
    rot = Math.atan2(v[1], v[0]);
    const att = Math.min(Math.max(num(e.attachmentPoint, 1), 1), 9);
    const row = Math.floor((att - 1) / 3);
    const ent = this.newEnt(ctx, 'MTEXT', layer, { text: plain, h: h * s, x, y });
    this.sb.texts.push({
      x, y, rot, h: h * s, lines,
      ha: (att - 1) % 3, va: row === 0 ? 3 : row === 1 ? 2 : 1,
      wrap: num(e.rectWidth) * s,
      lineH: h * s * (5 / 3) * (num(e.lineSpacing, 1) || 1),
      wf: style.wf || 1,
      layer, color, ent, m: true,
    });
    this.sb.textExt(this.sb.texts[this.sb.texts.length - 1]);
    this.sb.pt(x, y, PtKind.Insert, ent);
  }

  /* ------------------------------ Block ------------------------------ */

  insert(e: Any, ctx: Ctx) {
    if (ctx.depth > MAX_DEPTH) return;
    const group = ctx.group ?? this.groupSeq++;
    const block = this.blocks.get(String(e.name ?? '').toLowerCase());
    const layer = this.layerOf(e, ctx);
    const color = this.colorOf(e, layer, ctx);
    const ocs = mul(ctx.m, ocsMatrix(e.extrusionDirection));
    const ins = pt2(e.insertionPoint);
    if (block) {
      const xs = num(e.xScale, 1), ys = num(e.yScale, 1);
      if (xs !== 0 && ys !== 0) {
        const base = pt2(block.basePoint);
        const rows = Math.max(1, Math.min(num(e.rowCount, 1), 1000));
        const cols = Math.max(1, Math.min(num(e.columnCount, 1), 1000));
        const rs = num(e.rowSpacing), cs = num(e.columnSpacing);
        const blockName = ctx.block ?? String(block.name);
        for (let r = 0; r < rows; r++) {
          for (let c = 0; c < cols; c++) {
            let m = mul(ocs, translate(ins[0], ins[1]));
            m = mul(m, rotate(num(e.rotation)));
            if (r || c) m = mul(m, translate(c * cs, r * rs));
            m = mul(m, scale(xs, ys));
            m = mul(m, translate(-base[0], -base[1]));
            const sub: Ctx = { m, layer, color, ent: ctx.ent, block: blockName, group, depth: ctx.depth + 1 };
            for (const child of block.entities ?? []) {
              try {
                this.entity(child, sub);
              } catch {
                this.skip((child?.type ?? '?') + ' (lỗi)');
              }
            }
          }
        }
      }
    } else this.skip('INSERT (thiếu block)');
    // thuộc tính (ATTRIB) đã ở toạ độ của không gian chứa INSERT
    for (const a of e.attribs ?? []) {
      if (!a || a.isVisible === false || (num(a.flags) & 1)) continue;
      const tb = a.text ?? a;
      const sub: Ctx = { ...ctx, layer: ctx.layer, block: ctx.block ?? String(e.name), group };
      this.text(a, tb, sub, 'ATTRIB');
    }
    const [x, y] = apply(ocs, ins[0], ins[1]);
    if (ctx.depth === 0) this.sb.pt(x, y, PtKind.Insert, -1);
  }

  /** DIMENSION, ACAD_TABLE: vẽ block ẩn danh đi kèm (đã ở toạ độ thế giới). */
  anonBlock(e: Any, ctx: Ctx, type: string) {
    if (ctx.depth > MAX_DEPTH) return;
    const layer = this.layerOf(e, ctx);
    const color = this.colorOf(e, layer, ctx);
    const block = this.blocks.get(String(e.name ?? '').toLowerCase()) ??
      (e.blockRecordHandle ? this.blocksByHandle.get(String(e.blockRecordHandle)) : undefined);
    if (!block) {
      this.skip(type + ' (thiếu block)');
      return;
    }
    let p: EntInfo['p'] | undefined;
    if (type === 'DIMENSION') {
      p = {};
      if (typeof e.measurement === 'number') p.meas = e.measurement;
      if (e.text && e.text !== '<>') p.text = plainText(String(e.text).replace(/\\P/g, ' '), this.vnEnc === 'auto' ? 'detect' : this.vnEnc);
      p.dimt = num(e.dimensionType) & 7;
    }
    const ent = ctx.ent >= 0 ? ctx.ent : this.newEnt(ctx, type, layer, p);
    let m = ctx.m;
    if (type === 'TABLE' && e.startPoint && !this.tableInWcs(block, e)) {
      m = mul(m, translate(num(e.startPoint.x), num(e.startPoint.y)));
    }
    const sub: Ctx = { m, layer, color, ent, block: ctx.block, depth: ctx.depth + 1 };
    for (const child of block.entities ?? []) {
      try {
        this.entity(child, sub);
      } catch {
        this.skip((child?.type ?? '?') + ' (lỗi)');
      }
    }
  }

  /** Block của bảng đã ở toạ độ thế giới hay tương đối với điểm chèn? */
  private tableInWcs(block: Any, e: Any): boolean {
    const sp = pt2(e.startPoint);
    if (Math.hypot(sp[0], sp[1]) < 1e-9) return true;
    for (const c of block.entities ?? []) {
      if (c.type === 'LINE') {
        const d1 = Math.hypot(num(c.startPoint?.x) - sp[0], num(c.startPoint?.y) - sp[1]);
        const d0 = Math.hypot(num(c.startPoint?.x), num(c.startPoint?.y));
        return d1 <= d0;
      }
    }
    return true;
  }

  /* ------------------------------ Hatch ------------------------------ */

  hatch(e: Any, ctx: Ctx) {
    const layer = this.layerOf(e, ctx);
    const color = this.colorOf(e, layer, ctx);
    const m = mul(ctx.m, ocsMatrix(e.extrusionDirection));
    const loops: number[][] = [];
    for (const bp of e.boundaryPaths ?? []) {
      const loop = this.hatchLoop(bp);
      if (loop.length >= 6) loops.push(loop);
    }
    if (!loops.length) return;
    // độ sâu lồng nhau → chẵn = vùng tô, lẻ = lỗ
    const areas = loops.map((l) => Math.abs(polygonArea(l)));
    const depth = loops.map((l, i) => loops.reduce((d, o, j) =>
      d + (j !== i && areas[j] > areas[i] && pointInPolygon(l[0], l[1], o) ? 1 : 0), 0));
    const sDet = Math.abs(det(m));
    let area = 0;
    loops.forEach((_, i) => (area += (depth[i] % 2 === 0 ? 1 : -1) * areas[i]));
    const outer = loops[areas.indexOf(Math.max(...areas))];
    const outerW: number[] = [];
    for (let i = 0; i < outer.length; i += 2) outerW.push(...apply(m, outer[i], outer[i + 1]));
    const ent = this.newEnt(ctx, 'HATCH', layer, { pat: String(e.patternName ?? ''), area: Math.abs(area) * sDet }, outerW);
    void ent;

    const solid = num(e.solidFill) === 1 || num(e.gradientFlag) === 1;
    if (solid) {
      let fillColor = color;
      if (num(e.gradientFlag) === 1 && e.gradientColors?.length) {
        const g = e.gradientColors[0];
        fillColor = typeof g.rgb === 'number' ? g.rgb & 0xffffff : color;
      }
      loops.forEach((l, i) => {
        if (depth[i] % 2 !== 0) return;
        const holes: number[] = [];
        const flat = l.slice();
        loops.forEach((h, j) => {
          if (depth[j] === depth[i] + 1 && pointInPolygon(h[0], h[1], l)) {
            holes.push(flat.length / 2);
            flat.push(...h);
          }
        });
        const idx = earcut(flat, holes.length ? holes : undefined);
        const tri: number[] = [];
        for (const k of idx) tri.push(...apply(m, flat[2 * k], flat[2 * k + 1]));
        this.sb.drawTri(tri, layer, fillColor);
      });
      return;
    }
    const segs = this.hatchPattern(e, loops);
    if (segs) {
      for (let i = 0; i < segs.length; i += 4) {
        const [x1, y1] = apply(m, segs[i], segs[i + 1]);
        const [x2, y2] = apply(m, segs[i + 2], segs[i + 3]);
        this.sb.drawLine(x1, y1, x2, y2, layer, color);
      }
    } else {
      // mẫu quá dày: chỉ vẽ đường biên
      for (const l of loops) {
        const w: number[] = [];
        for (let i = 0; i < l.length; i += 2) w.push(...apply(m, l[i], l[i + 1]));
        w.push(w[0], w[1]);
        this.sb.drawPolyline(w, layer, color);
      }
    }
  }

  /** Một đường biên hatch → đa giác (toạ độ OCS). */
  hatchLoop(bp: Any): number[] {
    const out: number[] = [];
    const push = (x: number, y: number) => {
      const n = out.length;
      if (n >= 2 && Math.abs(out[n - 2] - x) < 1e-12 && Math.abs(out[n - 1] - y) < 1e-12) return;
      out.push(x, y);
    };
    if (Array.isArray(bp.vertices)) {
      const vs: Any[] = bp.vertices;
      const n = vs.length;
      for (let i = 0; i < n; i++) {
        const v = vs[i], w = vs[(i + 1) % n];
        const b = num(v.bulge);
        push(num(v.x), num(v.y));
        if (b && (i < n - 1 || bp.isClosed !== false)) {
          const a = bulgeArc(num(v.x), num(v.y), num(w.x), num(w.y), b);
          const sw = sweepOf(a.a0, a.a1);
          const k = arcSegments(a.r, sw, this.tol);
          for (let q = 1; q < k; q++) {
            const ang = b > 0 ? a.a0 + (sw * q) / k : a.a1 - (sw * q) / k;
            push(a.cx + a.r * Math.cos(ang), a.cy + a.r * Math.sin(ang));
          }
        }
      }
    } else {
      for (const ed of bp.edges ?? []) {
        switch (num(ed.type)) {
          case 1:
            push(num(ed.start?.x), num(ed.start?.y));
            push(num(ed.end?.x), num(ed.end?.y));
            break;
          case 2: {
            let a0 = num(ed.startAngle), a1 = num(ed.endAngle);
            if (Math.abs(a0) > TAU + 0.01 || Math.abs(a1) > TAU + 0.01) {
              a0 = (a0 * Math.PI) / 180;
              a1 = (a1 * Math.PI) / 180;
            }
            const ccw = ed.isCCW !== false;
            if (!ccw) { a0 = -a0; a1 = -a1; }
            let sw = ccw ? normAngle(a1 - a0) : -normAngle(a0 - a1);
            if (Math.abs(sw) < 1e-12) sw = ccw ? TAU : -TAU;
            const r = num(ed.radius);
            const k = arcSegments(r, Math.abs(sw), this.tol);
            for (let q = 0; q <= k; q++) {
              const ang = a0 + (sw * q) / k;
              push(num(ed.center?.x) + r * Math.cos(ang), num(ed.center?.y) + r * Math.sin(ang));
            }
            break;
          }
          case 3: {
            let t0 = num(ed.startAngle), t1 = num(ed.endAngle);
            if (Math.abs(t0) > TAU + 0.01 || Math.abs(t1) > TAU + 0.01) {
              t0 = (t0 * Math.PI) / 180;
              t1 = (t1 * Math.PI) / 180;
            }
            const ccw = ed.isCCW !== false;
            if (!ccw) { t0 = -t0; t1 = -t1; }
            let sw = ccw ? normAngle(t1 - t0) : -normAngle(t0 - t1);
            if (Math.abs(sw) < 1e-12) sw = ccw ? TAU : -TAU;
            const mx = num(ed.end?.x), my = num(ed.end?.y), ratio = num(ed.lengthOfMinorAxis, 1);
            const R = Math.hypot(mx, my);
            const k = arcSegments(R, Math.abs(sw), this.tol);
            for (let q = 0; q <= k; q++) {
              const t = t0 + (sw * q) / k;
              push(num(ed.center?.x) + mx * Math.cos(t) - my * ratio * Math.sin(t),
                num(ed.center?.y) + my * Math.cos(t) + mx * ratio * Math.sin(t));
            }
            break;
          }
          case 4: {
            const ctrl: number[] = [];
            const w: number[] = [];
            for (const p of ed.controlPoints ?? []) {
              ctrl.push(num(p.x), num(p.y));
              w.push(num(p.weight, 1) || 1);
            }
            let pts: number[];
            if (ctrl.length >= 4 && (ed.knots?.length ?? 0) > 0) {
              pts = nurbsPolyline(num(ed.degree, 3), ed.knots, ctrl, w, Math.min(Math.max(ctrl.length * 5, 16), 400));
            } else {
              const f: number[] = [];
              for (const p of ed.fitDatum ?? []) f.push(num(p.x), num(p.y));
              pts = catmullRom(f, 10);
            }
            for (let i = 0; i < pts.length; i += 2) push(pts[i], pts[i + 1]);
            break;
          }
        }
      }
    }
    const n = out.length;
    if (n >= 4 && Math.abs(out[0] - out[n - 2]) < 1e-12 && Math.abs(out[1] - out[n - 1]) < 1e-12) out.length = n - 2;
    return out;
  }

  /** Sinh các nét mẫu hatch, cắt theo đường biên (quy tắc chẵn-lẻ). null nếu quá dày. */
  hatchPattern(e: Any, loops: number[][]): number[] | null {
    const defs: Any[] = e.definitionLines ?? [];
    if (!defs.length) return [];
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    const edges: number[] = [];
    for (const l of loops) {
      const n = l.length / 2;
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        edges.push(l[2 * i], l[2 * i + 1], l[2 * j], l[2 * j + 1]);
        minX = Math.min(minX, l[2 * i]); maxX = Math.max(maxX, l[2 * i]);
        minY = Math.min(minY, l[2 * i + 1]); maxY = Math.max(maxY, l[2 * i + 1]);
      }
    }
    const corners = [[minX, minY], [maxX, minY], [maxX, maxY], [minX, maxY]];
    const out: number[] = [];
    const limit = this.hatchLimit * 4;
    for (const d of defs) {
      let ang = num(d.angle);
      if (Math.abs(ang) > TAU + 0.01) ang = (ang * Math.PI) / 180;
      const dx = Math.cos(ang), dy = Math.sin(ang);
      const nx = -dy, ny = dx;
      const bx = num(d.base?.x), by = num(d.base?.y);
      const ox = num(d.offset?.x), oy = num(d.offset?.y);
      const spacing = ox * nx + oy * ny;
      if (Math.abs(spacing) < 1e-9) continue;
      const base = bx * nx + by * ny;
      let kmin = Infinity, kmax = -Infinity;
      for (const [cx, cy] of corners) {
        const k = (cx * nx + cy * ny - base) / spacing;
        kmin = Math.min(kmin, k);
        kmax = Math.max(kmax, k);
      }
      kmin = Math.floor(kmin);
      kmax = Math.ceil(kmax);
      if (kmax - kmin > this.hatchLimit) return null;
      const dashes: number[] = (d.dashLengths ?? []).map((v: Any) => num(v));
      const period = dashes.reduce((s, v) => s + Math.abs(v), 0);
      for (let k = kmin; k <= kmax; k++) {
        const px = bx + k * ox, py = by + k * oy;
        // giao với các cạnh: tham số t dọc theo hướng d
        const ts: number[] = [];
        for (let i = 0; i < edges.length; i += 4) {
          const x1 = edges[i], y1 = edges[i + 1], x2 = edges[i + 2], y2 = edges[i + 3];
          const s1 = (x1 - px) * nx + (y1 - py) * ny;
          const s2 = (x2 - px) * nx + (y2 - py) * ny;
          if ((s1 > 0) === (s2 > 0)) continue;
          const u = s1 / (s1 - s2);
          const ix = x1 + u * (x2 - x1), iy = y1 + u * (y2 - y1);
          ts.push((ix - px) * dx + (iy - py) * dy);
        }
        if (ts.length < 2) continue;
        ts.sort((a, b) => a - b);
        for (let q = 0; q + 1 < ts.length; q += 2) {
          const t0 = ts[q], t1 = ts[q + 1];
          if (!dashes.length || period < 1e-12) {
            out.push(px + dx * t0, py + dy * t0, px + dx * t1, py + dy * t1);
          } else {
            let t = Math.floor(t0 / period) * period;
            let guard = 0;
            while (t < t1 && guard++ < 10000) {
              for (const dl of dashes) {
                const len = Math.abs(dl);
                if (dl > 0) {
                  const a = Math.max(t, t0), b = Math.min(t + len, t1);
                  if (b > a) out.push(px + dx * a, py + dy * a, px + dx * b, py + dy * b);
                } else if (dl === 0 && t >= t0 && t <= t1) {
                  const dot = period * 0.02;
                  out.push(px + dx * t, py + dy * t, px + dx * (t + dot), py + dy * (t + dot));
                }
                t += len;
                if (t >= t1) break;
              }
            }
          }
          if (out.length > limit) return null;
        }
      }
    }
    return out;
  }

  /* ------------------------------ Khác ------------------------------ */

  solid(e: Any, ctx: Ctx) {
    const layer = this.layerOf(e, ctx);
    const color = this.colorOf(e, layer, ctx);
    const m = mul(ctx.m, ocsMatrix(e.extrusionDirection));
    const p1 = apply(m, ...pt2(e.corner1));
    const p2 = apply(m, ...pt2(e.corner2));
    const p3 = apply(m, ...pt2(e.corner3));
    const p4 = e.corner4 ? apply(m, ...pt2(e.corner4)) : p3;
    const ent = this.newEnt(ctx, 'SOLID', layer, { area: Math.abs(polygonArea([...p1, ...p2, ...p4, ...p3])) },
      [...p1, ...p2, ...p4, ...p3]);
    this.sb.drawTri([...p1, ...p2, ...p3, ...p2, ...p4, ...p3], layer, color);
    this.sb.seg(...p1, ...p2, ent, 0);
    this.sb.seg(...p2, ...p4, ent, 0);
    this.sb.seg(...p4, ...p3, ent, 0);
    this.sb.seg(...p3, ...p1, ent, 0);
  }

  point(e: Any, ctx: Ctx) {
    const layer = this.layerOf(e, ctx);
    const color = this.colorOf(e, layer, ctx);
    const [x, y] = apply(ctx.m, num(e.position?.x), num(e.position?.y));
    const ent = this.newEnt(ctx, 'POINT', layer, { x, y });
    this.sb.pt(x, y, PtKind.Node, ent);
    // vẽ một chấm nhỏ
    const d = this.tol * 20;
    this.sb.drawLine(x - d, y, x + d, y, layer, color);
    this.sb.drawLine(x, y - d, x, y + d, layer, color);
  }

  arrowHead(x0: number, y0: number, x1: number, y1: number, size: number, layer: number, color: number) {
    const L = Math.hypot(x1 - x0, y1 - y0);
    if (!(L > 0) || !(size > 0)) return;
    const ux = (x1 - x0) / L, uy = (y1 - y0) / L;
    const w = size / 6;
    const bx = x0 + ux * size, by = y0 + uy * size;
    this.sb.drawTri([x0, y0, bx - uy * w, by + ux * w, bx + uy * w, by - ux * w], layer, color);
  }

  leader(e: Any, ctx: Ctx) {
    const layer = this.layerOf(e, ctx);
    const color = this.colorOf(e, layer, ctx);
    const pts: number[] = [];
    for (const v of e.vertices ?? []) pts.push(...apply(ctx.m, num(v.x), num(v.y)));
    if (pts.length < 4) return;
    const ent = this.newEnt(ctx, 'LEADER', layer, { len: polylineLength(pts) });
    this.sb.drawPolyline(pts, layer, color);
    for (let i = 0; i + 3 < pts.length; i += 2) this.sb.seg(pts[i], pts[i + 1], pts[i + 2], pts[i + 3], ent, 0);
    if (e.isArrowheadEnabled !== false) this.arrowHead(pts[0], pts[1], pts[2], pts[3], this.arrow * scaleOf(ctx.m), layer, color);
  }

  mleader(e: Any, ctx: Ctx) {
    const layer = this.layerOf(e, ctx);
    const color = this.colorOf(e, layer, ctx);
    const s = scaleOf(ctx.m);
    const cs = num(e.contentScale, 1) || 1;
    const ent = this.newEnt(ctx, 'MULTILEADER', layer, e.textContent ? { text: e.textContent } : undefined);
    for (const sec of e.leaderSections ?? []) {
      const last = sec.lastLeaderLinePoint;
      for (const ll of sec.leaderLines ?? []) {
        const pts: number[] = [];
        for (const v of ll.vertices ?? []) pts.push(...apply(ctx.m, num(v.x), num(v.y)));
        if (last) pts.push(...apply(ctx.m, num(last.x), num(last.y)));
        if (pts.length >= 4) {
          this.sb.drawPolyline(pts, layer, color);
          for (let i = 0; i + 3 < pts.length; i += 2) this.sb.seg(pts[i], pts[i + 1], pts[i + 2], pts[i + 3], ent, 0);
          this.arrowHead(pts[0], pts[1], pts[2], pts[3], num(e.arrowheadSize, this.arrow) * cs * s, layer, color);
        }
      }
      if (last && sec.doglegVector && e.doglegEnabled !== false) {
        const dl = num(sec.doglegLength, num(e.doglegLength)) * cs;
        const [x1, y1] = apply(ctx.m, num(last.x), num(last.y));
        const [x2, y2] = apply(ctx.m, num(last.x) + num(sec.doglegVector.x) * dl, num(last.y) + num(sec.doglegVector.y) * dl);
        this.sb.drawLine(x1, y1, x2, y2, layer, color);
      }
    }
    if (e.hasMText !== false && e.textContent && e.textAnchor) {
      const style = this.styleOf('standard');
      const h = num(e.textHeight, 2.5) * cs * s;
      const lines = parseMText(String(e.textContent), h, this.encFor(style));
      const [x, y] = apply(ctx.m, num(e.textAnchor.x), num(e.textAnchor.y));
      const dv = e.textDirection ? applyVec(ctx.m, num(e.textDirection.x, 1), num(e.textDirection.y)) : applyVec(ctx.m, 1, 0);
      const att = Math.min(Math.max(num(e.textAttachmentPoint, 1), 1), 9);
      const row = Math.floor((att - 1) / 3);
      this.sb.texts.push({
        x, y, rot: Math.atan2(dv[1], dv[0]), h, lines,
        ha: (att - 1) % 3, va: row === 0 ? 3 : row === 1 ? 2 : 1,
        wrap: num(e.textWidth) * s, lineH: h * 5 / 3 * (num(e.textLineSpacingFactor, 1) || 1), wf: 1,
        layer, color: typeof e.textColor === 'number' && e.textColor >= 0 && e.textColor < 0x1000000 ? e.textColor : color,
        ent, m: true,
      });
      this.sb.ext(x, y);
    }
    const bc = e.blockContent;
    if (e.hasBlock && bc?.blockContentId) {
      const blk = this.blocksByHandle.get(String(bc.blockContentId));
      if (blk && ctx.depth < MAX_DEPTH) {
        let m = mul(ctx.m, translate(num(bc.position?.x), num(bc.position?.y)));
        m = mul(m, rotate(num(bc.rotation)));
        m = mul(m, scale(num(bc.scale?.x, 1) || 1, num(bc.scale?.y, 1) || 1));
        const sub: Ctx = { m, layer, color, ent, block: ctx.block, depth: ctx.depth + 1 };
        for (const child of blk.entities ?? []) this.entity(child, sub);
      }
    }
  }

  viewport(e: Any, ctx: Ctx) {
    if (!this.sb.paper || ctx.depth > 0) return;
    if (isPaperViewport(e)) return; // khung giấy
    if (num(e.statusBitFlags) & 131072) return; // viewport tắt
    const w = num(e.width), h = num(e.height);
    if (!(w > 0 && h > 0)) return;
    const cx = num(e.viewportCenter?.x), cy = num(e.viewportCenter?.y);
    const vd = e.viewDirection;
    if (vd && (Math.abs(num(vd.x)) > 1e-9 || Math.abs(num(vd.y)) > 1e-9)) {
      this.skip('VIEWPORT 3D');
    }
    const vp: Viewport = {
      cx, cy, w, h,
      vx: num(e.targetPoint?.x) + num(e.displayCenter?.x),
      vy: num(e.targetPoint?.y) + num(e.displayCenter?.y),
      vh: num(e.viewHeight) || h,
      twist: num(e.viewTwistAngle),
    };
    this.sb.viewports.push(vp);
    const layer = this.layerOf(e, ctx);
    const color = this.colorOf(e, layer, ctx);
    const x0 = cx - w / 2, x1 = cx + w / 2, y0 = cy - h / 2, y1 = cy + h / 2;
    this.sb.curEnt = -1;
    this.sb.drawPolyline([x0, y0, x1, y0, x1, y1, x0, y1, x0, y0], layer, color);
  }
}

const deg = (r: number) => (r * 180) / Math.PI;

/** Viewport số 1 thường là "khung giấy" (nhìn chính paper space), không phải cửa sổ nhìn vào model. */
function isPaperViewport(e: Any): boolean {
  if (num(e.viewportId) !== 1) return false;
  const h = num(e.height), vh = num(e.viewHeight);
  const dx = num(e.displayCenter?.x) + num(e.targetPoint?.x) - num(e.viewportCenter?.x);
  const dy = num(e.displayCenter?.y) + num(e.targetPoint?.y) - num(e.viewportCenter?.y);
  const tol = Math.max(h, 1) * 1e-3;
  return Math.abs(h - vh) <= tol && Math.abs(dx) <= tol && Math.abs(dy) <= tol;
}

export function buildDrawing(db: Any, fileName: string, format: 'DWG' | 'DXF', opts: BuildOptions = {}): Drawing {
  const t0 = Date.now();
  setSourceCodepage(opts.legacyCodepage);
  const b = new DrawingBuilder(db, opts);
  const spaces = b.buildSpaces();
  setSourceCodepage(null);
  const skippedTotal = Object.values(b.skipped).reduce((s, v) => s + v, 0);
  if (skippedTotal) {
    b.warnings.unshift(
      'Chưa hiển thị: ' + Object.entries(b.skipped).map(([k, v]) => `${k} (${v})`).join(', '),
    );
  }
  return {
    fileName,
    format,
    version: String(db.header?.ACADVER ?? ''),
    insunits: num(db.header?.INSUNITS),
    layers: b.layers,
    spaces,
    warnings: b.warnings,
    stats: { entities: b.leafCount, ms: Date.now() - t0, skipped: b.skipped },
  };
}
