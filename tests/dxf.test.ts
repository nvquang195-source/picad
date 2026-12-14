import { describe, it, expect } from 'vitest';
import fs from 'fs';
import { Dwg_File_Type, LibreDwg } from '@mlightcad/libredwg-web';
import { buildDrawing } from '../src/parsers/build';
import { runsToString } from '../src/text/mtext';
import { Sketch } from '../src/sketch/model';
import { blankDxf, dxfText, extractSketch, nearestAci, writeDxf } from '../src/sketch/dxf';
import { FG_COLOR } from '../src/model/types';

let lib: any;
async function read(buf: ArrayBuffer, name = 'x.dxf') {
  lib ??= await LibreDwg.create('./node_modules/@mlightcad/libredwg-web/wasm/');
  const dwg = lib.dwg_read_data(buf, Dwg_File_Type.DXF);
  const db = lib.convert(dwg);
  lib.dwg_free(dwg);
  return buildDrawing(db, name, 'DXF');
}
const bytes = (s: string) => new TextEncoder().encode(s).buffer as ArrayBuffer;

function sample() {
  const sk = new Sketch();
  sk.layers.push({ name: 'Ghi chú', color: 0xff0000 });
  sk.add([
    { t: 'line', x1: 0, y1: 0, x2: 8000, y2: 0 },
    { t: 'pline', pts: [0, 0, 4000, 0, 4000, 3000, 0, 3000], closed: true },
    { t: 'circle', cx: 2000, cy: 1500, r: 500 },
    { t: 'arc', cx: 0, cy: 0, r: 1000, a0: 0, a1: Math.PI / 2 },
  ]);
  sk.add([
    { t: 'text', x: 100, y: 3200, h: 250, rot: 0, s: 'Phòng khách Ø12a200' },
    { t: 'dim', x1: 0, y1: 0, x2: 8000, y2: 0, px: 0, py: -800, ang: 0, h: 250 },
  ], 'Ghi chú');
  return sk;
}

describe('xuất DXF', () => {
  it('màu và chữ', () => {
    expect(nearestAci(FG_COLOR)).toBe(7);
    expect(nearestAci(0xff0000)).toBe(1);
    expect(nearestAci(0x00ffff)).toBe(4);
    expect(dxfText('Đo Ø12')).toBe('\\U+0110o \\U+00D812');
  });

  it('PiCAD đọc lại được file đã xuất (chỉ nét vẽ thêm)', async () => {
    const sk = sample();
    const dxf = writeDxf({ data: sk.toJSON(), layers: [{ name: '0', color: FG_COLOR, off: false, frozen: false }], insunits: 4 });
    expect(/^[\x00-\x7f]*$/.test(dxf)).toBe(true);
    fs.mkdirSync('tests/out', { recursive: true });
    fs.writeFileSync('tests/out/sketch.dxf', dxf);
    // mở như một file DXF thường (ví dụ sau khi phần mềm khác lưu lại)
    const d = await read(bytes(dxf.split('\r\n').filter((_, i, a) => !(a[i - (i % 2)] === '999')).join('\r\n')));
    const ms = d.spaces[0];
    const kinds = ms.ents.map((e) => e.t);
    expect(kinds.filter((k) => k === 'CIRCLE').length).toBe(1);
    expect(kinds.filter((k) => k === 'ARC').length).toBe(1);
    expect(kinds.filter((k) => k.startsWith('POLYLINE')).length).toBe(1);
    expect(kinds.filter((k) => k === 'LINE').length).toBeGreaterThanOrEqual(5);
    const texts = ms.texts.map((t) => runsToString(t.lines));
    expect(texts).toContain('Phòng khách Ø12a200');
    expect(texts).toContain('8000');
    expect(d.layers.map((l) => l.name)).toContain('Ghi chú');
    const circle = ms.ents.find((e) => e.t === 'CIRCLE')!;
    expect(circle.p).toMatchObject({ r: 500 });
    const pl = ms.ents.find((e) => e.t.startsWith('POLYLINE'))!;
    expect(Number(pl.p?.area)).toBeCloseTo(12e6);
  });

  it('tách nét vẽ thêm khi mở lại bằng PiCAD', async () => {
    const sk = sample();
    const dxf = writeDxf({ data: sk.toJSON(), layers: [], insunits: 6 });
    const ex = extractSketch(bytes(dxf))!;
    expect(ex.sketch.ents).toEqual(sk.ents);
    expect(ex.sketch.layers).toEqual([{ name: 'Ghi chú', color: 0xff0000 }]);
    const d = await read(ex.data);
    expect(d.insunits).toBe(6);
    expect(d.spaces[0].ents.length).toBe(0);
    expect(extractSketch(bytes('0\nSECTION\n2\nENTITIES\n0\nENDSEC\n0\nEOF\n'))).toBeNull();
  });

  it('bản vẽ trống', async () => {
    const ex = extractSketch(bytes(blankDxf(4)))!;
    const d = await read(ex.data);
    expect(d.spaces[0].ents.length).toBe(0);
    expect(d.insunits).toBe(4);
    expect(d.layers.some((l) => l.name === '0')).toBe(true);
  });

  it('xuất kèm bản vẽ gốc (nét rời)', async () => {
    lib ??= await LibreDwg.create('./node_modules/@mlightcad/libredwg-web/wasm/');
    const src = await read(new Uint8Array(fs.readFileSync('samples/mat-bang-mau.dxf')).buffer as ArrayBuffer);
    const sk = sample();
    const dxf = writeDxf({ data: sk.toJSON(), layers: src.layers, insunits: src.insunits, base: src.spaces[0] });
    fs.writeFileSync('tests/out/full.dxf', dxf);
    const ex = extractSketch(bytes(dxf))!;
    const d = await read(ex.data);
    const a = src.spaces[0], b = d.spaces[0];
    // khung bao gần như cũ, chữ còn nguyên
    expect(Math.abs((b.bounds.maxX - b.bounds.minX) / (a.bounds.maxX - a.bounds.minX) - 1)).toBeLessThan(0.05);
    const ta = a.texts.map((t) => runsToString(t.lines)), tb = b.texts.map((t) => runsToString(t.lines));
    expect(tb).toContain('Mặt bằng kết cấu sàn tầng 2');
    expect(tb.length).toBeGreaterThanOrEqual(ta.length);
    const segs = (s: typeof a) => s.batches.reduce((n, x) => n + x.lines.length / 4, 0);
    expect(segs(b)).toBe(segs(a));
  });
});
