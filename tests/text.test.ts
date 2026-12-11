import { describe, it, expect } from 'vitest';
import { tcvn3ToUnicode, vniToUnicode, encOfFont, convertVn } from '../src/text/vn';
import { parseMText, runsToString, plainText } from '../src/text/mtext';

describe('chữ tiếng Việt', () => {
  it('TCVN3 → Unicode', () => {
    expect(tcvn3ToUnicode('Bª t«ng cèt thÐp')).toBe('Bê tông cốt thép');
    expect(tcvn3ToUnicode('MÆt b»ng', true)).toBe('MẶT BẰNG');
  });

  it('VNI → Unicode', () => {
    expect(vniToUnicode('Tyû leä 1/100 - Coät C1')).toBe('Tỷ lệ 1/100 - Cột C1');
    expect(vniToUnicode('Ñöôøng')).toBe('Đường');
  });

  it('nhận dạng bảng mã theo tên font', () => {
    expect(encOfFont('VNTIME.TTF')).toBe('tcvn3');
    expect(encOfFont('.VnTimeH')).toBe('tcvn3h');
    expect(encOfFont('VNI-Times.ttf')).toBe('vni');
    expect(encOfFont('arial.ttf')).toBe('none');
    expect(encOfFont(undefined)).toBe('none');
    expect(convertVn('Unicode giữ nguyên', 'none')).toBe('Unicode giữ nguyên');
  });

  it('mã đặc biệt %%c %%d %%p', () => {
    expect(plainText('%%c12a200 %%p0.05 45%%d', 'none')).toBe('Ø12a200 ±0.05 45°');
  });

  it('phân tích MTEXT: xuống dòng, định dạng, phân số, đổi font giữa chừng', () => {
    const lines = parseMText('{\\fArial|b1;Dầm D1}\\PThép \\S1^2;\\PGhi chú\\~1', 100, 'none');
    expect(lines.length).toBe(3);
    const s = runsToString(lines);
    expect(s).toContain('Dầm D1');
    expect(s).toContain('1/2');
    expect(s).toContain('Ghi chú 1');
    const vn = runsToString(parseMText('{\\f.VnTime|b0;Bª t«ng}', 100, 'none'));
    expect(vn).toBe('Bê tông');
    const h = parseMText('{\\H2x;A}B', 100, 'none')[0];
    expect(h[0].h).toBe(200);
  });
});
