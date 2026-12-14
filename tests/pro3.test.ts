import { describe, it, expect } from 'vitest';
import fs from 'fs';
import { Dwg_File_Type, LibreDwg } from '@mlightcad/libredwg-web';
import { buildDrawing } from '../src/parsers/build';
import { runsToString } from '../src/text/mtext';
import type { Drawing, Space } from '../src/model/types';
import { SnapIndex, findSnapIn } from '../src/geometry/snap';
import { BaseIndex } from '../src/sketch/base';
import {
  Sketch, boundsOf, buildPrims, dimGeom, dimLabel, gripsOf, hatchShape, loopOf, moveGrip, stretchShape, textString,
} from '../src/sketch/model';
import { DrawTool, SketchView } from '../src/sketch/tool';
import { extractSketch, writeDxf } from '../src/sketch/dxf';
import { angularDim, leaderShape, radialDim } from '../src/sketch/dims';
import { buildPdf, plotLayout } from '../src/export/pdf';

let lib: any;
async function read(buf: ArrayBuffer, name = 'x.dxf') {
  lib ??= await LibreDwg.create('./node_modules/@mlightcad/libredwg-web/wasm/');
  const dwg = lib.dwg_read_data(buf, Dwg_File_Type.DXF);
  const db = lib.convert(dwg);
  lib.dwg_free(dwg);
  return buildDrawing(db, name, 'DXF');
}
const bytes = (s: string) => new TextEncoder().encode(s).buffer as ArrayBuffer;
const sample = () => read(new Uint8Array(fs.readFileSync('samples/mat-bang-mau.dxf')).buffer as ArrayBuffer);

/** Công cụ vẽ chạy trên một bản vẽ gốc thật (không cần trình duyệt). */
function baseTool(d: Drawing | null) {
  const sk = new Sketch();
  sk.textH = 250;
  const sp: Space = d?.spaces[0] ?? { name: 'Model', paper: false, ox: 0, oy: 0, viewports: [], prims: buildPrims([]), ents: [], batches: [], texts: [], bounds: null } as unknown as Space;
  const idx = d ? new SnapIndex(sp.prims) : null;
  const bi = d ? new BaseIndex(d.spaces[0], d.layers) : null;
  sk.baseN = sp.ents.length;
  const layers = d?.layers ?? [{ name: '0', color: 0 }];
  const v: any = {
    s: 1, spaceIdx: 0, drawing: { layers }, layerVisible: layers.map(() => true), layerLocked: layers.map(() => false), entLocked: (e: number) => v.layerLocked[sp.ents[e]?.layer] === true, space: sp, W: 1000, H: 800,
    requestRender() {}, snapIndex: () => idx, baseIndex: () => bi, entVisible: (e: number) => !sk.hidden.has(e),
    toWorld: (x: number, y: number) => [x, y], toScreen: (x: number, y: number) => [x, y], extents: () => sp.bounds,
  };
  const view = new SketchView(sk, v);
  v.snap = (x: number, y: number, o: any) => findSnapIn(view.snapSources(), x, y, o);
  const msgs: string[] = [];
  let seed = '';
  const t = new DrawTool(v, sk, view, { onChange() {}, onMessage: (m) => msgs.push(m), onAskText: (s) => { seed = s; } });
  t.fine = true;
  t.polar = false;
  return { t, sk, msgs, v, bi: bi!, sp, seed: () => seed };
}

/** Một điểm nằm trên đoạn thẳng thuộc đối tượng `ent`. */
function midOf(sp: Drawing['spaces'][0], ent: number): [number, number] {
  const p = sp.prims;
  for (let i = 0; i < p.segEnt.length; i++) {
    if (p.segEnt[i] === ent) {
      // không lấy đúng trung điểm: lưới trục thường cắt nhau ở đó
      const k = 0.37;
      return [p.segs[4 * i] + (p.segs[4 * i + 2] - p.segs[4 * i]) * k, p.segs[4 * i + 1] + (p.segs[4 * i + 3] - p.segs[4 * i + 1]) * k];
    }
  }
  throw new Error('không có đoạn thẳng');
}

describe('sửa bản vẽ gốc', () => {
  it('chọn, di chuyển, xoá, sao chép đối tượng gốc – hoàn tác một bước', async () => {
    const d = await sample();
    const { t, sk, sp, bi } = baseTool(d);
    const ent = sp.ents.findIndex((e, i) => e.t === 'LINE' && e.g === undefined && bi.hasGeom(i));
    expect(ent).toBeGreaterThanOrEqual(0);
    const [mx, my] = midOf(sp, ent);
    t.onTap(mx, my);
    expect(t.bsel.has(ent)).toBe(true);
    expect(t.selCount).toBe(1);
    const before = bi.proto(ent).shape as any;
    expect(before.t).toBe('line');

    // MOVE: đối tượng gốc bị ẩn, thay bằng đối tượng sửa được ở vị trí mới
    t.submit('m');
    t.submit('0,0');
    t.submit('100,50');
    expect(sk.hidden.has(ent)).toBe(true);
    expect(sk.ents.length).toBe(1);
    expect((sk.ents[0].shape as any).x1).toBeCloseTo(before.x1 + 100);
    expect((sk.ents[0].shape as any).y1).toBeCloseTo(before.y1 + 50);
    expect(sk.ents[0].layer).toBe(d.layers[sp.ents[ent].layer].name);
    sk.undo();
    expect(sk.hidden.size).toBe(0);
    expect(sk.ents.length).toBe(0);
    sk.redo();
    expect(sk.hidden.has(ent)).toBe(true);
    sk.undo();

    // COPY: bản gốc giữ nguyên
    t.onTap(mx, my);
    t.submit('co');
    t.submit('0,0');
    t.submit('700,300');
    t.submit('');
    expect(sk.hidden.size).toBe(0);
    expect(sk.ents.length).toBe(1);

    // ERASE
    t.cancel();
    t.onTap(mx, my);
    t.eraseSelected();
    expect(sk.hidden.has(ent)).toBe(true);
    expect(sk.ents.length).toBe(1);
    // đã xoá thì không chọn lại được nữa
    t.onTap(mx, my);
    expect(t.bsel.size).toBe(0);
  });

  it('TRIM / OFFSET trên nét của bản vẽ gốc', async () => {
    const d = await sample();
    const { t, sk, sp, bi } = baseTool(d);
    const ent = sp.ents.findIndex((e, i) => e.t === 'LINE' && e.g === undefined && bi.hasGeom(i));
    const [mx, my] = midOf(sp, ent);
    const s = bi.proto(ent).shape as any;
    t.submit('o');
    t.submit('100');
    t.onTap(mx, my);
    const nx = -(s.y2 - s.y1), ny = s.x2 - s.x1, L = Math.hypot(nx, ny);
    t.onTap(mx + (nx / L) * 50, my + (ny / L) * 50);
    expect(sk.ents.length).toBe(1);
    expect(sk.ents[0].shape.t).toBe('line');
    expect(sk.hidden.size).toBe(0);
  });

  it('block là một khối; phá khối; sửa chữ; xuất DXF bỏ phần đã xoá', async () => {
    const d = await sample();
    const { t, sk, sp, bi, seed } = baseTool(d);
    // sửa một dòng chữ của bản vẽ gốc
    const ti = sp.texts.findIndex((x) => runsToString(x.lines) === 'Mặt bằng kết cấu sàn tầng 2');
    expect(ti).toBeGreaterThanOrEqual(0);
    const tx = sp.texts[ti];
    const b = boundsOf(bi.proto(tx.ent).shape);
    t.submit('ed');
    t.onTap((b.minX + b.maxX) / 2, (b.minY + b.maxY) / 2);
    expect(t.ask).not.toBeNull();
    expect(seed()).toBe('Mặt bằng kết cấu sàn tầng 2');
    t.submit('Mặt bằng sàn tầng 3');
    expect(sk.hidden.has(tx.ent)).toBe(true);
    const edited = sk.ents.find((e) => e.shape.t === 'text')!;
    expect(textString(edited.shape as any)).toBe('Mặt bằng sàn tầng 3');
    expect((edited.shape as any).ex.ha).toBe(tx.ha);
    t.cancel();
    t.cancel();

    // khối (INSERT): mọi đối tượng con dùng chung một số hiệu
    const g = sp.ents.findIndex((e) => e.g !== undefined);
    if (g >= 0) {
      const unit = bi.unit(g);
      expect(unit.length).toBeGreaterThan(0);
      const proto = bi.proto(g);
      expect(proto.shape.t === 'group' || unit.length === 1).toBe(true);
      t.bsel.add(bi.key(g));
      const n0 = sk.ents.length;
      t.submit('x');
      expect(sk.ents.length).toBeGreaterThan(n0);
      for (const u of unit) expect(sk.hidden.has(u)).toBe(true);
    }

    // xoá thêm một đường thẳng rồi xuất cả bản vẽ
    const ent = sp.ents.findIndex((e, i) => e.t === 'LINE' && e.g === undefined && bi.hasGeom(i));
    sk.hide([ent]);
    const dxf = writeDxf({ data: sk.toJSON(), layers: d.layers, insunits: d.insunits, base: sp });
    fs.mkdirSync('tests/out', { recursive: true });
    fs.writeFileSync('tests/out/edited.dxf', dxf);
    expect(dxf).toContain('CIRCLE');
    const ex = extractSketch(bytes(dxf))!;
    expect(ex.sketch.hidden).toBeUndefined();
    const again = await read(ex.data);
    const texts = again.spaces[0].texts.map((x) => runsToString(x.lines));
    expect(texts).not.toContain('Mặt bằng kết cấu sàn tầng 2');
    expect(texts).toContain('8000');
    // mở lại đầy đủ (bản vẽ gốc + phần đã sửa): chữ mới có mặt
    const full = await read(bytes(dxf));
    expect(full.spaces[0].texts.map((x) => runsToString(x.lines))).toContain('Mặt bằng sàn tầng 3');
    // nạp lại: danh sách ẩn cũ không còn áp dụng
    const sk2 = new Sketch();
    expect(sk2.load(ex.sketch, again.spaces[0].ents.length)).toBe(true);
    expect(sk2.hidden.size).toBe(0);
    // dữ liệu lưu tự động: danh sách ẩn chỉ dùng khi số đối tượng gốc khớp
    const sk3 = new Sketch();
    expect(sk3.load(sk.toJSON(), sp.ents.length)).toBe(true);
    expect(sk3.hidden.size).toBe(sk.hidden.size);
    expect(new Sketch().load(sk.toJSON(), sp.ents.length + 1)).toBe(false);
  });
});

describe('lệnh sửa nâng cao', () => {
  it('STRETCH: chỉ đỉnh trong khung dịch chuyển', () => {
    const { t, sk } = baseTool(null);
    sk.add([{ t: 'pline', pts: [0, 0, 1000, 0, 1000, 500, 0, 500], closed: true }]);
    t.submit('s');
    t.submit('#1200,-100');
    t.submit('#800,600');
    expect(t.selCount).toBe(1);
    t.submit('#0,0');
    t.submit('#300,0');
    expect((sk.ents[0].shape as any).pts).toEqual([0, 0, 1300, 0, 1300, 500, 0, 500]);
    expect(stretchShape({ t: 'line', x1: 0, y1: 0, x2: 10, y2: 0 }, { minX: 5, minY: -1, maxX: 20, maxY: 1 }, 3, 0))
      .toMatchObject({ x1: 0, x2: 13 });
  });

  it('ARRAY chữ nhật và tròn', () => {
    const { t, sk } = baseTool(null);
    sk.add([{ t: 'circle', cx: 0, cy: 0, r: 10 }]);
    t.sel.add(sk.ents[0].id);
    t.submit('ar');
    expect(t.ask?.opts?.length).toBe(2);
    t.submit('R');
    t.submit('2');      // hàng
    t.submit('3');      // cột
    t.submit('100');    // cách hàng
    t.submit('50');     // cách cột
    expect(sk.ents.length).toBe(6);
    expect(sk.ents.map((e) => [(e.shape as any).cx, (e.shape as any).cy])).toContainEqual([100, 100]);
    expect(t.cmd).toBeNull();
    sk.undo();
    expect(sk.ents.length).toBe(1);

    sk.replace([sk.ents[0].id], () => [{ t: 'circle', cx: 100, cy: 0, r: 10 }]);
    t.sel.add(sk.ents[0].id);
    t.submit('ar');
    t.submit('P');
    t.submit('#0,0');
    t.submit('4');
    t.submit('360');
    expect(sk.ents.length).toBe(4);
    const c = sk.ents.map((e) => [Math.round((e.shape as any).cx) + 0, Math.round((e.shape as any).cy) + 0]);
    expect(c).toContainEqual([0, 100]);
    expect(c).toContainEqual([-100, 0]);
    expect(c).toContainEqual([0, -100]);
  });

  it('HATCH: tô đặc và gạch chéo trong vùng kín', () => {
    const loop = loopOf({ t: 'pline', pts: [0, 0, 1000, 0, 1000, 500, 0, 500], closed: true })!;
    const solid = hatchShape(loop, 'solid', 50)!;
    expect(solid.t).toBe('fill');
    expect((solid as any).pts.length).toBe(12);
    const h = hatchShape(loop, 'ansi31', 100)! as any;
    expect(h.t).toBe('group');
    expect(h.items.length).toBeGreaterThan(10);
    for (const it of h.items) {
      for (const [x, y] of [[it.s.x1, it.s.y1], [it.s.x2, it.s.y2]]) {
        expect(x).toBeGreaterThan(-1e-6); expect(x).toBeLessThan(1000 + 1e-6);
        expect(y).toBeGreaterThan(-1e-6); expect(y).toBeLessThan(500 + 1e-6);
      }
    }
    const { t, sk } = baseTool(null);
    sk.add([{ t: 'pline', pts: [0, 0, 1000, 0, 1000, 500, 0, 500], closed: true }, { t: 'circle', cx: 3000, cy: 0, r: 400 }]);
    t.submit('h');
    t.onTap(500, 250);          // bên trong chữ nhật
    t.onTap(3000, 0);           // bên trong đường tròn
    t.onTap(5000, 5000);        // ngoài mọi vùng
    expect(sk.ents.length).toBe(4);
    t.submit('p');              // đổi mẫu
    expect(t.hatchPat).toBe('ansi32');
    t.submit('v');              // tự vẽ đường bao
    t.submit('#0,1000'); t.submit('#500,1000'); t.submit('#500,1500');
    t.submit('');
    expect(sk.ents.length).toBe(5);
  });

  it('MATCHPROP, thuộc tính, grip', () => {
    const { t, sk } = baseTool(null);
    sk.layers.push({ name: 'TRUC', color: 0xff0000 });
    sk.addEnts([{ layer: 'TRUC', color: 0x00ff00, lt: 'center', shape: { t: 'line', x1: 0, y1: 0, x2: 100, y2: 0 } }]);
    sk.add([{ t: 'line', x1: 0, y1: 500, x2: 100, y2: 500 }]);
    t.submit('ma');
    t.onTap(50, 0);
    t.onTap(50, 500);
    expect(sk.ents[1]).toMatchObject({ layer: 'TRUC', color: 0x00ff00, lt: 'center' });
    t.cancel();
    // đổi thuộc tính cho đối tượng đang chọn
    t.onTap(50, 500);
    t.applyProps({ color: undefined, lt: 'dashed' });
    expect(sk.ents[1].color).toBeUndefined();
    expect(sk.ents[1].lt).toBe('dashed');
    // grip: kéo đầu mút
    const g = t.grips();
    expect(g.length).toBe(3);
    t.onTap(100, 500);
    expect(t.cmd).toBe('grip');
    t.submit('#100,800');
    expect(sk.ents[1].shape).toMatchObject({ x1: 0, y1: 500, x2: 100, y2: 800 });
    expect(t.sel.has(sk.ents[1].id)).toBe(true);
    expect(gripsOf({ t: 'circle', cx: 0, cy: 0, r: 5 }).length).toBe(10);
    expect(moveGrip({ t: 'circle', cx: 0, cy: 0, r: 5 }, 1, 8, 0)).toMatchObject({ r: 8 });
    // đường thẳng mới dùng màu / kiểu nét hiện hành
    sk.curColor = 0xff00ff; sk.curLt = 'hidden';
    sk.add([{ t: 'line', x1: 0, y1: 0, x2: 1, y2: 1 }]);
    expect(sk.ents[2]).toMatchObject({ color: 0xff00ff, lt: 'hidden' });
  });

  it('chép / dán', () => {
    const { t, sk } = baseTool(null);
    sk.add([{ t: 'line', x1: 100, y1: 100, x2: 300, y2: 200 }]);
    t.sel.add(sk.ents[0].id);
    t.copyClip();
    expect(t.clip?.ents.length).toBe(1);
    expect(t.clip).toMatchObject({ x: 100, y: 100 });
    t.start('paste');
    t.submit('#1000,1000');
    expect(sk.ents.length).toBe(2);
    expect(sk.ents[1].shape).toMatchObject({ x1: 1000, y1: 1000, x2: 1200, y2: 1100 });
    expect(t.cmd).toBeNull();
  });

  it('polar tracking bám góc chẵn', () => {
    const { t } = baseTool(null);
    t.polar = true;
    t.polarStep = 45;
    t.start('line');
    t.submit('#0,0');
    const r = t.snapAt(500, 4);      // gần phương ngang
    expect(r.y).toBeCloseTo(0);
    const q = t.snapAt(300, 304);    // gần 45°
    expect(q.x).toBeCloseTo(q.y);
    const f = t.snapAt(500, 120);    // không gần góc nào
    expect(f).toMatchObject({ x: 500, y: 120 });
  });
});

describe('kích thước và ghi chú', () => {
  it('bán kính, đường kính, góc, leader', () => {
    const st = { ar: 1, pr: -1, lf: 1 };
    const r = radialDim({ t: 'circle', cx: 0, cy: 0, r: 500 }, 900, 0, false, 100, st) as any;
    expect(r.t).toBe('group');
    expect(r.items.some((i: any) => i.s.t === 'text' && i.s.s === 'R500')).toBe(true);
    const dia = radialDim({ t: 'circle', cx: 0, cy: 0, r: 500 }, 900, 0, true, 100, st) as any;
    expect(dia.items.some((i: any) => i.s.t === 'text' && i.s.s === 'Ø1000')).toBe(true);
    const a = angularDim({ t: 'line', x1: 0, y1: 0, x2: 1000, y2: 0 }, { t: 'line', x1: 0, y1: 0, x2: 0, y2: 1000 }, 300, 300, 50, st) as any;
    expect(a.items.some((i: any) => i.s.t === 'text' && i.s.s === '90°')).toBe(true);
    const a2 = angularDim({ t: 'line', x1: 0, y1: 0, x2: 1000, y2: 0 }, { t: 'line', x1: 0, y1: 0, x2: 1000, y2: 1000 }, 300, 100, 50, st) as any;
    expect(a2.items.some((i: any) => i.s.t === 'text' && i.s.s === '45°')).toBe(true);
    const a3 = angularDim({ t: 'line', x1: 0, y1: 0, x2: 1000, y2: 0 }, { t: 'line', x1: 0, y1: 0, x2: 1000, y2: 1000 }, -100, 300, 50, st) as any;
    expect(a3.items.some((i: any) => i.s.t === 'text' && i.s.s === '135°')).toBe(true);
    expect(angularDim({ t: 'line', x1: 0, y1: 0, x2: 1, y2: 0 }, { t: 'line', x1: 0, y1: 5, x2: 1, y2: 5 }, 3, 3, 1, st)).toBeNull();
    const l = leaderShape([0, 0, 500, 500], 'Ø12a200', 100, st) as any;
    expect(l.items.some((i: any) => i.s.t === 'text' && i.s.s === 'Ø12a200')).toBe(true);
    expect(l.items.some((i: any) => i.s.t === 'fill')).toBe(true);
  });

  it('lệnh DRA, DAN, DCO, LE và kiểu kích thước', () => {
    const { t, sk } = baseTool(null);
    sk.add([{ t: 'circle', cx: 0, cy: 0, r: 500 }, { t: 'line', x1: 2000, y1: 0, x2: 3000, y2: 0 }, { t: 'line', x1: 2000, y1: 0, x2: 2000, y2: 1000 }]);
    t.submit('dra');
    t.onTap(500, 0);
    t.submit('#900,300');
    expect(sk.ents.length).toBe(4);
    expect(sk.ents[3].shape.t).toBe('group');
    t.cancel();
    t.submit('dan');
    t.onTap(2500, 0);
    t.onTap(2000, 500);
    t.submit('#2300,300');
    expect(sk.ents.length).toBe(5);
    t.cancel();

    sk.dim = { ar: 1, pr: 1, lf: 0.001 };
    t.submit('dli');
    t.submit('#0,2000'); t.submit('#1000,2000'); t.submit('#500,2300');
    const d1 = sk.ents[5].shape as any;
    expect(d1).toMatchObject({ t: 'dim', ar: 1, pr: 1, lf: 0.001 });
    expect(dimLabel(d1)).toBe('1.0');
    expect(dimGeom(d1).fills.length).toBe(12);
    t.cancel();
    t.submit('dco');
    t.submit('#2500,2000');
    t.submit('#4000,2000');
    t.submit('');
    expect(sk.ents.length).toBe(8);
    expect(sk.ents[6].shape).toMatchObject({ x1: 1000, x2: 2500, py: 2300 });
    expect(sk.ents[7].shape).toMatchObject({ x1: 2500, x2: 4000 });
    expect(dimLabel(sk.ents[7].shape as any)).toBe('1.5');

    // ghi đè chữ kích thước bằng lệnh ED
    t.submit('ed');
    t.onTap(1750, 2300);
    t.submit('<> m');
    t.cancel();
    expect(dimLabel(sk.ents.find((e) => (e.shape as any).x1 === 1000 && e.shape.t === 'dim')!.shape as any)).toBe('1.5 m');

    t.submit('le');
    t.submit('#0,-1000'); t.submit('#400,-600');
    expect(t.freeText).toBe(true);
    t.submit('Thép Ø12');
    const le = sk.ents[sk.ents.length - 1].shape as any;
    expect(le.name).toBe('LEADER');
    expect(le.items.some((i: any) => i.s.t === 'text' && i.s.s === 'Thép Ø12')).toBe(true);

    // xuất DXF: mũi tên thành SOLID, kiểu nét có trong bảng LTYPE
    sk.addEnts([{ layer: '0', lt: 'center', shape: { t: 'line', x1: 0, y1: 0, x2: 9, y2: 9 } }]);
    const dxf = writeDxf({ data: sk.toJSON(), layers: [], insunits: 4 });
    expect(dxf).toContain('SOLID');
    expect(dxf).toMatch(/LTYPE\r\n\s*2\r\nCENTER/);
    expect(dxf).toMatch(/LINE\r\n8\r\n0\r\n6\r\nCENTER/);
    const ex = extractSketch(bytes(dxf))!;
    expect(ex.sketch.dim).toEqual({ ar: 1, pr: 1, lf: 0.001 });
  });
});

describe('in PDF', () => {
  it('bố cục đúng tỉ lệ', () => {
    const area = { minX: 0, minY: 0, maxX: 20000, maxY: 10000 };
    const L = plotLayout({ paper: 'A3', landscape: true, area, scale: 100, unitMm: 1, mono: true });
    expect(L.pw).toBe(420); expect(L.ph).toBe(297);
    expect(L.k).toBeCloseTo(0.01);
    expect(L.ratio).toBeCloseTo(100);
    expect(L.fits).toBe(true);
    expect(L.page.maxX - L.page.minX).toBeCloseTo(42000);
    expect((L.page.minX + L.page.maxX) / 2).toBeCloseTo(10000);
    const big = plotLayout({ paper: 'A4', landscape: false, area, scale: 50, unitMm: 1, mono: true });
    expect(big.fits).toBe(false);
    const fit = plotLayout({ paper: 'A4', landscape: true, area, scale: 0, unitMm: 1000, mono: true });
    expect(fit.k).toBeCloseTo(287 / 20000);
    expect(fit.ratio).toBeCloseTo(1000 / (287 / 20000));
  });

  it('file PDF hợp lệ về cấu trúc', async () => {
    const img = { x: 0, y: 0, w: 2, h: 1, data: new Uint8Array([0x78, 0x9c, 1, 2, 3]), gray: true, filter: 'FlateDecode' };
    const blob = buildPdf(210, 297, 2, 1, [img]);
    const u = new Uint8Array(await blob.arrayBuffer());
    const txt = new TextDecoder('latin1').decode(u);
    expect(txt.startsWith('%PDF-1.4')).toBe(true);
    expect(txt).toContain('/MediaBox [0 0 595.276 841.890]');
    expect(txt.trimEnd().endsWith('%%EOF')).toBe(true);
    const xref = Number(/startxref\n(\d+)/.exec(txt)![1]);
    expect(txt.slice(xref, xref + 4)).toBe('xref');
    // mỗi dòng trong bảng xref trỏ đúng vào "n 0 obj"
    const rows = txt.slice(xref).split('\n').slice(3, 3 + 5);
    rows.forEach((row, i) => expect(txt.slice(Number(row.slice(0, 10)), Number(row.slice(0, 10)) + 7)).toBe(`${i + 1} 0 obj`));
  });
});

describe('3.2 – trợ giúp đặt điểm', () => {
  it('FROM, M2P và bắt tiếp tuyến', () => {
    const { t, sk } = baseTool(null);
    t.submit('l');
    t.submit('from'); t.submit('100,100'); t.submit('50,0');
    t.submit('0,10');
    t.enter();
    expect(sk.ents[0].shape).toMatchObject({ t: 'line', x1: 150, y1: 100, x2: 150, y2: 110 });
    t.exit();
    t.submit('c');
    t.submit('m2p'); t.submit('0,0'); t.submit('10,20'); t.submit('5');
    expect(sk.ents[1].shape).toMatchObject({ t: 'circle', cx: 5, cy: 10, r: 5 });
    t.exit();
    // tiếp tuyến: từ (100,0) tới đường tròn tâm (0,0) bán kính 50
    sk.add([{ t: 'circle', cx: 0, cy: 0, r: 50 }]);
    t.submit('l'); t.submit('#100,0'); t.submit('tan');
    const r = t.snapAt(26, 44);
    expect(r.type).toBe('tan');
    expect(r.x).toBeCloseTo(25, 6);
    expect(r.y).toBeCloseTo(Math.sqrt(1875), 6);
  });

  it('Object snap tracking: dóng ngang và đứng từ hai điểm', () => {
    const { t, sk } = baseTool(null);
    sk.add([{ t: 'line', x1: 0, y1: 0, x2: 100, y2: 0 }, { t: 'line', x1: 300, y1: 200, x2: 300, y2: 400 }]);
    t.acqDelay = 0;
    t.submit('l');
    t.snapAt(100, 1); t.snapAt(100, 0);          // ghi nhớ mút (100,0)
    t.snapAt(300, 201); t.snapAt(300, 200);      // ghi nhớ mút (300,200)
    const r = t.snapAt(103, 197);                // gần giao của đường đứng qua (100,0) và đường ngang qua (300,200)
    expect([r.x, r.y]).toEqual([100, 200]);
    t.otrack = false;
    const q = t.snapAt(103, 197);
    expect([q.x, q.y]).toEqual([103, 197]);
  });
});
