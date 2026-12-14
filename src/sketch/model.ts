/**
 * PiCAD Pro – các đối tượng do người dùng vẽ thêm (nằm trên bản vẽ gốc).
 * Mỗi đối tượng là bất biến: sửa = tạo đối tượng mới, nhờ vậy hoàn tác chỉ cần giữ lại mảng cũ.
 */
import earcut from 'earcut';
import {
  TAU, angleOnArc, apply, arcArc, closestOnArc, closestOnSeg, det, normAngle, segArc, segSeg, sweepOf,
  type Arc, type Mat, type P,
} from '../geometry/math';
import type { Bounds, Prims, TextRun } from '../model/types';
import { PtKind } from '../model/types';

export type Shape =
  | { t: 'line'; x1: number; y1: number; x2: number; y2: number }
  | { t: 'pline'; pts: number[]; closed: boolean }
  | { t: 'circle'; cx: number; cy: number; r: number }
  /** Cung ngược chiều kim đồng hồ từ a0 tới a1 (radian). */
  | { t: 'arc'; cx: number; cy: number; r: number; a0: number; a1: number }
  | { t: 'text'; x: number; y: number; h: number; rot: number; s: string; ex?: TextEx }
  /** Vùng tô đặc: danh sách tam giác (x,y × 3 mỗi tam giác). */
  | { t: 'fill'; pts: number[] }
  /** Khối: nhiều đối tượng con di chuyển cùng nhau (block, kích thước, hatch của bản vẽ gốc…). */
  | { t: 'group'; items: GItem[]; name?: string }
  /**
   * Kích thước: đo khoảng cách p1–p2 theo phương `ang` (0 = ngang, π/2 = đứng, hoặc dọc theo p1p2),
   * đường kích thước đi qua điểm (px,py). `h` là chiều cao chữ.
   */
  | {
    t: 'dim'; x1: number; y1: number; x2: number; y2: number; px: number; py: number; ang: number; h: number;
    /** Đầu mũi: không có / 0 = gạch chéo (kiến trúc), 1 = mũi tên đặc, 2 = chấm tròn. */
    ar?: number;
    /** Chữ ghi đè (không có = số đo). */
    tx?: string;
    /** Số chữ số thập phân (không có = tự động). */
    pr?: number;
    /** Hệ số nhân số đo (DIMLFAC). */
    lf?: number;
  };

/** Kiểu kích thước đang dùng cho kích thước mới. */
export interface DimStyle { ar: number; pr: number; lf: number }
export const DIM_DEFAULT: DimStyle = { ar: 0, pr: -1, lf: 1 };

/** Định dạng chữ giữ lại từ bản vẽ gốc (căn lề, nhiều dòng, hệ số rộng…). */
export interface TextEx {
  lines: TextRun[][];
  /** Căn ngang: 0 trái, 1 giữa, 2 phải. */
  ha: number;
  /** Căn dọc: 0 chân chữ, 1 đáy, 2 giữa, 3 đỉnh. */
  va: number;
  wrap: number;
  lineH: number;
  wf: number;
  fit?: number;
  m?: boolean;
}

/** Một đối tượng con trong khối; `c` là màu riêng (RGB hoặc FG_COLOR), không có thì theo khối. */
export interface GItem { s: Shape; c?: number }

export interface SEnt {
  id: number;
  /** Tên layer. */
  layer: string;
  shape: Shape;
  /** Màu riêng (RGB hoặc FG_COLOR); không có = theo layer. */
  color?: number;
  /** Kiểu nét: không có = liền; 'dashed' đứt, 'center' tâm, 'hidden' khuất, 'dot' chấm. */
  lt?: string;
}

export interface SketchData {
  v: 1;
  ents: SEnt[];
  /** Layer do người dùng tạo thêm. */
  layers: { name: string; color: number }[];
  curLayer?: string;
  textH?: number;
  dim?: DimStyle;
  /** Các đối tượng của bản vẽ gốc đã bị ẩn (đã xoá hoặc đã chuyển thành đối tượng sửa được). */
  hidden?: number[];
  /** Số đối tượng của bản vẽ gốc lúc lưu – để biết `hidden` còn khớp không. */
  baseN?: number;
  /** Block do người dùng định nghĩa (toạ độ quanh điểm gốc 0,0). */
  blocks?: BlockDef[];
}

export interface BlockDef { name: string; items: GItem[] }

/* ------------------------------ hình học ------------------------------ */

export interface DimGeom {
  /** Hai đầu đường kích thước. */
  d1: P; d2: P;
  /** Giá trị đo. */
  len: number;
  /** Điểm đặt chữ (giữa, phía trên đường kích thước) và góc chữ. */
  tx: number; ty: number; rot: number;
  /** Các đoạn thẳng cần vẽ (x1,y1,x2,y2,...). */
  segs: number[];
  /** Tam giác tô đặc (mũi tên, chấm). */
  fills: number[];
}

type DimShape = Extract<Shape, { t: 'dim' }>;
const dimCache = new WeakMap<DimShape, DimGeom>();

export function dimGeom(s: DimShape): DimGeom {
  let g = dimCache.get(s);
  if (!g) { g = computeDim(s); dimCache.set(s, g); }
  return g;
}

/** Mũi tên đặc: đỉnh tại (x,y), thân chạy theo hướng (ux,uy). */
export function arrowTri(x: number, y: number, ux: number, uy: number, h: number): number[] {
  const L = h, w = h / 6;
  return [x, y, x + ux * L - uy * w, y + uy * L + ux * w, x + ux * L + uy * w, y + uy * L - ux * w];
}

/** Chấm tròn đặc (8 tam giác). */
export function dotTris(x: number, y: number, r: number): number[] {
  const out: number[] = [];
  for (let i = 0; i < 8; i++) {
    const a = (i * TAU) / 8, b = ((i + 1) * TAU) / 8;
    out.push(x, y, x + r * Math.cos(a), y + r * Math.sin(a), x + r * Math.cos(b), y + r * Math.sin(b));
  }
  return out;
}

function computeDim(s: DimShape): DimGeom {
  const ux = Math.cos(s.ang), uy = Math.sin(s.ang);
  const nx = -uy, ny = ux;
  const o1 = (s.px - s.x1) * nx + (s.py - s.y1) * ny;
  const o2 = (s.px - s.x2) * nx + (s.py - s.y2) * ny;
  const d1: P = [s.x1 + nx * o1, s.y1 + ny * o1];
  const d2: P = [s.x2 + nx * o2, s.y2 + ny * o2];
  const len = Math.abs((s.x2 - s.x1) * ux + (s.y2 - s.y1) * uy);
  const h = s.h;
  const segs: number[] = [];
  // đường gióng: hở một chút ở gốc, vượt qua đường kích thước một chút
  const ext = (x: number, y: number, o: number) => {
    const sg = o >= 0 ? 1 : -1;
    const a = Math.min(Math.abs(o), h * 0.4) * sg;
    segs.push(x + nx * a, y + ny * a, x + nx * (o + sg * h * 0.5), y + ny * (o + sg * h * 0.5));
  };
  if (Math.abs(o1) > 1e-9) ext(s.x1, s.y1, o1);
  if (Math.abs(o2) > 1e-9) ext(s.x2, s.y2, o2);
  const fills: number[] = [];
  const dir = (d2[0] - d1[0]) * ux + (d2[1] - d1[1]) * uy >= 0 ? 1 : -1;
  if (s.ar === 1 || s.ar === 2) {
    // mũi tên đặc hoặc chấm tròn: đường kích thước dừng đúng ở đường gióng
    segs.push(d1[0], d1[1], d2[0], d2[1]);
    if (s.ar === 1) {
      const inside = len > 2.5 * h ? 1 : -1;
      fills.push(...arrowTri(d1[0], d1[1], ux * dir * inside, uy * dir * inside, h));
      fills.push(...arrowTri(d2[0], d2[1], -ux * dir * inside, -uy * dir * inside, h));
      if (inside < 0) segs.push(d1[0], d1[1], d1[0] - ux * dir * 2 * h, d1[1] - uy * dir * 2 * h, d2[0], d2[1], d2[0] + ux * dir * 2 * h, d2[1] + uy * dir * 2 * h);
    } else fills.push(...dotTris(d1[0], d1[1], h * 0.22), ...dotTris(d2[0], d2[1], h * 0.22));
  } else {
    // đường kích thước (vượt 2 đầu một chút) + 2 nét gạch chéo
    const e = h * 0.5;
    segs.push(d1[0] - ux * e * dir, d1[1] - uy * e * dir, d2[0] + ux * e * dir, d2[1] + uy * e * dir);
    const tk = h * 0.45;
    const tx = (ux + nx) * tk * Math.SQRT1_2, ty = (uy + ny) * tk * Math.SQRT1_2;
    segs.push(d1[0] - tx, d1[1] - ty, d1[0] + tx, d1[1] + ty, d2[0] - tx, d2[1] - ty, d2[0] + tx, d2[1] + ty);
  }
  // chữ luôn đọc được từ dưới hoặc từ bên phải
  let rot = normAngle(s.ang);
  if (rot > Math.PI / 2 + 1e-6 && rot <= Math.PI * 1.5 + 1e-6) rot -= Math.PI;
  const vx = -Math.sin(rot), vy = Math.cos(rot);
  return {
    d1, d2, len, rot, segs, fills,
    tx: (d1[0] + d2[0]) / 2 + vx * h * 0.35,
    ty: (d1[1] + d2[1]) / 2 + vy * h * 0.35,
  };
}

/** Chữ số kích thước: số tròn như AutoCAD (8000, 12.5). */
export function dimText(len: number): string {
  const r = Math.abs(len) >= 100 ? Math.round(len) : Math.round(len * 100) / 100;
  return String(r);
}

/** Số đo dạng chữ với số chữ số thập phân cho trước (-1 = tự động như AutoCAD). */
export function fmtDim(v: number, pr = -1): string {
  if (pr < 0) return dimText(v);
  return v.toFixed(Math.min(8, pr));
}

/** Chữ hiện trên kích thước (số đo × hệ số, hoặc chữ ghi đè; <> = số đo). */
export function dimLabel(s: DimShape): string {
  const val = fmtDim(dimGeom(s).len * (s.lf ?? 1), s.pr ?? -1);
  return s.tx ? s.tx.replace('<>', val) : val;
}

/** Chữ căn giữa tại (x,y) – dùng cho kích thước bán kính, góc, ghi chú. */
export function centredText(x: number, y: number, h: number, rot: number, str: string, ha = 1): TextShape {
  return { t: 'text', x, y, h, rot, s: str, ex: { lines: [[{ t: str, h }]], ha, va: 0, wrap: 0, lineH: h * 1.6, wf: 1 } };
}

/** Bề rộng ước lượng của chữ (đơn vị bản vẽ) – dùng để chọn, tính khung bao. */
export const textWidthApprox = (s: string, h: number) => Math.max(s.length, 1) * h * 0.72;

export interface Geom {
  /** Đoạn thẳng x1,y1,x2,y2,... */
  segs: number[];
  arcs: Arc[];
}

/** Hình học dạng đoạn thẳng + cung của một đối tượng (để bắt điểm, chọn, cắt). */
export function geomOf(s: Shape): Geom {
  switch (s.t) {
    case 'line': return { segs: [s.x1, s.y1, s.x2, s.y2], arcs: [] };
    case 'pline': {
      const segs: number[] = [];
      const p = s.pts, n = p.length / 2;
      for (let i = 0; i + 1 < n; i++) segs.push(p[2 * i], p[2 * i + 1], p[2 * i + 2], p[2 * i + 3]);
      if (s.closed && n > 2) segs.push(p[2 * n - 2], p[2 * n - 1], p[0], p[1]);
      return { segs, arcs: [] };
    }
    case 'circle': return { segs: [], arcs: [{ cx: s.cx, cy: s.cy, r: s.r, a0: 0, a1: TAU }] };
    case 'arc': return { segs: [], arcs: [{ cx: s.cx, cy: s.cy, r: s.r, a0: s.a0, a1: s.a1 }] };
    case 'dim': return { segs: dimGeom(s).segs, arcs: [] };
    case 'text': case 'fill': return { segs: [], arcs: [] };
    case 'group': {
      const g: Geom = { segs: [], arcs: [] };
      for (const it of s.items) {
        const c = geomOf(it.s);
        for (const v of c.segs) g.segs.push(v);
        for (const a of c.arcs) g.arcs.push(a);
      }
      return g;
    }
  }
}

type TextShape = Extract<Shape, { t: 'text' }>;

/** Khung chữ trong hệ toạ độ của chữ (u dọc theo chữ, v hướng lên): [u0, v0, rộng, cao]. */
export function textRect(s: TextShape): [number, number, number, number] {
  const ex = s.ex;
  if (!ex) return [0, -s.h * 0.25, textWidthApprox(s.s, s.h), s.h * 1.35];
  let chars = 1;
  for (const l of ex.lines) chars = Math.max(chars, l.reduce((n, r) => n + r.t.length * (r.h / s.h || 1), 0));
  let w = ex.fit ?? chars * s.h * 0.72 * (ex.wf || 1);
  if (ex.wrap > 0 && ex.m) w = Math.min(w, ex.wrap);
  const n = Math.max(1, ex.lines.length);
  const H = (n - 1) * ex.lineH + s.h;
  const u0 = ex.ha === 0 ? 0 : ex.ha === 1 ? -w / 2 : -w;
  let v0: number;
  if (ex.m) v0 = ex.va === 3 ? -H : ex.va === 2 ? -H / 2 : 0;
  else v0 = (ex.va === 0 ? 0 : ex.va === 1 ? 0.3 * s.h : ex.va === 2 ? -s.h / 2 : -s.h) - (n - 1) * ex.lineH;
  return [u0, v0 - s.h * 0.2, w, H + s.h * 0.3];
}

/** Nội dung chữ dạng một chuỗi (các dòng nối bằng \\P). */
export function textString(s: TextShape): string {
  return s.ex ? s.ex.lines.map((l) => l.map((r) => r.t).join('')).join('\\P') : s.s;
}

/** Đổi nội dung chữ (giữ căn lề, chiều cao). */
export function withText(s: TextShape, str: string): TextShape {
  if (!s.ex) return { ...s, s: str };
  const lines = str.split(/\\P/i).map((t) => [{ t, h: s.h }]);
  return { ...s, s: str, ex: { ...s.ex, lines, fit: undefined } };
}

/** 4 góc khung chữ (đã xoay). */
export function textBox(s: TextShape, w?: number): number[] {
  const c = Math.cos(s.rot), sn = Math.sin(s.rot);
  const q = (u: number, v: number) => [s.x + u * c - v * sn, s.y + u * sn + v * c];
  const [u0, v0, rw, H] = textRect(s);
  const W = w !== undefined && !s.ex ? w : rw;
  return [...q(u0, v0), ...q(u0 + W, v0), ...q(u0 + W, v0 + H), ...q(u0, v0 + H)];
}

const boundsCache = new WeakMap<Shape, Bounds>();

/** Khung bao (có nhớ đệm – đối tượng là bất biến). */
export function boundsOf(s: Shape): Bounds {
  let b = boundsCache.get(s);
  if (!b) { b = computeBounds(s); boundsCache.set(s, b); }
  return b;
}

function computeBounds(s: Shape): Bounds {
  if (s.t === 'group') {
    const b = unionBounds(s.items.map((it) => boundsOf(it.s)));
    return b ?? { minX: 0, minY: 0, maxX: 0, maxY: 0 };
  }
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  const add = (x: number, y: number) => {
    if (x < minX) minX = x; if (x > maxX) maxX = x;
    if (y < minY) minY = y; if (y > maxY) maxY = y;
  };
  if (s.t === 'text') {
    const b = textBox(s);
    for (let i = 0; i < 8; i += 2) add(b[i], b[i + 1]);
  } else if (s.t === 'fill') {
    for (let i = 0; i + 1 < s.pts.length; i += 2) add(s.pts[i], s.pts[i + 1]);
  } else {
    const g = geomOf(s);
    for (let i = 0; i < g.segs.length; i += 2) add(g.segs[i], g.segs[i + 1]);
    for (const a of g.arcs) {
      const full = sweepOf(a.a0, a.a1) >= TAU - 1e-9;
      add(a.cx + a.r * Math.cos(a.a0), a.cy + a.r * Math.sin(a.a0));
      add(a.cx + a.r * Math.cos(a.a1), a.cy + a.r * Math.sin(a.a1));
      for (let q = 0; q < 4; q++) {
        const ang = (q * Math.PI) / 2;
        if (full || angleOnArc(ang, a.a0, a.a1)) add(a.cx + a.r * Math.cos(ang), a.cy + a.r * Math.sin(ang));
      }
    }
    if (s.t === 'dim') {
      const d = dimGeom(s);
      add(d.tx, d.ty);
    }
  }
  return { minX, minY, maxX, maxY };
}

export function unionBounds(list: Bounds[]): Bounds | null {
  if (!list.length) return null;
  const b = { ...list[0] };
  for (const o of list) {
    if (!isFinite(o.minX)) continue;
    if (!isFinite(b.minX)) { b.minX = o.minX; b.minY = o.minY; b.maxX = o.maxX; b.maxY = o.maxY; continue; }
    b.minX = Math.min(b.minX, o.minX); b.minY = Math.min(b.minY, o.minY);
    b.maxX = Math.max(b.maxX, o.maxX); b.maxY = Math.max(b.maxY, o.maxY);
  }
  return isFinite(b.minX) ? b : null;
}

/** Khoảng cách từ (x,y) tới đối tượng. */
export function distTo(s: Shape, x: number, y: number): number {
  if (s.t === 'text') {
    const c = Math.cos(-s.rot), sn = Math.sin(-s.rot);
    const u = (x - s.x) * c - (y - s.y) * sn, v = (x - s.x) * sn + (y - s.y) * c;
    const [u0, v0, w, H] = textRect(s);
    const dx = Math.max(u0 - u, 0, u - u0 - w), dy = Math.max(v0 - v, 0, v - v0 - H);
    return Math.hypot(dx, dy);
  }
  if (s.t === 'group') {
    const b = boundsOf(s);
    // xa khung bao thì khỏi xét từng nét
    const far = Math.max(b.minX - x, 0, x - b.maxX, b.minY - y, 0, y - b.maxY);
    let d = Infinity;
    for (const it of s.items) {
      const bi = boundsOf(it.s);
      const lo = Math.hypot(Math.max(bi.minX - x, 0, x - bi.maxX), Math.max(bi.minY - y, 0, y - bi.maxY));
      if (lo >= d) continue;
      d = Math.min(d, distTo(it.s, x, y));
    }
    return Math.max(d, far);
  }
  if (s.t === 'fill') {
    const p = s.pts;
    let d = Infinity;
    for (let i = 0; i + 5 < p.length; i += 6) {
      const d1 = (p[i + 2] - p[i]) * (y - p[i + 1]) - (p[i + 3] - p[i + 1]) * (x - p[i]);
      const d2 = (p[i + 4] - p[i + 2]) * (y - p[i + 3]) - (p[i + 5] - p[i + 3]) * (x - p[i + 2]);
      const d3 = (p[i] - p[i + 4]) * (y - p[i + 5]) - (p[i + 1] - p[i + 5]) * (x - p[i + 4]);
      if ((d1 >= 0 && d2 >= 0 && d3 >= 0) || (d1 <= 0 && d2 <= 0 && d3 <= 0)) return 0;
      for (let k = 0; k < 6; k += 2) {
        const c = closestOnSeg(x, y, p[i + k], p[i + k + 1], p[i + (k + 2) % 6], p[i + (k + 3) % 6]);
        d = Math.min(d, Math.hypot(c[0] - x, c[1] - y));
      }
    }
    return d;
  }
  const g = geomOf(s);
  let d = Infinity;
  for (let i = 0; i < g.segs.length; i += 4) {
    const c = closestOnSeg(x, y, g.segs[i], g.segs[i + 1], g.segs[i + 2], g.segs[i + 3]);
    d = Math.min(d, Math.hypot(c[0] - x, c[1] - y));
  }
  for (const a of g.arcs) {
    const c = closestOnArc(x, y, a);
    d = Math.min(d, Math.hypot(c[0] - x, c[1] - y));
  }
  if (s.t === 'dim') {
    const dg = dimGeom(s);
    d = Math.min(d, Math.hypot(dg.tx - x, dg.ty - y) - s.h);
  }
  return d;
}

/** Đường gấp khúc xấp xỉ (để kiểm tra chọn bằng khung). */
function flatten(s: Shape): number[][] {
  if (s.t === 'text') {
    const b = textBox(s);
    return [[...b, b[0], b[1]]];
  }
  if (s.t === 'fill') {
    const o: number[][] = [];
    for (let i = 0; i + 5 < s.pts.length; i += 6) o.push([...s.pts.slice(i, i + 6), s.pts[i], s.pts[i + 1]]);
    return o;
  }
  if (s.t === 'group') {
    const o: number[][] = [];
    for (const it of s.items) for (const pl of flatten(it.s)) o.push(pl);
    return o;
  }
  const g = geomOf(s);
  const out: number[][] = [];
  for (let i = 0; i < g.segs.length; i += 4) out.push(g.segs.slice(i, i + 4));
  for (const a of g.arcs) {
    const sw = sweepOf(a.a0, a.a1);
    const n = Math.max(8, Math.ceil((sw / TAU) * 48));
    const pl: number[] = [];
    for (let i = 0; i <= n; i++) {
      const t = a.a0 + (sw * i) / n;
      pl.push(a.cx + a.r * Math.cos(t), a.cy + a.r * Math.sin(t));
    }
    out.push(pl);
  }
  return out;
}

/** Chọn bằng khung: `crossing` = chỉ cần chạm khung, ngược lại phải nằm trọn trong khung. */
export function hitRect(s: Shape, r: Bounds, crossing: boolean): boolean {
  const b = boundsOf(s);
  const inside = b.minX >= r.minX && b.maxX <= r.maxX && b.minY >= r.minY && b.maxY <= r.maxY;
  if (inside) return true;
  if (!crossing) return false;
  if (b.maxX < r.minX || b.minX > r.maxX || b.maxY < r.minY || b.minY > r.maxY) return false;
  const edges = [
    [r.minX, r.minY, r.maxX, r.minY], [r.maxX, r.minY, r.maxX, r.maxY],
    [r.maxX, r.maxY, r.minX, r.maxY], [r.minX, r.maxY, r.minX, r.minY],
  ];
  const inR = (x: number, y: number) => x >= r.minX && x <= r.maxX && y >= r.minY && y <= r.maxY;
  for (const pl of flatten(s)) {
    for (let i = 0; i + 3 < pl.length; i += 2) {
      if (inR(pl[i], pl[i + 1]) || inR(pl[i + 2], pl[i + 3])) return true;
      for (const e of edges) if (segSeg(pl[i], pl[i + 1], pl[i + 2], pl[i + 3], e[0], e[1], e[2], e[3])) return true;
    }
  }
  return false;
}

/* ------------------------------ biến đổi ------------------------------ */

/** Áp phép biến đổi đồng dạng (tịnh tiến, xoay, tỉ lệ đều, lật) lên đối tượng. */
export function transformShape(s: Shape, m: Mat): Shape {
  const k = Math.sqrt(Math.abs(det(m)));
  const flip = det(m) < 0;
  const dirAng = (a: number) => Math.atan2(m.b * Math.cos(a) + m.d * Math.sin(a), m.a * Math.cos(a) + m.c * Math.sin(a));
  switch (s.t) {
    case 'line': {
      const [x1, y1] = apply(m, s.x1, s.y1), [x2, y2] = apply(m, s.x2, s.y2);
      return { t: 'line', x1, y1, x2, y2 };
    }
    case 'pline': {
      const pts: number[] = [];
      for (let i = 0; i < s.pts.length; i += 2) pts.push(...apply(m, s.pts[i], s.pts[i + 1]));
      return { t: 'pline', pts, closed: s.closed };
    }
    case 'circle': {
      const [cx, cy] = apply(m, s.cx, s.cy);
      return { t: 'circle', cx, cy, r: s.r * k };
    }
    case 'arc': {
      const [cx, cy] = apply(m, s.cx, s.cy);
      const b0 = dirAng(s.a0), b1 = dirAng(s.a1);
      return { t: 'arc', cx, cy, r: s.r * k, a0: normAngle(flip ? b1 : b0), a1: normAngle(flip ? b0 : b1) };
    }
    case 'text': {
      const [x, y] = apply(m, s.x, s.y);
      // khi lật, giữ chữ đọc xuôi (như MIRRTEXT = 0)
      const rot = flip ? s.rot : normAngle(dirAng(s.rot));
      const ex = s.ex && k !== 1 ? {
        ...s.ex, lines: s.ex.lines.map((l) => l.map((r) => ({ ...r, h: r.h * k }))),
        wrap: s.ex.wrap * k, lineH: s.ex.lineH * k, fit: s.ex.fit !== undefined ? s.ex.fit * k : undefined,
      } : s.ex;
      return ex ? { t: 'text', x, y, h: s.h * k, rot, s: s.s, ex } : { t: 'text', x, y, h: s.h * k, rot, s: s.s };
    }
    case 'fill': {
      const pts: number[] = [];
      for (let i = 0; i + 1 < s.pts.length; i += 2) pts.push(...apply(m, s.pts[i], s.pts[i + 1]));
      return { t: 'fill', pts };
    }
    case 'group':
      return { t: 'group', name: s.name, items: s.items.map((it) => (it.c === undefined ? { s: transformShape(it.s, m) } : { s: transformShape(it.s, m), c: it.c })) };
    case 'dim': {
      const [x1, y1] = apply(m, s.x1, s.y1), [x2, y2] = apply(m, s.x2, s.y2), [px, py] = apply(m, s.px, s.py);
      return { ...s, x1, y1, x2, y2, px, py, ang: dirAng(s.ang), h: s.h * k };
    }
  }
}

/** Phép lật qua đường thẳng p1–p2. */
export function mirrorMat(x1: number, y1: number, x2: number, y2: number): Mat {
  const a = Math.atan2(y2 - y1, x2 - x1);
  const c = Math.cos(2 * a), s = Math.sin(2 * a);
  return { a: c, b: s, c: s, d: -c, e: x1 - c * x1 - s * y1, f: y1 - s * x1 + c * y1 };
}

export function rotateMat(cx: number, cy: number, ang: number): Mat {
  const c = Math.cos(ang), s = Math.sin(ang);
  return { a: c, b: s, c: -s, d: c, e: cx - c * cx + s * cy, f: cy - s * cx - c * cy };
}

export function scaleMat(cx: number, cy: number, k: number): Mat {
  return { a: k, b: 0, c: 0, d: k, e: cx - k * cx, f: cy - k * cy };
}

/** Cung qua 3 điểm (điểm đầu, điểm trên cung, điểm cuối). null nếu thẳng hàng. */
export function arc3(x1: number, y1: number, x2: number, y2: number, x3: number, y3: number): Shape | null {
  const d = 2 * (x1 * (y2 - y3) + x2 * (y3 - y1) + x3 * (y1 - y2));
  if (Math.abs(d) < 1e-12 * (Math.abs(x1) + Math.abs(y1) + Math.abs(x3) + Math.abs(y3) + 1) ** 2) return null;
  const s1 = x1 * x1 + y1 * y1, s2 = x2 * x2 + y2 * y2, s3 = x3 * x3 + y3 * y3;
  const cx = (s1 * (y2 - y3) + s2 * (y3 - y1) + s3 * (y1 - y2)) / d;
  const cy = (s1 * (x3 - x2) + s2 * (x1 - x3) + s3 * (x2 - x1)) / d;
  const r = Math.hypot(x1 - cx, y1 - cy);
  if (!isFinite(r) || r <= 0) return null;
  const a1 = Math.atan2(y1 - cy, x1 - cx), a2 = Math.atan2(y2 - cy, x2 - cx), a3 = Math.atan2(y3 - cy, x3 - cx);
  // đi ngược chiều kim đồng hồ từ a1 tới a3 có qua a2 không?
  const ccw = angleOnArc(a2, a1, a3);
  return { t: 'arc', cx, cy, r, a0: normAngle(ccw ? a1 : a3), a1: normAngle(ccw ? a3 : a1) };
}

/** Song song (OFFSET) về phía điểm (sx,sy). null nếu không làm được. */
export function offsetShape(s: Shape, dist: number, sx: number, sy: number): Shape | null {
  if (!(dist > 0)) return null;
  switch (s.t) {
    case 'line': {
      const dx = s.x2 - s.x1, dy = s.y2 - s.y1, L = Math.hypot(dx, dy);
      if (L < 1e-12) return null;
      let nx = -dy / L, ny = dx / L;
      if ((sx - s.x1) * nx + (sy - s.y1) * ny < 0) { nx = -nx; ny = -ny; }
      return { t: 'line', x1: s.x1 + nx * dist, y1: s.y1 + ny * dist, x2: s.x2 + nx * dist, y2: s.y2 + ny * dist };
    }
    case 'circle':
    case 'arc': {
      const out = Math.hypot(sx - s.cx, sy - s.cy) > s.r;
      const r = out ? s.r + dist : s.r - dist;
      if (r <= 1e-9) return null;
      return { ...s, r };
    }
    case 'pline': {
      const p = s.pts, n = p.length / 2;
      if (n < 2) return null;
      // phía cần dời: theo đoạn gần điểm chọn nhất
      let best = 0, bd = Infinity;
      const segCount = s.closed ? n : n - 1;
      const at = (i: number) => [p[2 * (i % n)], p[2 * (i % n) + 1]];
      for (let i = 0; i < segCount; i++) {
        const [ax, ay] = at(i), [bx, by] = at(i + 1);
        const c = closestOnSeg(sx, sy, ax, ay, bx, by);
        const d = Math.hypot(c[0] - sx, c[1] - sy);
        if (d < bd) { bd = d; best = i; }
      }
      const [ax, ay] = at(best), [bx, by] = at(best + 1);
      const left = (bx - ax) * (sy - ay) - (by - ay) * (sx - ax) > 0 ? 1 : -1;
      // dời từng đoạn rồi lấy giao điểm 2 đoạn kề nhau
      const lines: number[][] = [];
      for (let i = 0; i < segCount; i++) {
        const [x1, y1] = at(i), [x2, y2] = at(i + 1);
        const L = Math.hypot(x2 - x1, y2 - y1);
        if (L < 1e-12) continue;
        const nx = (-(y2 - y1) / L) * left * dist, ny = ((x2 - x1) / L) * left * dist;
        lines.push([x1 + nx, y1 + ny, x2 + nx, y2 + ny]);
      }
      if (!lines.length) return null;
      const meet = (a: number[], b: number[]): P => {
        const d = (a[2] - a[0]) * (b[3] - b[1]) - (a[3] - a[1]) * (b[2] - b[0]);
        if (Math.abs(d) < 1e-12) return [a[2], a[3]];
        const t = ((b[0] - a[0]) * (b[3] - b[1]) - (b[1] - a[1]) * (b[2] - b[0])) / d;
        return [a[0] + t * (a[2] - a[0]), a[1] + t * (a[3] - a[1])];
      };
      const pts: number[] = [];
      const m = lines.length;
      if (s.closed) {
        for (let i = 0; i < m; i++) pts.push(...meet(lines[(i + m - 1) % m], lines[i]));
      } else {
        pts.push(lines[0][0], lines[0][1]);
        for (let i = 1; i < m; i++) pts.push(...meet(lines[i - 1], lines[i]));
        pts.push(lines[m - 1][2], lines[m - 1][3]);
      }
      return { t: 'pline', pts, closed: s.closed };
    }
    default:
      return null;
  }
}

/** Phá khối: polyline → các đoạn thẳng; kích thước → nét + chữ. */
export function explodeShape(s: Shape): Shape[] | null {
  if (s.t === 'pline') {
    const g = geomOf(s);
    const out: Shape[] = [];
    for (let i = 0; i < g.segs.length; i += 4) out.push({ t: 'line', x1: g.segs[i], y1: g.segs[i + 1], x2: g.segs[i + 2], y2: g.segs[i + 3] });
    return out;
  }
  if (s.t === 'dim') {
    const d = dimGeom(s);
    const out: Shape[] = [];
    for (let i = 0; i < d.segs.length; i += 4) out.push({ t: 'line', x1: d.segs[i], y1: d.segs[i + 1], x2: d.segs[i + 2], y2: d.segs[i + 3] });
    if (d.fills.length) out.push({ t: 'fill', pts: d.fills.slice() });
    out.push(centredText(d.tx, d.ty, s.h, d.rot, dimLabel(s)));
    return out;
  }
  return null;
}

/* --------------------------- cắt / kéo dài --------------------------- */

/** Các giao điểm của đối tượng với tập "dao cắt". */
function cutsWith(target: Geom, cutters: Geom[]): P[] {
  const out: P[] = [];
  for (const c of cutters) {
    for (let i = 0; i < target.segs.length; i += 4) {
      const [x1, y1, x2, y2] = target.segs.slice(i, i + 4);
      for (let j = 0; j < c.segs.length; j += 4) {
        const q = segSeg(x1, y1, x2, y2, c.segs[j], c.segs[j + 1], c.segs[j + 2], c.segs[j + 3]);
        if (q) out.push(q);
      }
      for (const a of c.arcs) out.push(...segArc(x1, y1, x2, y2, a));
    }
    for (const a of target.arcs) {
      for (let j = 0; j < c.segs.length; j += 4) out.push(...segArc(c.segs[j], c.segs[j + 1], c.segs[j + 2], c.segs[j + 3], a));
      for (const b of c.arcs) out.push(...arcArc(a, b));
    }
  }
  return out;
}

/**
 * TRIM: cắt bỏ phần của đối tượng chứa điểm (px,py), giữa hai giao điểm gần nhất với các đối tượng khác.
 * Trả về các đối tượng còn lại, hoặc null nếu không có giao điểm để cắt.
 */
export function trimShape(s: Shape, px: number, py: number, cutters: Geom[]): Shape[] | null {
  const EPS = 1e-9;
  if (s.t === 'line') {
    const dx = s.x2 - s.x1, dy = s.y2 - s.y1, L2 = dx * dx + dy * dy;
    if (L2 < 1e-24) return null;
    const par = (x: number, y: number) => ((x - s.x1) * dx + (y - s.y1) * dy) / L2;
    const ts = cutsWith(geomOf(s), cutters).map(([x, y]) => par(x, y)).filter((t) => t > EPS && t < 1 - EPS).sort((a, b) => a - b);
    if (!ts.length) return null;
    const tp = Math.min(1, Math.max(0, par(px, py)));
    let lo = 0, hi = 1;
    for (const t of ts) { if (t <= tp) lo = t; else { hi = t; break; } }
    const at = (t: number): P => [s.x1 + dx * t, s.y1 + dy * t];
    const out: Shape[] = [];
    if (lo > EPS) { const [x, y] = at(lo); out.push({ t: 'line', x1: s.x1, y1: s.y1, x2: x, y2: y }); }
    if (hi < 1 - EPS) { const [x, y] = at(hi); out.push({ t: 'line', x1: x, y1: y, x2: s.x2, y2: s.y2 }); }
    return out;
  }
  if (s.t === 'circle' || s.t === 'arc') {
    const a0 = s.t === 'arc' ? s.a0 : 0;
    const sw = s.t === 'arc' ? sweepOf(s.a0, s.a1) : TAU;
    // tham số: góc quét ngược chiều kim đồng hồ tính từ a0
    const par = (x: number, y: number) => normAngle(Math.atan2(y - s.cy, x - s.cx) - a0);
    const eps = 1e-7;
    const circle = s.t === 'circle';
    let ts = cutsWith(geomOf(s), cutters).map(([x, y]) => par(x, y)).filter((t) => circle || (t > eps && t < sw - eps)).sort((a, b) => a - b);
    ts = ts.filter((t, i) => i === 0 || t - ts[i - 1] > eps);
    // đường tròn: góc 0 và 2π là một điểm
    if (circle && ts.length > 1 && ts[0] + TAU - ts[ts.length - 1] < eps) ts.pop();
    const tp = par(px, py);
    const mk = (b0: number, b1: number): Shape => ({ t: 'arc', cx: s.cx, cy: s.cy, r: s.r, a0: normAngle(a0 + b0), a1: normAngle(a0 + b1) });
    if (s.t === 'circle') {
      if (ts.length < 2) return null;
      // tìm khoảng [ti, ti+1] (vòng tròn) chứa tp → giữ phần còn lại
      let i = ts.findIndex((t) => t > tp);
      if (i < 0) i = 0;
      const hi = ts[i], lo = ts[(i + ts.length - 1) % ts.length];
      return [mk(hi, lo)];
    }
    if (!ts.length) return null;
    let lo = 0, hi = sw;
    for (const t of ts) { if (t <= tp) lo = t; else { hi = t; break; } }
    const out: Shape[] = [];
    if (lo > eps) out.push(mk(0, lo));
    if (hi < sw - eps) out.push(mk(hi, sw));
    return out;
  }
  return null;
}

/** EXTEND: kéo dài đầu gần (px,py) của đoạn thẳng tới đối tượng gần nhất. `far` = độ dài tia thử. */
export function extendLine(s: Extract<Shape, { t: 'line' }>, px: number, py: number, cutters: Geom[], far: number): Shape | null {
  const d1 = Math.hypot(px - s.x1, py - s.y1), d2 = Math.hypot(px - s.x2, py - s.y2);
  const fromEnd = d2 <= d1; // kéo dài đầu 2
  const [ox, oy, bx, by] = fromEnd ? [s.x2, s.y2, s.x1, s.y1] : [s.x1, s.y1, s.x2, s.y2];
  const L = Math.hypot(ox - bx, oy - by);
  if (L < 1e-12) return null;
  const ux = (ox - bx) / L, uy = (oy - by) / L;
  const ray: Geom = { segs: [ox, oy, ox + ux * far, oy + uy * far], arcs: [] };
  let best = Infinity, hit: P | null = null;
  for (const q of cutsWith(ray, cutters)) {
    const t = (q[0] - ox) * ux + (q[1] - oy) * uy;
    if (t > L * 1e-9 + 1e-9 && t < best) { best = t; hit = q; }
  }
  if (!hit) return null;
  return fromEnd ? { t: 'line', x1: s.x1, y1: s.y1, x2: hit[0], y2: hit[1] } : { t: 'line', x1: hit[0], y1: hit[1], x2: s.x2, y2: s.y2 };
}

/* ------------------------------ bắt điểm ------------------------------ */

/** Dựng dữ liệu bắt điểm (cùng dạng với bản vẽ gốc) từ các đối tượng đã vẽ. */
export function buildPrims(ents: SEnt[]): Prims {
  const segs: number[] = [], segEnt: number[] = [], segKind: number[] = [];
  const arcs: number[] = [], arcEnt: number[] = [];
  const pts: number[] = [], ptKind: number[] = [], ptEnt: number[] = [];
  ents.forEach((e, idx) => {
    const s = e.shape;
    const g = geomOf(s);
    for (let i = 0; i < g.segs.length; i += 4) {
      segs.push(g.segs[i], g.segs[i + 1], g.segs[i + 2], g.segs[i + 3]);
      segEnt.push(idx);
      segKind.push(0);
    }
    for (const a of g.arcs) {
      arcs.push(a.cx, a.cy, a.r, a.a0, a.a1);
      arcEnt.push(idx);
      pts.push(a.cx, a.cy); ptKind.push(PtKind.Center); ptEnt.push(idx);
    }
    if (s.t === 'text') { pts.push(s.x, s.y); ptKind.push(PtKind.Insert); ptEnt.push(idx); }
    if (s.t === 'dim') {
      pts.push(s.x1, s.y1, s.x2, s.y2);
      ptKind.push(PtKind.Node, PtKind.Node);
      ptEnt.push(idx, idx);
    }
  });
  return {
    segs: Float64Array.from(segs), segEnt: Int32Array.from(segEnt), segKind: Uint8Array.from(segKind),
    arcs: Float64Array.from(arcs), arcEnt: Int32Array.from(arcEnt),
    pts: Float64Array.from(pts), ptKind: Uint8Array.from(ptKind), ptEnt: Int32Array.from(ptEnt),
  };
}

/* ------------------------------ tay nắm (grip) ------------------------------ */

/** Các điểm nắm của đối tượng (x,y nối tiếp). */
export function gripsOf(s: Shape): number[] {
  switch (s.t) {
    case 'line': return [s.x1, s.y1, s.x2, s.y2, (s.x1 + s.x2) / 2, (s.y1 + s.y2) / 2];
    case 'pline': return s.pts.slice();
    case 'circle': return [s.cx, s.cy, s.cx + s.r, s.cy, s.cx, s.cy + s.r, s.cx - s.r, s.cy, s.cx, s.cy - s.r];
    case 'arc': {
      const am = s.a0 + sweepOf(s.a0, s.a1) / 2;
      return [
        s.cx + s.r * Math.cos(s.a0), s.cy + s.r * Math.sin(s.a0), s.cx + s.r * Math.cos(s.a1), s.cy + s.r * Math.sin(s.a1),
        s.cx + s.r * Math.cos(am), s.cy + s.r * Math.sin(am), s.cx, s.cy,
      ];
    }
    case 'text': return [s.x, s.y];
    case 'dim': { const d = dimGeom(s); return [s.x1, s.y1, s.x2, s.y2, (d.d1[0] + d.d2[0]) / 2, (d.d1[1] + d.d2[1]) / 2]; }
    case 'fill': case 'group': { const b = boundsOf(s); return [b.minX, b.minY]; }
  }
}

/** Kéo điểm nắm thứ i tới (x,y). */
export function moveGrip(s: Shape, i: number, x: number, y: number): Shape {
  const g = gripsOf(s);
  const dx = x - g[2 * i], dy = y - g[2 * i + 1];
  const shift = () => transformShape(s, { a: 1, b: 0, c: 0, d: 1, e: dx, f: dy });
  switch (s.t) {
    case 'line':
      if (i === 0) return { ...s, x1: x, y1: y };
      if (i === 1) return { ...s, x2: x, y2: y };
      return shift();
    case 'pline': { const pts = s.pts.slice(); pts[2 * i] = x; pts[2 * i + 1] = y; return { ...s, pts }; }
    case 'circle': {
      if (i === 0) return shift();
      const r = Math.hypot(x - s.cx, y - s.cy);
      return r > 1e-12 ? { ...s, r } : s;
    }
    case 'arc': {
      if (i === 3) return shift();
      const q = g.slice(0, 6);
      q[2 * i] = x; q[2 * i + 1] = y;
      // giữ chiều cung: đầu – giữa – cuối
      const a = arc3(q[0], q[1], q[4], q[5], q[2], q[3]);
      return a ?? s;
    }
    case 'dim':
      if (i === 0) return { ...s, x1: x, y1: y };
      if (i === 1) return { ...s, x2: x, y2: y };
      return { ...s, px: x, py: y };
    default: return shift();
  }
}

/** STRETCH: các điểm nằm trong khung r dời đi (dx,dy), phần còn lại giữ nguyên. */
export function stretchShape(s: Shape, r: Bounds, dx: number, dy: number): Shape {
  const inR = (x: number, y: number) => x >= r.minX && x <= r.maxX && y >= r.minY && y <= r.maxY;
  const shift = () => transformShape(s, { a: 1, b: 0, c: 0, d: 1, e: dx, f: dy });
  switch (s.t) {
    case 'line': {
      const a = inR(s.x1, s.y1), b = inR(s.x2, s.y2);
      if (!a && !b) return s;
      return { t: 'line', x1: s.x1 + (a ? dx : 0), y1: s.y1 + (a ? dy : 0), x2: s.x2 + (b ? dx : 0), y2: s.y2 + (b ? dy : 0) };
    }
    case 'pline': {
      const pts = s.pts.slice();
      let any = false;
      for (let i = 0; i < pts.length; i += 2) if (inR(pts[i], pts[i + 1])) { pts[i] += dx; pts[i + 1] += dy; any = true; }
      return any ? { ...s, pts } : s;
    }
    case 'circle': return inR(s.cx, s.cy) ? shift() : s;
    case 'arc': {
      const g = gripsOf(s);
      const a = inR(g[0], g[1]), b = inR(g[2], g[3]);
      if (a && b) return shift();
      if (!a && !b) return s;
      // một đầu nằm trong khung: giữ đầu kia và điểm giữa cung
      const n = a ? arc3(g[0] + dx, g[1] + dy, g[4], g[5], g[2], g[3]) : arc3(g[0], g[1], g[4], g[5], g[2] + dx, g[3] + dy);
      return n ?? s;
    }
    case 'text': return inR(s.x, s.y) ? shift() : s;
    case 'dim': {
      const a = inR(s.x1, s.y1), b = inR(s.x2, s.y2), c = inR(s.px, s.py);
      if (!a && !b && !c) return s;
      return {
        ...s, x1: s.x1 + (a ? dx : 0), y1: s.y1 + (a ? dy : 0), x2: s.x2 + (b ? dx : 0), y2: s.y2 + (b ? dy : 0),
        px: s.px + (c ? dx : 0), py: s.py + (c ? dy : 0),
      };
    }
    case 'fill': case 'group': {
      const b = boundsOf(s);
      return b.minX >= r.minX && b.maxX <= r.maxX && b.minY >= r.minY && b.maxY <= r.maxY ? shift() : s;
    }
  }
}

/* ------------------------------ tô mặt cắt (hatch) ------------------------------ */

/** Đường bao kín của đối tượng dưới dạng đa giác (x,y nối tiếp); null nếu không kín. */
export function loopOf(s: Shape): number[] | null {
  if (s.t === 'pline') {
    if (s.pts.length < 6) return null;
    const n = s.pts.length;
    const joined = Math.hypot(s.pts[0] - s.pts[n - 2], s.pts[1] - s.pts[n - 1]) < 1e-9;
    if (!s.closed && !joined) return null;
    return joined ? s.pts.slice(0, n - 2) : s.pts.slice();
  }
  if (s.t === 'circle') {
    const out: number[] = [];
    for (let i = 0; i < 96; i++) out.push(s.cx + s.r * Math.cos((i * TAU) / 96), s.cy + s.r * Math.sin((i * TAU) / 96));
    return out;
  }
  return null;
}

export type HatchPat = 'solid' | 'ansi31' | 'ansi32' | 'ansi37' | 'horiz' | 'vert' | 'net' | 'conc';
export const HATCH_NAME: Record<HatchPat, string> = {
  solid: 'SOLID – tô đặc', ansi31: 'ANSI31 – gạch chéo 45°', ansi32: 'ANSI32 – gạch chéo kép (thép)', ansi37: 'ANSI37 – gạch chéo đan', horiz: 'Gạch ngang', vert: 'Gạch đứng', net: 'NET – lưới ô vuông', conc: 'AR-CONC – bê tông (gần đúng)',
};

/** Các đoạn song song (góc ang, cách nhau gap) nằm trong đa giác. */
function hatchLines(loops: number[][], ang: number, gap: number, out: GItem[]) {
  const c = Math.cos(ang), sn = Math.sin(ang);
  // đổi sang hệ toạ độ có trục u dọc theo nét gạch; mỗi cạnh: u1,v1,u2,v2
  const E: number[] = [];
  let vmin = Infinity, vmax = -Infinity;
  for (const loop of loops) {
    const n = loop.length / 2;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const x1 = loop[2 * i], y1 = loop[2 * i + 1], x2 = loop[2 * j], y2 = loop[2 * j + 1];
      const v1 = -x1 * sn + y1 * c, v2 = -x2 * sn + y2 * c;
      E.push(x1 * c + y1 * sn, v1, x2 * c + y2 * sn, v2);
      if (v1 < vmin) vmin = v1;
      if (v1 > vmax) vmax = v1;
    }
  }
  if (!(gap > 0) || (vmax - vmin) / gap > 4000) return;
  for (let v = Math.ceil(vmin / gap) * gap; v <= vmax; v += gap) {
    const xs: number[] = [];
    for (let k = 0; k < E.length; k += 4) {
      const v1 = E[k + 1], v2 = E[k + 3];
      if ((v1 <= v && v2 > v) || (v2 <= v && v1 > v)) xs.push(E[k] + ((v - v1) / (v2 - v1)) * (E[k + 2] - E[k]));
    }
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      if (xs[k + 1] - xs[k] < 1e-9) continue;
      out.push({ s: { t: 'line', x1: xs[k] * c - v * sn, y1: xs[k] * sn + v * c, x2: xs[k + 1] * c - v * sn, y2: xs[k + 1] * sn + v * c } });
    }
  }
}

/** Tạo vùng tô cho một đa giác kín (trừ các đảo `holes`). `gap` = khoảng cách nét gạch (đơn vị bản vẽ). */
export function hatchShape(loop: number[], pat: HatchPat, gap: number, holes: number[][] = []): Shape | null {
  if (loop.length < 6) return null;
  if (pat === 'solid') {
    const flat = loop.slice(), hi: number[] = [];
    for (const h of holes) { hi.push(flat.length / 2); for (const v of h) flat.push(v); }
    const idx = earcut(flat, hi);
    if (!idx.length) return null;
    const pts: number[] = [];
    for (const i of idx) pts.push(flat[2 * i], flat[2 * i + 1]);
    return { t: 'fill', pts };
  }
  const items: GItem[] = [];
  const L = [loop, ...holes];
  const add = (a: number, k = 1) => hatchLines(L, a, gap * k, items);
  switch (pat) {
    case 'ansi31': add(Math.PI / 4); break;
    case 'ansi37': add(Math.PI / 4); add(-Math.PI / 4); break;
    case 'horiz': add(0); break;
    case 'vert': add(Math.PI / 2); break;
    case 'ansi32': add(Math.PI / 4, 2); { const n = items.length; hatchLines(L.map((l) => shiftLoop(l, gap * 0.35)), Math.PI / 4, gap * 2, items); void n; } break;
    case 'net': add(0); add(Math.PI / 2); break;
    case 'conc': add(Math.PI / 4, 3); add(Math.PI / 4 + 0.35, 5); add(-Math.PI / 3, 7); break;
  }
  return items.length ? { t: 'group', items, name: 'HATCH' } : null;
}

/** Dịch đa giác theo phương vuông góc với nét 45° (để tạo nét kép của ANSI32). */
function shiftLoop(l: number[], d: number): number[] {
  const k = d / Math.SQRT2;
  return l.map((v, i) => (i % 2 === 0 ? v + k : v - k));
}

/* ------------------------------ tài liệu ------------------------------ */

export class Sketch {
  ents: SEnt[] = [];
  /** Đối tượng của bản vẽ gốc đang bị ẩn (đã xoá hoặc đã chuyển thành đối tượng sửa được). Bất biến: đổi = tạo Set mới. */
  hidden: ReadonlySet<number> = new Set();
  /** Số đối tượng của bản vẽ gốc (Model) đang mở. */
  baseN = 0;
  /** Layer do người dùng tạo thêm (layer của bản vẽ gốc không nằm ở đây). */
  layers: { name: string; color: number }[] = [];
  /** Block do người dùng định nghĩa (lệnh BLOCK), để INSERT chèn lại. */
  blocks: BlockDef[] = [];
  curLayer = '0';
  /** Chiều cao chữ / kích thước (đơn vị bản vẽ); 0 = chưa đặt. */
  textH = 0;
  /** Kiểu kích thước cho kích thước mới. */
  dim: DimStyle = { ...DIM_DEFAULT };
  /** Màu và kiểu nét cho đối tượng mới (không có = theo layer / nét liền). */
  curColor: number | undefined = undefined;
  curLt = '';
  /** Tăng mỗi lần đổi – để dựng lại dữ liệu bắt điểm và lưu tự động. */
  version = 0;
  onChange?: () => void;
  private nextId = 1;
  private undoStack: { ents: SEnt[]; hidden: ReadonlySet<number> }[] = [];
  private redoStack: { ents: SEnt[]; hidden: ReadonlySet<number> }[] = [];
  private depth = 0;
  private pushed = false;
  private dirty = false;

  private commit(next: SEnt[], hidden: ReadonlySet<number> = this.hidden) {
    if (!this.depth || !this.pushed) {
      this.undoStack.push({ ents: this.ents, hidden: this.hidden });
      if (this.undoStack.length > 200) this.undoStack.shift();
      this.pushed = true;
    }
    this.redoStack = [];
    this.ents = next;
    this.hidden = hidden;
    if (this.depth) this.dirty = true;
    else this.touch();
  }

  /** Gộp nhiều thay đổi thành một bước hoàn tác. */
  batch<T>(fn: () => T): T {
    if (!this.depth) { this.pushed = false; this.dirty = false; }
    this.depth++;
    try {
      return fn();
    } finally {
      this.depth--;
      if (!this.depth) {
        this.pushed = false;
        if (this.dirty) { this.dirty = false; this.touch(); }
      }
    }
  }

  touch() {
    this.version++;
    this.onChange?.();
  }

  get canUndo() { return this.undoStack.length > 0; }
  get canRedo() { return this.redoStack.length > 0; }

  /** Ẩn (xoá) đối tượng của bản vẽ gốc. */
  hide(baseEnts: Iterable<number>) {
    const next = new Set(this.hidden);
    let n = 0;
    for (const e of baseEnts) if (!next.has(e)) { next.add(e); n++; }
    if (n) this.commit(this.ents, next);
  }

  /** Thêm đối tượng, trả về id. */
  add(shapes: Shape[], layer = this.curLayer): number[] {
    if (!shapes.length) return [];
    const made = shapes.map((shape) => {
      const e: SEnt = { id: this.nextId++, layer, shape };
      if (this.curColor !== undefined) e.color = this.curColor;
      if (this.curLt) e.lt = this.curLt;
      return e;
    });
    this.commit([...this.ents, ...made]);
    return made.map((e) => e.id);
  }

  /** Thêm đối tượng kèm layer, màu, kiểu nét riêng. */
  addEnts(list: Omit<SEnt, 'id'>[]): number[] {
    if (!list.length) return [];
    const made = list.map((e) => ({ ...e, id: this.nextId++ }));
    this.commit([...this.ents, ...made]);
    return made.map((e) => e.id);
  }

  remove(ids: Iterable<number>) {
    const set = new Set(ids);
    if (!set.size) return;
    const next = this.ents.filter((e) => !set.has(e.id));
    if (next.length !== this.ents.length) this.commit(next);
  }

  /** Thay mỗi đối tượng được chọn bằng 0..n đối tượng mới (một bước hoàn tác). Trả về id mới. */
  replace(ids: Iterable<number>, fn: (e: SEnt) => (Shape | Omit<SEnt, 'id'>)[] | null): number[] {
    const set = new Set(ids);
    const next: SEnt[] = [];
    const made: number[] = [];
    let changed = false;
    for (const e of this.ents) {
      if (!set.has(e.id)) { next.push(e); continue; }
      const r = fn(e);
      if (!r) { next.push(e); continue; }
      changed = true;
      for (const item of r) {
        // thay 1 → 1: giữ số hiệu cũ (đối tượng vẫn đang được chọn sau khi sửa)
        const id = r.length === 1 ? e.id : this.nextId++;
        made.push(id);
        // giữ layer, màu, kiểu nét của đối tượng cũ; phần tử đầy đủ (có `shape`) thì dùng thuộc tính riêng của nó
        if ('shape' in item) next.push({ ...item, id });
        else next.push({ ...e, id, shape: item });
      }
    }
    if (changed) this.commit(next);
    return made;
  }

  setLayer(ids: Iterable<number>, layer: string) {
    const set = new Set(ids);
    if (!set.size) return;
    this.commit(this.ents.map((e) => (set.has(e.id) ? { ...e, layer } : e)));
  }

  /** Đổi thuộc tính (layer, màu, kiểu nét) của các đối tượng. */
  setProps(ids: Iterable<number>, patch: Partial<Pick<SEnt, 'layer' | 'color' | 'lt'>>) {
    const set = new Set(ids);
    if (!set.size) return;
    this.commit(this.ents.map((e) => {
      if (!set.has(e.id)) return e;
      const n: SEnt = { ...e, ...patch };
      if ('color' in patch && patch.color === undefined) delete n.color;
      if ('lt' in patch && !patch.lt) delete n.lt;
      return n;
    }));
  }

  get(id: number): SEnt | undefined {
    return this.ents.find((e) => e.id === id);
  }

  undo(): boolean {
    const prev = this.undoStack.pop();
    if (!prev) return false;
    this.redoStack.push({ ents: this.ents, hidden: this.hidden });
    this.ents = prev.ents;
    this.hidden = prev.hidden;
    this.touch();
    return true;
  }

  redo(): boolean {
    const next = this.redoStack.pop();
    if (!next) return false;
    this.undoStack.push({ ents: this.ents, hidden: this.hidden });
    this.ents = next.ents;
    this.hidden = next.hidden;
    this.touch();
    return true;
  }

  /** Định nghĩa (hoặc định nghĩa lại) một block. */
  defineBlock(name: string, items: GItem[]) {
    this.blocks = [...this.blocks.filter((b) => b.name.toLowerCase() !== name.toLowerCase()), { name, items }];
    this.touch();
  }

  /** Đưa các đối tượng lên trên cùng / xuống dưới cùng (trong các nét vẽ thêm). */
  reorder(ids: Iterable<number>, front: boolean) {
    const set = new Set(ids);
    const a = this.ents.filter((e) => set.has(e.id)), b = this.ents.filter((e) => !set.has(e.id));
    if (!a.length) return;
    this.commit(front ? [...b, ...a] : [...a, ...b]);
  }

  /** Đổi tên layer trên mọi đối tượng vẽ thêm (không hoàn tác được – xoá lịch sử hoàn tác). */
  renameLayer(old: string, name: string) {
    this.ents = this.ents.map((e) => (e.layer === old ? { ...e, layer: name } : e));
    this.layers = this.layers.map((l) => (l.name === old ? { ...l, name } : l));
    if (this.curLayer === old) this.curLayer = name;
    this.undoStack = [];
    this.redoStack = [];
    this.touch();
  }

  /** Bỏ một layer do người dùng tạo (phải không còn đối tượng nào). */
  removeLayer(name: string) {
    this.layers = this.layers.filter((l) => l.name !== name);
    this.undoStack = [];
    this.redoStack = [];
    this.touch();
  }

  setLayerColor(name: string, color: number) {
    if (!this.layers.some((l) => l.name === name)) return;
    this.layers = this.layers.map((l) => (l.name === name ? { ...l, color } : l));
    this.touch();
  }

  toJSON(): SketchData {
    const d: SketchData = { v: 1, ents: this.ents, layers: this.layers, curLayer: this.curLayer, textH: this.textH };
    if (this.dim.ar !== DIM_DEFAULT.ar || this.dim.pr !== DIM_DEFAULT.pr || this.dim.lf !== DIM_DEFAULT.lf) d.dim = { ...this.dim };
    if (this.hidden.size) { d.hidden = [...this.hidden]; d.baseN = this.baseN; }
    if (this.blocks.length) d.blocks = this.blocks;
    return d;
  }

  /** Nạp dữ liệu đã lưu. `baseN`: số đối tượng của bản vẽ gốc đang mở. Trả về false nếu danh sách ẩn không còn khớp. */
  load(d: SketchData | null | undefined, baseN = 0): boolean {
    this.undoStack = [];
    this.redoStack = [];
    this.ents = [];
    this.hidden = new Set();
    this.baseN = baseN;
    let ok = true;
    this.layers = [];
    this.blocks = [];
    this.textH = 0;
    this.dim = { ...DIM_DEFAULT };
    this.nextId = 1;
    if (d && d.v === 1 && Array.isArray(d.ents)) {
      this.ents = d.ents.filter((e) => e && e.shape && typeof e.shape.t === 'string');
      this.layers = Array.isArray(d.layers) ? d.layers : [];
      this.blocks = Array.isArray(d.blocks) ? d.blocks.filter((b) => b && typeof b.name === 'string' && Array.isArray(b.items)) : [];
      if (d.curLayer) this.curLayer = d.curLayer;
      this.textH = d.textH && d.textH > 0 ? d.textH : 0;
      if (d.dim && typeof d.dim.ar === 'number') this.dim = { ar: d.dim.ar | 0, pr: Number.isFinite(d.dim.pr) ? d.dim.pr : -1, lf: d.dim.lf > 0 ? d.dim.lf : 1 };
      this.nextId = this.ents.reduce((m, e) => Math.max(m, e.id), 0) + 1;
      if (Array.isArray(d.hidden) && d.hidden.length) {
        if (d.baseN === baseN) this.hidden = new Set(d.hidden.filter((i) => i >= 0 && i < baseN));
        else ok = false;
      }
    }
    this.touch();
    return ok;
  }

  bounds(): Bounds | null {
    return unionBounds(this.ents.map((e) => boundsOf(e.shape)));
  }
}
