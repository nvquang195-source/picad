import { describe, it, expect } from 'vitest';
import fs from 'fs';
import { Dwg_File_Type, LibreDwg } from '@mlightcad/libredwg-web';
import { buildDrawing } from '../src/parsers/build';
import { runsToString } from '../src/text/mtext';
import { detectVn, convertVn, setSourceCodepage } from '../src/text/vn';

describe('tự nhận biết bảng mã chữ', () => {
  it('đoán đúng TCVN3, VNI, Unicode; không đổi nhầm ký hiệu kỹ thuật', () => {
    expect(detectVn('MÆt b»ng tÇng 2 - DÇm chÝnh')).toBe('Mặt bằng tầng 2 - Dầm chính');
    expect(detectVn('Beâ toâng coát theùp')).toBe('Bê tông cốt thép');
    expect(detectVn('Bê tông cốt thép')).toBe('Bê tông cốt thép');
    expect(detectVn('Ø12a200')).toBe('Ø12a200');
    expect(detectVn('±0.000 & 45°')).toBe('±0.000 & 45°');
    expect(detectVn('D300x600')).toBe('D300x600');
    expect(detectVn('Café crème')).toBe('Café crème');
    expect(detectVn('Ghi chó: Bª t«ng m¸c 250, cèt thÐp nhãm AII')).toBe('Ghi chú: Bê tông mác 250, cốt thép nhóm AII');
    expect(detectVn('Ghi chuù: Theùp chòu löïc')).toBe('Ghi chú: Thép chịu lực');
    expect(detectVn('Ghi chú: Bê tông mác 250')).toBe('Ghi chú: Bê tông mác 250');
    expect(detectVn('SECTION A-A  1:50')).toBe('SECTION A-A  1:50');
    expect(detectVn('Cao ®é +3.600')).toBe('Cao độ +3.600');
  });

  it('chữ Unicode tổ hợp (dấu rời) được ghép lại', () => {
    expect(convertVn('cốt', 'none')).toBe('cốt');
  });

  it('TCVN3 trong file codepage 1258', () => {
    setSourceCodepage('ANSI_1258');
    // "Ð" (byte 0xD0) bị thư viện giải mã thành "Đ" theo 1258
    expect(convertVn('thĐp', 'tcvn3')).toBe('thép');
    setSourceCodepage(null);
  });
});

describe('file DXF R2000 bảng mã ANSI_1258', () => {
  it('hiện đúng chữ tiếng Việt cả 4 kiểu', async () => {
    const lib: any = await LibreDwg.create('./node_modules/@mlightcad/libredwg-web/wasm/');
    const dwg = lib.dwg_read_data(new Uint8Array(fs.readFileSync('samples/bang-ma-1258.dxf')).buffer, Dwg_File_Type.DXF);
    const db = lib.convert(dwg);
    lib.dwg_free(dwg);
    const d = buildDrawing(db, 'x', 'DXF', { legacyCodepage: db.header.DWGCODEPAGE });
    const texts = d.spaces[0].texts.map(t => runsToString(t.lines)).sort();
    expect(texts).toEqual([
      'Bê tông cốt thép',
      'Bê tông cốt thép B25',
      'Bê tông cốt thép Ø12',
      'Mặt bằng tầng 2 - Dầm chính',
    ]);
  });
});
