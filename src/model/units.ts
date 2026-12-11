/** Đơn vị và định dạng số đo. */

export type DrawUnit = 'auto' | 'mm' | 'cm' | 'dm' | 'm' | 'in' | 'ft';
export type DispUnit = 'mm' | 'cm' | 'm';

export const UNIT_MM: Record<Exclude<DrawUnit, 'auto'>, number> = {
  mm: 1, cm: 10, dm: 100, m: 1000, in: 25.4, ft: 304.8,
};

export const UNIT_LABEL: Record<Exclude<DrawUnit, 'auto'>, string> = {
  mm: 'mm', cm: 'cm', dm: 'dm', m: 'm', in: 'inch', ft: 'feet',
};

/** Đổi $INSUNITS sang đơn vị. Không xác định → mm (phổ biến nhất ở Việt Nam). */
export function unitFromInsunits(v: number): Exclude<DrawUnit, 'auto'> {
  switch (v) {
    case 1: return 'in';
    case 2: return 'ft';
    case 5: return 'cm';
    case 6: return 'm';
    case 14: return 'dm';
    default: return 'mm';
  }
}

export interface UnitSettings {
  drawUnit: DrawUnit;
  dispUnit: DispUnit;
  decimals: number;
  /** Hệ số tỉ lệ (ví dụ chi tiết vẽ tỉ lệ 1/2 → nhập 2). */
  scale: number;
}

export class Units {
  constructor(public s: UnitSettings, public insunits: number) {}

  get drawUnit(): Exclude<DrawUnit, 'auto'> {
    return this.s.drawUnit === 'auto' ? unitFromInsunits(this.insunits) : this.s.drawUnit;
  }

  /** Độ dài bản vẽ → đơn vị hiển thị. */
  len(v: number): number {
    return (v * (this.s.scale || 1) * UNIT_MM[this.drawUnit]) / UNIT_MM[this.s.dispUnit];
  }

  /** Diện tích bản vẽ → m². */
  areaM2(v: number): number {
    const k = ((this.s.scale || 1) * UNIT_MM[this.drawUnit]) / 1000;
    return v * k * k;
  }

  fmtLen(v: number): string {
    return `${fmtNum(this.len(v), this.s.decimals)} ${this.s.dispUnit}`;
  }

  fmtArea(v: number): string {
    const m2 = this.areaM2(v);
    return `${fmtNum(m2, Math.max(this.s.decimals, 2) + (m2 < 1 ? 2 : 0))} m²`;
  }
}

/** Định dạng số kiểu Việt Nam: phân cách nghìn bằng dấu chấm, thập phân bằng dấu phẩy. */
export function fmtNum(v: number, dec: number): string {
  if (!isFinite(v)) return '—';
  return v.toLocaleString('vi-VN', { minimumFractionDigits: dec, maximumFractionDigits: dec });
}

export function fmtAngle(rad: number): string {
  let d = (rad * 180) / Math.PI;
  d = ((d % 360) + 360) % 360;
  const deg = Math.floor(d);
  const minF = (d - deg) * 60;
  const min = Math.floor(minF);
  const sec = Math.round((minF - min) * 60);
  return `${fmtNum(d, 3)}° (${deg}°${String(min).padStart(2, '0')}'${String(sec === 60 ? 59 : sec).padStart(2, '0')}")`;
}
