/**
 * PiCAD Pro – các đối tượng do người dùng vẽ thêm (nằm trên bản vẽ gốc).
 * Mỗi đối tượng là bất biến: sửa = tạo đối tượng mới, nhờ vậy hoàn tác chỉ cần giữ lại mảng cũ.
 */
import {
  TAU, angleOnArc, apply, arcArc, closestOnArc, closestOnSeg, det, normAngle, segArc, segSeg, sweepOf,
  type Arc, type Mat, type P,
} from '../geometry/math';
import type { Bounds, Prims } from '../model/types';
import { PtKind } from '../model/types';

export type Shape =
  | { t: 'line'; x1: number; y1: number; x2: number; y2: number }
  | { t: 'pline'; pts: number[]; closed: boolean }
  | { t: 'circle'; cx: number; cy: number; r: number }
  /** Cung ngược chiều kim đồng hồ từ a0 tới a1 (radian). */
  | { t: 'arc'; cx: number; cy: number; r: number; a0: number; a1: number }
  | { t: 'text'; x: number; y: number; h: number; rot: number; s: string }
  /**
   * Kích thước: đo khoảng cách p1–p2 theo phương `ang` (0 = ngang, π/2 = đứng, hoặc dọc theo p1p2),
   * đường kích thước đi qua điểm (px,py). `h` là chiều cao chữ.
   */
  | { t: 'dim'; x1: number; y1: number; x2: number; y2: number; px: number; py: number; ang: number; h: number };

export interface SEnt {
  id: number;
  /** Tên layer. */
  layer: string;
  shape: Shape;
}

export interface SketchData {
  v: 1;
  ents: SEnt[];
  /** Layer do người dùng tạo thêm. */
  layers: { name: string; color: number }[];
  curLayer?: string;
  textH?: number;
}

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
}

export function dimGeom(s: Extract<Shape, { t: 'dim' }>): DimGeom {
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
  // đường kích thước (vượt 2 đầu một chút) + 2 nét gạch chéo
  const e = h * 0.5;
  const dir = (d2[0] - d1[0]) * ux + (d2[1] - d1[1]) * uy >= 0 ? 1 : -1;
  segs.push(d1[0] - ux * e * dir, d1[1] - uy * e * dir, d2[0] + ux * e * dir, d2[1] + uy * e * dir);
  const tk = h * 0.45;
  const tx = (ux + nx) * tk * Math.SQRT1_2, ty = (uy + ny) * tk * Math.SQRT1_2;
  segs.push(d1[0] - tx, d1[1] - ty, d1[0] + tx, d1[1] + ty, d2[0] - tx, d2[1] - ty, d2[0] + tx, d2[1] + ty);
  // chữ luôn đọc được từ dưới hoặc từ bên phải
  let rot = normAngle(s.ang);
  if (rot > Math.PI / 2 + 1e-6 && rot <= Math.PI * 1.5 + 1e-6) rot -= Math.PI;
  const vx = -Math.sin(rot), vy = Math.cos(rot);
  return {
    d1, d2, len, rot, segs,
    tx: (d1[0] + d2[0]) / 2 + vx * h * 0.35,
    ty: (d1[1] + d2[1]) / 2 + vy * h * 0.35,
  };
}

/** Chữ số kích thước: số tròn như AutoCAD (8000, 12.5). */
export function dimText(len: number): string {
  const r = Math.abs(len) >= 100 ? Math.round(len) : Math.round(len * 100) / 100;
  return String(r);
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
    case 'text': return { segs: [], arcs: [] };
  }
}

/** 4 góc khung chữ (đã xoay). */
export function textBox(s: Extract<Shape, { t: 'text' }>, w = textWidthApprox(s.s, s.h)): number[] {
  const c = Math.cos(s.rot), sn = Math.sin(s.rot);
  const q = (u: number, v: number) => [s.x + u * c - v * sn, s.y + u * sn + v * c];
  return [...q(0, -s.h * 0.25), ...q(w, -s.h * 0.25), ...q(w, s.h * 1.1), ...q(0, s.h * 1.1)];
}

export function boundsOf(s: Shape): Bounds {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  const add = (x: number, y: number) => {
    if (x < minX) minX = x; if (x > maxX) maxX = x;
    if (y < minY) minY = y; if (y > maxY) maxY = y;
  };
  if (s.t === 'text') {
    const b = textBox(s);
    for (let i = 0; i < 8; i += 2) add(b[i], b[i + 1]);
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
    const w = textWidthApprox(s.s, s.h);
    const dx = Math.max(-u, 0, u - w), dy = Math.max(-s.h * 0.25 - v, 0, v - s.h * 1.1);
    return Math.hypot(dx, dy);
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
      return { t: 'text', x, y, h: s.h * k, rot, s: s.s };
    }
    case 'dim': {
      const [x1, y1] = apply(m, s.x1, s.y1), [x2, y2] = apply(m, s.x2, s.y2), [px, py] = apply(m, s.px, s.py);
      return { t: 'dim', x1, y1, x2, y2, px, py, ang: dirAng(s.ang), h: s.h * k };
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
    const txt = dimText(d.len);
    const w = textWidthApprox(txt, s.h);
    out.push({ t: 'text', x: d.tx - (Math.cos(d.rot) * w) / 2, y: d.ty - (Math.sin(d.rot) * w) / 2, h: s.h, rot: d.rot, s: txt });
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

/* ------------------------------ tài liệu ------------------------------ */

export class Sketch {
  ents: SEnt[] = [];
  /** Layer do người dùng tạo thêm (layer của bản vẽ gốc không nằm ở đây). */
  layers: { name: string; color: number }[] = [];
  curLayer = '0';
  /** Chiều cao chữ / kích thước (đơn vị bản vẽ); 0 = chưa đặt. */
  textH = 0;
  /** Tăng mỗi lần đổi – để dựng lại dữ liệu bắt điểm và lưu tự động. */
  version = 0;
  onChange?: () => void;
  private nextId = 1;
  private undoStack: SEnt[][] = [];
  private redoStack: SEnt[][] = [];

  private commit(next: SEnt[]) {
    this.undoStack.push(this.ents);
    if (this.undoStack.length > 200) this.undoStack.shift();
    this.redoStack = [];
    this.ents = next;
    this.touch();
  }

  touch() {
    this.version++;
    this.onChange?.();
  }

  get canUndo() { return this.undoStack.length > 0; }
  get canRedo() { return this.redoStack.length > 0; }

  /** Thêm đối tượng, trả về id. */
  add(shapes: Shape[], layer = this.curLayer): number[] {
    if (!shapes.length) return [];
    const made = shapes.map((shape) => ({ id: this.nextId++, layer, shape }));
    this.commit([...this.ents, ...made]);
    return made.map((e) => e.id);
  }

  /** Thêm bản sao (giữ layer của đối tượng gốc). */
  addEnts(list: { layer: string; shape: Shape }[]): number[] {
    if (!list.length) return [];
    const made = list.map((e) => ({ id: this.nextId++, layer: e.layer, shape: e.shape }));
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
  replace(ids: Iterable<number>, fn: (e: SEnt) => Shape[] | null): number[] {
    const set = new Set(ids);
    const next: SEnt[] = [];
    const made: number[] = [];
    let changed = false;
    for (const e of this.ents) {
      if (!set.has(e.id)) { next.push(e); continue; }
      const r = fn(e);
      if (!r) { next.push(e); continue; }
      changed = true;
      for (const shape of r) {
        const id = this.nextId++;
        made.push(id);
        next.push({ id, layer: e.layer, shape });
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

  get(id: number): SEnt | undefined {
    return this.ents.find((e) => e.id === id);
  }

  undo(): boolean {
    const prev = this.undoStack.pop();
    if (!prev) return false;
    this.redoStack.push(this.ents);
    this.ents = prev;
    this.touch();
    return true;
  }

  redo(): boolean {
    const next = this.redoStack.pop();
    if (!next) return false;
    this.undoStack.push(this.ents);
    this.ents = next;
    this.touch();
    return true;
  }

  toJSON(): SketchData {
    return { v: 1, ents: this.ents, layers: this.layers, curLayer: this.curLayer, textH: this.textH };
  }

  load(d: SketchData | null | undefined) {
    this.undoStack = [];
    this.redoStack = [];
    this.ents = [];
    this.layers = [];
    this.textH = 0;
    this.nextId = 1;
    if (d && d.v === 1 && Array.isArray(d.ents)) {
      this.ents = d.ents.filter((e) => e && e.shape && typeof e.shape.t === 'string');
      this.layers = Array.isArray(d.layers) ? d.layers : [];
      if (d.curLayer) this.curLayer = d.curLayer;
      this.textH = d.textH && d.textH > 0 ? d.textH : 0;
      this.nextId = this.ents.reduce((m, e) => Math.max(m, e.id), 0) + 1;
    }
    this.touch();
  }

  bounds(): Bounds | null {
    return unionBounds(this.ents.map((e) => boundsOf(e.shape)));
  }
}
