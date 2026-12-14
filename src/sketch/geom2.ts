/**
 * Hình học cho các lệnh mở rộng: CHAMFER, BREAK, JOIN, LENGTHEN, ELLIPSE, SPLINE, DONUT, REVCLOUD,
 * DIVIDE / MEASURE, tìm đường bao kín để HATCH…
 */
import { TAU, angleOnArc, catmullRom, normAngle, pointInPolygon, sweepOf, type Mat } from '../geometry/math';
import type { GItem, Shape } from './model';

type Line = Extract<Shape, { t: 'line' }>;
type ArcS = Extract<Shape, { t: 'arc' }>;
type PlineS = Extract<Shape, { t: 'pline' }>;
type Pt = [number, number];

const EPS = 1e-9;
const near = (ax: number, ay: number, bx: number, by: number, tol: number) => Math.hypot(ax - bx, ay - by) <= tol;

/* ------------------------------ CHAMFER ------------------------------ */

/** Vát góc hai đường thẳng: d1 đo trên đường thứ nhất, d2 trên đường thứ hai (0,0 = nối nhọn). */
export function chamferLines(l1: Line, k1: Pt, l2: Line, k2: Pt, d1: number, d2: number): { l1: Line; l2: Line; c: Line | null } | string {
  const d1x = l1.x2 - l1.x1, d1y = l1.y2 - l1.y1, d2x = l2.x2 - l2.x1, d2y = l2.y2 - l2.y1;
  const den = d1x * d2y - d1y * d2x;
  const L1 = Math.hypot(d1x, d1y), L2 = Math.hypot(d2x, d2y);
  if (!(L1 > 0) || !(L2 > 0) || Math.abs(den) < 1e-9 * L1 * L2) return 'Hai đường thẳng song song, không vát góc được.';
  const t = ((l2.x1 - l1.x1) * d2y - (l2.y1 - l1.y1) * d2x) / den;
  const ix = l1.x1 + t * d1x, iy = l1.y1 + t * d1y;
  const side = (l: Line, k: Pt, L: number) => {
    let ux = (l.x2 - l.x1) / L, uy = (l.y2 - l.y1) / L;
    let sgn = (k[0] - ix) * ux + (k[1] - iy) * uy;
    if (Math.abs(sgn) < 1e-9 * L) sgn = ((l.x1 + l.x2) / 2 - ix) * ux + ((l.y1 + l.y2) / 2 - iy) * uy;
    if (sgn < 0) { ux = -ux; uy = -uy; }
    const a = (l.x1 - ix) * ux + (l.y1 - iy) * uy, b = (l.x2 - ix) * ux + (l.y2 - iy) * uy;
    return { ux, uy, far: Math.max(a, b), fx: a >= b ? l.x1 : l.x2, fy: a >= b ? l.y1 : l.y2 };
  };
  const s1 = side(l1, k1, L1), s2 = side(l2, k2, L2);
  if (!(s1.far > 0) || !(s2.far > 0)) return 'Không vát góc được ở phía đã nhấp.';
  if (!(d1 < s1.far - EPS) || !(d2 < s2.far - EPS)) return 'Khoảng vát quá lớn so với hai đường thẳng.';
  const ax = ix + s1.ux * d1, ay = iy + s1.uy * d1, bx = ix + s2.ux * d2, by = iy + s2.uy * d2;
  return {
    l1: { t: 'line', x1: s1.fx, y1: s1.fy, x2: ax, y2: ay },
    l2: { t: 'line', x1: bx, y1: by, x2: s2.fx, y2: s2.fy },
    c: d1 > 0 || d2 > 0 ? { t: 'line', x1: ax, y1: ay, x2: bx, y2: by } : null,
  };
}

/* ------------------------------ đường đi (độ dài, điểm theo độ dài) ------------------------------ */

export interface Path { len: number; closed: boolean; at(d: number): Pt; param(x: number, y: number): number }

/** Đường đi của line / arc / circle / pline: tổng độ dài, điểm tại quãng đường d, và quãng đường của điểm gần (x,y) nhất. */
export function pathOf(s: Shape): Path | null {
  if (s.t === 'line') {
    const L = Math.hypot(s.x2 - s.x1, s.y2 - s.y1);
    if (!(L > 0)) return null;
    return {
      len: L, closed: false,
      at: (d) => [s.x1 + ((s.x2 - s.x1) * d) / L, s.y1 + ((s.y2 - s.y1) * d) / L],
      param: (x, y) => Math.max(0, Math.min(L, ((x - s.x1) * (s.x2 - s.x1) + (y - s.y1) * (s.y2 - s.y1)) / L)),
    };
  }
  if (s.t === 'arc' || s.t === 'circle') {
    const a0 = s.t === 'arc' ? s.a0 : 0;
    const sw = s.t === 'arc' ? sweepOf(s.a0, s.a1) : TAU;
    return {
      len: s.r * sw, closed: s.t === 'circle',
      at: (d) => { const a = a0 + d / s.r; return [s.cx + s.r * Math.cos(a), s.cy + s.r * Math.sin(a)]; },
      param: (x, y) => {
        const da = normAngle(Math.atan2(y - s.cy, x - s.cx) - a0);
        if (da <= sw) return da * s.r;
        // ngoài cung: lấy đầu gần hơn
        return da - sw < TAU - da ? sw * s.r : 0;
      },
    };
  }
  if (s.t === 'pline') {
    const p = s.pts, n = p.length / 2;
    const m = s.closed ? n : n - 1;
    if (m < 1) return null;
    const acc: number[] = [0];
    for (let i = 0; i < m; i++) {
      const j = (i + 1) % n;
      acc.push(acc[i] + Math.hypot(p[2 * j] - p[2 * i], p[2 * j + 1] - p[2 * i + 1]));
    }
    const len = acc[m];
    if (!(len > 0)) return null;
    return {
      len, closed: s.closed,
      at: (d) => {
        d = Math.max(0, Math.min(len, d));
        let i = 0;
        while (i < m - 1 && acc[i + 1] < d) i++;
        const j = (i + 1) % n, L = acc[i + 1] - acc[i] || 1, t = (d - acc[i]) / L;
        return [p[2 * i] + (p[2 * j] - p[2 * i]) * t, p[2 * i + 1] + (p[2 * j + 1] - p[2 * i + 1]) * t];
      },
      param: (x, y) => {
        let best = 0, bd = Infinity;
        for (let i = 0; i < m; i++) {
          const j = (i + 1) % n;
          const dx = p[2 * j] - p[2 * i], dy = p[2 * j + 1] - p[2 * i + 1];
          const L2 = dx * dx + dy * dy;
          const t = L2 > 0 ? Math.max(0, Math.min(1, ((x - p[2 * i]) * dx + (y - p[2 * i + 1]) * dy) / L2)) : 0;
          const d = Math.hypot(x - (p[2 * i] + dx * t), y - (p[2 * i + 1] + dy * t));
          if (d < bd) { bd = d; best = acc[i] + Math.sqrt(L2) * t; }
        }
        return best;
      },
    };
  }
  return null;
}

/** Phần đường đi từ quãng đường a tới b (a < b) – cùng loại với đối tượng gốc. */
function subPath(s: Shape, a: number, b: number): Shape | null {
  const P = pathOf(s);
  if (!P || !(b - a > P.len * 1e-9)) return null;
  if (s.t === 'line') { const p = P.at(a), q = P.at(b); return { t: 'line', x1: p[0], y1: p[1], x2: q[0], y2: q[1] }; }
  if (s.t === 'arc' || s.t === 'circle') {
    const a0 = s.t === 'arc' ? s.a0 : 0;
    return { t: 'arc', cx: s.cx, cy: s.cy, r: s.r, a0: normAngle(a0 + a / s.r), a1: normAngle(a0 + b / s.r) };
  }
  if (s.t === 'pline') {
    const p = s.pts, n = p.length / 2, m = s.closed ? n : n - 1;
    const pts: number[] = [...P.at(a)];
    let acc = 0;
    for (let i = 0; i < m; i++) {
      const j = (i + 1) % n;
      acc += Math.hypot(p[2 * j] - p[2 * i], p[2 * j + 1] - p[2 * i + 1]);
      if (acc > a + P.len * 1e-9 && acc < b - P.len * 1e-9) pts.push(p[2 * j], p[2 * j + 1]);
    }
    pts.push(...P.at(b));
    return pts.length === 4 ? { t: 'line', x1: pts[0], y1: pts[1], x2: pts[2], y2: pts[3] } : { t: 'pline', pts, closed: false };
  }
  return null;
}

/* ------------------------------ BREAK ------------------------------ */

/** Cắt bỏ phần nằm giữa hai điểm (hai điểm trùng nhau = tách làm đôi tại điểm đó). */
export function breakShape(s: Shape, ax: number, ay: number, bx: number, by: number): Shape[] | null {
  const P = pathOf(s);
  if (!P) return null;
  let a = P.param(ax, ay), b = P.param(bx, by);
  const tol = P.len * 1e-9;
  if (P.closed) {
    if (Math.abs(a - b) <= tol) return null; // đường kín phải có hai điểm khác nhau
    // bỏ phần đi ngược chiều kim đồng hồ từ a tới b, giữ phần từ b vòng về a
    if (s.t === 'circle') {
      return [{ t: 'arc', cx: s.cx, cy: s.cy, r: s.r, a0: normAngle(b / s.r), a1: normAngle(a / s.r) }];
    }
    const pl = s as PlineS;
    // mở polyline kín tại b rồi lấy đoạn tới a
    const open: PlineS = { t: 'pline', pts: rotateStart(pl, b), closed: false };
    const Q = pathOf(open)!;
    const keep = a > b ? a - b : P.len - b + a;
    const r = subPath(open, 0, keep);
    void Q;
    return r ? [r] : null;
  }
  if (a > b) [a, b] = [b, a];
  const out: Shape[] = [];
  const left = subPath(s, 0, a), right = subPath(s, b, P.len);
  if (left) out.push(left);
  if (right) out.push(right);
  if (!left && !right) return null;
  if (left && right && Math.abs(a - b) <= tol && out.length < 2) return null;
  return out;
}

/** Danh sách đỉnh của polyline kín, bắt đầu lại từ điểm ở quãng đường d (lặp lại điểm đó ở cuối). */
function rotateStart(pl: PlineS, d: number): number[] {
  const P = pathOf(pl)!;
  const p = pl.pts, n = p.length / 2;
  const start = P.at(d);
  const pts: number[] = [...start];
  let acc = 0;
  const lens: number[] = [];
  for (let i = 0; i < n; i++) { const j = (i + 1) % n; lens.push(Math.hypot(p[2 * j] - p[2 * i], p[2 * j + 1] - p[2 * i + 1])); }
  let k = 0;
  while (k < n && acc + lens[k] <= d + P.len * 1e-9) { acc += lens[k]; k++; }
  // k = cạnh chứa điểm bắt đầu; đi tiếp các đỉnh k+1, k+2, … vòng về k
  for (let i = 1; i <= n; i++) {
    const v = (k + i) % n;
    if (!near(pts[pts.length - 2], pts[pts.length - 1], p[2 * v], p[2 * v + 1], P.len * 1e-9)) pts.push(p[2 * v], p[2 * v + 1]);
  }
  if (!near(pts[pts.length - 2], pts[pts.length - 1], start[0], start[1], P.len * 1e-9)) pts.push(start[0], start[1]);
  return pts;
}

/* ------------------------------ LENGTHEN ------------------------------ */

/** Đổi độ dài line / arc ở đầu gần (px,py). mode: 'de' thêm bớt, 't' tổng, 'p' phần trăm. */
export function lengthenShape(s: Shape, px: number, py: number, mode: 'de' | 't' | 'p', val: number): Shape | string {
  const P = pathOf(s);
  if (!P || (s.t !== 'line' && s.t !== 'arc')) return 'Chỉ đổi độ dài được cho đường thẳng và cung tròn.';
  const want = mode === 'de' ? P.len + val : mode === 't' ? val : (P.len * val) / 100;
  if (!(want > 0)) return 'Độ dài mới phải lớn hơn 0.';
  const atEnd = P.param(px, py) > P.len / 2;
  if (s.t === 'line') {
    const ux = (s.x2 - s.x1) / P.len, uy = (s.y2 - s.y1) / P.len;
    return atEnd
      ? { ...s, x2: s.x1 + ux * want, y2: s.y1 + uy * want }
      : { ...s, x1: s.x2 - ux * want, y1: s.y2 - uy * want };
  }
  const sw = want / s.r;
  if (sw >= TAU - 1e-9) return 'Cung dài quá một vòng tròn.';
  return atEnd ? { ...s, a1: normAngle(s.a0 + sw) } : { ...s, a0: normAngle(s.a1 - sw) };
}

/* ------------------------------ EXTEND cho cung ------------------------------ */

/** Kéo dài đầu cung gần (px,py) tới giao điểm gần nhất với các nét biên. */
export function extendArc(s: ArcS, px: number, py: number, hits: Pt[]): ArcS | null {
  const sw = sweepOf(s.a0, s.a1);
  const atEnd = normAngle(Math.atan2(py - s.cy, px - s.cx) - s.a0) > sw / 2;
  let best = Infinity;
  for (const h of hits) {
    if (Math.abs(Math.hypot(h[0] - s.cx, h[1] - s.cy) - s.r) > s.r * 1e-6) continue;
    const a = Math.atan2(h[1] - s.cy, h[0] - s.cx);
    if (angleOnArc(a, s.a0, s.a1, 1e-7)) continue;
    // góc phải quay thêm từ đầu đang kéo
    const d = atEnd ? normAngle(a - s.a1) : normAngle(s.a0 - a);
    if (d > 1e-9 && d < best && d < TAU - sw - 1e-9) best = d;
  }
  if (!isFinite(best)) return null;
  return atEnd ? { ...s, a1: normAngle(s.a1 + best) } : { ...s, a0: normAngle(s.a0 - best) };
}

/* ------------------------------ JOIN ------------------------------ */

/** Nối các đối tượng: đường thẳng thẳng hàng → một đường; cung cùng tâm cùng bán kính → một cung; line / pline chạm đầu nhau → polyline. */
export function joinShapes(list: Shape[], tol: number): { out: Shape[]; joined: number } {
  let work = list.slice();
  let joined = 0;
  // 1) đường thẳng thẳng hàng, chạm hoặc chồng nhau
  for (let changed = true; changed;) {
    changed = false;
    outer: for (let i = 0; i < work.length; i++) {
      const a = work[i];
      if (a.t !== 'line') continue;
      const L = Math.hypot(a.x2 - a.x1, a.y2 - a.y1);
      if (!(L > 0)) continue;
      const ux = (a.x2 - a.x1) / L, uy = (a.y2 - a.y1) / L;
      for (let j = i + 1; j < work.length; j++) {
        const b = work[j];
        if (b.t !== 'line') continue;
        const off = (x: number, y: number) => Math.abs((x - a.x1) * uy - (y - a.y1) * ux);
        if (off(b.x1, b.y1) > tol || off(b.x2, b.y2) > tol) continue;
        const t1 = (b.x1 - a.x1) * ux + (b.y1 - a.y1) * uy, t2 = (b.x2 - a.x1) * ux + (b.y2 - a.y1) * uy;
        const lo = Math.min(t1, t2), hi = Math.max(t1, t2);
        if (lo > L + tol || hi < -tol) continue;
        const s0 = Math.min(0, lo), s1 = Math.max(L, hi);
        work[i] = { t: 'line', x1: a.x1 + ux * s0, y1: a.y1 + uy * s0, x2: a.x1 + ux * s1, y2: a.y1 + uy * s1 };
        work.splice(j, 1);
        joined++;
        changed = true;
        break outer;
      }
    }
  }
  // 2) cung cùng tâm, cùng bán kính, chạm đầu nhau
  for (let changed = true; changed;) {
    changed = false;
    outer2: for (let i = 0; i < work.length; i++) {
      const a = work[i];
      if (a.t !== 'arc') continue;
      for (let j = i + 1; j < work.length; j++) {
        const b = work[j];
        if (b.t !== 'arc' || !near(a.cx, a.cy, b.cx, b.cy, tol) || Math.abs(a.r - b.r) > tol) continue;
        const e = tol / a.r + 1e-9;
        let m: Shape | null = null;
        if (Math.abs(normAngle(a.a1 - b.a0)) < e || Math.abs(normAngle(a.a1 - b.a0) - TAU) < e) m = { ...a, a1: b.a1 };
        else if (Math.abs(normAngle(b.a1 - a.a0)) < e || Math.abs(normAngle(b.a1 - a.a0) - TAU) < e) m = { ...a, a0: b.a0 };
        if (!m) continue;
        const mm = m as ArcS;
        if (Math.abs(normAngle(mm.a1 - mm.a0)) < e) m = { t: 'circle', cx: a.cx, cy: a.cy, r: a.r };
        work[i] = m;
        work.splice(j, 1);
        joined++;
        changed = true;
        break outer2;
      }
    }
  }
  // 3) line / pline hở chạm đầu nhau → polyline
  const chains: { pts: number[]; n: number }[] = [];
  const rest: Shape[] = [];
  for (const s of work) {
    if (s.t === 'line') chains.push({ pts: [s.x1, s.y1, s.x2, s.y2], n: 1 });
    else if (s.t === 'pline' && !s.closed) chains.push({ pts: s.pts.slice(), n: 1 });
    else rest.push(s);
  }
  for (let changed = true; changed;) {
    changed = false;
    outer3: for (let i = 0; i < chains.length; i++) {
      for (let j = i + 1; j < chains.length; j++) {
        const a = chains[i].pts, b = chains[j].pts;
        const ae = [a[a.length - 2], a[a.length - 1]], as = [a[0], a[1]];
        const be = [b[b.length - 2], b[b.length - 1]], bs = [b[0], b[1]];
        let m: number[] | null = null;
        if (near(ae[0], ae[1], bs[0], bs[1], tol)) m = [...a, ...b.slice(2)];
        else if (near(ae[0], ae[1], be[0], be[1], tol)) m = [...a, ...revPts(b).slice(2)];
        else if (near(as[0], as[1], be[0], be[1], tol)) m = [...b, ...a.slice(2)];
        else if (near(as[0], as[1], bs[0], bs[1], tol)) m = [...revPts(b), ...a.slice(2)];
        if (!m) continue;
        chains[i] = { pts: m, n: chains[i].n + chains[j].n };
        chains.splice(j, 1);
        joined++;
        changed = true;
        break outer3;
      }
    }
  }
  const out: Shape[] = rest;
  for (const c of chains) {
    const p = c.pts;
    if (p.length === 4) { out.push({ t: 'line', x1: p[0], y1: p[1], x2: p[2], y2: p[3] }); continue; }
    const closed = p.length >= 8 && near(p[0], p[1], p[p.length - 2], p[p.length - 1], tol);
    out.push({ t: 'pline', pts: closed ? p.slice(0, -2) : p, closed });
  }
  return { out, joined };
}

function revPts(p: number[]): number[] {
  const o: number[] = [];
  for (let i = p.length - 2; i >= 0; i -= 2) o.push(p[i], p[i + 1]);
  return o;
}

export const reversePline = (s: PlineS): PlineS => ({ ...s, pts: revPts(s.pts) });

/* ------------------------------ hình vẽ mới ------------------------------ */

/** Ellipse (xấp xỉ bằng polyline kín): tâm, đầu trục thứ nhất, nửa trục thứ hai. */
export function ellipseShape(cx: number, cy: number, ax: number, ay: number, b: number, n = 96): Shape | null {
  const a = Math.hypot(ax - cx, ay - cy);
  if (!(a > 0) || !(b > 0)) return null;
  const ux = (ax - cx) / a, uy = (ay - cy) / a;
  const pts: number[] = [];
  for (let i = 0; i < n; i++) {
    const t = (i / n) * TAU, c = Math.cos(t) * a, s = Math.sin(t) * b;
    pts.push(cx + c * ux - s * uy, cy + c * uy + s * ux);
  }
  return { t: 'pline', pts, closed: true };
}

/** Spline đi qua các điểm (xấp xỉ bằng polyline mịn). */
export function splineShape(fit: number[], closed = false): Shape | null {
  const n = fit.length / 2;
  if (n < 2) return null;
  if (n === 2) return { t: 'line', x1: fit[0], y1: fit[1], x2: fit[2], y2: fit[3] };
  if (closed) {
    // lặp lại điểm đầu / cuối để đường cong khép trơn
    const ext = [fit[2 * n - 2], fit[2 * n - 1], ...fit, fit[0], fit[1], fit[2], fit[3]];
    const all = catmullRom(ext, 16);
    return { t: 'pline', pts: all.slice(32, 32 + n * 32), closed: true };
  }
  return { t: 'pline', pts: catmullRom(fit, 16), closed: false };
}

/** Điểm (POINT) vẽ thành dấu cộng nhỏ. */
export function pointShape(x: number, y: number, size: number): Shape {
  const h = size / 2;
  return { t: 'group', name: 'POINT', items: [{ s: { t: 'line', x1: x - h, y1: y, x2: x + h, y2: y } }, { s: { t: 'line', x1: x, y1: y - h, x2: x, y2: y + h } }] };
}

/** Vành khuyên tô đặc (DONUT): bán kính trong ri (có thể 0), bán kính ngoài ro. */
export function donutShape(cx: number, cy: number, ri: number, ro: number, n = 64): Shape | null {
  if (!(ro > 0) || ri < 0 || ri >= ro) return null;
  const pts: number[] = [];
  for (let i = 0; i < n; i++) {
    const a0 = (i / n) * TAU, a1 = ((i + 1) / n) * TAU;
    const c0 = Math.cos(a0), s0 = Math.sin(a0), c1 = Math.cos(a1), s1 = Math.sin(a1);
    if (ri > 0) {
      pts.push(cx + ri * c0, cy + ri * s0, cx + ro * c0, cy + ro * s0, cx + ro * c1, cy + ro * s1);
      pts.push(cx + ri * c0, cy + ri * s0, cx + ro * c1, cy + ro * s1, cx + ri * c1, cy + ri * s1);
    } else pts.push(cx, cy, cx + ro * c0, cy + ro * s0, cx + ro * c1, cy + ro * s1);
  }
  const items: GItem[] = [{ s: { t: 'fill', pts } }, { s: { t: 'circle', cx, cy, r: ro } }];
  if (ri > 0) items.push({ s: { t: 'circle', cx, cy, r: ri } });
  return { t: 'group', name: 'DONUT', items };
}

/** Đám mây ghi chú sửa đổi (REVCLOUD) quanh một đa giác kín: các cung phồng ra ngoài. */
export function revcloudShape(loop: number[], arcLen: number): Shape | null {
  const n = loop.length / 2;
  if (n < 3 || !(arcLen > 0)) return null;
  // chiều dương (ngược kim đồng hồ) để cung phồng ra ngoài
  let area = 0;
  for (let i = 0; i < n; i++) { const j = (i + 1) % n; area += loop[2 * i] * loop[2 * j + 1] - loop[2 * j] * loop[2 * i + 1]; }
  const pts = area < 0 ? revPts(loop) : loop;
  const items: GItem[] = [];
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const x1 = pts[2 * i], y1 = pts[2 * i + 1], x2 = pts[2 * j], y2 = pts[2 * j + 1];
    const L = Math.hypot(x2 - x1, y2 - y1);
    if (!(L > 0)) continue;
    const k = Math.max(1, Math.round(L / arcLen));
    for (let q = 0; q < k; q++) {
      const ax = x1 + ((x2 - x1) * q) / k, ay = y1 + ((y2 - y1) * q) / k;
      const bx = x1 + ((x2 - x1) * (q + 1)) / k, by = y1 + ((y2 - y1) * (q + 1)) / k;
      // nửa đường tròn hơi dẹt: tâm lùi vào trong một chút
      const mx = (ax + bx) / 2, my = (ay + by) / 2, h = Math.hypot(bx - ax, by - ay) / 2;
      const nx = -(by - ay) / (2 * h), ny = (bx - ax) / (2 * h); // pháp tuyến hướng vào trong (đa giác ngược kim đồng hồ)
      const cx = mx + nx * h * 0.35, cy = my + ny * h * 0.35;
      const r = Math.hypot(ax - cx, ay - cy);
      items.push({ s: { t: 'arc', cx, cy, r, a0: normAngle(Math.atan2(ay - cy, ax - cx)), a1: normAngle(Math.atan2(by - cy, bx - cx)) } });
    }
  }
  return items.length ? { t: 'group', name: 'REVCLOUD', items } : null;
}

/** Đường tròn qua 3 điểm. */
export function circle3(x1: number, y1: number, x2: number, y2: number, x3: number, y3: number): Shape | null {
  const d = 2 * (x1 * (y2 - y3) + x2 * (y3 - y1) + x3 * (y1 - y2));
  if (Math.abs(d) < 1e-12) return null;
  const s1 = x1 * x1 + y1 * y1, s2 = x2 * x2 + y2 * y2, s3 = x3 * x3 + y3 * y3;
  const cx = (s1 * (y2 - y3) + s2 * (y3 - y1) + s3 * (y1 - y2)) / d;
  const cy = (s1 * (x3 - x2) + s2 * (x1 - x3) + s3 * (x2 - x1)) / d;
  return { t: 'circle', cx, cy, r: Math.hypot(x1 - cx, y1 - cy) };
}

/** Cung ngược chiều kim đồng hồ: tâm, điểm đầu, điểm cuối (lấy hướng). */
export function arcCSE(cx: number, cy: number, sx: number, sy: number, ex: number, ey: number): Shape | null {
  const r = Math.hypot(sx - cx, sy - cy);
  if (!(r > 0)) return null;
  const a0 = normAngle(Math.atan2(sy - cy, sx - cx)), a1 = normAngle(Math.atan2(ey - cy, ex - cx));
  if (Math.abs(a0 - a1) < 1e-12) return null;
  return { t: 'arc', cx, cy, r, a0, a1 };
}

/** Ma trận ALIGN: đưa s1 → d1 và hướng s1s2 → d1d2 (scale = co giãn theo tỉ lệ hai đoạn). */
export function alignMat(s1: Pt, d1: Pt, s2: Pt | null, d2: Pt | null, scale: boolean): Mat {
  if (!s2 || !d2) return { a: 1, b: 0, c: 0, d: 1, e: d1[0] - s1[0], f: d1[1] - s1[1] };
  const ang = Math.atan2(d2[1] - d1[1], d2[0] - d1[0]) - Math.atan2(s2[1] - s1[1], s2[0] - s1[0]);
  const ls = Math.hypot(s2[0] - s1[0], s2[1] - s1[1]);
  const k = scale && ls > 0 ? Math.hypot(d2[0] - d1[0], d2[1] - d1[1]) / ls : 1;
  const c = Math.cos(ang) * k, s = Math.sin(ang) * k;
  return { a: c, b: s, c: -s, d: c, e: d1[0] - (c * s1[0] - s * s1[1]), f: d1[1] - (s * s1[0] + c * s1[1]) };
}

/* ------------------------------ đường bao kín quanh một điểm (HATCH) ------------------------------ */

/**
 * Tìm vùng kín nhỏ nhất chứa (x,y), tạo bởi các đoạn thẳng `segs` (x1,y1,x2,y2,…) – có thể cắt nhau, không cần nối sẵn.
 * Trả về đường bao (x,y,…) và các đảo bên trong, hoặc null nếu điểm nằm ở vùng hở.
 */
export function boundaryAt(x: number, y: number, segs: number[], tol: number): { loop: number[]; holes: number[][] } | null {
  const m = segs.length / 4;
  if (!m || m > 20000) return null;
  // 1) tách các đoạn tại mọi giao điểm
  const cuts: number[][] = Array.from({ length: m }, () => [0, 1]);
  const bb = (i: number) => [Math.min(segs[4 * i], segs[4 * i + 2]), Math.min(segs[4 * i + 1], segs[4 * i + 3]), Math.max(segs[4 * i], segs[4 * i + 2]), Math.max(segs[4 * i + 1], segs[4 * i + 3])];
  const boxes = Array.from({ length: m }, (_, i) => bb(i));
  const order = Array.from({ length: m }, (_, i) => i).sort((a, b) => boxes[a][0] - boxes[b][0]);
  for (let oi = 0; oi < m; oi++) {
    const i = order[oi], A = boxes[i];
    const ax = segs[4 * i], ay = segs[4 * i + 1], adx = segs[4 * i + 2] - ax, ady = segs[4 * i + 3] - ay;
    const al2 = adx * adx + ady * ady;
    if (!(al2 > 0)) continue;
    for (let oj = oi + 1; oj < m; oj++) {
      const j = order[oj], B = boxes[j];
      if (B[0] > A[2] + tol) break;
      if (B[1] > A[3] + tol || B[3] < A[1] - tol) continue;
      const bx = segs[4 * j], by = segs[4 * j + 1], bdx = segs[4 * j + 2] - bx, bdy = segs[4 * j + 3] - by;
      const bl2 = bdx * bdx + bdy * bdy;
      if (!(bl2 > 0)) continue;
      const den = adx * bdy - ady * bdx;
      const ta = tol / Math.sqrt(al2), tb = tol / Math.sqrt(bl2);
      if (Math.abs(den) > 1e-12 * Math.sqrt(al2 * bl2)) {
        const t = ((bx - ax) * bdy - (by - ay) * bdx) / den, u = ((bx - ax) * ady - (by - ay) * adx) / den;
        if (t >= -ta && t <= 1 + ta && u >= -tb && u <= 1 + tb) {
          cuts[i].push(Math.max(0, Math.min(1, t)));
          cuts[j].push(Math.max(0, Math.min(1, u)));
        }
      } else {
        // song song: đầu mút của đoạn này nằm trên đoạn kia (chồng nhau)
        const on = (px: number, py: number, ox: number, oy: number, dx: number, dy: number, l2: number, list: number[]) => {
          const t = ((px - ox) * dx + (py - oy) * dy) / l2;
          if (t > 0 && t < 1 && Math.abs((px - ox) * dy - (py - oy) * dx) / Math.sqrt(l2) <= tol) list.push(t);
        };
        on(bx, by, ax, ay, adx, ady, al2, cuts[i]); on(bx + bdx, by + bdy, ax, ay, adx, ady, al2, cuts[i]);
        on(ax, ay, bx, by, bdx, bdy, bl2, cuts[j]); on(ax + adx, ay + ady, bx, by, bdx, bdy, bl2, cuts[j]);
      }
    }
  }
  // 2) đồ thị: gộp các đỉnh trùng nhau (trong dung sai)
  const vx: number[] = [], vy: number[] = [];
  const cell = Math.max(tol * 4, 1e-9);
  const grid = new Map<string, number[]>();
  const vid = (px: number, py: number): number => {
    const gx = Math.floor(px / cell), gy = Math.floor(py / cell);
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
      for (const k of grid.get(`${gx + dx},${gy + dy}`) ?? []) if (near(vx[k], vy[k], px, py, tol)) return k;
    }
    const k = vx.length;
    vx.push(px); vy.push(py);
    const key = `${gx},${gy}`;
    const g = grid.get(key);
    if (g) g.push(k); else grid.set(key, [k]);
    return k;
  };
  const adj: Set<number>[] = [];
  const link = (a: number, b: number) => {
    if (a === b) return;
    (adj[a] ??= new Set()).add(b);
    (adj[b] ??= new Set()).add(a);
  };
  for (let i = 0; i < m; i++) {
    const c = cuts[i].sort((p, q) => p - q);
    const ax = segs[4 * i], ay = segs[4 * i + 1], dx = segs[4 * i + 2] - ax, dy = segs[4 * i + 3] - ay;
    let prev = vid(ax + dx * c[0], ay + dy * c[0]);
    for (let k = 1; k < c.length; k++) {
      if (c[k] - c[k - 1] < 1e-12) continue;
      const cur = vid(ax + dx * c[k], ay + dy * c[k]);
      link(prev, cur);
      prev = cur;
    }
  }
  // 3) bỏ dần các đỉnh treo (bậc 1) – chúng không tạo vùng kín
  const deg = (v: number) => adj[v]?.size ?? 0;
  const stack: number[] = [];
  for (let v = 0; v < vx.length; v++) if (deg(v) === 1) stack.push(v);
  while (stack.length) {
    const v = stack.pop()!;
    if (deg(v) !== 1) continue;
    const w = [...adj[v]][0];
    adj[v].clear();
    adj[w].delete(v);
    if (deg(w) === 1) stack.push(w);
  }
  // 4) cạnh gần nhất bên phải điểm (tia ngang)
  let bestT = Infinity, ea = -1, eb = -1;
  for (let a = 0; a < vx.length; a++) {
    if (!adj[a]) continue;
    for (const b of adj[a]) {
      if (b < a) continue;
      const y1 = vy[a], y2 = vy[b];
      if ((y1 <= y && y2 > y) || (y2 <= y && y1 > y)) {
        const xi = vx[a] + ((y - y1) / (y2 - y1)) * (vx[b] - vx[a]);
        if (xi > x && xi - x < bestT) { bestT = xi - x; ea = a; eb = b; }
      }
    }
  }
  if (ea < 0) return null;
  // đi theo cạnh sao cho điểm nằm bên trái hướng đi (vùng kín đi ngược kim đồng hồ): cạnh cắt tia bên phải phải đi lên
  let from = vy[ea] < vy[eb] ? ea : eb, to = from === ea ? eb : ea;
  const start = from, startTo = to;
  const loop: number[] = [];
  for (let guard = 0; guard < vx.length * 4 + 16; guard++) {
    loop.push(vx[from], vy[from]);
    // tại `to`: chọn cạnh kế rẽ trái nhiều nhất (góc nhỏ nhất tính ngược kim đồng hồ từ hướng quay lại)
    const back = Math.atan2(vy[from] - vy[to], vx[from] - vx[to]);
    let best = -1, bestA = Infinity;
    for (const w of adj[to]) {
      if (w === from && adj[to].size > 1) continue;
      const a = normAngle(back - Math.atan2(vy[w] - vy[to], vx[w] - vx[to]));
      const aa = a < 1e-12 ? TAU : a;
      if (aa < bestA) { bestA = aa; best = w; }
    }
    if (best < 0) return null;
    from = to; to = best;
    if (from === start && to === startTo) break;
    if (guard === vx.length * 4 + 15) return null;
  }
  if (loop.length < 6) return null;
  let area = 0;
  const n = loop.length / 2;
  for (let i = 0; i < n; i++) { const j = (i + 1) % n; area += loop[2 * i] * loop[2 * j + 1] - loop[2 * j] * loop[2 * i + 1]; }
  if (!(area > 0) || !pointInPolygon(x, y, loop)) return null;
  // 5) các "đảo" nằm trọn bên trong: thành phần liên thông không chạm đường bao
  const onLoop = new Set<number>();
  for (let i = 0; i < n; i++) onLoop.add(vid(loop[2 * i], loop[2 * i + 1]));
  const seen = new Uint8Array(vx.length);
  const comps: number[][] = [];
  for (let v = 0; v < vx.length; v++) {
    if (seen[v] || deg(v) < 2 || onLoop.has(v)) continue;
    const comp: number[] = [];
    let touches = false;
    const st = [v];
    seen[v] = 1;
    while (st.length) {
      const u = st.pop()!;
      comp.push(u);
      for (const w of adj[u]) {
        if (onLoop.has(w)) { touches = true; continue; }
        if (!seen[w]) { seen[w] = 1; st.push(w); }
      }
    }
    if (!touches && pointInPolygon(vx[comp[0]], vy[comp[0]], loop)) comps.push(comp);
  }
  const holes: number[][] = [];
  const outline = (comp: number[]): number[] | null => {
    let s0 = comp[0];
    for (const u of comp) if (vx[u] < vx[s0] || (vx[u] === vx[s0] && vy[u] < vy[s0])) s0 = u;
    const pick = (to: number, back: number, from: number) => {
      let best = -1, bestA = Infinity;
      for (const w of adj[to]) {
        if (w === from && adj[to].size > 1) continue;
        const a = normAngle(back - Math.atan2(vy[w] - vy[to], vx[w] - vx[to]));
        const aa = a < 1e-12 ? TAU : a;
        if (aa < bestA) { bestA = aa; best = w; }
      }
      return best;
    };
    const first = pick(s0, Math.PI, -1);
    if (first < 0) return null;
    const out: number[] = [];
    let a = s0, b = first;
    for (let g = 0; g < comp.length * 4 + 16; g++) {
      out.push(vx[a], vy[a]);
      const nx = pick(b, Math.atan2(vy[a] - vy[b], vx[a] - vx[b]), a);
      if (nx < 0) return null;
      a = b; b = nx;
      if (a === s0 && b === first) return out.length >= 6 ? out : null;
    }
    return null;
  };
  const size = (c: number[]) => { let a = Infinity, b = -Infinity; for (const u of c) { a = Math.min(a, vx[u]); b = Math.max(b, vx[u]); } return b - a; };
  comps.sort((p, q) => size(q) - size(p));
  for (const c of comps) {
    if (holes.some((h) => pointInPolygon(vx[c[0]], vy[c[0]], h))) continue;
    const o = outline(c);
    if (o && !pointInPolygon(x, y, o)) holes.push(o);
  }
  return { loop, holes };
}
