/**
 * PiCAD Pro – dựng kích thước bán kính, đường kính, góc và đường dẫn ghi chú (leader).
 * Kết quả là một khối (group) gồm nét, mũi tên và chữ – di chuyển, xoay, phá khối được như block.
 */
import { closestOnSeg, sweepOf } from '../geometry/math';
import { arrowTri, centredText, dotTris, fmtDim, type DimStyle, type GItem, type Shape } from './model';

type LineShape = Extract<Shape, { t: 'line' }>;
type Round = Extract<Shape, { t: 'circle' | 'arc' }>;

const ln = (x1: number, y1: number, x2: number, y2: number): GItem => ({ s: { t: 'line', x1, y1, x2, y2 } });

/** Đầu mũi (mũi tên đặc, hoặc chấm tròn nếu kiểu kích thước dùng chấm). */
function head(x: number, y: number, ux: number, uy: number, h: number, st: DimStyle): number[] {
  return st.ar === 2 ? dotTris(x, y, h * 0.22) : arrowTri(x, y, ux, uy, h);
}

/** Chữ nằm ngang cạnh điểm (x,y), kèm một đoạn ngang ngắn nối vào. `side` = 1: chữ ở bên phải. */
function landing(items: GItem[], x: number, y: number, side: number, h: number, str: string) {
  items.push(ln(x, y, x + side * h, y));
  if (str) items.push({ s: centredText(x + side * h * 1.35, y - h * 0.5, h, 0, str, side > 0 ? 0 : 2) });
}

/** Kích thước bán kính (R…) hoặc đường kính (Ø…) của đường tròn / cung; (px,py) là vị trí đặt chữ. */
export function radialDim(c: Round, px: number, py: number, dia: boolean, h: number, st: DimStyle): Shape {
  let ux = px - c.cx, uy = py - c.cy;
  const L = Math.hypot(ux, uy);
  if (L < 1e-12) { ux = 1; uy = 0; } else { ux /= L; uy /= L; }
  const ax = c.cx + ux * c.r, ay = c.cy + uy * c.r;
  const outside = L > c.r;
  const label = (dia ? 'Ø' : 'R') + fmtDim((dia ? 2 * c.r : c.r) * st.lf, st.pr);
  const items: GItem[] = [];
  const tris: number[] = [];
  if (dia) {
    const bx = c.cx - ux * c.r, by = c.cy - uy * c.r;
    items.push(ln(bx, by, outside ? px : ax, outside ? py : ay));
    tris.push(...head(ax, ay, -ux, -uy, h, st), ...head(bx, by, ux, uy, h, st));
  } else {
    items.push(ln(ax, ay, px, py));
    tris.push(...(outside ? head(ax, ay, ux, uy, h, st) : head(ax, ay, -ux, -uy, h, st)));
  }
  items.push({ s: { t: 'fill', pts: tris } });
  const right = ux >= 0 ? 1 : -1;
  landing(items, px, py, outside ? right : -right, h, label);
  return { t: 'group', items, name: dia ? 'DIMDIAMETER' : 'DIMRADIUS' };
}

/** Kích thước góc giữa hai đường thẳng; (px,py) quyết định góc nào được đo và bán kính cung. */
export function angularDim(a: LineShape, b: LineShape, px: number, py: number, h: number, st: DimStyle): Shape | null {
  const d1x = a.x2 - a.x1, d1y = a.y2 - a.y1, d2x = b.x2 - b.x1, d2y = b.y2 - b.y1;
  const L1 = Math.hypot(d1x, d1y), L2 = Math.hypot(d2x, d2y);
  const den = d1x * d2y - d1y * d2x;
  if (!(L1 > 0) || !(L2 > 0) || Math.abs(den) < 1e-9 * L1 * L2) return null;
  const t = ((b.x1 - a.x1) * d2y - (b.y1 - a.y1) * d2x) / den;
  const vx = a.x1 + t * d1x, vy = a.y1 + t * d1y;
  const qx = px - vx, qy = py - vy;
  const R = Math.hypot(qx, qy);
  if (R < 1e-9) return null;
  // (P − V) = α·d1 + β·d2 → dấu của α, β cho biết P nằm trong góc nào
  const s1 = (qx * d2y - qy * d2x) / den >= 0 ? 1 : -1;
  const s2 = (d1x * qy - d1y * qx) / den >= 0 ? 1 : -1;
  const e1x = vx + (s1 * d1x * R) / L1, e1y = vy + (s1 * d1y * R) / L1;
  const e2x = vx + (s2 * d2x * R) / L2, e2y = vy + (s2 * d2y * R) / L2;
  let a0 = Math.atan2(s1 * d1y, s1 * d1x), a1 = Math.atan2(s2 * d2y, s2 * d2x);
  if (sweepOf(a0, a1) > Math.PI) [a0, a1] = [a1, a0];
  const sw = sweepOf(a0, a1);
  const items: GItem[] = [{ s: { t: 'arc', cx: vx, cy: vy, r: R, a0, a1 } }];
  // đường gióng khi cung nằm ngoài đoạn thẳng
  const ext = (l: LineShape, ex: number, ey: number) => {
    const c = closestOnSeg(ex, ey, l.x1, l.y1, l.x2, l.y2);
    const d = Math.hypot(ex - c[0], ey - c[1]);
    if (d > 1e-6 * R) items.push(ln(c[0], c[1], ex + ((ex - c[0]) / d) * h * 0.5, ey + ((ey - c[1]) / d) * h * 0.5));
  };
  ext(a, e1x, e1y);
  ext(b, e2x, e2y);
  const p0x = vx + R * Math.cos(a0), p0y = vy + R * Math.sin(a0), p1x = vx + R * Math.cos(a1), p1y = vy + R * Math.sin(a1);
  const inside = R * sw > 2.5 * h ? 1 : -1;
  items.push({
    s: {
      t: 'fill', pts: [
        ...head(p0x, p0y, -Math.sin(a0) * inside, Math.cos(a0) * inside, h, st),
        ...head(p1x, p1y, Math.sin(a1) * inside, -Math.cos(a1) * inside, h, st),
      ],
    },
  });
  const mid = a0 + sw / 2;
  let rot = mid - Math.PI / 2;
  rot = ((rot % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
  let off = h * 0.35;
  if (rot > Math.PI / 2 + 1e-6 && rot <= Math.PI * 1.5 + 1e-6) { rot -= Math.PI; off = h * 1.35; }
  const deg = (sw * 180) / Math.PI;
  const label = (st.pr >= 0 ? deg.toFixed(Math.min(8, st.pr)) : String(Math.round(deg * 100) / 100)) + '°';
  items.push({ s: centredText(vx + (R + off) * Math.cos(mid), vy + (R + off) * Math.sin(mid), h, rot, label) });
  return { t: 'group', items, name: 'DIMANGULAR' };
}

/** Đường dẫn ghi chú: mũi tên tại điểm đầu, chữ ở điểm cuối. */
export function leaderShape(pts: number[], str: string, h: number, st: DimStyle): Shape | null {
  const n = pts.length / 2;
  if (n < 2) return null;
  const items: GItem[] = [];
  items.push(n === 2 ? ln(pts[0], pts[1], pts[2], pts[3]) : { s: { t: 'pline', pts: pts.slice(), closed: false } });
  const dx = pts[2] - pts[0], dy = pts[3] - pts[1];
  const L = Math.hypot(dx, dy);
  if (L > 0) items.push({ s: { t: 'fill', pts: head(pts[0], pts[1], dx / L, dy / L, h, st) } });
  const lx = pts[2 * n - 2], ly = pts[2 * n - 1];
  landing(items, lx, ly, lx >= pts[2 * n - 4] ? 1 : -1, h, str);
  return { t: 'group', items, name: 'LEADER' };
}
