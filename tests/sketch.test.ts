import { describe, it, expect } from 'vitest';
import {
  Sketch, arc3, boundsOf, buildPrims, dimGeom, distTo, explodeShape, extendLine, geomOf, hitRect, mirrorMat, offsetShape,
  rotateMat, scaleMat, transformShape, trimShape, type Shape,
} from '../src/sketch/model';
import { SnapIndex, SKETCH_ENT_BASE, findSnapIn } from '../src/geometry/snap';
import { SNAP_DEFAULT } from '../src/tools/measure';
import { DrawTool, SketchView, niceNum, parseNum, parsePointInput } from '../src/sketch/tool';
import { sweepOf } from '../src/geometry/math';

const line = (x1: number, y1: number, x2: number, y2: number): Shape => ({ t: 'line', x1, y1, x2, y2 });

describe('hình học nét vẽ', () => {
  it('biến đổi: xoay, lật, tỉ lệ', () => {
    const r = transformShape(line(0, 0, 10, 0), rotateMat(0, 0, Math.PI / 2)) as any;
    expect(r.x2).toBeCloseTo(0); expect(r.y2).toBeCloseTo(10);
    const m = transformShape({ t: 'arc', cx: 5, cy: 0, r: 2, a0: 0, a1: Math.PI / 2 }, mirrorMat(0, 0, 0, 10)) as any;
    expect(m.cx).toBeCloseTo(-5);
    // cung phần tư thứ nhất lật qua trục đứng → phần tư thứ hai (90° → 180°)
    expect(m.a0).toBeCloseTo(Math.PI / 2); expect(m.a1).toBeCloseTo(Math.PI);
    expect(sweepOf(m.a0, m.a1)).toBeCloseTo(Math.PI / 2);
    const s = transformShape({ t: 'circle', cx: 1, cy: 1, r: 3 }, scaleMat(0, 0, 2)) as any;
    expect(s).toMatchObject({ cx: 2, cy: 2, r: 6 });
    const t = transformShape({ t: 'text', x: 1, y: 0, h: 2, rot: 0, s: 'a' }, mirrorMat(0, 0, 0, 1)) as any;
    expect(t.x).toBeCloseTo(-1); expect(t.rot).toBe(0);
  });

  it('cung qua 3 điểm', () => {
    const a = arc3(10, 0, 0, 10, -10, 0) as any;
    expect(a.cx).toBeCloseTo(0); expect(a.cy).toBeCloseTo(0); expect(a.r).toBeCloseTo(10);
    expect(a.a0).toBeCloseTo(0); expect(a.a1).toBeCloseTo(Math.PI);
    // đi theo chiều kim đồng hồ → đổi đầu cuối để vẫn là cung ngược chiều kim
    const b = arc3(-10, 0, 0, 10, 10, 0) as any;
    expect(b.a0).toBeCloseTo(0); expect(b.a1).toBeCloseTo(Math.PI);
    expect(arc3(0, 0, 1, 1, 2, 2)).toBeNull();
  });

  it('song song (offset)', () => {
    expect(offsetShape(line(0, 0, 10, 0), 2, 5, 9)).toMatchObject({ y1: 2, y2: 2 });
    expect(offsetShape(line(0, 0, 10, 0), 2, 5, -9)).toMatchObject({ y1: -2, y2: -2 });
    expect(offsetShape({ t: 'circle', cx: 0, cy: 0, r: 5 }, 2, 0, 0)).toMatchObject({ r: 3 });
    expect(offsetShape({ t: 'circle', cx: 0, cy: 0, r: 5 }, 2, 9, 0)).toMatchObject({ r: 7 });
    expect(offsetShape({ t: 'circle', cx: 0, cy: 0, r: 5 }, 6, 0, 0)).toBeNull();
    // hình chữ nhật 10×6 dời vào trong 1 → 8×4
    const rect: Shape = { t: 'pline', pts: [0, 0, 10, 0, 10, 6, 0, 6], closed: true };
    const inner = offsetShape(rect, 1, 5, 3) as any;
    const b = boundsOf(inner);
    expect([b.minX, b.minY, b.maxX, b.maxY].map((v) => +v.toFixed(6))).toEqual([1, 1, 9, 5]);
    const outer = boundsOf(offsetShape(rect, 1, 5, -3)!);
    expect([outer.minX, outer.minY, outer.maxX, outer.maxY].map((v) => +v.toFixed(6))).toEqual([-1, -1, 11, 7]);
  });

  it('cắt (trim) và kéo dài (extend)', () => {
    const cut = [geomOf(line(3, -5, 3, 5)), geomOf(line(7, -5, 7, 5))];
    // cắt phần giữa
    const mid = trimShape(line(0, 0, 10, 0), 5, 0, cut)!;
    expect(mid.length).toBe(2);
    expect(mid[0]).toMatchObject({ x1: 0, x2: 3 }); expect(mid[1]).toMatchObject({ x1: 7, x2: 10 });
    // cắt đầu mút
    const end = trimShape(line(0, 0, 10, 0), 9, 0, cut)!;
    expect(end.length).toBe(1); expect(end[0]).toMatchObject({ x1: 0, x2: 7 });
    expect(trimShape(line(0, 20, 10, 20), 5, 20, cut)).toBeNull();
    // đường tròn bị một đường thẳng cắt làm đôi → còn nửa bên kia
    const c = trimShape({ t: 'circle', cx: 0, cy: 0, r: 5 }, 0, 5, [geomOf(line(-10, 0, 10, 0))])! as any[];
    expect(c.length).toBe(1);
    expect(c[0].a0).toBeCloseTo(Math.PI); expect(sweepOf(c[0].a0, c[0].a1)).toBeCloseTo(Math.PI);
    // kéo dài tới đường gần nhất
    const ex = extendLine(line(0, 0, 4, 0) as any, 3.5, 0, [geomOf(line(7, -5, 7, 5)), geomOf(line(9, -5, 9, 5))], 1000) as any;
    expect(ex.x2).toBeCloseTo(7);
    const ex2 = extendLine(line(4, 0, 6, 0) as any, 4.2, 0, [geomOf(line(1, -5, 1, 5))], 1000) as any;
    expect(ex2.x1).toBeCloseTo(1); expect(ex2.x2).toBe(6);
  });

  it('kích thước', () => {
    const g = dimGeom({ t: 'dim', x1: 0, y1: 0, x2: 8000, y2: 300, px: 4000, py: 1000, ang: 0, h: 250 });
    expect(g.len).toBe(8000);
    expect(g.d1).toEqual([0, 1000]); expect(g.d2).toEqual([8000, 1000]);
    const v = dimGeom({ t: 'dim', x1: 0, y1: 0, x2: 8000, y2: 300, px: -500, py: 100, ang: Math.PI / 2, h: 250 });
    expect(v.len).toBeCloseTo(300);
    const ex = explodeShape({ t: 'dim', x1: 0, y1: 0, x2: 8000, y2: 0, px: 0, py: 1000, ang: 0, h: 250 })!;
    expect(ex.filter((s) => s.t === 'text').map((s: any) => s.s)).toEqual(['8000']);
  });

  it('chọn bằng khung và khoảng cách tới đối tượng', () => {
    const l = line(0, 0, 10, 10);
    expect(hitRect(l, { minX: -1, minY: -1, maxX: 11, maxY: 11 }, false)).toBe(true);
    expect(hitRect(l, { minX: 4, minY: 4, maxX: 6, maxY: 6 }, false)).toBe(false);
    expect(hitRect(l, { minX: 4, minY: 4, maxX: 6, maxY: 6 }, true)).toBe(true);
    expect(hitRect(l, { minX: 8, minY: 0, maxX: 10, maxY: 2 }, true)).toBe(false);
    expect(distTo({ t: 'circle', cx: 0, cy: 0, r: 5 }, 8, 0)).toBeCloseTo(3);
  });

  it('hoàn tác / làm lại / lưu', () => {
    const sk = new Sketch();
    sk.add([line(0, 0, 1, 0)]);
    const [id] = sk.add([line(0, 0, 0, 1)]);
    sk.remove([id]);
    expect(sk.ents.length).toBe(1);
    sk.undo(); expect(sk.ents.length).toBe(2);
    sk.undo(); sk.undo(); expect(sk.ents.length).toBe(0);
    expect(sk.canUndo).toBe(false);
    sk.redo(); sk.redo(); expect(sk.ents.length).toBe(2);
    const copy = new Sketch();
    copy.load(JSON.parse(JSON.stringify(sk.toJSON())));
    expect(copy.ents).toEqual(sk.ents);
    expect(copy.add([line(5, 5, 6, 6)])[0]).toBeGreaterThan(id);
  });

  it('bắt điểm vào nét vẽ thêm và giao với bản vẽ gốc', () => {
    const base = buildPrims([{ id: 1, layer: '0', shape: line(0, -5, 0, 5) }]);
    const mine = buildPrims([{ id: 1, layer: '0', shape: line(-5, 1, 5, 1) }, { id: 2, layer: '0', shape: { t: 'circle', cx: 20, cy: 0, r: 2 } }]);
    const src = [
      { prims: base, index: new SnapIndex(base), entBase: 0, visible: () => true },
      { prims: mine, index: new SnapIndex(mine), entBase: SKETCH_ENT_BASE, visible: () => true },
    ];
    const o = { enabled: SNAP_DEFAULT, radius: 0.5, from: null };
    expect(findSnapIn(src, 4.9, 1.1, o)).toMatchObject({ x: 5, y: 1, type: 'end', ent: SKETCH_ENT_BASE });
    expect(findSnapIn(src, 0.2, 1.2, o)).toMatchObject({ x: 0, y: 1, type: 'int' });
    expect(findSnapIn(src, 22.1, 0.1, o)).toMatchObject({ x: 22, y: 0, type: 'quad', ent: SKETCH_ENT_BASE + 1 });
    src[1].visible = () => false;
    expect(findSnapIn(src, 4.9, 1.1, o).type).toBeNull();
  });
});

describe('nhập toạ độ', () => {
  it('đọc số và toạ độ kiểu AutoCAD', () => {
    expect(parseNum('12,5')).toBe(12.5);
    expect(parseNum('abc')).toBeNull();
    expect(parsePointInput('100,200')).toEqual({ kind: 'auto', x: 100, y: 200 });
    expect(parsePointInput('#100,-200')).toEqual({ kind: 'abs', x: 100, y: -200 });
    expect(parsePointInput('@-5.5,3')).toEqual({ kind: 'rel', x: -5.5, y: 3 });
    expect(parsePointInput('5000<90')).toMatchObject({ kind: 'polar', d: 5000, abs: false });
    expect(parsePointInput('1500')).toEqual({ kind: 'dist', d: 1500 });
    expect(parsePointInput('x,y')).toBeNull();
    expect(niceNum(180)).toBe(200); expect(niceNum(0.03)).toBe(0.025); expect(niceNum(260)).toBe(250);
  });
});

/** Khung nhìn giả để chạy công cụ vẽ không cần trình duyệt. */
function fakeTool() {
  const sk = new Sketch();
  sk.textH = 250;
  const v: any = {
    s: 1, spaceIdx: 0, drawing: { layers: [{ name: '0', color: 0 }] }, layerVisible: [true], layerLocked: [false], entLocked: () => false,
    space: { prims: buildPrims([]), ents: [], batches: [], texts: [] }, requestRender() {}, snapIndex: () => null, baseIndex: () => null,
    entVisible: () => true, W: 1000, H: 800,
    toWorld: (x: number, y: number) => [x, y], toScreen: (x: number, y: number) => [x, y], extents: () => null,
  };
  const view = new SketchView(sk, v);
  v.snap = (x: number, y: number, o: any) => findSnapIn(view.snapSources(), x, y, o);
  const msgs: string[] = [];
  const t = new DrawTool(v, sk, view, { onChange() {}, onMessage: (m) => msgs.push(m) });
  t.fine = true;
  return { t, sk, msgs };
}

describe('lệnh vẽ', () => {
  it('LINE: toạ độ, độ dài theo hướng, đóng, lùi', () => {
    const { t, sk } = fakeTool();
    expect(t.submit('l')).toBe(true);
    t.submit('0,0');
    t.submit('5000');            // chưa có con trỏ → sang phải
    t.submit('0,3000');          // tương đối
    t.submit('5000<180');        // cực, tương đối
    expect(sk.ents.length).toBe(3);
    expect(sk.ents[2].shape).toMatchObject({ x1: 5000, y1: 3000, y2: 3000 });
    expect((sk.ents[2].shape as any).x2).toBeCloseTo(0);
    t.submit('u');
    expect(sk.ents.length).toBe(2);
    t.submit('#0,3000');
    t.submit('c');
    expect(sk.ents.length).toBe(4);
    expect(sk.ents[3].shape).toMatchObject({ x1: 0, y1: 3000, x2: 0, y2: 0 });
    expect(t.cmd).toBe('line');
    t.submit('');                // Enter khi chưa có điểm → thoát lệnh
    expect(t.cmd).toBeNull();
  });

  it('LINE: nhấp chuột có Ortho và bắt điểm', () => {
    const { t, sk } = fakeTool();
    t.start('line');
    t.onTap(0, 0);
    t.ortho = true;
    t.onTap(100, 7);             // gần phương ngang → y = 0
    expect(sk.ents[0].shape).toMatchObject({ x2: 100, y2: 0 });
    t.onHover(60, 200);          // hướng lên; gõ độ dài
    t.submit('50');
    expect(sk.ents[1].shape).toMatchObject({ x1: 100, y1: 0, x2: 100, y2: 50 });
    t.enter(); t.enter();
    // lệnh mới bắt vào điểm mút của nét vừa vẽ
    t.start('circle');
    t.onTap(101, 51);
    t.submit('20');
    expect(sk.ents[2].shape).toMatchObject({ t: 'circle', cx: 100, cy: 50, r: 20 });
    t.submit('d');               // đang ở bước tâm → "d" không phải lựa chọn, bị từ chối
    t.onTap(0, 300);
    t.submit('d');
    t.submit('30');
    expect(sk.ents[3].shape).toMatchObject({ t: 'circle', cx: 0, cy: 300, r: 15 });
  });

  it('RECTANG, PLINE, ARC, TEXT, DIM', () => {
    const { t, sk } = fakeTool();
    t.submit('rec'); t.submit('0,0'); t.submit('4000,3000');
    expect(sk.ents[0].shape).toEqual({ t: 'pline', pts: [0, 0, 4000, 0, 4000, 3000, 0, 3000], closed: true });
    t.cancel();
    t.submit('pl'); t.submit('0,0'); t.submit('10,0'); t.submit('0,10'); t.submit('');
    expect(sk.ents[1].shape).toEqual({ t: 'pline', pts: [0, 0, 10, 0, 10, 10], closed: false });
    t.cancel();
    t.submit('a'); t.submit('#10,0'); t.submit('#0,10'); t.submit('#-10,0');
    expect(sk.ents[2].shape).toMatchObject({ t: 'arc' });
    t.cancel();
    t.submit('t'); t.submit('100,100'); expect(t.freeText).toBe(true);
    t.submit('Phòng khách 20 m²');
    expect(sk.ents[3].shape).toEqual({ t: 'text', x: 100, y: 100, h: 250, rot: 0, s: 'Phòng khách 20 m²' });
    t.cancel();
    t.submit('dli'); t.submit('#0,0'); t.submit('#4000,0'); t.submit('#2000,-600');
    expect(sk.ents[4].shape).toMatchObject({ t: 'dim', ang: 0, py: -600 });
    t.submit('#0,0'); t.submit('#4000,3000'); t.submit('#5000,1500');
    expect((sk.ents[5].shape as any).ang).toBeCloseTo(Math.PI / 2);
  });

  it('MOVE, COPY, ROTATE, MIRROR, SCALE, ERASE, hoàn tác', () => {
    const { t, sk } = fakeTool();
    sk.add([line(0, 0, 10, 0)]);
    const id = () => sk.ents[0].id;
    t.sel.add(id());
    t.submit('m'); t.submit('0,0'); t.submit('5,5');
    expect(sk.ents[0].shape).toEqual(line(5, 5, 15, 5));
    expect(t.cmd).toBeNull(); expect(t.sel.size).toBe(0);
    t.sel.add(id());
    t.submit('co'); t.submit('#0,0'); t.submit('0,10'); t.submit('#0,20'); t.submit('');
    expect(sk.ents.length).toBe(3);
    expect(sk.ents[2].shape).toEqual(line(5, 25, 15, 25));
    t.sel.add(id());
    t.submit('ro'); t.submit('#5,5'); t.submit('90');
    expect((sk.ents[0].shape as any).x2).toBeCloseTo(5); expect((sk.ents[0].shape as any).y2).toBeCloseTo(15);
    t.sel.add(id());
    t.submit('sc'); t.submit('#5,5'); t.submit('2');
    expect((sk.ents[0].shape as any).y2).toBeCloseTo(25);
    t.sel.add(id());
    t.submit('mi'); t.submit('#0,0'); t.submit('#0,1');
    expect(sk.ents.length).toBe(4);
    expect((sk.ents[3].shape as any).x1).toBeCloseTo(-5);
    // chọn rồi xoá
    t.submit('e');
    expect(t.stage).toBe('sel');
    t.option('ALL'); t.enter();
    expect(sk.ents.length).toBe(0);
    t.undo();
    expect(sk.ents.length).toBe(4);
  });

  it('OFFSET, TRIM, EXTEND, EXPLODE bằng thao tác chạm', () => {
    const { t, sk } = fakeTool();
    sk.add([line(0, 0, 100, 0)]);
    t.submit('o'); t.submit('20');
    t.onTap(50, 1); t.onTap(50, 40);
    expect(sk.ents[1].shape).toEqual(line(0, 20, 100, 20));
    t.onTap(50, 21); t.onTap(50, 90);
    expect(sk.ents[2].shape).toEqual(line(0, 40, 100, 40));
    t.cancel();
    // đường đứng cắt qua hai nét dưới
    sk.add([line(50, -10, 50, 30)]);
    t.submit('tr');
    t.onTap(50, 28);             // phần thò lên trên nét y=20
    expect(sk.ents.find((e) => (e.shape as any).x1 === 50)!.shape).toEqual(line(50, -10, 50, 20));
    t.cancel();
    t.submit('ex');
    t.onTap(50, 19);             // kéo dài đầu trên tới nét y=40
    expect(sk.ents.find((e) => (e.shape as any).x1 === 50)!.shape).toEqual(line(50, -10, 50, 40));
    t.cancel();
    // cắt một cạnh hình chữ nhật: tự tách polyline
    sk.add([{ t: 'pline', pts: [20, -5, 80, -5, 80, 60, 20, 60], closed: true }]);
    const before = sk.ents.length;
    t.submit('tr');
    t.onTap(20, 10);             // cạnh trái, giữa y=0 và y=20
    expect(sk.ents.length).toBe(before + 4);
    t.cancel();
    sk.add([{ t: 'pline', pts: [0, 0, 1, 0, 1, 1], closed: true }]);
    t.sel.add(sk.ents[sk.ents.length - 1].id);
    const n = sk.ents.length;
    t.submit('x');
    expect(sk.ents.length).toBe(n + 2);
  });
  it('POLYGON và FILLET', () => {
    const { t, sk } = fakeTool();
    t.submit('pol'); t.submit('6'); t.submit('#0,0'); t.submit('#100,0');
    const p = sk.ents[0].shape as any;
    expect(p.t).toBe('pline');
    expect(p.closed).toBe(true);
    expect(p.pts.length).toBe(12);
    expect(p.pts[2]).toBeCloseTo(50, 9);
    expect(p.pts[3]).toBeCloseTo(86.6025403784, 6);
    t.cancel(); t.cancel();
    sk.add([line(0, 500, 100, 500)]);
    sk.add([line(150, 550, 150, 700)]);
    t.submit('f'); t.submit('r'); t.submit('30');
    t.onTap(50, 500); t.onTap(150, 650);
    const kinds = sk.ents.slice(1).map((e) => e.shape.t);
    expect(kinds).toEqual(['line', 'arc', 'line']);
    expect(sk.ents[1].shape).toEqual(line(0, 500, 120, 500));
    const a = sk.ents[2].shape as any;
    expect([a.cx, a.cy, a.r]).toEqual([120, 530, 30]);
    expect(a.a0).toBeCloseTo(1.5 * Math.PI, 9);
    expect(a.a1).toBeCloseTo(0, 9);
    expect(sk.ents[3].shape).toEqual(line(150, 530, 150, 700));
    // bán kính 0: nối nhọn
    sk.undo();
    t.cancel();
    t.submit('f'); t.submit('r'); t.submit('0');
    t.onTap(50, 500); t.onTap(150, 650);
    expect(sk.ents.slice(1).map((e) => e.shape)).toEqual([line(0, 500, 150, 500), line(150, 500, 150, 700)]);
  });
});
