import { describe, it, expect } from 'vitest';
import fs from 'fs';
import { Dwg_File_Type, LibreDwg } from '@mlightcad/libredwg-web';
import { buildDrawing } from '../src/parsers/build';
import { runsToString } from '../src/text/mtext';

let lib: any;
async function load(file: string) {
  lib ??= await LibreDwg.create('./node_modules/@mlightcad/libredwg-web/wasm/');
  const buf = fs.readFileSync(file);
  const dxf = file.endsWith('.dxf');
  const dwg = lib.dwg_read_data(new Uint8Array(buf).buffer, dxf ? Dwg_File_Type.DXF : Dwg_File_Type.DWG);
  const db = lib.convert(dwg);
  lib.dwg_free(dwg);
  return buildDrawing(db, file, dxf ? 'DXF' : 'DWG');
}

describe('đọc file mẫu', () => {
  for (const f of ['example_2000.dwg', 'example_2018.dwg', 'example_2000.dxf']) {
    it(f, async () => {
      const d = await load('samples/' + f);
      const ms = d.spaces[0];
      expect(ms.batches.length).toBeGreaterThan(0);
      expect(ms.texts.length).toBeGreaterThan(0);
    });
  }
});

describe('file mẫu mặt bằng tiếng Việt', () => {
  it('chữ TCVN3 / VNI / Unicode, diện tích, layout', async () => {
    const d = await load('samples/mat-bang-mau.dxf');
    const ms = d.spaces[0];
    const texts = ms.texts.map(t => runsToString(t.lines));
    expect(texts).toContain('Mặt bằng kết cấu sàn tầng 2');
    expect(texts).toContain('Tỷ lệ 1/100 - Cột C1 400x400');
    expect(texts.some(t => t.includes('Ø12a200'))).toBe(true);
    expect(texts).toContain('8000');

    // polyline kín có cung: 3000×2000 + nửa tròn R1000
    const lw = ms.ents.find(e => e.t === 'POLYLINE' && e.p?.closed && Math.abs(Number(e.p.area) - 7570796.3268) < 0.01);
    expect(lw).toBeTruthy();
    expect(lw!.poly!.length).toBeGreaterThan(8);
    // polyline 2D kín 2000×600
    expect(ms.ents.some(e => e.t === 'POLYLINE' && Math.abs(Number(e.p?.area) - 1200000) < 1e-3)).toBe(true);

    // toạ độ lớn: gốc dời về gần bản vẽ để float32 không bị rung
    expect(Math.abs(ms.ox - 500000)).toBeLessThan(50000);

    const lay = d.spaces.find(s => s.paper);
    expect(lay?.name).toBe('Bản in A3');
    expect(lay!.viewports.length).toBe(1);
  });
});
