import { describe, it, expect } from 'vitest';
import {
  bulgeArc, bulgeLength, bulgePolygonArea, bulgePolylineLength, polygonArea,
  segSeg, segArc, arcArc, closestOnSeg, perpFoot, pointInPolygon, mul, translate, rotate, scale, apply, isSimilarity,
} from '../src/geometry/math';

const close = (a: number, b: number, eps = 1e-6) => expect(Math.abs(a - b)).toBeLessThan(eps);

describe('hình học', () => {
  it('diện tích đa giác (có dấu theo chiều)', () => {
    close(polygonArea([0, 0, 4, 0, 4, 3, 0, 3]), 12);
    close(polygonArea([0, 0, 0, 3, 4, 3, 4, 0]), -12);
  });

  it('cung từ bulge = 1 là nửa đường tròn ngược chiều kim đồng hồ', () => {
    const a = bulgeArc(0, 0, 2, 0, 1);
    close(a.r, 1); close(a.cx, 1); close(a.cy, 0);
    close(bulgeLength(0, 0, 2, 0, 1), Math.PI);
    close(bulgeLength(0, 0, 3, 4, 0), 5);
  });

  it('diện tích & chu vi polyline kín có cung (khớp tính tay)', () => {
    // hình chữ nhật 3000×2000 + nửa tròn R1000 ở cạnh phải (giống lỗ mở trong file mẫu)
    const v = [0, 0, 0, 3000, 0, 1, 3000, 2000, 0, 0, 2000, 0];
    close(bulgePolygonArea(v), 3000 * 2000 + (Math.PI * 1000 ** 2) / 2, 1e-3);
    close(bulgePolylineLength(v, true), 3000 * 2 + 2000 + Math.PI * 1000, 1e-6);
    close(bulgePolylineLength(v, false), 3000 * 2 + Math.PI * 1000, 1e-6);
  });

  it('giao điểm đoạn–đoạn, đoạn–cung, cung–cung', () => {
    const p = segSeg(0, 0, 10, 10, 0, 10, 10, 0)!;
    close(p[0], 5); close(p[1], 5);
    expect(segSeg(0, 0, 1, 0, 0, 1, 1, 1)).toBeNull();
    const full = { cx: 0, cy: 0, r: 5, a0: 0, a1: 2 * Math.PI };
    const hits = segArc(-10, 3, 10, 3, full);
    expect(hits.length).toBe(2);
    for (const [x, y] of hits) { close(Math.hypot(x, y), 5); close(y, 3); }
    const aa = arcArc(full, { cx: 8, cy: 0, r: 5, a0: 0, a1: 2 * Math.PI });
    expect(aa.length).toBe(2);
    for (const [x] of aa) close(x, 4);
  });

  it('điểm gần nhất, chân đường vuông góc, điểm trong đa giác', () => {
    const c = closestOnSeg(5, 5, 0, 0, 10, 0); close(c[0], 5); close(c[1], 0);
    const e = closestOnSeg(-5, 1, 0, 0, 10, 0); close(e[0], 0);
    const f = perpFoot(3, 7, 0, 0, 10, 0)!; close(f[0], 3); close(f[1], 0);
    expect(pointInPolygon(1, 1, [0, 0, 4, 0, 4, 4, 0, 4])).toBe(true);
    expect(pointInPolygon(5, 1, [0, 0, 4, 0, 4, 4, 0, 4])).toBe(false);
  });

  it('ma trận biến đổi', () => {
    const m = mul(translate(10, 0), rotate(Math.PI / 2));
    const [x, y] = apply(m, 1, 0);
    close(x, 10); close(y, 1);
    expect(isSimilarity(m)).toBe(true);
    expect(isSimilarity(scale(1, 2))).toBe(false);
    expect(isSimilarity(scale(-1, 1))).toBe(true); // mirror vẫn giữ hình tròn
  });
});
