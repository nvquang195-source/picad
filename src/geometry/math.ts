/** Hàm hình học cơ bản. Mọi phép tính dùng số thực double. */

export const TAU = Math.PI * 2;

/** Ma trận affine 2D: x' = a*x + c*y + e ; y' = b*x + d*y + f */
export interface Mat {
  a: number; b: number; c: number; d: number; e: number; f: number;
}

export const IDENTITY: Mat = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };

/** m1 ∘ m2 : áp dụng m2 trước rồi m1. */
export function mul(m1: Mat, m2: Mat): Mat {
  return {
    a: m1.a * m2.a + m1.c * m2.b,
    b: m1.b * m2.a + m1.d * m2.b,
    c: m1.a * m2.c + m1.c * m2.d,
    d: m1.b * m2.c + m1.d * m2.d,
    e: m1.a * m2.e + m1.c * m2.f + m1.e,
    f: m1.b * m2.e + m1.d * m2.f + m1.f,
  };
}

export const translate = (x: number, y: number): Mat => ({ a: 1, b: 0, c: 0, d: 1, e: x, f: y });
export const scale = (sx: number, sy: number): Mat => ({ a: sx, b: 0, c: 0, d: sy, e: 0, f: 0 });
export function rotate(t: number): Mat {
  const c = Math.cos(t), s = Math.sin(t);
  return { a: c, b: s, c: -s, d: c, e: 0, f: 0 };
}

export const det = (m: Mat) => m.a * m.d - m.b * m.c;

export function apply(m: Mat, x: number, y: number): [number, number] {
  return [m.a * x + m.c * y + m.e, m.b * x + m.d * y + m.f];
}

export function applyVec(m: Mat, x: number, y: number): [number, number] {
  return [m.a * x + m.c * y, m.b * x + m.d * y];
}

/** Ma trận có phải phép đồng dạng (giữ hình tròn là hình tròn) không. */
export function isSimilarity(m: Mat): boolean {
  const l1 = Math.hypot(m.a, m.b), l2 = Math.hypot(m.c, m.d);
  if (l1 === 0 || l2 === 0) return false;
  const dot = (m.a * m.c + m.b * m.d) / (l1 * l2);
  return Math.abs(l1 - l2) <= 1e-9 * Math.max(l1, l2) && Math.abs(dot) < 1e-9;
}

/** Hệ số tỉ lệ trung bình của ma trận. */
export const scaleOf = (m: Mat) => Math.sqrt(Math.abs(det(m)));

/**
 * Ma trận hệ toạ độ đối tượng (OCS) → hệ toạ độ thế giới (WCS) chiếu lên mặt XY,
 * theo "arbitrary axis algorithm" của AutoCAD. Chỉ quan tâm trường hợp pháp tuyến
 * gần trục Z (bản vẽ 2D); pháp tuyến (0,0,-1) làm lật trục X.
 */
export function ocsMatrix(ext?: { x: number; y: number; z: number } | null): Mat {
  if (!ext) return IDENTITY;
  const len = Math.hypot(ext.x, ext.y, ext.z);
  if (!(len > 0)) return IDENTITY;
  const nx = ext.x / len, ny = ext.y / len, nz = ext.z / len;
  if (Math.abs(nx) < 1e-9 && Math.abs(ny) < 1e-9) return nz >= 0 ? IDENTITY : { a: -1, b: 0, c: 0, d: 1, e: 0, f: 0 };
  let ax: number, ay: number, az: number;
  if (Math.abs(nx) < 1 / 64 && Math.abs(ny) < 1 / 64) {
    // Wy × N
    ax = nz; ay = 0; az = -nx;
  } else {
    // Wz × N
    ax = -ny; ay = nx; az = 0;
  }
  const al = Math.hypot(ax, ay, az);
  ax /= al; ay /= al; az /= al;
  // Ay = N × Ax
  const bx = ny * az - nz * ay;
  const by = nz * ax - nx * az;
  return { a: ax, b: ay, c: bx, d: by, e: 0, f: 0 };
}

export function normAngle(a: number): number {
  a %= TAU;
  return a < 0 ? a + TAU : a;
}

/** Độ mở của cung từ a0 tới a1 ngược chiều kim đồng hồ (0 < sweep ≤ 2π). */
export function sweepOf(a0: number, a1: number): number {
  let s = normAngle(a1 - a0);
  if (s < 1e-12) s = TAU;
  return s;
}

/** Góc a có nằm trên cung (a0 → a1, ngược chiều kim đồng hồ) không. */
export function angleOnArc(a: number, a0: number, a1: number, eps = 1e-9): boolean {
  const s = sweepOf(a0, a1);
  if (s >= TAU - 1e-12) return true;
  const d = normAngle(a - a0);
  return d <= s + eps || d >= TAU - eps;
}

export interface Arc {
  cx: number; cy: number; r: number; a0: number; a1: number;
}

/**
 * Đổi đoạn polyline có độ phồng (bulge) thành cung.
 * bulge = tan(góc ở tâm / 4); dương = ngược chiều kim đồng hồ.
 * Cung trả về luôn đi ngược chiều kim đồng hồ từ a0 tới a1.
 */
export function bulgeArc(x1: number, y1: number, x2: number, y2: number, bulge: number): Arc {
  const theta = 4 * Math.atan(bulge);
  const dx = x2 - x1, dy = y2 - y1;
  const chord = Math.hypot(dx, dy);
  const r = chord / (2 * Math.abs(Math.sin(theta / 2)));
  // khoảng cách từ trung điểm dây cung tới tâm (có dấu)
  const h = (chord / 2) / Math.tan(theta / 2);
  const mx = (x1 + x2) / 2, my = (y1 + y2) / 2;
  const cx = mx - (dy / chord) * h;
  const cy = my + (dx / chord) * h;
  let a0 = Math.atan2(y1 - cy, x1 - cx);
  let a1 = Math.atan2(y2 - cy, x2 - cx);
  if (bulge < 0) [a0, a1] = [a1, a0];
  return { cx, cy, r, a0: normAngle(a0), a1: normAngle(a1) };
}

/** Độ dài đoạn có bulge. */
export function bulgeLength(x1: number, y1: number, x2: number, y2: number, bulge: number): number {
  const chord = Math.hypot(x2 - x1, y2 - y1);
  if (!bulge) return chord;
  const theta = 4 * Math.atan(Math.abs(bulge));
  const r = chord / (2 * Math.sin(theta / 2));
  return r * theta;
}

/** Số đoạn để làm mịn cung với sai số dây cung tol. */
export function arcSegments(r: number, sweep: number, tol: number): number {
  if (!(r > 0)) return 1;
  const t = Math.min(tol / r, 0.5);
  const step = 2 * Math.acos(1 - t);
  let n = Math.ceil(sweep / step);
  const minN = Math.ceil((sweep / TAU) * 16);
  n = Math.max(n, minN, 2);
  return Math.min(n, 1024);
}

/** Toạ độ điểm trên cung (đã làm mịn), gồm cả 2 đầu. */
export function arcPolyline(cx: number, cy: number, r: number, a0: number, sweep: number, n: number): number[] {
  const out: number[] = [];
  for (let i = 0; i <= n; i++) {
    const a = a0 + (sweep * i) / n;
    out.push(cx + r * Math.cos(a), cy + r * Math.sin(a));
  }
  return out;
}

/** Diện tích có dấu của đa giác (công thức shoelace). Dương = ngược chiều kim đồng hồ. */
export function polygonArea(pts: ArrayLike<number>): number {
  let s = 0;
  const n = pts.length / 2;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    s += pts[2 * i] * pts[2 * j + 1] - pts[2 * j] * pts[2 * i + 1];
  }
  return s / 2;
}

/**
 * Diện tích có dấu chính xác của polyline kín có cung (bulge).
 * verts: [x, y, bulge, x, y, bulge, ...]
 */
export function bulgePolygonArea(verts: ArrayLike<number>): number {
  const n = verts.length / 3;
  let s = 0;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const x1 = verts[3 * i], y1 = verts[3 * i + 1], b = verts[3 * i + 2];
    const x2 = verts[3 * j], y2 = verts[3 * j + 1];
    s += (x1 * y2 - x2 * y1) / 2;
    if (b) {
      // diện tích viên phân: r²/2 (θ - sinθ), có dấu theo chiều bulge
      const theta = 4 * Math.atan(b);
      const chord = Math.hypot(x2 - x1, y2 - y1);
      const r = chord / (2 * Math.sin(Math.abs(theta) / 2));
      const seg = (r * r / 2) * (Math.abs(theta) - Math.sin(Math.abs(theta)));
      s += Math.sign(b) * seg;
    }
  }
  return s;
}

/** Chu vi polyline có bulge. closed = nối điểm cuối về điểm đầu. */
export function bulgePolylineLength(verts: ArrayLike<number>, closed: boolean): number {
  const n = verts.length / 3;
  let L = 0;
  const m = closed ? n : n - 1;
  for (let i = 0; i < m; i++) {
    const j = (i + 1) % n;
    L += bulgeLength(verts[3 * i], verts[3 * i + 1], verts[3 * j], verts[3 * j + 1], verts[3 * i + 2]);
  }
  return L;
}

export function polylineLength(pts: ArrayLike<number>, closed = false): number {
  let L = 0;
  const n = pts.length / 2;
  for (let i = 0; i + 1 < n; i++) L += Math.hypot(pts[2 * i + 2] - pts[2 * i], pts[2 * i + 3] - pts[2 * i + 1]);
  if (closed && n > 2) L += Math.hypot(pts[0] - pts[2 * n - 2], pts[1] - pts[2 * n - 1]);
  return L;
}

export function pointInPolygon(x: number, y: number, pts: ArrayLike<number>): boolean {
  let inside = false;
  const n = pts.length / 2;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = pts[2 * i], yi = pts[2 * i + 1], xj = pts[2 * j], yj = pts[2 * j + 1];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/* ---------------- Giao điểm và điểm gần nhất ---------------- */

export type P = [number, number];

export function closestOnSeg(px: number, py: number, x1: number, y1: number, x2: number, y2: number): P {
  const dx = x2 - x1, dy = y2 - y1;
  const L2 = dx * dx + dy * dy;
  let t = L2 > 0 ? ((px - x1) * dx + (py - y1) * dy) / L2 : 0;
  t = Math.max(0, Math.min(1, t));
  return [x1 + t * dx, y1 + t * dy];
}

/** Chân đường vuông góc từ P xuống đường thẳng qua đoạn; null nếu nằm ngoài đoạn. */
export function perpFoot(px: number, py: number, x1: number, y1: number, x2: number, y2: number): P | null {
  const dx = x2 - x1, dy = y2 - y1;
  const L2 = dx * dx + dy * dy;
  if (!(L2 > 0)) return null;
  const t = ((px - x1) * dx + (py - y1) * dy) / L2;
  if (t < -1e-9 || t > 1 + 1e-9) return null;
  return [x1 + t * dx, y1 + t * dy];
}

export function closestOnArc(px: number, py: number, a: Arc): P {
  const ang = Math.atan2(py - a.cy, px - a.cx);
  if (angleOnArc(ang, a.a0, a.a1)) return [a.cx + a.r * Math.cos(ang), a.cy + a.r * Math.sin(ang)];
  const p0: P = [a.cx + a.r * Math.cos(a.a0), a.cy + a.r * Math.sin(a.a0)];
  const p1: P = [a.cx + a.r * Math.cos(a.a1), a.cy + a.r * Math.sin(a.a1)];
  return Math.hypot(px - p0[0], py - p0[1]) <= Math.hypot(px - p1[0], py - p1[1]) ? p0 : p1;
}

export function segSeg(
  x1: number, y1: number, x2: number, y2: number,
  x3: number, y3: number, x4: number, y4: number,
): P | null {
  const d = (x2 - x1) * (y4 - y3) - (y2 - y1) * (x4 - x3);
  if (Math.abs(d) < 1e-12) return null;
  const t = ((x3 - x1) * (y4 - y3) - (y3 - y1) * (x4 - x3)) / d;
  const u = ((x3 - x1) * (y2 - y1) - (y3 - y1) * (x2 - x1)) / d;
  const e = 1e-9;
  if (t < -e || t > 1 + e || u < -e || u > 1 + e) return null;
  return [x1 + t * (x2 - x1), y1 + t * (y2 - y1)];
}

export function segArc(x1: number, y1: number, x2: number, y2: number, a: Arc): P[] {
  const dx = x2 - x1, dy = y2 - y1;
  const fx = x1 - a.cx, fy = y1 - a.cy;
  const A = dx * dx + dy * dy;
  const B = 2 * (fx * dx + fy * dy);
  const C = fx * fx + fy * fy - a.r * a.r;
  const disc = B * B - 4 * A * C;
  if (A === 0 || disc < 0) return [];
  const sq = Math.sqrt(disc);
  const out: P[] = [];
  for (const t of disc === 0 ? [-B / (2 * A)] : [(-B - sq) / (2 * A), (-B + sq) / (2 * A)]) {
    if (t < -1e-9 || t > 1 + 1e-9) continue;
    const x = x1 + t * dx, y = y1 + t * dy;
    if (angleOnArc(Math.atan2(y - a.cy, x - a.cx), a.a0, a.a1)) out.push([x, y]);
  }
  return out;
}

export function arcArc(p: Arc, q: Arc): P[] {
  const dx = q.cx - p.cx, dy = q.cy - p.cy;
  const d = Math.hypot(dx, dy);
  if (d === 0 || d > p.r + q.r + 1e-9 || d < Math.abs(p.r - q.r) - 1e-9) return [];
  const a = (p.r * p.r - q.r * q.r + d * d) / (2 * d);
  const h = Math.sqrt(Math.max(0, p.r * p.r - a * a));
  const mx = p.cx + (a * dx) / d, my = p.cy + (a * dy) / d;
  const cands: P[] = h < 1e-12 ? [[mx, my]] : [
    [mx + (h * dy) / d, my - (h * dx) / d],
    [mx - (h * dy) / d, my + (h * dx) / d],
  ];
  return cands.filter(([x, y]) =>
    angleOnArc(Math.atan2(y - p.cy, x - p.cx), p.a0, p.a1) &&
    angleOnArc(Math.atan2(y - q.cy, x - q.cx), q.a0, q.a1));
}

/* ---------------- Spline (NURBS) ---------------- */

/** Làm mịn spline NURBS bằng thuật toán de Boor. ctrl: [x,y,...] */
export function nurbsPolyline(
  degree: number, knots: number[], ctrl: number[], weights: number[] | undefined, nSeg: number,
): number[] {
  const n = ctrl.length / 2;
  const p = degree;
  if (n < 2 || knots.length < n + p + 1) return ctrl.slice();
  const w = weights && weights.length === n ? weights : null;
  const lo = knots[p], hi = knots[n];
  const out: number[] = [];
  for (let i = 0; i <= nSeg; i++) {
    const u = lo + ((hi - lo) * i) / nSeg;
    // tìm đoạn knot
    let k = p;
    while (k < n - 1 && u >= knots[k + 1]) k++;
    const dx: number[] = [], dy: number[] = [], dw: number[] = [];
    for (let j = 0; j <= p; j++) {
      const idx = k - p + j;
      const wi = w ? w[idx] : 1;
      dx[j] = ctrl[2 * idx] * wi;
      dy[j] = ctrl[2 * idx + 1] * wi;
      dw[j] = wi;
    }
    for (let r = 1; r <= p; r++) {
      for (let j = p; j >= r; j--) {
        const i0 = k - p + j;
        const den = knots[i0 + p - r + 1] - knots[i0];
        const alpha = den === 0 ? 0 : (u - knots[i0]) / den;
        dx[j] = (1 - alpha) * dx[j - 1] + alpha * dx[j];
        dy[j] = (1 - alpha) * dy[j - 1] + alpha * dy[j];
        dw[j] = (1 - alpha) * dw[j - 1] + alpha * dw[j];
      }
    }
    out.push(dx[p] / dw[p], dy[p] / dw[p]);
  }
  return out;
}

/** Đường cong Catmull-Rom đi qua các điểm (dùng cho spline chỉ có điểm fit). */
export function catmullRom(pts: number[], perSeg: number): number[] {
  const n = pts.length / 2;
  if (n < 3) return pts.slice();
  const out: number[] = [];
  const P = (i: number): P => {
    i = Math.max(0, Math.min(n - 1, i));
    return [pts[2 * i], pts[2 * i + 1]];
  };
  for (let i = 0; i < n - 1; i++) {
    const p0 = P(i - 1), p1 = P(i), p2 = P(i + 1), p3 = P(i + 2);
    for (let s = 0; s < perSeg; s++) {
      const t = s / perSeg, t2 = t * t, t3 = t2 * t;
      const f = (a: number, b: number, c: number, d: number) =>
        0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
      out.push(f(p0[0], p1[0], p2[0], p3[0]), f(p0[1], p1[1], p2[1], p3[1]));
    }
  }
  out.push(pts[2 * n - 2], pts[2 * n - 1]);
  return out;
}
