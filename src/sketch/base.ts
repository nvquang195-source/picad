/**
 * PiCAD Pro – cầu nối giữa bản vẽ gốc (chỉ đọc, vẽ bằng WebGL) và các đối tượng sửa được.
 * Khi người dùng sửa một đối tượng của bản vẽ gốc, đối tượng đó được ẩn đi và thay bằng
 * một đối tượng sửa được có hình dạng y hệt.
 */
import RBush from 'rbush';
import { TAU, closestOnArc, closestOnSeg, pointInPolygon, sweepOf } from '../geometry/math';
import type { Bounds, LayerInfo, Space, TextItem } from '../model/types';
import { boundsOf, hitRect, textRect, type GItem, type SEnt, type Shape } from './model';

/** Đối tượng sửa được chưa có số hiệu. */
export type Proto = Omit<SEnt, 'id'>;

/** Bảng tra "đối tượng → danh sách phần tử" dạng nén. */
class Csr {
  start: Int32Array;
  items: Int32Array;
  constructor(n: number, ents: ArrayLike<number>, stride = 1) {
    const cnt = new Int32Array(n + 1);
    for (let i = 0; i < ents.length; i++) { const e = ents[i]; if (e >= 0 && e < n) cnt[e + 1]++; }
    for (let i = 0; i < n; i++) cnt[i + 1] += cnt[i];
    this.start = cnt.slice();
    this.items = new Int32Array(cnt[n] * stride);
    const pos = cnt.slice(0, n);
    for (let i = 0; i < ents.length; i++) {
      const e = ents[i];
      if (e >= 0 && e < n) this.items[pos[e]++] = i;
    }
  }
  of(e: number): Int32Array {
    return this.items.subarray(this.start[e], this.start[e + 1]);
  }
}

/** Loại đối tượng lấy hình học chính xác (float64) từ dữ liệu bắt điểm. */
const EXACT = new Set(['LINE', 'ARC', 'CIRCLE', 'LWPOLYLINE', 'POLYLINE2D', 'POLYLINE3D', 'ELLIPSE', 'SPLINE', 'SOLID', 'TRACE']);

interface TextNode { minX: number; minY: number; maxX: number; maxY: number; i: number }

export class BaseIndex {
  private n: number;
  private segs: Csr;
  private arcs: Csr;
  private lines: Csr[];
  private tris: Csr[];
  private texts = new Map<number, number[]>();
  private groups = new Map<number, number[]>();
  private cache = new Map<number, Proto>();
  private textTree = new RBush<TextNode>(16);

  constructor(public sp: Space, public layers: LayerInfo[]) {
    const n = (this.n = sp.ents.length);
    this.segs = new Csr(n, sp.prims.segEnt);
    this.arcs = new Csr(n, sp.prims.arcEnt);
    this.lines = sp.batches.map((b) => new Csr(n, b.lineEnt));
    this.tris = sp.batches.map((b) => new Csr(n, b.triEnt));
    sp.texts.forEach((t, i) => {
      const l = this.texts.get(t.ent);
      if (l) l.push(i); else this.texts.set(t.ent, [i]);
    });
    sp.ents.forEach((e, i) => {
      if (e.g === undefined) return;
      const l = this.groups.get(e.g);
      if (l) l.push(i); else this.groups.set(e.g, [i]);
    });
    this.textTree.load(sp.texts.map((t, i) => {
      const b = boundsOf(textShape(t));
      return { ...b, i };
    }));
  }

  /** Các lô WebGL có chứa đối tượng này. */
  batchesOf(ent: number): number[] {
    const out: number[] = [];
    for (let b = 0; b < this.lines.length; b++) {
      if (this.lines[b].start[ent + 1] > this.lines[b].start[ent] || this.tris[b].start[ent + 1] > this.tris[b].start[ent]) out.push(b);
    }
    return out;
  }

  /** Mọi đối tượng cùng khối (block) với `ent`; đối tượng lẻ thì chỉ có chính nó. */
  unit(ent: number): number[] {
    const g = this.sp.ents[ent]?.g;
    return g === undefined ? [ent] : this.groups.get(g) ?? [ent];
  }

  /** Số hiệu đại diện của khối (đối tượng đầu tiên). */
  key(ent: number): number {
    return this.unit(ent)[0];
  }

  /** Đối tượng sửa được tương đương với khối chứa `ent`. */
  proto(ent: number): Proto {
    const k = this.key(ent);
    let p = this.cache.get(k);
    if (!p) {
      p = this.build(this.unit(k));
      this.cache.set(k, p);
    }
    return p;
  }

  private layerName(i: number) {
    return this.layers[i]?.name ?? '0';
  }

  private build(unit: number[]): Proto {
    const sp = this.sp;
    const first = sp.ents[unit[0]];
    const items: GItem[] = [];
    let anyColor: number | undefined;
    let colorLayer = first.layer;
    for (const ent of unit) {
      const info = sp.ents[ent];
      // màu: lấy từ lô WebGL đầu tiên có đối tượng này
      const bs = this.batchesOf(ent);
      const exact = EXACT.has(info.t) && (this.segs.of(ent).length > 0 || this.arcs.of(ent).length > 0);
      let color = bs.length ? sp.batches[bs[0]].color : undefined;
      if (exact) {
        const p = sp.prims;
        const sg: number[] = [];
        for (const i of this.segs.of(ent)) sg.push(p.segs[4 * i], p.segs[4 * i + 1], p.segs[4 * i + 2], p.segs[4 * i + 3]);
        for (const s of chain(sg)) items.push({ s, c: color });
        for (const i of this.arcs.of(ent)) {
          const cx = p.arcs[5 * i], cy = p.arcs[5 * i + 1], r = p.arcs[5 * i + 2], a0 = p.arcs[5 * i + 3], a1 = p.arcs[5 * i + 4];
          items.push({ s: sweepOf(a0, a1) >= TAU - 1e-9 ? { t: 'circle', cx, cy, r } : { t: 'arc', cx, cy, r, a0, a1 }, c: color });
        }
      }
      for (const b of bs) {
        const B = sp.batches[b];
        if (!exact) {
          const sg: number[] = [];
          for (const i of this.lines[b].of(ent)) sg.push(B.lines[4 * i] + sp.ox, B.lines[4 * i + 1] + sp.oy, B.lines[4 * i + 2] + sp.ox, B.lines[4 * i + 3] + sp.oy);
          for (const s of chain(sg)) items.push({ s, c: B.color });
        }
        const ti = this.tris[b].of(ent);
        if (ti.length) {
          const pts: number[] = [];
          for (const i of ti) for (let k = 0; k < 6; k += 2) pts.push(B.tris[6 * i + k] + sp.ox, B.tris[6 * i + k + 1] + sp.oy);
          items.push({ s: { t: 'fill', pts }, c: B.color });
        }
      }
      for (const i of this.texts.get(ent) ?? []) {
        const t = sp.texts[i];
        items.push({ s: textShape(t), c: t.color });
        if (color === undefined) { color = t.color; colorLayer = t.layer; }
      }
      if (anyColor === undefined && color !== undefined) { anyColor = color; if (bs.length) colorLayer = sp.batches[bs[0]].layer; }
    }
    const layer = this.layerName(first.layer);
    const L = this.layers[colorLayer];
    const layerColor = L?.color0 ?? L?.color;
    if (unit.length === 1 && items.length === 1) {
      const it = items[0];
      const p: Proto = { layer, shape: it.s };
      if (it.c !== undefined && it.c !== layerColor) p.color = it.c;
      return p;
    }
    const name = first.g !== undefined ? first.b ?? 'BLOCK' : first.t;
    return { layer, shape: { t: 'group', items, name } };
  }

  /** Đối tượng của bản vẽ gốc gần (x,y) nhất trong bán kính r; -1 nếu không có. */
  pick(x: number, y: number, r: number, tree: RBush<{ minX: number; minY: number; maxX: number; maxY: number; k: number; i: number }>, visible: (e: number) => boolean, textFirst = false): number {
    const p = this.sp.prims;
    // chữ: khoảng cách tới khung chữ (0 nếu nhấp vào bên trong)
    let bestT = -1, td = r;
    for (const nd of this.textTree.search({ minX: x - r, minY: y - r, maxX: x + r, maxY: y + r })) {
      const t = this.sp.texts[nd.i];
      if (!visible(t.ent)) continue;
      const s = textShape(t);
      const c = Math.cos(-s.rot), sn = Math.sin(-s.rot);
      const u = (x - s.x) * c - (y - s.y) * sn, v = (x - s.x) * sn + (y - s.y) * c;
      const [u0, v0, w, H] = textRect(s);
      const d = Math.hypot(Math.max(u0 - u, 0, u - u0 - w), Math.max(v0 - v, 0, v - v0 - H));
      if (d <= td && (d < td || bestT < 0)) { td = d; bestT = t.ent; }
    }
    if (textFirst && bestT >= 0) return bestT;
    let best = -1, bd = r;
    for (const it of tree.search({ minX: x - r, minY: y - r, maxX: x + r, maxY: y + r })) {
      let ent: number, d: number;
      if (it.k === 0) {
        ent = p.segEnt[it.i];
        const c = closestOnSeg(x, y, p.segs[4 * it.i], p.segs[4 * it.i + 1], p.segs[4 * it.i + 2], p.segs[4 * it.i + 3]);
        d = Math.hypot(c[0] - x, c[1] - y);
      } else if (it.k === 1) {
        ent = p.arcEnt[it.i];
        const a = { cx: p.arcs[5 * it.i], cy: p.arcs[5 * it.i + 1], r: p.arcs[5 * it.i + 2], a0: p.arcs[5 * it.i + 3], a1: p.arcs[5 * it.i + 4] };
        const c = closestOnArc(x, y, a);
        d = Math.hypot(c[0] - x, c[1] - y);
      } else continue;
      if (ent < 0 || d >= bd || !visible(ent)) continue;
      bd = d;
      best = ent;
    }
    // nhấp vào trong khung chữ: lấy chữ, trừ khi có nét nằm sát ngay điểm nhấp
    if (bestT >= 0 && (best < 0 || (td === 0 ? bd > r * 0.35 : td < bd))) return bestT;
    if (best >= 0) return best;
    // vùng tô đặc: nhấp vào bên trong (lấy vùng nhỏ nhất)
    let bestA = Infinity;
    this.sp.ents.forEach((e, i) => {
      if ((e.t !== 'HATCH' && e.t !== 'SOLID') || !e.poly || e.poly.length < 6 || !visible(i)) return;
      if (!this.hasGeom(i) || !pointInPolygon(x, y, e.poly)) return;
      let a = 0;
      for (let k = 0, m = e.poly.length; k < m; k += 2) a += e.poly[k] * e.poly[(k + 3) % m] - e.poly[(k + 2) % m] * e.poly[k + 1];
      a = Math.abs(a);
      if (a < bestA) { bestA = a; best = i; }
    });
    return best;
  }

  /** Đối tượng có nét/tam giác/chữ nào để vẽ không. */
  hasGeom(ent: number): boolean {
    return this.batchesOf(ent).length > 0 || this.texts.has(ent);
  }

  /** Các khối (số hiệu đại diện) nằm trong / chạm khung chọn. */
  inRect(r: Bounds, crossing: boolean, tree: RBush<{ minX: number; minY: number; maxX: number; maxY: number; k: number; i: number }>, visible: (e: number) => boolean, limit = 200000): number[] {
    const p = this.sp.prims;
    const cand = new Set<number>();
    for (const it of tree.search(r)) {
      const ent = it.k === 0 ? p.segEnt[it.i] : it.k === 1 ? p.arcEnt[it.i] : -1;
      if (ent >= 0) cand.add(this.key(ent));
      if (cand.size > limit) break;
    }
    for (const nd of this.textTree.search(r)) cand.add(this.key(this.sp.texts[nd.i].ent));
    const out: number[] = [];
    for (const k of cand) {
      const u = this.unit(k);
      if (!u.every(visible)) continue;
      if (hitRect(this.proto(k).shape, r, crossing)) out.push(k);
    }
    return out;
  }
}

/** Chữ của bản vẽ gốc → đối tượng chữ sửa được (giữ nguyên căn lề, nhiều dòng). */
export function textShape(t: TextItem): Extract<Shape, { t: 'text' }> {
  let c = textCache.get(t);
  if (!c) {
    c = {
      t: 'text', x: t.x, y: t.y, h: t.h, rot: t.rot,
      s: t.lines.map((l) => l.map((r) => r.t).join('')).join('\\P'),
      ex: { lines: t.lines, ha: t.ha, va: t.va, wrap: t.wrap, lineH: t.lineH, wf: t.wf, fit: t.fit, m: t.m },
    };
    textCache.set(t, c);
  }
  return c;
}
const textCache = new WeakMap<TextItem, Extract<Shape, { t: 'text' }>>();

/** Nối các đoạn thẳng liên tiếp chung đầu mút thành polyline. */
export function chain(sg: number[]): Shape[] {
  const out: Shape[] = [];
  const n = sg.length / 4;
  let i = 0;
  while (i < n) {
    const pts = [sg[4 * i], sg[4 * i + 1], sg[4 * i + 2], sg[4 * i + 3]];
    let j = i + 1;
    while (j < n) {
      const lx = pts[pts.length - 2], ly = pts[pts.length - 1];
      const tol = 1e-9 * (Math.abs(lx) + Math.abs(ly) + 1);
      if (Math.abs(sg[4 * j] - lx) > tol || Math.abs(sg[4 * j + 1] - ly) > tol) break;
      pts.push(sg[4 * j + 2], sg[4 * j + 3]);
      j++;
    }
    if (pts.length === 4) out.push({ t: 'line', x1: pts[0], y1: pts[1], x2: pts[2], y2: pts[3] });
    else {
      const m = pts.length;
      const tol = 1e-9 * (Math.abs(pts[0]) + Math.abs(pts[1]) + 1);
      const closed = m >= 8 && Math.abs(pts[0] - pts[m - 2]) <= tol && Math.abs(pts[1] - pts[m - 1]) <= tol;
      if (closed) pts.length = m - 2;
      out.push({ t: 'pline', pts, closed });
    }
    i = j;
  }
  return out;
}
