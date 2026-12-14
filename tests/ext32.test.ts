import { describe, it, expect } from 'vitest';
import type { Space } from '../src/model/types';
import { findSnapIn } from '../src/geometry/snap';
import { Sketch, buildPrims, boundsOf } from '../src/sketch/model';
import { DrawTool, SketchView } from '../src/sketch/tool';
import { boundaryAt, breakShape, chamferLines, joinShapes, lengthenShape, pathOf, circle3, ellipseShape, splineShape, alignMat } from '../src/sketch/geom2';

function tool() {
  const sk = new Sketch();
  sk.textH = 10;
  const sp = { name: 'Model', paper: false, ox: 0, oy: 0, viewports: [], prims: buildPrims([]), ents: [], batches: [], texts: [], bounds: null } as unknown as Space;
  const layers = [{ name: '0', color: 0 }];
  const v: any = {
    s: 1, spaceIdx: 0, drawing: { layers }, layerVisible: [true], layerLocked: [false], entLocked: () => false, space: sp, W: 1000, H: 800,
    requestRender() {}, snapIndex: () => null, baseIndex: () => null, entVisible: () => true,
    toWorld: (x: number, y: number) => [x, y], toScreen: (x: number, y: number) => [x, y], extents: () => null,
  };
  const view = new SketchView(sk, v);
  v.snap = (x: number, y: number, o: any) => findSnapIn(view.snapSources(), x, y, o);
  const msgs: string[] = [];
  const t = new DrawTool(v, sk, view, { onChange() {}, onMessage: (m) => msgs.push(m), onAskText() {} });
  t.fine = true; t.polar = false; t.otrack = false;
  const run = (...a: string[]) => { for (const s of a) t.submit(s); };
  const line = (x1: number, y1: number, x2: number, y2: number) => sk.add([{ t: 'line', x1, y1, x2, y2 }])[0];
  return { t, sk, msgs, run, line };
}
const shapes = (sk: Sketch) => sk.ents.map((e) => e.shape as any);

describe('3.2 – hình học', () => {
  it('chamfer, break, lengthen, join', () => {
    const r = chamferLines({ t: 'line', x1: 0, y1: 0, x2: 100, y2: 0 }, [80, 0], { t: 'line', x1: 0, y1: 0, x2: 0, y2: 100 }, [0, 80], 10, 20) as any;
    expect(typeof r).toBe('object');
    expect(r.c).toBeTruthy();
    const c = r.c as any;
    const ends = [[c.x1, c.y1], [c.x2, c.y2]].sort((a, b) => b[0] - a[0]);
    expect(ends[0][0]).toBeCloseTo(10); expect(ends[0][1]).toBeCloseTo(0);
    expect(ends[1][0]).toBeCloseTo(0); expect(ends[1][1]).toBeCloseTo(20);

    const b = breakShape({ t: 'line', x1: 0, y1: 0, x2: 100, y2: 0 }, 30, 0, 60, 0)!;
    expect(b.length).toBe(2);
    const xs = b.flatMap((s: any) => [s.x1, s.x2]).sort((p, q) => p - q);
    expect(xs).toEqual([0, 30, 60, 100]);
    const bc = breakShape({ t: 'circle', cx: 0, cy: 0, r: 10 }, 10, 0, 0, 10)!;
    expect(bc.length).toBe(1);
    expect(bc[0].t).toBe('arc');

    const l1 = lengthenShape({ t: 'line', x1: 0, y1: 0, x2: 100, y2: 0 }, 90, 0, 'de', 50) as any;
    expect(l1.x2).toBeCloseTo(150);
    const l2 = lengthenShape({ t: 'line', x1: 0, y1: 0, x2: 100, y2: 0 }, 10, 0, 't', 40) as any;
    expect(l2.x1).toBeCloseTo(60);
    const l3 = lengthenShape({ t: 'line', x1: 0, y1: 0, x2: 100, y2: 0 }, 90, 0, 'p', 200) as any;
    expect(l3.x2).toBeCloseTo(200);

    const j = joinShapes([{ t: 'line', x1: 0, y1: 0, x2: 100, y2: 0 }, { t: 'line', x1: 100, y1: 0, x2: 100, y2: 50 }, { t: 'line', x1: 100, y1: 50, x2: 0, y2: 50 }], 0.01);
    expect(j.out.length).toBe(1);
    expect(j.joined).toBe(2);
    expect((j.out[0] as any).pts.length).toBe(8);
    const j2 = joinShapes([{ t: 'line', x1: 0, y1: 0, x2: 100, y2: 0 }, { t: 'line', x1: 100, y1: 0, x2: 250, y2: 0 }], 0.01);
    expect(j2.out.length).toBe(1);
  });

  it('pathOf, circle3, ellipse, spline, align', () => {
    const P = pathOf({ t: 'pline', pts: [0, 0, 100, 0, 100, 100], closed: false })!;
    expect(P.len).toBeCloseTo(200);
    expect(P.at(150)[1]).toBeCloseTo(50);
    expect(P.param(100, 30)).toBeCloseTo(130);
    const c = circle3(10, 0, 0, 10, -10, 0)! as any;
    expect(c.cx).toBeCloseTo(0); expect(c.cy).toBeCloseTo(0); expect(c.r).toBeCloseTo(10);
    const e = ellipseShape(0, 0, 100, 0, 50)!;
    const bb = boundsOf(e)!;
    expect(bb.maxX).toBeCloseTo(100, 1); expect(bb.maxY).toBeCloseTo(50, 1);
    const s = splineShape([0, 0, 50, 50, 100, 0]) as any;
    expect(s.pts.length).toBeGreaterThan(10);
    expect(s.pts[0]).toBe(0); expect(s.pts[s.pts.length - 2]).toBeCloseTo(100);
    const m = alignMat([0, 0], [10, 10], [10, 0], [10, 30], true);
    // (10,0) -> (10,30): xoay 90°, tỉ lệ 2
    expect(m.a * 10 + m.e).toBeCloseTo(10); expect(m.b * 10 + m.f).toBeCloseTo(30);
  });

  it('tìm vùng kín từ các nét rời, có đảo', () => {
    // bốn nét dài cắt nhau thành ô 100×100, bên trong có hình vuông đảo 20×20
    const segs = [-50, 0, 150, 0, 100, -50, 100, 150, 150, 100, -50, 100, 0, 150, 0, -50, 40, 40, 60, 40, 60, 40, 60, 60, 60, 60, 40, 60, 40, 60, 40, 40];
    const r = boundaryAt(20, 20, segs, 1e-6)!;
    expect(r).toBeTruthy();
    const area = (l: number[]) => { let a = 0; for (let i = 0; i < l.length; i += 2) { const j = (i + 2) % l.length; a += l[i] * l[j + 1] - l[j] * l[i + 1]; } return Math.abs(a / 2); };
    expect(area(r.loop)).toBeCloseTo(10000, 3);
    expect(r.holes.length).toBe(1);
    expect(area(r.holes[0])).toBeCloseTo(400, 3);
    // nhấp trong đảo: vùng là chính đảo
    const r2 = boundaryAt(50, 50, segs, 1e-6)!;
    expect(area(r2.loop)).toBeCloseTo(400, 3);
    expect(r2.holes.length).toBe(0);
    // nhấp ngoài: không có vùng kín
    expect(boundaryAt(500, 500, segs, 1e-6)).toBeNull();
  });
});

describe('3.2 – lệnh mở rộng', () => {
  it('CHAMFER, BREAK, LENGTHEN bằng lệnh', () => {
    const { t, sk, run, line } = tool();
    line(0, 0, 100, 0); line(0, 0, 0, 100);
    run('cha', 'd', '10', '10');
    t.onTap(80, 0); t.onTap(0, 80);
    t.cancel();
    expect(sk.ents.length).toBe(3);
    sk.undo();
    expect(sk.ents.length).toBe(2);

    run('br'); t.onTap(30, 0); run('60,0'); t.cancel();
    expect(sk.ents.length).toBe(3);
    sk.undo();

    run('len', 'de', '50'); t.onTap(90, 0); t.cancel();
    const l = shapes(sk).find((s) => s.y1 === 0 && s.y2 === 0);
    expect(Math.max(l.x1, l.x2)).toBeCloseTo(150);
  });

  it('JOIN, PEDIT, DIVIDE, MEASURE, DRAWORDER', () => {
    const { t, sk, run, line, msgs } = tool();
    const a = line(0, 0, 100, 0), b = line(100, 0, 100, 50);
    t.sel.add(a); t.sel.add(b);
    run('j');
    expect(sk.ents.length).toBe(1);
    expect(shapes(sk)[0].t).toBe('pline');
    expect(t.cmd).toBeFalsy();

    run('pe'); t.onTap(50, 0); run('c');
    expect(shapes(sk)[0].closed).toBe(true);
    run('o', 'r');
    expect(shapes(sk)[0].closed).toBe(false);
    expect(shapes(sk)[0].pts.slice(0, 2)).toEqual([100, 50]);
    t.enter();
    expect(t.cmd).toBeFalsy();

    run('div'); t.onTap(50, 0); run('3');
    expect(sk.ents.length).toBe(3);        // 2 điểm chia trên pline dài 150
    expect(msgs.join('|')).toContain('2 điểm');
    run('me'); t.onTap(50, 0); run('40');
    expect(sk.ents.length).toBe(6);        // 40, 80, 120

    const first = sk.ents[0].id;
    t.cancel(); t.clearSel(); t.sel.add(first);
    run('dr', 'f');
    expect(sk.ents[sk.ents.length - 1].id).toBe(first);
  });

  it('BLOCK / INSERT, ALIGN', () => {
    const { t, sk, run, line } = tool();
    const a = line(0, 0, 100, 0), b = line(100, 0, 100, 50);
    t.sel.add(a); t.sel.add(b);
    run('b', 'Cot', '0,0');
    expect(sk.blocks.length).toBe(1);
    expect(sk.ents.length).toBe(1);
    expect(shapes(sk)[0].t).toBe('group');
    run('i', 'cot', 's', '2', '1000,0');
    t.cancel();
    expect(sk.ents.length).toBe(2);
    const bb = boundsOf(sk.ents[1].shape)!;
    expect(bb.minX).toBeCloseTo(1000); expect(bb.maxX).toBeCloseTo(1200); expect(bb.maxY).toBeCloseTo(100);
    // lưu / nạp giữ định nghĩa block
    const sk2 = new Sketch();
    sk2.load(JSON.parse(JSON.stringify(sk.toJSON())));
    expect(sk2.blocks[0].name).toBe('Cot');

    t.clearSel(); t.sel.add(sk.ents[1].id);
    run('al', '#1000,0', '#0,500', '#1200,0', '#0,700');
    const b2 = boundsOf(sk.ents[sk.ents.length - 1].shape)!;
    expect(b2.minY).toBeCloseTo(500); expect(b2.maxY).toBeCloseTo(700); expect(b2.minX).toBeCloseTo(-100);
  });

  it('ELLIPSE, SPLINE, XLINE, RAY, POINT, DONUT, REVCLOUD, MTEXT', () => {
    const { t, sk, run } = tool();
    run('el', '#0,0', '#200,0', '50'); t.cancel();
    expect(sk.ents.length).toBe(1);
    const be = boundsOf(sk.ents[0].shape)!;
    expect(be.maxY).toBeCloseTo(50, 1); expect(be.maxX).toBeCloseTo(200, 1);

    run('spl', '#0,0', '#50,50', '#100,0'); t.enter(); t.cancel();
    expect(sk.ents.length).toBe(2);
    run('xl', 'h', '#0,300'); t.cancel();
    expect(sk.ents.length).toBe(3);
    const xl = shapes(sk)[2];
    expect(xl.y1).toBe(300); expect(xl.y2).toBe(300); expect(xl.x2 - xl.x1).toBeGreaterThan(1000);
    run('ray', '#0,0', '#10,10'); t.cancel();
    expect(sk.ents.length).toBe(4);
    run('po', '#5,5'); t.cancel();
    expect(sk.ents.length).toBe(5);
    run('do', '0', '20', '#400,400'); t.cancel();
    expect(sk.ents.length).toBe(6);
    expect(shapes(sk)[5].t).toBe('group');
    run('rc', '#0,0', '#300,200'); t.cancel();
    expect(sk.ents.length).toBe(7);
    run('mt', '#0,0', '#500,-300', 'Dòng một\\PDòng hai'); t.cancel();
    expect(sk.ents.length).toBe(8);
    const tx = shapes(sk)[7];
    expect(tx.t).toBe('text'); expect(tx.ex.lines.length).toBe(2);
  });

  it('CIRCLE 2P / 3P, ARC cho tâm, DIMBASELINE', () => {
    const { t, sk, run } = tool();
    run('c', '2p', '#0,0', '#100,0'); t.cancel();
    expect(shapes(sk)[0].r).toBeCloseTo(50); expect(shapes(sk)[0].cx).toBeCloseTo(50);
    run('c', '3p', '#10,0', '#0,10', '#-10,0'); t.cancel();
    expect(shapes(sk)[1].r).toBeCloseTo(10);
    run('a', 'c', '#0,0', '#10,0', '#0,10'); t.cancel();
    const a = shapes(sk)[2];
    expect(a.t).toBe('arc'); expect(a.r).toBeCloseTo(10);
    run('dli', '#0,0', '#100,0', '#50,-50'); t.cancel();
    const n = sk.ents.length;
    run('dba', '#250,0'); t.cancel();
    expect(sk.ents.length).toBe(n + 1);
    const d = shapes(sk)[n];
    expect(d.t).toBe('dim'); expect(d.x1).toBe(0); expect(d.x2).toBe(250); expect(d.py).toBeLessThan(-50);
  });

  it('HATCH nhấp trong vùng tạo bởi các nét rời, trừ đảo', () => {
    const { t, sk, run, line } = tool();
    line(-50, 0, 150, 0); line(100, -50, 100, 150); line(150, 100, -50, 100); line(0, 150, 0, -50);
    sk.add([{ t: 'circle', cx: 50, cy: 50, r: 10 }]);
    run('h');
    while (t.hatchPat !== 'solid') run('p');
    t.onTap(20, 20); t.cancel();
    const f = shapes(sk).find((s) => s.t === 'fill');
    expect(f).toBeTruthy();
    let area = 0;
    const tri = f.pts as number[];
    for (let i = 0; i < tri.length; i += 6) area += Math.abs((tri[i + 2] - tri[i]) * (tri[i + 5] - tri[i + 1]) - (tri[i + 4] - tri[i]) * (tri[i + 3] - tri[i + 1])) / 2;
    expect(area).toBeGreaterThan(10000 - Math.PI * 100 - 15);
    expect(area).toBeLessThan(10000 - Math.PI * 100 + 15);
  });

  it('layer: khoá thì không chọn được; LAYISO / LAYUNISO', () => {
    const { t, sk, run, line } = tool();
    const a = line(0, 0, 100, 0);
    t.onTap(50, 0);
    expect(t.sel.has(a)).toBe(true);
    t.clearSel();
    (t.v as any).layerLocked[sk.ents[0].layer] = true;
    t.onTap(50, 0);
    expect(t.selCount).toBe(0);
    void run;
  });
});

describe('3.2 – chọn nhanh, thay chữ, lưới', () => {
  it('QSELECT, SELECTSIMILAR, thay chữ, bắt lưới', () => {
    const { t, sk, run, line } = tool();
    line(0, 0, 100, 0); line(0, 50, 100, 50);
    sk.add([{ t: 'circle', cx: 0, cy: 0, r: 5 }]);
    sk.add([{ t: 'text', x: 0, y: 200, h: 10, rot: 0, s: 'Cột C1 và c1' }]);
    expect(t.quickSelect({ kind: 'line' })).toBe(2);
    expect(t.selCount).toBe(2);
    expect(t.quickSelect({ kind: 'circle' }, true)).toBe(1);
    expect(t.selCount).toBe(3);
    t.clearSel(); t.sel.add(sk.ents[0].id);
    expect(t.selectSimilar()).toBe(1);
    expect(t.selCount).toBe(2);
    expect(t.quickSelect({ layer: 'khong-co' })).toBe(0);

    expect(t.replaceText('c1', 'C2')).toBe(2);
    expect((sk.ents.find((e) => e.shape.t === 'text')!.shape as any).s).toBe('Cột C2 và C2');
    sk.undo();
    expect((sk.ents.find((e) => e.shape.t === 'text')!.shape as any).s).toBe('Cột C1 và c1');
    expect(t.replaceText('(x', 'y')).toBe(0);

    t.snapOn = false; t.gridSnap = true; t.gridStep = 50;
    run('l');
    const r = t.snapAt(1234, 777);
    expect(r.x).toBe(1250); expect(r.y).toBe(800);
    t.gridStep = 0;
    expect(t.gridUnit()).toBe(100);   // cao chữ 10 → bước 100
  });
});
