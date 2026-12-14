/**
 * Bắt điểm (Object Snap) giống AutoCAD: điểm mút, trung điểm, tâm, giao điểm,
 * vuông góc, điểm gần nhất, điểm nút.
 */
import RBush from 'rbush';
import type { Prims, Space } from '../model/types';
import { PtKind } from '../model/types';
import {
  angleOnArc, arcArc, closestOnArc, closestOnSeg, perpFoot, segArc, segSeg, sweepOf, type Arc, type P,
} from './math';

export type SnapType = 'end' | 'mid' | 'center' | 'quad' | 'int' | 'perp' | 'tan' | 'near' | 'node' | 'ins';

export interface SnapResult {
  x: number;
  y: number;
  type: SnapType | null;
  ent: number;
}

interface Item {
  minX: number; minY: number; maxX: number; maxY: number;
  /** 0 = đoạn, 1 = cung, 2 = điểm */
  k: number;
  i: number;
}

export class SnapIndex {
  tree = new RBush<Item>(12);

  constructor(public prims: Prims) {
    const items: Item[] = [];
    const { segs, arcs, pts } = prims;
    for (let i = 0; i < segs.length / 4; i++) {
      const x1 = segs[4 * i], y1 = segs[4 * i + 1], x2 = segs[4 * i + 2], y2 = segs[4 * i + 3];
      items.push({ minX: Math.min(x1, x2), minY: Math.min(y1, y2), maxX: Math.max(x1, x2), maxY: Math.max(y1, y2), k: 0, i });
    }
    for (let i = 0; i < arcs.length / 5; i++) {
      const b = arcBox(arcAt(prims, i));
      items.push({ ...b, k: 1, i });
    }
    for (let i = 0; i < pts.length / 2; i++) {
      const x = pts[2 * i], y = pts[2 * i + 1];
      items.push({ minX: x, minY: y, maxX: x, maxY: y, k: 2, i });
    }
    this.tree.load(items);
  }

  search(x: number, y: number, r: number): Item[] {
    return this.tree.search({ minX: x - r, minY: y - r, maxX: x + r, maxY: y + r });
  }
}

export function arcAt(p: Prims, i: number): Arc {
  const a = p.arcs;
  return { cx: a[5 * i], cy: a[5 * i + 1], r: a[5 * i + 2], a0: a[5 * i + 3], a1: a[5 * i + 4] };
}

function arcBox(a: Arc) {
  const full = sweepOf(a.a0, a.a1) >= Math.PI * 2 - 1e-9;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  const add = (x: number, y: number) => {
    minX = Math.min(minX, x); maxX = Math.max(maxX, x);
    minY = Math.min(minY, y); maxY = Math.max(maxY, y);
  };
  add(a.cx + a.r * Math.cos(a.a0), a.cy + a.r * Math.sin(a.a0));
  add(a.cx + a.r * Math.cos(a.a1), a.cy + a.r * Math.sin(a.a1));
  for (let q = 0; q < 4; q++) {
    const ang = (q * Math.PI) / 2;
    if (full || angleOnArc(ang, a.a0, a.a1)) add(a.cx + a.r * Math.cos(ang), a.cy + a.r * Math.sin(ang));
  }
  return { minX, minY, maxX, maxY };
}

export interface SnapOptions {
  enabled: Record<SnapType, boolean>;
  /** Bán kính bắt điểm (đơn vị bản vẽ). */
  radius: number;
  /** Điểm trước đó (để bắt vuông góc). */
  from?: P | null;
  /** Đối tượng có hiển thị không (theo layer). */
  visible: (ent: number) => boolean;
}

const PRIORITY: Record<SnapType, number> = { end: 0, int: 0, center: 1, mid: 1, quad: 1, node: 0, ins: 2, perp: 3, tan: 3, near: 5 };

/** Một nguồn hình học để bắt điểm (bản vẽ gốc, hoặc các đối tượng vẽ thêm). */
export interface SnapSource {
  prims: Prims;
  index: SnapIndex;
  /** Cộng vào số đối tượng trả về, để phân biệt nguồn. */
  entBase: number;
  visible: (ent: number) => boolean;
}

/** Số đối tượng của nét vẽ thêm (PiCAD Pro) bắt đầu từ đây. */
export const SKETCH_ENT_BASE = 1 << 30;

/** Tìm điểm bắt tốt nhất quanh (x,y) trong bản vẽ gốc. */
export function findSnap(space: Space, index: SnapIndex, x: number, y: number, o: SnapOptions): SnapResult {
  return findSnapIn([{ prims: space.prims, index, entBase: 0, visible: o.visible }], x, y, o);
}

/** Tìm điểm bắt tốt nhất quanh (x,y) trên nhiều nguồn (kể cả giao điểm giữa các nguồn). */
export function findSnapIn(sources: SnapSource[], x: number, y: number, o: Omit<SnapOptions, 'visible'>): SnapResult {
  const R = o.radius;
  let best: SnapResult = { x, y, type: null, ent: -1 };
  let bestScore = Infinity;
  const consider = (cx: number, cy: number, type: SnapType, ent: number) => {
    if (!o.enabled[type]) return;
    const d = Math.hypot(cx - x, cy - y);
    if (d > R) return;
    // ưu tiên loại điểm "cứng" hơn điểm gần nhất
    const score = d / R + PRIORITY[type] * 0.35;
    if (score < bestScore) {
      bestScore = score;
      best = { x: cx, y: cy, type, ent };
    }
  };

  /** Đoạn thẳng gần con trỏ: x1,y1,x2,y2, đối tượng, loại, khoảng cách. */
  const segList: { x1: number; y1: number; x2: number; y2: number; ent: number; kind: number; d: number }[] = [];
  const arcList: { a: Arc; ent: number; d: number }[] = [];
  for (const src of sources) {
    const p = src.prims;
    for (const it of src.index.search(x, y, R)) {
      if (it.k === 0) {
        const e0 = p.segEnt[it.i];
        if (e0 >= 0 && !src.visible(e0)) continue;
        const ent = e0 >= 0 ? e0 + src.entBase : e0;
        const x1 = p.segs[4 * it.i], y1 = p.segs[4 * it.i + 1], x2 = p.segs[4 * it.i + 2], y2 = p.segs[4 * it.i + 3];
        if (p.segKind[it.i] === 0) {
          consider(x1, y1, 'end', ent);
          consider(x2, y2, 'end', ent);
          consider((x1 + x2) / 2, (y1 + y2) / 2, 'mid', ent);
        }
        const [nx, ny] = closestOnSeg(x, y, x1, y1, x2, y2);
        consider(nx, ny, 'near', ent);
        segList.push({ x1, y1, x2, y2, ent, kind: p.segKind[it.i], d: Math.hypot(nx - x, ny - y) });
        if (o.from) {
          const f = perpFoot(o.from[0], o.from[1], x1, y1, x2, y2);
          if (f) consider(f[0], f[1], 'perp', ent);
        }
      } else if (it.k === 1) {
        const e0 = p.arcEnt[it.i];
        if (e0 >= 0 && !src.visible(e0)) continue;
        const ent = e0 >= 0 ? e0 + src.entBase : e0;
        const a = arcAt(p, it.i);
        const full = sweepOf(a.a0, a.a1) >= Math.PI * 2 - 1e-9;
        if (!full) {
          consider(a.cx + a.r * Math.cos(a.a0), a.cy + a.r * Math.sin(a.a0), 'end', ent);
          consider(a.cx + a.r * Math.cos(a.a1), a.cy + a.r * Math.sin(a.a1), 'end', ent);
          const am = a.a0 + sweepOf(a.a0, a.a1) / 2;
          consider(a.cx + a.r * Math.cos(am), a.cy + a.r * Math.sin(am), 'mid', ent);
        }
        // điểm góc phần tư
        for (let q = 0; q < 4; q++) {
          const ang = (q * Math.PI) / 2;
          if (full || angleOnArc(ang, a.a0, a.a1)) consider(a.cx + a.r * Math.cos(ang), a.cy + a.r * Math.sin(ang), 'quad', ent);
        }
        // chạm vào đường tròn → bắt tâm
        const [nx, ny] = closestOnArc(x, y, a);
        const dn = Math.hypot(nx - x, ny - y);
        if (dn <= R && o.enabled.center) {
          const d = Math.hypot(a.cx - x, a.cy - y);
          const score = 0.2 + PRIORITY.center * 0.35 + Math.min(d / (a.r + R), 1) * 0.3;
          if (score < bestScore) {
            bestScore = score;
            best = { x: a.cx, y: a.cy, type: 'center', ent };
          }
        }
        consider(nx, ny, 'near', ent);
        arcList.push({ a, ent, d: dn });
        if (o.from) {
          const ang = Math.atan2(o.from[1] - a.cy, o.from[0] - a.cx);
          for (const t of [ang, ang + Math.PI]) {
            if (angleOnArc(t, a.a0, a.a1)) consider(a.cx + a.r * Math.cos(t), a.cy + a.r * Math.sin(t), 'perp', ent);
          }
          // tiếp tuyến kẻ từ điểm trước tới cung / đường tròn
          const dc = Math.hypot(o.from[0] - a.cx, o.from[1] - a.cy);
          if (dc > a.r * (1 + 1e-9)) {
            const b = Math.acos(a.r / dc);
            for (const t of [ang + b, ang - b]) {
              if (angleOnArc(t, a.a0, a.a1)) consider(a.cx + a.r * Math.cos(t), a.cy + a.r * Math.sin(t), 'tan', ent);
            }
          }
        }
      } else {
        const e0 = p.ptEnt[it.i];
        if (e0 >= 0 && !src.visible(e0)) continue;
        const ent = e0 >= 0 ? e0 + src.entBase : e0;
        const k = p.ptKind[it.i];
        const px = p.pts[2 * it.i], py = p.pts[2 * it.i + 1];
        if (k === PtKind.End) consider(px, py, 'end', ent);
        else if (k === PtKind.Center) consider(px, py, 'center', ent);
        else if (k === PtKind.Node) consider(px, py, 'node', ent);
        else consider(px, py, 'ins', ent);
      }
    }
  }

  if (o.enabled.int) {
    // giao điểm giữa các đối tượng gần nhất
    const S = segList.sort((a, b) => a.d - b.d).slice(0, 40);
    const A = arcList.sort((a, b) => a.d - b.d).slice(0, 40);
    for (let i = 0; i < S.length; i++) {
      const a = S[i];
      for (let j = i + 1; j < S.length; j++) {
        const b = S[j];
        if (a.ent === b.ent && a.kind === 1) continue;
        const q = segSeg(a.x1, a.y1, a.x2, a.y2, b.x1, b.y1, b.x2, b.y2);
        if (q) consider(q[0], q[1], 'int', a.ent);
      }
      for (const c of A) for (const q of segArc(a.x1, a.y1, a.x2, a.y2, c.a)) consider(q[0], q[1], 'int', a.ent);
    }
    for (let i = 0; i < A.length; i++) {
      for (let j = i + 1; j < A.length; j++) {
        for (const q of arcArc(A[i].a, A[j].a)) consider(q[0], q[1], 'int', A[i].ent);
      }
    }
  }
  return best;
}

/** Tìm đối tượng gần (x,y) nhất trong bán kính r (dùng khi chạm để xem thông tin). */
export function pickEntity(space: Space, index: SnapIndex, x: number, y: number, r: number, visible: (e: number) => boolean): number {
  const p = space.prims;
  let best = -1, bestD = r;
  for (const it of index.search(x, y, r)) {
    let ent: number, d: number;
    if (it.k === 0) {
      ent = p.segEnt[it.i];
      const c = closestOnSeg(x, y, p.segs[4 * it.i], p.segs[4 * it.i + 1], p.segs[4 * it.i + 2], p.segs[4 * it.i + 3]);
      d = Math.hypot(c[0] - x, c[1] - y);
    } else if (it.k === 1) {
      ent = p.arcEnt[it.i];
      const c = closestOnArc(x, y, arcAt(p, it.i));
      d = Math.hypot(c[0] - x, c[1] - y);
    } else {
      ent = p.ptEnt[it.i];
      if (p.ptKind[it.i] === PtKind.Center) continue;
      d = Math.hypot(p.pts[2 * it.i] - x, p.pts[2 * it.i + 1] - y);
    }
    if (ent < 0 || !visible(ent)) continue;
    if (d < bestD) {
      bestD = d;
      best = ent;
    }
  }
  return best;
}
