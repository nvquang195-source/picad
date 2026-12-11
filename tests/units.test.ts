import { describe, it, expect } from 'vitest';
import { Units, fmtNum, fmtAngle, unitFromInsunits } from '../src/model/units';

describe('đơn vị & định dạng', () => {
  it('đổi đơn vị độ dài và diện tích', () => {
    const u = new Units({ drawUnit: 'auto', dispUnit: 'm', decimals: 2, scale: 1 }, 4); // 4 = mm
    expect(u.len(8000)).toBeCloseTo(8);
    expect(u.areaM2(3000 * 2000)).toBeCloseTo(6);
    const cm = new Units({ drawUnit: 'cm', dispUnit: 'mm', decimals: 0, scale: 2 }, 4);
    expect(cm.len(10)).toBeCloseTo(200);
    expect(unitFromInsunits(6)).toBe('m');
    expect(unitFromInsunits(0)).toBe('mm');
  });

  it('định dạng số kiểu Việt Nam', () => {
    expect(fmtNum(8000, 1)).toBe('8.000,0');
    expect(fmtAngle(Math.PI / 4)).toContain('45°00\'00"');
  });
});
