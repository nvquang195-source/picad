/**
 * PiCAD Pro – công cụ vẽ và sửa theo kiểu lệnh AutoCAD.
 * Điện thoại: chạm → con trỏ (có bắt điểm) + kính lúp → kéo tay cầm → "Đặt điểm".
 * Máy tính: con trỏ theo chuột, nhấp để đặt điểm, gõ lệnh / toạ độ / độ dài vào dòng lệnh.
 */
import type { SketchLayer, Tool, Viewer } from '../render/viewer';
import { EXT, EXT_INFO, type ExtCmd } from './cmds';
import { arcCSE, boundaryAt, circle3, extendArc } from './geom2';
import { circleHits } from './cmds';
import { SnapIndex, SKETCH_ENT_BASE, arcAt, type SnapResult, type SnapSource, type SnapType } from '../geometry/snap';
import type { Bounds } from '../model/types';
import { cssColor } from '../model/aci';
import { FG_COLOR } from '../model/types';
import type { Mat } from '../geometry/math';
import { arcPolyline, arcSegments, pointInPolygon, polygonArea, sweepOf } from '../geometry/math';
import {
  DIM_DEFAULT, HATCH_NAME, Sketch, arc3, boundsOf, buildPrims, distTo, explodeShape, extendLine, geomOf, gripsOf, hatchShape,
  hitRect, loopOf, mirrorMat, moveGrip, offsetShape, rotateMat, scaleMat, stretchShape, textString, transformShape, trimShape,
  unionBounds, withText, type Geom, type HatchPat, type SEnt, type Shape,
} from './model';
import { angularDim, leaderShape, radialDim } from './dims';
import type { BaseIndex, Proto } from './base';
import { drawSketch, fillShapeText, pathFill, pathSelection, pathShape, type MapFn } from './render';
import {
  HANDLE_OFFSET, HANDLE_R, SNAP_DEFAULT, SNAP_LABEL, drawCrosshair, drawSnapMarker, drawTip,
} from '../tools/measure';

export type Cmd =
  | 'line' | 'pline' | 'rect' | 'polygon' | 'circle' | 'arc' | 'text' | 'dimali' | 'dimlin'
  | 'erase' | 'move' | 'copy' | 'rotate' | 'mirror' | 'scale' | 'offset' | 'trim' | 'extend' | 'fillet' | 'explode' | 'ed'
  | 'stretch' | 'array' | 'hatch' | 'matchprop' | 'dimrad' | 'dimdia' | 'dimang' | 'dimcont' | 'leader' | 'paste' | 'grip' | 'window'
  | 'layiso' | 'layoff' | 'laylck' | 'layulk' | 'laymcur' | ExtCmd;

export interface CmdInfo {
  /** Tên lệnh AutoCAD. */
  name: string;
  /** Tên tiếng Việt. */
  label: string;
  /** Tên ngắn cho nút trên điện thoại. */
  short?: string;
  alias: string[];
  group: 'draw' | 'edit';
}

export const CMDS: Record<Cmd, CmdInfo> = {
  line: { name: 'LINE', label: 'Đường thẳng', short: 'Đ.thẳng', alias: ['l', 'line'], group: 'draw' },
  pline: { name: 'PLINE', label: 'Polyline', alias: ['pl', 'pline'], group: 'draw' },
  rect: { name: 'RECTANG', label: 'Chữ nhật', alias: ['rec', 'rectang', 'rectangle'], group: 'draw' },
  polygon: { name: 'POLYGON', label: 'Đa giác đều', short: 'Đa giác', alias: ['pol', 'polygon'], group: 'draw' },
  circle: { name: 'CIRCLE', label: 'Đường tròn', short: 'Đ.tròn', alias: ['c', 'circle'], group: 'draw' },
  arc: { name: 'ARC', label: 'Cung 3 điểm', short: 'Cung', alias: ['a', 'arc'], group: 'draw' },
  text: { name: 'TEXT', label: 'Chữ', alias: ['t', 'dt', 'text'], group: 'draw' },
  dimlin: { name: 'DIMLINEAR', label: 'Kích thước', short: 'K.thước', alias: ['dli', 'dimlinear', 'dim'], group: 'draw' },
  dimali: { name: 'DIMALIGNED', label: 'Kích thước xiên', short: 'KT xiên', alias: ['dal', 'dimaligned'], group: 'draw' },
  move: { name: 'MOVE', label: 'Di chuyển', alias: ['m', 'move'], group: 'edit' },
  copy: { name: 'COPY', label: 'Sao chép', alias: ['co', 'cp', 'copy'], group: 'edit' },
  rotate: { name: 'ROTATE', label: 'Xoay', alias: ['ro', 'rotate'], group: 'edit' },
  mirror: { name: 'MIRROR', label: 'Đối xứng', alias: ['mi', 'mirror'], group: 'edit' },
  scale: { name: 'SCALE', label: 'Tỉ lệ', alias: ['sc', 'scale'], group: 'edit' },
  offset: { name: 'OFFSET', label: 'Song song', alias: ['o', 'offset'], group: 'edit' },
  trim: { name: 'TRIM', label: 'Cắt', alias: ['tr', 'trim'], group: 'edit' },
  extend: { name: 'EXTEND', label: 'Kéo dài', alias: ['ex', 'extend'], group: 'edit' },
  fillet: { name: 'FILLET', label: 'Bo góc', alias: ['f', 'fillet'], group: 'edit' },
  stretch: { name: 'STRETCH', label: 'Kéo giãn', alias: ['s', 'stretch'], group: 'edit' },
  array: { name: 'ARRAY', label: 'Nhân bản theo mảng', short: 'Mảng', alias: ['ar', 'array'], group: 'edit' },
  matchprop: { name: 'MATCHPROP', label: 'Sao chép thuộc tính', short: 'Chép t.tính', alias: ['ma', 'matchprop'], group: 'edit' },
  hatch: { name: 'HATCH', label: 'Tô mặt cắt', short: 'Tô (hatch)', alias: ['h', 'bh', 'hatch'], group: 'draw' },
  dimrad: { name: 'DIMRADIUS', label: 'Kích thước bán kính', short: 'KT bán kính', alias: ['dra', 'dimradius', 'dimrad'], group: 'draw' },
  dimdia: { name: 'DIMDIAMETER', label: 'Kích thước đường kính', short: 'KT đ.kính', alias: ['ddi', 'dimdiameter', 'dimdia'], group: 'draw' },
  dimang: { name: 'DIMANGULAR', label: 'Kích thước góc', short: 'KT góc', alias: ['dan', 'dimangular', 'dimang'], group: 'draw' },
  dimcont: { name: 'DIMCONTINUE', label: 'Kích thước nối tiếp', short: 'KT nối tiếp', alias: ['dco', 'dimcontinue', 'dimcont'], group: 'draw' },
  leader: { name: 'LEADER', label: 'Đường dẫn ghi chú', short: 'Ghi chú', alias: ['le', 'mld', 'leader', 'mleader', 'qleader'], group: 'draw' },
  paste: { name: 'PASTECLIP', label: 'Dán', alias: ['pasteclip', 'paste'], group: 'draw' },
  grip: { name: 'STRETCH', label: 'Kéo điểm nắm', alias: [], group: 'edit' },
  window: { name: 'PLOT', label: 'Chọn khung in', alias: [], group: 'draw' },
  ed: { name: 'TEXTEDIT', label: 'Sửa chữ', alias: ['ed', 'ddedit', 'textedit', 'tedit'], group: 'edit' },
  explode: { name: 'EXPLODE', label: 'Phá khối', alias: ['x', 'explode'], group: 'edit' },
  layiso: { name: 'LAYISO', label: 'Chỉ hiện layer của đối tượng chọn', short: 'Cô lập layer', alias: ['layiso'], group: 'edit' },
  layoff: { name: 'LAYOFF', label: 'Tắt layer của đối tượng', short: 'Tắt layer', alias: ['layoff', 'layfrz'], group: 'edit' },
  laylck: { name: 'LAYLCK', label: 'Khoá layer của đối tượng', short: 'Khoá layer', alias: ['laylck'], group: 'edit' },
  layulk: { name: 'LAYULK', label: 'Mở khoá layer của đối tượng', short: 'Mở khoá', alias: ['layulk'], group: 'edit' },
  laymcur: { name: 'LAYMCUR', label: 'Lấy layer của đối tượng làm layer hiện hành', short: 'Layer h.hành', alias: ['laymcur'], group: 'edit' },
  erase: { name: 'ERASE', label: 'Xoá', alias: ['e', 'erase', 'del', 'delete'], group: 'edit' },
  ...EXT_INFO,
};

const ALIAS = new Map<string, Cmd>();
for (const k of Object.keys(CMDS) as Cmd[]) for (const a of CMDS[k].alias) ALIAS.set(a, k);

/** Lệnh cần chọn đối tượng trước. */
const SNAP_WORD: Record<string, SnapType> = {
  end: 'end', endp: 'end', mid: 'mid', cen: 'center', int: 'int', per: 'perp', perp: 'perp', tan: 'tan', nea: 'near', qua: 'quad', nod: 'node', ins: 'ins',
};
const ONLY = (t: SnapType): Record<SnapType, boolean> => ({ end: false, mid: false, center: false, quad: false, int: false, perp: false, tan: false, near: false, node: false, ins: false, [t]: true });
const NEEDS_SEL = new Set<Cmd>(['erase', 'move', 'copy', 'rotate', 'mirror', 'scale', 'explode', 'array', 'layiso']);
const LAYER_PICK = new Set<Cmd>(['layoff', 'laylck', 'layulk', 'laymcur']);
/** Lệnh áp dụng Ortho khi chọn điểm tiếp theo. */
const ORTHO_CMDS = new Set<Cmd>(['line', 'pline', 'move', 'copy', 'mirror', 'rotate', 'stretch', 'grip', 'leader']);
/** Số đối tượng của bản vẽ gốc tối đa được chuyển thành đối tượng sửa được trong một lần. */
const MAX_ADOPT = 20000;

/** Một đối tượng được nhấp chọn: nét vẽ thêm (id ≥ 0) hoặc đối tượng của bản vẽ gốc (key ≥ 0). */
export interface Picked { id: number; key: number; e: Proto }

export const strip = (e: Proto): Proto => {
  const o: Proto = { layer: e.layer, shape: e.shape };
  if (e.color !== undefined) o.color = e.color;
  if (e.lt) o.lt = e.lt;
  return o;
};

/** Phá khối: trả về các đối tượng con (giữ màu), null nếu không phá được. */
export function explodeEnt(e: Proto): Proto[] | null {
  const s = e.shape;
  if (s.t === 'group') {
    return s.items.map((it) => {
      const o: Proto = { layer: e.layer, shape: it.s };
      const c = it.c !== undefined ? it.c : e.color;
      if (c !== undefined) o.color = c;
      if (e.lt) o.lt = e.lt;
      return o;
    });
  }
  const r = explodeShape(s);
  return r ? r.map((shape) => ({ ...strip(e), shape })) : null;
}

const PICK_CMDS = new Set<Cmd>(['trim', 'extend', 'fillet', 'ed', 'hatch', 'matchprop', 'dimrad', 'dimdia', 'dimang', 'layoff', 'laylck', 'layulk', 'laymcur']);
const HATCH_ORDER: HatchPat[] = ['ansi31', 'ansi32', 'ansi37', 'net', 'conc', 'solid', 'horiz', 'vert'];

/** Dữ liệu chép / dán giữa các bản vẽ. */
export interface Clip { ents: Proto[]; layers: { name: string; color: number }[]; x: number; y: number }

interface Grip { x: number; y: number; id: number; key: number; i: number }

const rectOf = (x0: number, y0: number, x1: number, y1: number): Bounds => (
  { minX: Math.min(x0, x1), minY: Math.min(y0, y1), maxX: Math.max(x0, x1), maxY: Math.max(y0, y1) }
);

type Stage = '' | 'sel' | 'pt' | 'txt' | 'val' | 'pick' | 'side';

export interface DrawCallbacks {
  onChange(): void;
  onMessage(msg: string): void;
  /** Điền sẵn nội dung vào ô nhập (ví dụ khi sửa chữ). */
  onAskText?(init: string): void;
  /** Vừa chép đối tượng vào bộ nhớ tạm (để lưu lại, dán sang bản vẽ khác). */
  onClip?(c: Clip): void;
  /** Trạng thái layer (hiện, khoá, hiện hành) vừa đổi. */
  onLayers?(): void;
  /** Chuột phải khi bật "menu chuột phải": mở menu tại vị trí con trỏ (px màn hình). */
  onMenu?(sx: number, sy: number): void;
}

export interface CmdOption { key: string; label: string; on?: boolean }

/* ------------------------------ đọc số / toạ độ ------------------------------ */

/** Đọc một số (chấp nhận dấu phẩy thập phân). */
export function parseNum(s: string): number | null {
  const t = s.trim().replace(',', '.');
  if (!/^[-+]?(\d+\.?\d*|\.\d+)$/.test(t)) return null;
  const n = Number(t);
  return isFinite(n) ? n : null;
}

export type PtInput =
  | { kind: 'abs' | 'rel' | 'auto'; x: number; y: number }
  /** a: góc tính bằng độ. */
  | { kind: 'polar'; d: number; a: number; abs: boolean }
  | { kind: 'dist'; d: number };

/**
 * Đọc toạ độ kiểu AutoCAD: "x,y" · "#x,y" (tuyệt đối) · "@dx,dy" (tương đối) · "d<góc" (cực) · "d" (độ dài theo hướng con trỏ).
 */
export function parsePointInput(src: string): PtInput | null {
  let s = src.trim();
  let abs = false, rel = false;
  if (s.startsWith('#')) { abs = true; s = s.slice(1).trim(); }
  else if (s.startsWith('@')) { rel = true; s = s.slice(1).trim(); }
  const num = (t: string) => (/^[-+]?(\d+\.?\d*|\.\d+)$/.test(t) ? Number(t) : NaN);
  const pol = s.split('<');
  if (pol.length === 2) {
    const d = num(pol[0].trim()), a = num(pol[1].trim());
    return isFinite(d) && isFinite(a) ? { kind: 'polar', d, a, abs } : null;
  }
  const parts = s.split(/[;,\s]+/).filter(Boolean);
  if (parts.length === 2) {
    const x = num(parts[0]), y = num(parts[1]);
    return isFinite(x) && isFinite(y) ? { kind: abs ? 'abs' : rel ? 'rel' : 'auto', x, y } : null;
  }
  if (parts.length === 1 && !abs) {
    const d = num(parts[0]);
    return isFinite(d) ? { kind: 'dist', d } : null;
  }
  return null;
}

/** cos, sin của góc tính bằng độ – chính xác tuyệt đối với bội số của 90°. */
export function trigDeg(deg: number): [number, number] {
  const q = ((deg % 360) + 360) % 360;
  if (q === 0) return [1, 0];
  if (q === 90) return [0, 1];
  if (q === 180) return [-1, 0];
  if (q === 270) return [0, -1];
  const r = (deg * Math.PI) / 180;
  return [Math.cos(r), Math.sin(r)];
}

/** Làm tròn "đẹp" 1 – 2 – 2.5 – 5 × 10ⁿ. */
export function niceNum(v: number): number {
  if (!(v > 0) || !isFinite(v)) return 1;
  const e = Math.pow(10, Math.floor(Math.log10(v)));
  const m = v / e;
  return (m < 1.5 ? 1 : m < 2.25 ? 2 : m < 3.5 ? 2.5 : m < 7.5 ? 5 : 10) * e;
}

/** Số để điền sẵn vào ô nhập (không có dấu ngăn nghìn). */
const fmtPlain = (v: number) => String(+v.toPrecision(10));

/** Khoảng cách gợi ý cho ARRAY: kích thước đối tượng + một nửa. */
const niceStep = (size: number) => (size > 0 ? +(size * 1.5).toPrecision(3) : 1);

const fmt = (v: number) => {
  const a = Math.abs(v);
  const s = a >= 1000 ? v.toFixed(1) : a >= 10 ? v.toFixed(2) : v.toFixed(3);
  return s.replace(/\.?0+$/, '');
};

/* ------------------------------ lớp hiển thị ------------------------------ */

/** Gắn Sketch vào khung nhìn: vẽ, bắt điểm, khung bao. */
export class SketchView implements SketchLayer {
  selected = new Set<number>();
  hot = -1;
  dark = true;
  private idxVersion = -1;
  private src: SnapSource | null = null;
  private layerMap = new Map<string, number>();
  private layerKey: unknown = null;

  constructor(public sketch: Sketch, private v: Viewer) {}

  /** Chỉ số layer theo tên trong bản vẽ đang mở (-1 nếu chưa có). */
  layerIndex(name: string): number {
    const d = this.v.drawing;
    if (!d) return -1;
    if (this.layerKey !== d || this.layerMap.size !== d.layers.length) {
      this.layerMap.clear();
      d.layers.forEach((l, i) => { if (!this.layerMap.has(l.name)) this.layerMap.set(l.name, i); });
      this.layerKey = d;
    }
    return this.layerMap.get(name) ?? -1;
  }

  layerVisible = (name: string): boolean => {
    const i = this.layerIndex(name);
    return i < 0 || this.v.layerVisible[i] !== false;
  };

  /** Layer đang hiện và không bị khoá (chọn / sửa được). */
  layerPickable = (name: string): boolean => {
    const i = this.layerIndex(name);
    return i < 0 || (this.v.layerVisible[i] !== false && this.v.layerLocked[i] !== true);
  };

  colorOf = (name: string): string | null => {
    const i = this.layerIndex(name);
    if (i >= 0 && this.v.layerVisible[i] === false) return null;
    return cssColor(i >= 0 ? this.v.drawing!.layers[i].color : FG_COLOR, this.dark);
  };

  /** Bảo đảm bản vẽ có layer này (tạo nếu chưa có). */
  ensureLayer(name: string, color: number) {
    const d = this.v.drawing;
    if (!d || this.layerIndex(name) >= 0) return;
    d.layers.push({ name, color, off: false, frozen: false });
    this.v.layerVisible.push(true);
    this.v.layerLocked.push(false);
  }

  css = (color: number): string => cssColor(color, this.dark);

  layerColor = (name: string): number => {
    const i = this.layerIndex(name);
    return i >= 0 ? this.v.drawing!.layers[i].color : FG_COLOR;
  };

  /** Màu hiển thị (số) của đối tượng. */
  entColor(e: SEnt): number {
    return e.color !== undefined ? e.color : this.layerColor(e.layer);
  }

  draw(ctx: CanvasRenderingContext2D, map: MapFn, scale: number, view?: Bounds) {
    // trong layout (không có `view`): không vẽ đánh dấu chọn
    drawSketch(ctx, this.sketch.ents, map, scale, {
      colorOf: this.colorOf, css: this.css, layerColor: this.layerColor, dark: this.dark, view,
      selected: view ? this.selected : undefined, hot: view ? this.hot : -1,
      widthOf: this.v.printing && this.v.penPx ? (c) => this.v.penPx!(c) / (this.v.dpr || 1) : undefined,
    });
  }

  snapSources(): SnapSource[] {
    const sk = this.sketch;
    if (!sk.ents.length) return [];
    if (!this.src || this.idxVersion !== sk.version) {
      const prims = buildPrims(sk.ents);
      const ents = sk.ents;
      this.src = {
        prims, index: new SnapIndex(prims), entBase: SKETCH_ENT_BASE,
        visible: (i) => this.layerVisible(ents[i]?.layer ?? '0'),
      };
      this.idxVersion = sk.version;
    }
    return [this.src];
  }

  bounds(): Bounds | null {
    return this.sketch.bounds();
  }
}

type LineShape = Extract<Shape, { t: 'line' }>;
type DimShape = Extract<Shape, { t: 'dim' }>;

/** Đa giác đều nội tiếp đường tròn tâm (cx,cy) đi qua (px,py). */
export function polygonShape(cx: number, cy: number, px: number, py: number, sides: number): Shape {
  const r = Math.hypot(px - cx, py - cy), a0 = Math.atan2(py - cy, px - cx);
  const pts: number[] = [px, py];
  for (let k = 1; k < sides; k++) {
    const a = a0 + (2 * Math.PI * k) / sides;
    pts.push(cx + r * Math.cos(a), cy + r * Math.sin(a));
  }
  return { t: 'pline', pts, closed: true };
}

/**
 * Bo góc hai đường thẳng. k1, k2: điểm đã nhấp trên mỗi đường (giữ lại phía được nhấp).
 * Trả về chuỗi báo lỗi nếu không làm được.
 */
export function filletLines(
  l1: LineShape, k1: [number, number], l2: LineShape, k2: [number, number], r: number,
): { l1: LineShape; l2: LineShape; arc: Shape | null } | string {
  const d1x = l1.x2 - l1.x1, d1y = l1.y2 - l1.y1, d2x = l2.x2 - l2.x1, d2y = l2.y2 - l2.y1;
  const den = d1x * d2y - d1y * d2x;
  const L1 = Math.hypot(d1x, d1y), L2 = Math.hypot(d2x, d2y);
  if (!(L1 > 0) || !(L2 > 0) || Math.abs(den) < 1e-9 * L1 * L2) return 'Hai đường thẳng song song, không bo góc được.';
  const t = ((l2.x1 - l1.x1) * d2y - (l2.y1 - l1.y1) * d2x) / den;
  const ix = l1.x1 + t * d1x, iy = l1.y1 + t * d1y;
  // hướng giữ lại trên mỗi đường: phía điểm nhấp so với giao điểm
  const side = (l: LineShape, k: [number, number], L: number) => {
    let ux = (l.x2 - l.x1) / L, uy = (l.y2 - l.y1) / L;
    let sgn = (k[0] - ix) * ux + (k[1] - iy) * uy;
    if (Math.abs(sgn) < 1e-9 * L) sgn = ((l.x1 + l.x2) / 2 - ix) * ux + ((l.y1 + l.y2) / 2 - iy) * uy;
    if (sgn < 0) { ux = -ux; uy = -uy; }
    const a = (l.x1 - ix) * ux + (l.y1 - iy) * uy, b = (l.x2 - ix) * ux + (l.y2 - iy) * uy;
    const far = Math.max(a, b);
    return { ux, uy, far, fx: a >= b ? l.x1 : l.x2, fy: a >= b ? l.y1 : l.y2 };
  };
  const s1 = side(l1, k1, L1), s2 = side(l2, k2, L2);
  if (!(s1.far > 0) || !(s2.far > 0)) return 'Không bo góc được ở phía đã nhấp.';
  if (!(r > 0)) {
    return { l1: { t: 'line', x1: s1.fx, y1: s1.fy, x2: ix, y2: iy }, l2: { t: 'line', x1: ix, y1: iy, x2: s2.fx, y2: s2.fy }, arc: null };
  }
  const cos = Math.max(-1, Math.min(1, s1.ux * s2.ux + s1.uy * s2.uy));
  const half = Math.acos(cos) / 2;
  const tl = r / Math.tan(half);
  if (!(tl < s1.far - 1e-9) || !(tl < s2.far - 1e-9)) return 'Bán kính bo quá lớn so với hai đường thẳng.';
  const t1x = ix + s1.ux * tl, t1y = iy + s1.uy * tl, t2x = ix + s2.ux * tl, t2y = iy + s2.uy * tl;
  const bl = Math.hypot(s1.ux + s2.ux, s1.uy + s2.uy);
  const cd = r / Math.sin(half);
  const cx = ix + ((s1.ux + s2.ux) / bl) * cd, cy = iy + ((s1.uy + s2.uy) / bl) * cd;
  const a1 = Math.atan2(t1y - cy, t1x - cx), a2 = Math.atan2(t2y - cy, t2x - cx);
  const tau = 2 * Math.PI;
  const norm = (a: number) => ((a % tau) + tau) % tau;
  const ccw = norm(a2 - a1) < Math.PI;
  return {
    l1: { t: 'line', x1: s1.fx, y1: s1.fy, x2: t1x, y2: t1y },
    l2: { t: 'line', x1: t2x, y1: t2y, x2: s2.fx, y2: s2.fy },
    arc: { t: 'arc', cx, cy, r, a0: norm(ccw ? a1 : a2), a1: norm(ccw ? a2 : a1) },
  };
}

/* --------------------------------- công cụ --------------------------------- */

export class DrawTool implements Tool {
  cmd: Cmd | null = null;
  stage: Stage = '';
  /** Các điểm đã đặt trong lệnh hiện tại. */
  pts: number[] = [];
  cursor: SnapResult | null = null;
  /** Lưới (F7) và bắt vào lưới (F9); gridStep = 0: tự chọn theo cỡ chữ. */
  grid = false;
  gridSnap = false;
  gridStep = 0;
  /** Dynamic input: hiện chữ đang gõ ngay cạnh con trỏ. */
  dyn = true;
  typed = '';
  /** Chuột phải mở menu thay cho Enter. */
  menuOnRight = false;
  snaps: Record<SnapType, boolean> = { ...SNAP_DEFAULT };
  snapOn = true;
  ortho = false;
  quickPlace = false;
  dark = true;
  fine = false;
  allowDoubleTap = false;
  /** Chế độ kéo khung chọn (điện thoại). */
  boxMode = false;
  /** Lệnh vừa dùng (Enter để lặp lại). */
  lastCmd: Cmd | null = null;
  /** Khoảng cách OFFSET gần nhất. */
  offsetDist = 0;
  /** Nhập đường kính thay vì bán kính (CIRCLE). */
  diam = false;
  /** MIRROR: xoá đối tượng gốc. */
  eraseSrc = false;
  /** POLYGON: số cạnh. */
  sides = 4;
  /** FILLET: bán kính bo (0 = nối nhọn). */
  filletR = 0;
  /** Giao diện máy tính kiểu CAD: con trỏ chữ thập dài + ô chọn. */
  cad = false;
  /** Máy tính: giữ chuột trái và kéo ở chỗ trống = quét khung chọn (như AutoCAD); kéo bản vẽ bằng nút giữa. */
  dragSelect = true;
  /** Cỡ con trỏ chữ thập, % bề rộng màn hình (100 = dài hết màn hình). */
  cursorSize = 5;
  /** Nửa cạnh ô vuông chọn (pickbox), px. */
  pickbox = 5;
  /** Vị trí chuột trên màn hình (để vẽ con trỏ chữ thập). */
  mouse: [number, number] | null = null;
  /** Câu hỏi nhập giá trị (ví dụ chiều cao chữ). */
  ask: { prompt: string; init: string; apply: (s: string) => string | null; text?: boolean; opts?: CmdOption[] } | null = null;
  /** Hàm nhận khung chữ nhật vừa chọn (lệnh chọn khung in). */
  onWindow: ((r: Bounds) => void) | null = null;

  dragging = false;
  box: { x0: number; y0: number; x1: number; y1: number; drag: boolean } | null = null;
  target = -1;
  pickPt: [number, number] = [0, 0];
  /** Đối tượng đã chọn ở bước trước (OFFSET, FILLET): nét vẽ thêm hoặc đối tượng của bản vẽ gốc. */
  picked: Picked | null = null;
  /** Các đối tượng của bản vẽ gốc đang chọn (số hiệu đại diện của khối). */
  bsel = new Set<number>();
  /** Polar tracking: bắt theo các góc bội của `polarStep` (độ) khi đặt điểm tiếp theo. */
  polar = true;
  polarStep = 90;
  /** Tia dẫn hướng đang bắt (để vẽ nét đứt). */
  track: { x: number; y: number; a: number } | null = null;
  /** Object snap tracking (F11): dóng ngang / đứng từ các điểm bắt vừa rê chuột qua. */
  otrack = true;
  acq: { x: number; y: number }[] = [];
  acqCand: { x: number; y: number; t: number } | null = null;
  /** Thời gian phải dừng trên một điểm bắt để ghi nhớ nó (ms). */
  acqDelay = 250;
  trackLines: { x: number; y: number; tx: number; ty: number }[] = [];
  /** FROM: 'wait' = đang chờ điểm gốc tham chiếu; [x,y] = đã có, chờ khoảng lệch. */
  fromBase: 'wait' | [number, number] | null = null;
  /** Bắt điểm một lần (gõ END, MID, CEN… giữa lệnh). */
  snapOnce: SnapType | null = null;
  /** Kiểu vẽ của CIRCLE ('', '2p', '3p') và ARC ('', 'cse', 'sce'). */
  mode = '';
  /** Thông số nhớ giữa các lần chạy lệnh mở rộng (khoảng vát, tỉ lệ chèn block…). */
  mem: Record<string, any> = {};
  /** Trạng thái riêng của lệnh mở rộng đang chạy (xem cmds.ts). */
  ext: Record<string, any> = {};
  /** M2P: điểm giữa của hai điểm sẽ chọn. */
  m2p: number[] | null = null;
  /** Mẫu tô và khoảng cách nét gạch của HATCH. */
  hatchPat: HatchPat = 'ansi31';
  hatchGap = 0;
  /** Thông số ARRAY gần nhất. */
  arr = { polar: false, rows: 1, cols: 4, dy: 0, dx: 0, n: 6, ang: 360 };
  /** Bộ nhớ tạm (COPYCLIP / PASTECLIP). */
  clip: Clip | null = null;
  /** Kích thước thẳng vừa tạo (để DIMCONTINUE nối tiếp). */
  lastDim: DimShape | null = null;
  angA: LineShape | null = null;
  angB: LineShape | null = null;
  grip: Grip | null = null;
  hotGrip: Grip | null = null;
  /** Đối tượng của bản vẽ gốc đang rê chuột qua. */
  hotBase = -1;

  constructor(public v: Viewer, public sk: Sketch, public view: SketchView, public cb: DrawCallbacks) {}

  get sel(): Set<number> { return this.view.selected; }

  /** Tổng số đối tượng đang chọn (nét vẽ thêm + đối tượng của bản vẽ gốc). */
  get selCount(): number { return this.sel.size + this.bsel.size; }

  clearSel() {
    this.sel.clear();
    this.bsel.clear();
  }

  /**
   * Chọn nhanh (QSELECT): mọi đối tượng nhìn thấy, không bị khoá, khớp loại / layer / màu.
   * `kind` là loại hình ('line', 'pline', 'circle', 'arc', 'text', 'dim', 'fill', 'group'); bỏ trống = bất kỳ.
   */
  quickSelect(f: { kind?: string; layer?: string; color?: number }, add = false): number {
    if (!add) this.clearSel();
    let n = 0;
    for (const e of this.sk.ents) {
      if (!this.view.layerPickable(e.layer)) continue;
      if (f.kind && e.shape.t !== f.kind) continue;
      if (f.layer !== undefined && e.layer !== f.layer) continue;
      if (f.color !== undefined && this.view.entColor(e) !== f.color) continue;
      if (!this.sel.has(e.id)) { this.sel.add(e.id); n++; }
    }
    const b = this.base();
    const total = this.v.space?.ents.length ?? 0;
    const layers = this.v.drawing?.layers ?? [];
    if (b) for (let i = 0; i < total; i++) {
      if (b.key(i) !== i || !this.pickable(i) || !b.hasGeom(i)) continue;
      if (f.layer !== undefined && layers[this.v.space!.ents[i].layer]?.name !== f.layer) continue;
      if (f.kind || f.color !== undefined) {
        const p = b.proto(i);
        if (f.kind && p.shape.t !== f.kind) continue;
        if (f.color !== undefined && (p.color !== undefined ? p.color : this.view.layerColor(p.layer)) !== f.color) continue;
      }
      if (!this.bsel.has(i)) { this.bsel.add(i); n++; }
    }
    this.changed();
    return n;
  }

  /** SELECTSIMILAR: chọn thêm mọi đối tượng cùng loại và cùng layer với các đối tượng đang chọn. */
  selectSimilar(): number {
    const keys = new Map<string, { kind: string; layer: string }>();
    for (const e of this.selEnts()) keys.set(e.shape.t + '|' + e.layer, { kind: e.shape.t, layer: e.layer });
    let n = 0;
    for (const k of keys.values()) n += this.quickSelect(k, true);
    return n;
  }

  /** Thay chữ trong mọi dòng chữ một dòng nhìn thấy được (FIND). Trả về số chỗ đã thay. */
  replaceText(find: string, to: string, matchCase = false): number {
    if (!find) return 0;
    const esc = find.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(esc, matchCase ? 'g' : 'gi');
    let n = 0;
    this.sk.batch(() => {
      const ids: number[] = [];
      for (const e of this.sk.ents) {
        if (e.shape.t !== 'text' || e.shape.ex || !this.view.layerPickable(e.layer)) continue;
        if (e.shape.s.search(re) >= 0) ids.push(e.id);
        re.lastIndex = 0;
      }
      const b = this.base();
      const total = this.v.space?.ents.length ?? 0;
      const picks: Picked[] = [];
      if (b) for (const tx of this.v.space?.texts ?? []) {
        const i = tx.ent;
        if (i < 0 || i >= total || b.key(i) !== i || !this.pickable(i)) continue;
        const p = b.proto(i);
        if (p.shape.t !== 'text' || p.shape.ex) continue;
        re.lastIndex = 0;
        if (p.shape.s.search(re) >= 0 && !picks.some((q) => q.key === i)) picks.push({ id: -1, key: i, e: p });
      }
      for (const pk of picks) ids.push(...this.swap(pk, [pk.e.shape]));
      this.sk.replace(ids, (e) => {
        if (e.shape.t !== 'text') return [e.shape];
        re.lastIndex = 0;
        const s2 = e.shape.s.replace(re, () => { n++; return to; });
        return [{ ...e.shape, s: s2 }];
      });
    });
    this.changed();
    return n;
  }

  /** Bảng tra bản vẽ gốc (chỉ khi đang ở Model). */
  /** Cho phép chọn cả đối tượng trên layer bị khoá (lệnh mở khoá layer). */
  anyLayer = false;
  pickable = (ent: number): boolean => this.v.entVisible(ent) && (this.anyLayer || !this.v.entLocked(ent));

  base(): BaseIndex | null {
    return this.v.spaceIdx === 0 && this.v.space ? this.v.baseIndex() : null;
  }

  /** Đối tượng của bản vẽ gốc gần (x,y) nhất – trả về số hiệu đại diện của khối, -1 nếu không có. */
  pickBase(x: number, y: number, r = this.snapRadiusWorld(this.fine ? this.pickbox + 5 : 22), textFirst = false): number {
    const b = this.base(), idx = this.v.snapIndex();
    if (!b || !idx) return -1;
    const e = b.pick(x, y, r, idx.tree, this.pickable, textFirst);
    return e >= 0 ? b.key(e) : -1;
  }

  /**
   * Chọn đối tượng tại (x,y): ưu tiên nét vẽ thêm, sau đó tới bản vẽ gốc.
   * `text` = đang tìm chữ / kích thước để sửa: lấy chữ trước, kể cả khi có nét khác ở gần.
   */
  pickAny(x: number, y: number, text = false): Picked | null {
    if (text) {
      const tid = this.pickAt(x, y, undefined, true);
      if (tid >= 0) return { id: tid, key: -1, e: this.sk.get(tid)! };
      const b = this.base();
      const k = this.pickBase(x, y, undefined, true);
      if (b && k >= 0 && b.proto(k).shape.t === 'text') return { id: -1, key: k, e: b.proto(k) };
    }
    const id = this.pickAt(x, y);
    if (id >= 0) { const e = this.sk.get(id)!; return { id, key: -1, e }; }
    const key = this.pickBase(x, y);
    if (key >= 0) return { id: -1, key, e: this.base()!.proto(key) };
    return null;
  }

  /** Chuyển một đối tượng của bản vẽ gốc thành đối tượng sửa được (ẩn bản gốc). Trả về số hiệu mới. */
  adopt(key: number): number {
    const b = this.base()!;
    this.sk.hide(b.unit(key));
    return this.sk.addEnts([b.proto(key)])[0];
  }

  /** Chuyển mọi đối tượng gốc đang chọn thành đối tượng sửa được. Gọi bên trong sk.batch(). */
  materialize(): boolean {
    if (!this.bsel.size) return true;
    if (this.bsel.size > MAX_ADOPT) {
      this.cb.onMessage(`Đang chọn ${this.bsel.size} đối tượng của bản vẽ gốc – quá nhiều để sửa một lần. Hãy chọn dưới ${MAX_ADOPT} đối tượng.`);
      return false;
    }
    const b = this.base();
    if (!b) return false;
    const hide: number[] = [], add: Proto[] = [];
    for (const k of this.bsel) {
      for (const e of b.unit(k)) hide.push(e);
      add.push(b.proto(k));
    }
    this.sk.hide(hide);
    for (const id of this.sk.addEnts(add)) this.sel.add(id);
    this.bsel.clear();
    return true;
  }

  /** Thay đối tượng đã chọn (nét vẽ thêm hoặc bản vẽ gốc) bằng các đối tượng mới – một bước hoàn tác. */
  swap(pk: Picked, shapes: (Shape | Proto)[]): number[] {
    const full = shapes.map((x) => ('shape' in x ? x : { ...strip(pk.e), shape: x }));
    return this.sk.batch(() => {
      if (pk.id >= 0) this.sk.remove([pk.id]);
      else this.sk.hide(this.base()!.unit(pk.key));
      return this.sk.addEnts(full);
    });
  }

  /** Đổi layer / màu / kiểu nét cho các đối tượng đang chọn. */
  applyProps(patch: Partial<Pick<SEnt, 'layer' | 'color' | 'lt'>>) {
    if (!this.selCount) return;
    this.sk.batch(() => {
      if (!this.materialize()) return;
      this.sk.setProps([...this.sel], patch);
    });
    this.changed();
  }

  changed() {
    this.v.requestRender();
    this.cb.onChange();
  }

  /* ------------------------------ trạng thái lệnh ------------------------------ */

  /** Bắt đầu một lệnh. */
  start(c: Cmd) {
    this.ask = null;
    this.box = null;
    this.cmd = c;
    this.lastCmd = c;
    this.pts = [];
    this.target = -1;
    this.cursor = null;
    this.picked = null;
    this.angA = this.angB = null;
    this.grip = null;
    this.track = null;
    this.resetAids();
    this.ext = {};
    this.mode = '';
    this.anyLayer = c === 'layulk';
    this.syncSel();
    if (c === 'stretch') this.clearSel();
    if (c === 'paste' && !this.clip) {
      this.cmd = null;
      this.stage = '';
      this.cb.onMessage('Chưa chép gì. Chọn đối tượng rồi bấm Ctrl+C (lệnh COPYCLIP) trước.');
      this.changed();
      return;
    }
    if (c === 'dimcont' && !this.findLastDim()) {
      this.cmd = null;
      this.stage = '';
      this.cb.onMessage('Chưa có kích thước thẳng nào để nối tiếp. Dùng DLI hoặc DAL trước.');
      this.changed();
      return;
    }
    if (!this.sk.ents.length && (CMDS[c].group === 'edit') && !this.v.space?.ents.length) {
      this.cmd = null;
      this.stage = '';
      this.cb.onMessage('Bản vẽ chưa có đối tượng nào để sửa.');
      this.changed();
      return;
    }
    const x = EXT[c];
    if (x) {
      if (x.sel && !this.selCount) this.stage = 'sel';
      else if (x.sel) this.afterSelect();
      else { this.stage = x.stage ?? 'pt'; x.begin?.(this); }
      if (this.cmd) this.changed();
      return;
    }
    if (NEEDS_SEL.has(c)) {
      if (this.selCount) this.afterSelect();
      else this.stage = 'sel';
    } else if (c === 'offset' || c === 'polygon') this.stage = 'val';
    else if (PICK_CMDS.has(c)) this.stage = 'pick';
    else this.stage = 'pt';
    this.changed();
  }

  /** Thoát lệnh đang chạy. */
  exit(clearSel = false) {
    this.cmd = null;
    this.stage = '';
    this.pts = [];
    this.target = -1;
    this.picked = null;
    this.angA = this.angB = null;
    this.grip = null;
    this.track = null;
    this.resetAids();
    this.anyLayer = false;
    this.box = null;
    this.ask = null;
    if (!this.fine) this.cursor = null;
    if (clearSel) this.clearSel();
    this.changed();
  }

  resetAids() {
    this.acq = [];
    this.acqCand = null;
    this.trackLines = [];
    this.fromBase = null;
    this.snapOnce = null;
    this.m2p = null;
  }

  /** Nhận một điểm (nhấp hoặc gõ toạ độ), có xét FROM và M2P. */
  feed(x: number, y: number) {
    this.snapOnce = null;
    this.acq = [];
    this.acqCand = null;
    this.trackLines = [];
    if (this.m2p) {
      this.m2p.push(x, y);
      if (this.m2p.length < 4) return;
      const m = this.m2p;
      this.m2p = null;
      x = (m[0] + m[2]) / 2; y = (m[1] + m[3]) / 2;
    }
    if (this.fromBase === 'wait') { this.fromBase = [x, y]; return; }
    this.fromBase = null;
    this.addPoint(x, y);
  }

  /** Cung từ hai điểm đã đặt và điểm thứ ba (x,y), theo kiểu vẽ đang chọn. */
  arcFrom(x: number, y: number): Shape | null {
    const P = this.pts;
    if (this.mode === 'cse') return arcCSE(P[0], P[1], P[2], P[3], x, y);
    if (this.mode === 'sce') return arcCSE(P[2], P[3], P[0], P[1], x, y);
    return arc3(P[0], P[1], P[2], P[3], x, y);
  }

  /** Vẽ tiếp, giữ nguyên kiểu vẽ (2P, 3P, tâm trước…). */
  restartKeep() {
    const m = this.mode;
    this.restart();
    this.mode = m;
  }

  /** Vẽ tiếp đối tượng mới của cùng lệnh. */
  restart() {
    this.pts = [];
    this.target = -1;
    this.picked = null;
    this.angA = this.angB = null;
    this.track = null;
    this.resetAids();
    const x = this.cmd && EXT[this.cmd];
    this.stage = x ? x.stage ?? 'pt' : this.cmd === 'offset' || (this.cmd && PICK_CMDS.has(this.cmd)) ? 'pick' : 'pt';
    if (x) { this.ext = {}; x.begin?.(this); }
    if (!this.fine) this.cursor = null;
    this.changed();
  }

  afterSelect() {
    const x = this.cmd && EXT[this.cmd];
    if (x) {
      this.stage = x.stage ?? 'pt';
      x.begin?.(this);
      if (this.cmd) this.changed();
      return;
    }
    if (this.cmd === 'erase') {
      const n = this.eraseNow();
      this.cb.onMessage(`Đã xoá ${n} đối tượng.`);
      this.exit(true);
    } else if (this.cmd === 'explode') {
      const made = this.sk.batch(() => (this.materialize() ? this.sk.replace([...this.sel], (e) => explodeEnt(e)) : []));
      this.cb.onMessage(made.length ? `Đã phá thành ${made.length} đối tượng.` : 'Chỉ phá được polyline, kích thước và khối (block).');
      this.exit(true);
    } else if (this.cmd === 'layiso') {
      const keep = new Set<number>();
      for (const id of this.sel) { const e = this.sk.get(id); if (e) keep.add(this.view.layerIndex(e.layer)); }
      const b = this.base();
      if (b) for (const k of this.bsel) keep.add(this.view.layerIndex(b.proto(k).layer));
      keep.add(this.view.layerIndex(this.sk.curLayer));
      this.isoPrev = this.v.layerVisible.slice();
      this.v.layerVisible = this.v.layerVisible.map((_, i) => keep.has(i));
      this.cb.onMessage(`Chỉ còn hiện ${keep.size} layer. Gõ LAYUNISO để hiện lại như cũ.`);
      this.cb.onLayers?.();
      this.exit(true);
    } else if (this.cmd === 'array') {
      this.stage = 'val';
      this.arrayAsk();
    } else {
      this.stage = 'pt';
      this.changed();
    }
  }

  /** Bỏ các đối tượng không còn tồn tại khỏi danh sách chọn. */
  syncSel() {
    if (this.sel.size) {
      const live = new Set(this.sk.ents.map((e) => e.id));
      for (const id of [...this.sel]) if (!live.has(id)) this.sel.delete(id);
    }
    if (this.bsel.size) {
      const ok = !!this.base();
      for (const k of [...this.bsel]) if (!ok || this.sk.hidden.has(k)) this.bsel.delete(k);
    }
    if (this.hotBase >= 0 && this.sk.hidden.has(this.hotBase)) this.hotBase = -1;
  }

  /** Xoá mọi đối tượng đang chọn (một bước hoàn tác). Trả về số đối tượng đã xoá. */
  eraseNow(): number {
    const n = this.selCount;
    const b = this.base();
    this.sk.batch(() => {
      this.sk.remove([...this.sel]);
      if (b && this.bsel.size) {
        const all: number[] = [];
        for (const k of this.bsel) for (const e of b.unit(k)) all.push(e);
        this.sk.hide(all);
      }
    });
    this.clearSel();
    return n;
  }

  /** Các đối tượng đang chọn (kể cả của bản vẽ gốc, tối đa `limit`). */
  selEnts(limit = Infinity): Proto[] {
    const out: Proto[] = [];
    if (this.sel.size) for (const e of this.sk.ents) {
      if (out.length >= limit) return out;
      if (this.sel.has(e.id)) out.push(e);
    }
    const b = this.base();
    if (b) for (const k of this.bsel) {
      if (out.length >= limit) break;
      out.push(b.proto(k));
    }
    return out;
  }

  /** Điểm tham chiếu cho toạ độ tương đối, ortho, bắt vuông góc. */
  ref(): [number, number] | null {
    const n = this.pts.length;
    return n >= 2 ? [this.pts[n - 2], this.pts[n - 1]] : null;
  }

  /** Câu nhắc lệnh. */
  get prompt(): string {
    if (this.ask) return this.ask.prompt;
    const tap = this.fine ? 'Nhấp' : 'Chạm';
    const c = this.cmd;
    if (!c) {
      return this.selCount
        ? `Đã chọn ${this.selCount} đối tượng — chọn lệnh ở thẻ Sửa, hoặc ${tap.toLowerCase()} tiếp để chọn thêm.`
        : this.fine ? 'Gõ lệnh (L, PL, REC, C, M, CO, TR…) hoặc chọn lệnh bên trên.'
          : this.boxMode ? 'Kéo ngón tay để vẽ khung chọn: trái → phải chọn nét nằm trọn trong khung, phải → trái chọn cả nét chạm khung.'
            : 'Chọn lệnh để vẽ. Chạm vào nét đã vẽ để chọn.';
    }
    const n = this.pts.length / 2;
    if (this.stage === 'sel') return `Chọn đối tượng (${this.selCount}) rồi bấm ${this.fine ? 'Enter' : '“Xong”'}.`;
    if (this.stage === 'pt') {
      if (this.m2p) return this.m2p.length ? 'M2P – điểm thứ hai (lấy điểm chính giữa)' : 'M2P – điểm thứ nhất';
      if (this.fromBase === 'wait') return 'FROM – chọn điểm gốc tham chiếu';
      if (this.fromBase) return 'FROM – nhập khoảng lệch từ điểm gốc: dx,dy hoặc độ dài<góc';
      if (this.snapOnce) return `Bắt ${SNAP_LABEL[this.snapOnce].toLowerCase()} – nhấp gần đối tượng`;
    }
    const ex = EXT[c];
    if (ex) return ex.prompt(this, n, tap);
    switch (c) {
      case 'line': return n === 0 ? 'Điểm đầu' : 'Điểm tiếp theo — hoặc nhập độ dài';
      case 'pline': return n === 0 ? 'Điểm đầu' : 'Điểm tiếp theo — hoặc nhập độ dài';
      case 'rect': return n === 0 ? 'Góc thứ nhất' : 'Góc đối diện — hoặc nhập rộng,cao';
      case 'polygon':
        if (this.stage === 'val') return `Nhập số cạnh <${this.sides}>`;
        return n === 0 ? `Tâm đa giác (${this.sides} cạnh)` : 'Nhập bán kính đường tròn ngoại tiếp — hoặc chọn điểm';
      case 'ed': return `${tap} vào dòng chữ hoặc kích thước cần sửa`;
      case 'layoff': return `${tap} vào đối tượng thuộc layer cần tắt`;
      case 'laylck': return `${tap} vào đối tượng thuộc layer cần khoá`;
      case 'layulk': return `${tap} vào đối tượng thuộc layer cần mở khoá`;
      case 'laymcur': return `${tap} vào đối tượng có layer muốn dùng làm layer hiện hành`;
      case 'stretch':
        return ['Góc thứ nhất của khung chọn (các đỉnh nằm trong khung sẽ được kéo)', 'Góc đối diện của khung chọn', 'Điểm gốc', 'Điểm đến — hoặc nhập khoảng cách'][n] ?? '';
      case 'array': return n === 0 ? 'Tâm của mảng tròn' : '';
      case 'hatch':
        if (this.stage === 'pt') return n < 3 ? `Điểm thứ ${n + 1} của đường bao` : 'Điểm tiếp theo — Enter để tô';
        return `${tap} vào bên trong vùng kín (polyline kín, chữ nhật, đường tròn) — mẫu ${HATCH_NAME[this.hatchPat].split(' ')[0]}`;
      case 'matchprop': return this.picked ? `${tap} vào đối tượng cần đổi thuộc tính` : `${tap} vào đối tượng mẫu (lấy layer, màu, kiểu nét)`;
      case 'dimrad': case 'dimdia':
        return this.stage === 'pick' ? `${tap} vào đường tròn hoặc cung` : 'Vị trí đặt chữ kích thước';
      case 'dimang':
        if (this.stage === 'pt') return 'Vị trí cung kích thước';
        return this.angA ? `${tap} vào đường thẳng thứ hai` : `${tap} vào đường thẳng thứ nhất`;
      case 'dimcont': return 'Điểm gốc tiếp theo';
      case 'leader':
        if (this.stage === 'txt') return 'Nhập nội dung ghi chú rồi bấm OK';
        return n === 0 ? 'Điểm đầu mũi tên' : 'Điểm đặt chữ';
      case 'paste': return 'Điểm đặt (góc dưới trái của các đối tượng đã chép)';
      case 'grip': return 'Vị trí mới của điểm nắm — hoặc nhập khoảng cách';
      case 'window': return n === 0 ? 'Góc thứ nhất của vùng cần in' : 'Góc đối diện của vùng cần in';
      case 'fillet':
        if (this.stage === 'val') return `Nhập bán kính bo góc <${fmt(this.filletR)}>`;
        return this.target < 0 ? `${tap} vào đường thẳng thứ nhất (bán kính ${fmt(this.filletR)})` : `${tap} vào đường thẳng thứ hai`;
      case 'circle':
        if (this.mode === '2p') return n === 0 ? 'Đầu thứ nhất của đường kính' : 'Đầu thứ hai của đường kính';
        if (this.mode === '3p') return ['Điểm thứ nhất trên đường tròn', 'Điểm thứ hai trên đường tròn', 'Điểm thứ ba trên đường tròn'][n] ?? '';
        return n === 0 ? 'Tâm đường tròn' : this.diam ? 'Nhập đường kính — hoặc chọn điểm' : 'Nhập bán kính — hoặc chọn điểm';
      case 'arc':
        if (this.mode === 'cse') return ['Tâm cung', 'Điểm đầu cung', 'Điểm cuối cung (ngược chiều kim đồng hồ)'][n] ?? '';
        if (this.mode === 'sce') return ['Điểm đầu cung', 'Tâm cung', 'Điểm cuối cung (ngược chiều kim đồng hồ)'][n] ?? '';
        return ['Điểm đầu cung', 'Điểm thứ hai trên cung', 'Điểm cuối cung'][n] ?? '';
      case 'text': return this.stage === 'txt' ? 'Nhập nội dung chữ rồi bấm OK' : `Vị trí đặt chữ (cao ${fmt(this.sk.textH)})`;
      case 'dimlin': case 'dimali': return ['Điểm gốc thứ nhất', 'Điểm gốc thứ hai', 'Vị trí đường kích thước'][n] ?? '';
      case 'move': return n === 0 ? 'Điểm gốc' : 'Điểm đến — hoặc nhập khoảng cách';
      case 'copy': return n === 0 ? 'Điểm gốc' : 'Điểm đặt bản sao — hoặc nhập khoảng cách';
      case 'rotate': return n === 0 ? 'Tâm xoay' : 'Nhập góc xoay (độ, ngược chiều kim đồng hồ) — hoặc chọn điểm';
      case 'mirror': return n === 0 ? 'Điểm thứ nhất của trục đối xứng' : 'Điểm thứ hai của trục đối xứng';
      case 'scale': return n === 0 ? 'Điểm gốc' : 'Nhập hệ số tỉ lệ (ví dụ 2 hoặc 0.5)';
      case 'offset':
        if (this.stage === 'val') return `Nhập khoảng cách song song${this.offsetDist > 0 ? ` <${fmt(this.offsetDist)}>` : ''}`;
        return this.stage === 'side' ? `${tap} vào phía cần tạo nét song song` : `${tap} vào nét cần tạo song song (cách ${fmt(this.offsetDist)})`;
      case 'trim': return `${tap} vào đoạn cần cắt bỏ`;
      case 'extend': return `${tap} gần đầu đường thẳng cần kéo dài`;
      default: return '';
    }
  }

  /** Các lựa chọn phụ của bước hiện tại. */
  get options(): CmdOption[] {
    if (this.ask) return this.ask.opts ?? [];
    const n = this.pts.length / 2;
    const o: CmdOption[] = [];
    if (this.stage === 'sel') o.push({ key: 'ALL', label: 'Chọn tất cả' });
    else if (this.cmd && EXT[this.cmd]?.options) o.push(...EXT[this.cmd]!.options!(this, n));
    if ((this.cmd === 'line' || this.cmd === 'pline') && this.stage === 'pt') {
      if (n >= 3) o.push({ key: 'C', label: 'Đóng' });
      if (n >= 1) o.push({ key: 'U', label: 'Lùi điểm' });
    }
    if (this.cmd === 'circle' && n === 1 && !this.mode) o.push({ key: 'D', label: 'Đường kính', on: this.diam });
    if (this.cmd === 'circle' && n === 0 && this.stage === 'pt') o.push({ key: '2P', label: '2 điểm', on: this.mode === '2p' }, { key: '3P', label: '3 điểm', on: this.mode === '3p' });
    if (this.cmd === 'arc' && this.stage === 'pt' && (n === 0 || (n === 1 && this.mode !== 'cse'))) o.push({ key: 'C', label: n === 0 ? 'Cho tâm trước' : 'Cho tâm', on: n === 0 ? this.mode === 'cse' : this.mode === 'sce' });
    if (this.cmd === 'mirror' && this.stage === 'pt') o.push({ key: 'X', label: 'Xoá gốc', on: this.eraseSrc });
    if (this.cmd === 'offset' && this.stage !== 'val') o.push({ key: 'D', label: 'Đổi khoảng cách' });
    if (this.cmd === 'fillet' && this.stage !== 'val') o.push({ key: 'R', label: 'Bán kính' });
    if (this.cmd === 'hatch') {
      if (this.stage === 'pick') {
        o.push({ key: 'P', label: 'Mẫu: ' + HATCH_NAME[this.hatchPat].split(' ')[0] });
        if (this.hatchPat !== 'solid') o.push({ key: 'S', label: 'Cách nét ' + fmt(this.gap()) });
        o.push({ key: 'V', label: 'Vẽ đường bao' });
      } else if (n >= 3) o.push({ key: 'C', label: 'Tô' });
    }
    return o;
  }

  option(key: string) {
    if (this.ask) { if (this.ask.opts) this.submit(key); return; }
    const n = this.pts.length / 2;
    if (this.cmd && this.stage !== 'sel' && EXT[this.cmd]?.option?.(this, key, n)) { if (this.cmd) this.changed(); return; }
    switch (key) {
      case 'ALL': {
        for (const e of this.sk.ents) if (this.view.layerPickable(e.layer)) this.sel.add(e.id);
        const b = this.base();
        const n = this.v.space?.ents.length ?? 0;
        if (b) for (let i = 0; i < n; i++) {
          if (b.key(i) === i && this.pickable(i) && b.hasGeom(i)) this.bsel.add(i);
        }
        break;
      }
      case '2P': this.mode = this.mode === '2p' ? '' : '2p'; break;
      case '3P': this.mode = this.mode === '3p' ? '' : '3p'; break;
      case 'C':
        if (this.cmd === 'arc') { this.mode = n === 0 ? (this.mode === 'cse' ? '' : 'cse') : (this.mode === 'sce' ? '' : 'sce'); break; }
        if (this.cmd === 'hatch' && n >= 3) { this.hatchLoop(this.pts.slice()); this.restart(); break; }
        if (this.cmd === 'line' && n >= 3) {
          this.sk.add([{ t: 'line', x1: this.pts[2 * n - 2], y1: this.pts[2 * n - 1], x2: this.pts[0], y2: this.pts[1] }]);
          this.restart();
        } else if (this.cmd === 'pline' && n >= 3) {
          this.sk.add([{ t: 'pline', pts: this.pts.slice(), closed: true }]);
          this.restart();
        }
        break;
      case 'U':
        if (n >= 1) {
          if (this.cmd === 'line' && n >= 2) this.sk.undo();
          this.pts.splice(-2, 2);
          if (!this.fine) this.cursor = null;
        }
        break;
      case 'D':
        if (this.cmd === 'circle') this.diam = !this.diam;
        else if (this.cmd === 'offset') { this.stage = 'val'; this.target = -1; }
        break;
      case 'X':
        this.eraseSrc = !this.eraseSrc;
        break;
      case 'P':
        this.hatchPat = HATCH_ORDER[(HATCH_ORDER.indexOf(this.hatchPat) + 1) % HATCH_ORDER.length];
        break;
      case 'S':
        this.askNum('Khoảng cách giữa các nét gạch (đơn vị bản vẽ)', this.gap(), (v) => (v > 0 ? null : 'Hãy nhập một số lớn hơn 0.'), (v) => { this.hatchGap = v; });
        break;
      case 'V':
        this.pts = [];
        this.stage = 'pt';
        break;
      case 'R':
        if (this.cmd === 'fillet') { this.stage = 'val'; this.target = -1; }
        break;
    }
    this.changed();
  }

  /** Có bước "Xong / Enter" có ý nghĩa không (để hiện nút). */
  get canFinish(): boolean {
    if (!this.cmd) return false;
    if (this.stage === 'sel') return this.selCount > 0;
    if (EXT[this.cmd]) return true;
    if (this.cmd === 'pline') return this.pts.length >= 4;
    if (this.cmd === 'line') return this.pts.length >= 2;
    if (this.cmd === 'copy') return this.pts.length >= 2;
    if (this.cmd === 'offset') return this.stage === 'val' ? this.offsetDist > 0 : true;
    if (this.cmd === 'polygon') return this.stage === 'val';
    if (this.cmd === 'leader') return this.stage === 'txt';
    return this.cmd === 'trim' || this.cmd === 'extend' || this.cmd === 'fillet' || this.cmd === 'hatch' || this.cmd === 'matchprop'
      || this.cmd === 'dimcont' || this.cmd === 'ed' || LAYER_PICK.has(this.cmd);
  }

  /** Enter / chuột phải / nút "Xong". */
  enter() {
    if (this.ask) { this.dropAsk(); return; }
    const c = this.cmd;
    if (!c) {
      if (this.lastCmd) this.start(this.lastCmd);
      return;
    }
    if (this.stage === 'sel') {
      if (this.selCount) this.afterSelect();
      else { this.cb.onMessage('Chưa chọn đối tượng nào.'); this.exit(); }
      return;
    }
    const x = EXT[c];
    if (x) {
      if (!x.enter?.(this)) this.exit(CMDS[c].group === 'edit');
      return;
    }
    if (c === 'pline' && this.pts.length >= 4) {
      this.sk.add([{ t: 'pline', pts: this.pts.slice(), closed: false }]);
      this.restart();
      return;
    }
    if (c === 'offset' && this.stage === 'val' && this.offsetDist > 0) { this.stage = 'pick'; this.changed(); return; }
    if (c === 'polygon' && this.stage === 'val') { this.stage = 'pt'; this.changed(); return; }
    if (c === 'fillet' && this.stage === 'val') { this.stage = 'pick'; this.changed(); return; }
    if (c === 'text' && this.stage === 'txt') { this.restart(); return; }
    if (c === 'leader' && this.stage === 'txt') { this.finishLeader(''); return; }
    if (c === 'hatch' && this.stage === 'pt') {
      if (this.pts.length >= 6) this.hatchLoop(this.pts.slice());
      this.restart();
      return;
    }
    if ((c === 'line' || c === 'pline' || c === 'rect' || c === 'polygon' || c === 'circle' || c === 'arc' || c === 'dimlin' || c === 'dimali') && this.pts.length) {
      this.restart();
      return;
    }
    this.exit(CMDS[c].group === 'edit');
  }

  /** Esc. Trả về true nếu có gì để huỷ. */
  cancel(): boolean {
    if (this.ask) { this.dropAsk(); return true; }
    if (this.box) { this.box = null; this.changed(); return true; }
    if (this.cmd) {
      if (CMDS[this.cmd].group === 'draw' && (this.pts.length || this.stage === 'txt')) this.restart();
      else this.exit();
      return true;
    }
    if (this.selCount) { this.clearSel(); this.changed(); return true; }
    if (this.boxMode) { this.boxMode = false; this.changed(); return true; }
    return false;
  }

  undo() {
    if ((this.cmd === 'line' || this.cmd === 'pline') && this.pts.length) { this.option('U'); return; }
    if (!this.sk.undo()) this.cb.onMessage('Không còn gì để hoàn tác.');
    this.syncSel();
    this.changed();
  }

  redo() {
    if (!this.sk.redo()) this.cb.onMessage('Không còn gì để làm lại.');
    this.syncSel();
    this.changed();
  }

  eraseSelected() {
    this.syncSel();
    if (!this.selCount) { this.start('erase'); return; }
    const n = this.eraseNow();
    this.cb.onMessage(`Đã xoá ${n} đối tượng.`);
    this.changed();
  }

  /** Hỏi một giá trị bằng ô nhập (ví dụ chiều cao chữ). */
  askValue(prompt: string, init: string, apply: (s: string) => string | null, extra?: { text?: boolean; opts?: CmdOption[] }) {
    this.ask = { prompt, init, apply, ...extra };
    this.cb.onAskText?.(init);
    this.changed();
  }

  /** Hỏi một số; `check` trả về lỗi (hoặc null), `then` nhận giá trị hợp lệ. */
  askNum(prompt: string, init: number, check: (v: number) => string | null, then: (v: number) => void) {
    this.askValue(prompt, fmtPlain(init), (s) => {
      const v = parseNum(s);
      if (v === null) return 'Hãy nhập một số.';
      const err = check(v);
      if (err) return err;
      then(v);
      return null;
    });
  }

  /** Bỏ câu hỏi đang chờ (Esc / chuột phải). Lệnh chỉ chạy bằng câu hỏi thì thoát luôn. */
  dropAsk() {
    this.ask = null;
    if (this.cmd === 'array' || (this.cmd && EXT[this.cmd]?.askOnly)) this.exit();
    else this.changed();
  }

  /* ------------------------------ nhập từ bàn phím ------------------------------ */

  /** Ô nhập đang chờ chữ tự do (không hiểu là lệnh). */
  get freeText(): boolean {
    return !this.ask && this.stage === 'txt' && (this.cmd === 'text' || this.cmd === 'leader' || !!(this.cmd && EXT[this.cmd]?.text));
  }

  /** Xử lý nội dung gõ vào ô lệnh. Trả về true nếu đã nhận. */
  submit(text: string): boolean {
    if (this.ask) {
      const a = this.ask;
      const err = a.apply(text.trim() || a.init);
      if (err) { this.cb.onMessage(err); return false; }
      // câu hỏi có thể đã mở tiếp câu hỏi kế (ARRAY) – khi đó giữ nguyên
      if (this.ask === a) this.ask = null;
      this.changed();
      return true;
    }
    if (this.freeText && this.cmd === 'leader') { this.finishLeader(text.trim()); return true; }
    if (this.freeText && EXT[this.cmd!]?.text) { EXT[this.cmd!]!.text!(this, text); if (this.cmd) this.changed(); return true; }
    if (this.freeText) {
      if (text.trim()) {
        this.sk.add([{ t: 'text', x: this.pts[0], y: this.pts[1], h: this.sk.textH, rot: 0, s: text.trim() }]);
      }
      this.restart();
      return true;
    }
    const s = text.trim();
    if (!s) { this.enter(); return true; }
    const low = s.toLowerCase();
    if (!this.cmd) {
      const c = ALIAS.get(low);
      if (c) { this.start(c); return true; }
      if (low === 'u' || low === 'undo') { this.undo(); return true; }
      if (low === 'redo') { this.redo(); return true; }
      if (this.layerAction(low)) return true;
      if (low === 'copyclip') { this.copyClip(); return true; }
      if (low === 'cutclip') { this.copyClip(true); return true; }
      this.cb.onMessage(`Không có lệnh “${s}”. Thử: L, PL, REC, POL, C, A, EL, SPL, T, MT, H, DLI, DBA, LE, M, CO, RO, MI, SC, S, AR, O, TR, EX, F, CHA, BR, J, LEN, PE, AL, B, I, X, E, MA, ED — bảng đầy đủ ở nút ⌨.`);
      return false;
    }
    const up = s.toUpperCase();
    if (this.options.some((o) => o.key === up)) { this.option(up); return true; }
    if (this.stage === 'pt') {
      const ov = SNAP_WORD[low];
      if (ov) { this.snapOnce = ov; this.changed(); return true; }
      if (low === 'from' || low === 'fro') { this.fromBase = 'wait'; this.changed(); return true; }
      if (low === 'm2p' || low === 'mtp') { this.m2p = []; this.changed(); return true; }
    }
    if (EXT[this.cmd]) {
      const x = EXT[this.cmd]!;
      if (this.stage === 'val' || (this.stage === 'pt' && parseNum(s) !== null && x.num)) {
        const fn = this.stage === 'val' ? x.value : x.num;
        const r = fn ? fn(this, s) : 'Bước này cần nhấp vào bản vẽ.';
        if (typeof r === 'string') { this.cb.onMessage(r); return false; }
        if (r) { if (this.cmd) this.changed(); return true; }
      }
    }
    if (this.stage === 'val') {
      const n = parseNum(s);
      if (this.cmd === 'fillet') {
        if (n === null || n < 0) { this.cb.onMessage('Hãy nhập bán kính từ 0 trở lên.'); return false; }
        this.filletR = n;
        this.stage = 'pick';
        this.changed();
        return true;
      }
      if (this.cmd === 'polygon') {
        if (n === null || n < 3 || n > 1024 || n !== Math.floor(n)) { this.cb.onMessage('Số cạnh phải là số nguyên từ 3 đến 1024.'); return false; }
        this.sides = n;
        this.stage = 'pt';
        this.changed();
        return true;
      }
      if (n === null || !(n > 0)) { this.cb.onMessage('Hãy nhập một số lớn hơn 0.'); return false; }
      if (this.cmd === 'offset') { this.offsetDist = n; this.stage = 'pick'; }
      else if (this.cmd === 'scale') {
        this.applyMat(scaleMat(this.pts[0], this.pts[1], n));
        this.exit(true);
      }
      this.changed();
      return true;
    }
    if (this.stage !== 'pt') {
      // đang chờ chạm vào đối tượng: cho phép gõ lệnh khác để chuyển lệnh
      const c = ALIAS.get(low);
      if (c) { this.start(c); return true; }
      this.cb.onMessage('Bước này cần chạm vào bản vẽ.');
      return false;
    }
    const ref0 = this.ref();
    const plain = parseNum(s);
    if (plain !== null && ref0) {
      if (this.cmd === 'circle' && !this.mode) {
        const r = this.diam ? plain / 2 : plain;
        if (!(r > 0)) { this.cb.onMessage('Bán kính phải lớn hơn 0.'); return false; }
        this.sk.add([{ t: 'circle', cx: ref0[0], cy: ref0[1], r }]);
        this.restart();
        return true;
      }
      if (this.cmd === 'rotate') {
        const [c, sn] = trigDeg(plain);
        this.applyMat({ a: c, b: sn, c: -sn, d: c, e: ref0[0] - c * ref0[0] + sn * ref0[1], f: ref0[1] - sn * ref0[0] - c * ref0[1] });
        this.exit(true);
        return true;
      }
    }
    const pi = parsePointInput(s);
    if (!pi) {
      const c = ALIAS.get(low);
      if (c && !this.pts.length) { this.start(c); return true; }
      this.cb.onMessage('Không hiểu. Nhập: x,y · @dx,dy · độ dài<góc · hoặc một độ dài.');
      return false;
    }
    let x: number, y: number;
    const fb = this.fromBase;
    const ref = Array.isArray(fb) ? fb : fb === 'wait' || this.m2p ? null : ref0;
    if (pi.kind === 'polar') {
      const o = pi.abs || !ref ? [0, 0] : ref;
      const [c, sn] = trigDeg(pi.a);
      x = o[0] + pi.d * c; y = o[1] + pi.d * sn;
    } else if (pi.kind === 'dist') {
      if (!ref) { this.cb.onMessage('Cần đặt điểm đầu trước, hoặc nhập toạ độ dạng x,y.'); return false; }
      // độ dài theo hướng con trỏ (mặc định sang phải)
      let ux = 1, uy = 0;
      const c = this.cursor;
      if (c) {
        const L = Math.hypot(c.x - ref[0], c.y - ref[1]);
        if (L > 1e-12) { ux = (c.x - ref[0]) / L; uy = (c.y - ref[1]) / L; }
      }
      // Ortho: độ dài gõ vào luôn đi theo phương ngang hoặc đứng
      if (this.orthoActive(ref)) {
        if (Math.abs(ux) >= Math.abs(uy)) { ux = ux < 0 ? -1 : 1; uy = 0; }
        else { uy = uy < 0 ? -1 : 1; ux = 0; }
      }
      x = ref[0] + ux * pi.d; y = ref[1] + uy * pi.d;
    } else if (pi.kind === 'abs' || !ref) { x = pi.x; y = pi.y; }
    else { x = ref[0] + pi.x; y = ref[1] + pi.y; }
    this.feed(x, y);
    if (!this.fine) this.cursor = null;
    this.changed();
    return true;
  }

  /* ------------------------------ đặt điểm ------------------------------ */

  snapRadiusWorld(px = 26) {
    return px / this.v.s;
  }

  snapAt(sx: number, sy: number): SnapResult {
    let [x, y] = this.v.toWorld(sx, sy);
    const ref = this.ref();
    let r: SnapResult = { x, y, type: null, ent: -1 };
    if (this.gridSnap && !this.snapOnce) {
      const g = this.gridUnit();
      x = Math.round(x / g) * g; y = Math.round(y / g) * g;
      r = { x, y, type: null, ent: -1 };
    }
    if (this.snapOn || this.snapOnce) {
      const [rx, ry] = this.v.toWorld(sx, sy);
      const hit = this.v.snap(rx, ry, { enabled: this.snapOnce ? ONLY(this.snapOnce) : this.snaps, radius: this.snapRadiusWorld(this.snapOnce ? 40 : this.fine ? 16 : 26), from: ref });
      if (hit.type || !this.gridSnap) r = hit;
    }
    // Ortho: chỉ điểm bắt "cứng" (mút, giao, tâm…) mới được lệch khỏi phương ngang/đứng
    this.track = null;
    if (this.orthoActive(ref) && (!r.type || r.type === 'near' || r.type === 'perp')) {
      if (Math.abs(x - ref![0]) >= Math.abs(y - ref![1])) r = { x, y: ref![1], type: null, ent: -1 };
      else r = { x: ref![0], y, type: null, ent: -1 };
    } else if (this.polar && !this.ortho && ref && this.dirStep() && !r.type) {
      // polar tracking: con trỏ gần một tia có góc bội của polarStep thì bám vào tia đó
      const dx = x - ref[0], dy = y - ref[1];
      if (Math.hypot(dx, dy) * this.v.s > 24) {
        const step = (this.polarStep * Math.PI) / 180;
        const a = Math.round(Math.atan2(dy, dx) / step) * step;
        const ux = Math.cos(a), uy = Math.sin(a);
        const t = dx * ux + dy * uy;
        if (t > 0 && Math.abs(dy * ux - dx * uy) * this.v.s < 9) {
          r = { x: ref[0] + ux * t, y: ref[1] + uy * t, type: null, ent: -1 };
          this.track = { x: ref[0], y: ref[1], a };
        }
      }
    }
    return this.trackSnap(r, x, y, ref);
  }

  /** Object snap tracking: ghi nhớ điểm bắt vừa rê qua, rồi dóng ngang / đứng từ các điểm đó. */
  trackSnap(r: SnapResult, x: number, y: number, ref: [number, number] | null): SnapResult {
    this.trackLines = [];
    if (!this.otrack || !this.fine || !this.snapOn || this.snapOnce) return r;
    const tol = 8 / this.v.s;
    const hard = r.type && r.type !== 'near' && r.type !== 'perp' && r.type !== 'tan';
    if (hard) {
      const now = performance.now();
      const c = this.acqCand;
      if (!c || Math.hypot(c.x - r.x, c.y - r.y) > tol * 0.2) this.acqCand = { x: r.x, y: r.y, t: now };
      else if (now - c.t >= this.acqDelay && !this.acq.some((a) => Math.hypot(a.x - r.x, a.y - r.y) < tol * 0.2)
        && !(ref && Math.hypot(ref[0] - r.x, ref[1] - r.y) < tol * 0.2)) {
        this.acq.push({ x: r.x, y: r.y });
        if (this.acq.length > 3) this.acq.shift();
      }
      return r;
    }
    this.acqCand = null;
    if (!this.acq.length || (r.type && r.type !== 'near')) return r;
    // hướng đang bị ràng buộc (ortho / polar) – nếu có thì lấy giao của tia đó với đường dóng
    let dir: [number, number] | null = null;
    if (ref && (this.track || this.orthoActive(ref))) {
      const L = Math.hypot(r.x - ref[0], r.y - ref[1]);
      if (L > 1e-12) dir = [(r.x - ref[0]) / L, (r.y - ref[1]) / L];
    }
    let h: { x: number; y: number } | null = null, v: { x: number; y: number } | null = null;
    let hd = tol, vd = tol;
    for (const a of this.acq) {
      if (Math.hypot(a.x - x, a.y - y) < tol * 1.5) continue;
      const dy = Math.abs(y - a.y), dx = Math.abs(x - a.x);
      if (dy < hd) { hd = dy; h = a; }
      if (dx < vd) { vd = dx; v = a; }
    }
    if (!h && !v) return r;
    if (dir && ref) {
      let best: SnapResult | null = null, bd = tol * 1.5;
      const tryLine = (a: { x: number; y: number }, horiz: boolean) => {
        const den = horiz ? dir![1] : dir![0];
        if (Math.abs(den) < 1e-9) return;
        const t = horiz ? (a.y - ref[1]) / den : (a.x - ref[0]) / den;
        if (t <= 0) return;
        const px = ref[0] + dir![0] * t, py = ref[1] + dir![1] * t;
        const d = Math.hypot(px - x, py - y);
        if (d < bd) { bd = d; best = { x: px, y: py, type: null, ent: -1 }; this.trackLines = [{ x: a.x, y: a.y, tx: px, ty: py }]; }
      };
      if (h) tryLine(h, true);
      if (v) tryLine(v, false);
      return best ?? r;
    }
    const px = v ? v.x : x, py = h ? h.y : y;
    if (h) this.trackLines.push({ x: h.x, y: h.y, tx: px, ty: py });
    if (v) this.trackLines.push({ x: v.x, y: v.y, tx: px, ty: py });
    this.track = null;
    return { x: px, y: py, type: null, ent: -1 };
  }

  /** Bước hiện tại có chọn hướng so với điểm trước không (để áp Ortho / Polar). */
  dirStep(): boolean {
    if (this.cmd && EXT[this.cmd]) return !!EXT[this.cmd]!.dir?.(this);
    if (!this.cmd || !ORTHO_CMDS.has(this.cmd)) return false;
    return this.cmd !== 'stretch' || this.pts.length === 6;
  }

  orthoActive(ref: [number, number] | null): boolean {
    return this.ortho && !!ref && this.dirStep();
  }

  /** Xác nhận điểm tại con trỏ (nút "Đặt điểm"). */
  place() {
    const c = this.cursor;
    if (!c || this.stage !== 'pt') return;
    if (!this.fine) this.cursor = null;
    this.feed(c.x, c.y);
    this.changed();
  }

  dimFrom(px: number, py: number): Shape {
    const [x1, y1, x2, y2] = this.pts;
    let ang: number;
    if (this.cmd === 'dimali') ang = Math.atan2(y2 - y1, x2 - x1);
    else {
      // phía trên/dưới → đo ngang; bên trái/phải → đo đứng
      const ox = Math.max(Math.min(x1, x2) - px, px - Math.max(x1, x2), 0);
      const oy = Math.max(Math.min(y1, y2) - py, py - Math.max(y1, y2), 0);
      const horiz = ox === 0 && oy === 0 ? Math.abs(x2 - x1) >= Math.abs(y2 - y1) : oy >= ox;
      ang = horiz ? 0 : Math.PI / 2;
    }
    return { t: 'dim', x1, y1, x2, y2, px, py, ang, h: this.sk.textH, ...this.dimProps() };
  }

  /** Thuộc tính kiểu kích thước đang dùng (chỉ ghi phần khác mặc định). */
  dimProps(): { ar?: number; pr?: number; lf?: number } {
    const st = this.sk.dim, o: { ar?: number; pr?: number; lf?: number } = {};
    if (st.ar !== DIM_DEFAULT.ar) o.ar = st.ar;
    if (st.pr !== DIM_DEFAULT.pr) o.pr = st.pr;
    if (st.lf !== DIM_DEFAULT.lf) o.lf = st.lf;
    return o;
  }

  findLastDim(): DimShape | null {
    if (this.lastDim && this.sk.ents.some((e) => e.shape === this.lastDim)) return this.lastDim;
    this.lastDim = null;
    for (let i = this.sk.ents.length - 1; i >= 0; i--) {
      const s = this.sk.ents[i].shape;
      if (s.t === 'dim') { this.lastDim = s; break; }
    }
    return this.lastDim;
  }

  contDim(x: number, y: number): DimShape | null {
    const d = this.findLastDim();
    if (!d) return null;
    return { ...d, x1: d.x2, y1: d.y2, x2: x, y2: y, tx: undefined };
  }

  gap(): number {
    return this.hatchGap > 0 ? this.hatchGap : this.sk.textH > 0 ? this.sk.textH : 1;
  }

  /* ------------------------------ ARRAY ------------------------------ */

  arrayAsk() {
    const a = this.arr;
    const posInt = (max: number) => (v: number) => (v >= 1 && v <= max && v === Math.floor(v) ? null : `Hãy nhập số nguyên từ 1 đến ${max}.`);
    this.askValue('Kiểu mảng', a.polar ? 'P' : 'R', (s) => {
      const k = s.trim().toUpperCase();
      if (k !== 'R' && k !== 'P') return 'Gõ R (chữ nhật) hoặc P (tròn).';
      a.polar = k === 'P';
      if (a.polar) { this.pts = []; this.stage = 'pt'; return null; }
      const b = unionBounds(this.selEnts(2000).map((e) => boundsOf(e.shape)));
      const w = b ? b.maxX - b.minX : 0, h = b ? b.maxY - b.minY : 0;
      const run = () => { this.arrayRect(); this.exit(true); };
      const askDx = () => (a.cols > 1
        ? this.askNum('Khoảng cách giữa các cột (theo X, số âm = sang trái)', a.dx || niceStep(w), (v) => (v !== 0 ? null : 'Khoảng cách phải khác 0.'), (v) => { a.dx = v; run(); })
        : run());
      const askDy = () => (a.rows > 1
        ? this.askNum('Khoảng cách giữa các hàng (theo Y, số âm = xuống dưới)', a.dy || niceStep(h), (v) => (v !== 0 ? null : 'Khoảng cách phải khác 0.'), (v) => { a.dy = v; askDx(); })
        : askDx());
      this.askNum('Số hàng', a.rows, posInt(500), (r) => {
        a.rows = r;
        this.askNum('Số cột', a.cols, posInt(500), (c) => {
          a.cols = c;
          if (r * c < 2) { this.cb.onMessage('Cần ít nhất 2 phần tử (hàng × cột).'); this.exit(); return; }
          askDy();
        });
      });
      return null;
    }, { text: true, opts: [{ key: 'R', label: 'Chữ nhật – hàng × cột', on: !a.polar }, { key: 'P', label: 'Tròn – quanh tâm', on: a.polar }] });
  }

  arrayRect() {
    const a = this.arr, src = this.selEnts();
    if (src.length * a.rows * a.cols > 60000) { this.cb.onMessage('Mảng quá lớn (trên 60 000 đối tượng). Hãy giảm số hàng, số cột.'); return; }
    const out: Proto[] = [];
    for (let i = 0; i < a.rows; i++) for (let j = 0; j < a.cols; j++) {
      if (!i && !j) continue;
      const m: Mat = { a: 1, b: 0, c: 0, d: 1, e: j * a.dx, f: i * a.dy };
      for (const e of src) out.push({ ...strip(e), shape: transformShape(e.shape, m) });
    }
    this.sk.addEnts(out);
    this.cb.onMessage(`Đã tạo mảng ${a.rows} hàng × ${a.cols} cột.`);
  }

  arrayPolar(cx: number, cy: number) {
    const a = this.arr, src = this.selEnts();
    if (src.length * a.n > 60000) { this.cb.onMessage('Mảng quá lớn (trên 60 000 đối tượng).'); return; }
    const full = Math.abs(Math.abs(a.ang) - 360) < 1e-9;
    const step = ((full ? a.ang / a.n : a.ang / (a.n - 1)) * Math.PI) / 180;
    const out: Proto[] = [];
    for (let k = 1; k < a.n; k++) {
      const m = rotateMat(cx, cy, k * step);
      for (const e of src) out.push({ ...strip(e), shape: transformShape(e.shape, m) });
    }
    this.sk.addEnts(out);
    this.cb.onMessage(`Đã tạo mảng tròn ${a.n} phần tử.`);
  }

  /* ------------------------------ HATCH ------------------------------ */

  /** Tô vùng kín có đường bao là đa giác `loop`. */
  hatchLoop(loop: number[]): boolean {
    const h = hatchShape(loop, this.hatchPat, this.gap());
    if (!h) { this.cb.onMessage('Không tô được vùng này (vùng quá nhỏ so với khoảng cách nét gạch, hoặc quá lớn).'); return false; }
    this.sk.add([h]);
    return true;
  }

  /** Đường bao kín tại (x,y): nhấp ngay trên đường bao, hoặc vào bên trong (lấy vùng nhỏ nhất chứa điểm). */
  loopAt(x: number, y: number): number[] | null {
    const pk = this.pickAny(x, y);
    if (pk) { const l = loopOf(pk.e.shape); if (l) return l; }
    let best: number[] | null = null, bestA = Infinity;
    const tryShape = (s: Shape) => {
      const b = boundsOf(s);
      if (x < b.minX || x > b.maxX || y < b.minY || y > b.maxY) return;
      const l = loopOf(s);
      if (!l || !pointInPolygon(x, y, l)) return;
      const a = Math.abs(polygonArea(l));
      if (a < bestA) { bestA = a; best = l; }
    };
    for (const e of this.sk.ents) if (this.view.layerVisible(e.layer)) tryShape(e.shape);
    // bản vẽ gốc: xét các đối tượng mà tia ngang từ điểm nhấp đi qua
    const bi = this.base(), idx = this.v.snapIndex(), ex = this.v.extents();
    if (bi && idx && ex) {
      const p = this.v.space!.prims;
      const eps = 1e-9 * Math.max(1, Math.abs(y));
      const seen = new Set<number>();
      for (const it of idx.tree.search({ minX: x, minY: y - eps, maxX: Math.max(ex.maxX, x), maxY: y + eps })) {
        const ent = it.k === 0 ? p.segEnt[it.i] : it.k === 1 ? p.arcEnt[it.i] : -1;
        if (ent < 0 || !this.v.entVisible(ent)) continue;
        const k = bi.key(ent);
        if (seen.has(k)) continue;
        seen.add(k);
        if (seen.size > 600) break;
        tryShape(bi.proto(k).shape);
      }
    }
    return best;
  }

  /** Vùng kín quanh (x,y) tạo bởi mọi nét đang thấy trên màn hình (kể cả nét rời cắt nhau), cùng các đảo bên trong. */
  regionAt(x: number, y: number): { loop: number[]; holes: number[][] } | null {
    const [x0, y0] = this.v.toWorld(0, this.v.H), [x1, y1] = this.v.toWorld(this.v.W, 0);
    const pad = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)) * 0.5;
    const area: Bounds = { minX: Math.min(x0, x1) - pad, minY: Math.min(y0, y1) - pad, maxX: Math.max(x0, x1) + pad, maxY: Math.max(y0, y1) + pad };
    const segs: number[] = [];
    const tolArc = 0.25 / this.v.s;
    const addGeom = (g: Geom) => {
      for (const v of g.segs) segs.push(v);
      for (const a of g.arcs) {
        const sw = sweepOf(a.a0, a.a1);
        const n = Math.max(8, Math.min(180, arcSegments(a.r, sw, tolArc)));
        const p = arcPolyline(a.cx, a.cy, a.r, a.a0, sw, n);
        for (let i = 0; i + 3 < p.length; i += 2) segs.push(p[i], p[i + 1], p[i + 2], p[i + 3]);
      }
    };
    for (const e of this.sk.ents) {
      if (!this.view.layerVisible(e.layer) || e.shape.t === 'text' || e.shape.t === 'dim' || e.shape.t === 'fill') continue;
      if (e.shape.t === 'group' && e.shape.name === 'HATCH') continue;
      const b = boundsOf(e.shape);
      if (b.maxX < area.minX || b.minX > area.maxX || b.maxY < area.minY || b.minY > area.maxY) continue;
      addGeom(geomOf(e.shape));
    }
    addGeom(this.baseGeom(area));
    if (segs.length / 4 > 20000) return null;
    const diag = Math.hypot(area.maxX - area.minX, area.maxY - area.minY);
    return boundaryAt(x, y, segs, Math.max(diag * 1e-9, Math.min(0.25 / this.v.s, diag * 1e-5)));
  }

  hatchAt(x: number, y: number) {
    const r = this.regionAt(x, y);
    if (r) {
      const h = hatchShape(r.loop, this.hatchPat, this.gap(), r.holes);
      if (h) { this.sk.add([h]); return; }
    }
    const l = this.loopAt(x, y);
    if (!l) {
      this.cb.onMessage('Không thấy vùng kín ở đây (các nét bao quanh phải khép kín và nằm trong màn hình). Có thể chọn “Vẽ đường bao” để chỉ từng đỉnh.');
      return;
    }
    this.hatchLoop(l);
  }

  /* ------------------------------ MATCHPROP ------------------------------ */

  matchAt(x: number, y: number) {
    const pk = this.pickAny(x, y);
    if (!pk) { this.cb.onMessage('Hãy chạm vào một đối tượng.'); return; }
    if (!this.picked) { this.picked = pk; return; }
    const src = this.picked.e;
    const patch = { layer: src.layer, color: src.color, lt: src.lt };
    this.sk.batch(() => {
      const id = pk.id >= 0 ? pk.id : this.adopt(pk.key);
      this.sk.setProps([id], patch);
    });
  }

  /* ------------------------------ kích thước bán kính / góc, leader ------------------------------ */

  radialPick(x: number, y: number) {
    const pk = this.pickAny(x, y);
    const t = pk?.e.shape.t;
    if (!pk || (t !== 'circle' && t !== 'arc')) {
      this.cb.onMessage(t === 'group' || t === 'pline' ? 'Đối tượng này là khối / polyline. Phá bằng X rồi ghi kích thước cung, đường tròn.' : 'Hãy nhấp vào đường tròn hoặc cung.');
      return;
    }
    this.picked = pk;
    this.pts = [];
    this.stage = 'pt';
  }

  /** Đoạn thẳng của đối tượng gần (x,y) nhất (đường thẳng, hoặc một cạnh của polyline). */
  segAt(pk: Picked, x: number, y: number): LineShape | null {
    const s = pk.e.shape;
    if (s.t === 'line') return s;
    if (s.t !== 'pline') return null;
    let best: LineShape | null = null, bd = Infinity;
    for (const q of explodeShape(s) ?? []) {
      const d = distTo(q, x, y);
      if (q.t === 'line' && d < bd) { bd = d; best = q; }
    }
    return best;
  }

  angPick(x: number, y: number) {
    const pk = this.pickAny(x, y);
    const l = pk ? this.segAt(pk, x, y) : null;
    if (!l) { this.cb.onMessage('Hãy nhấp vào một đường thẳng (hoặc cạnh của polyline).'); return; }
    if (!this.angA) { this.angA = l; return; }
    if (l === this.angA) return;
    const d1x = this.angA.x2 - this.angA.x1, d1y = this.angA.y2 - this.angA.y1, d2x = l.x2 - l.x1, d2y = l.y2 - l.y1;
    if (Math.abs(d1x * d2y - d1y * d2x) < 1e-9 * Math.hypot(d1x, d1y) * Math.hypot(d2x, d2y)) {
      this.cb.onMessage('Hai đường thẳng song song, không có góc để đo.');
      this.angA = null;
      return;
    }
    this.angB = l;
    this.pts = [];
    this.stage = 'pt';
  }

  finishLeader(text: string) {
    const s = leaderShape(this.pts, text, this.sk.textH, this.sk.dim);
    if (s) this.sk.add([s]);
    this.restart();
  }

  /* ------------------------------ chép / dán ------------------------------ */

  /** COPYCLIP (Ctrl+C) / CUTCLIP (Ctrl+X): chép các đối tượng đang chọn vào bộ nhớ tạm. */
  copyClip(cut = false) {
    this.syncSel();
    if (!this.selCount) { this.cb.onMessage('Chọn đối tượng trước rồi mới chép.'); return; }
    if (this.selCount > MAX_ADOPT) { this.cb.onMessage(`Đang chọn quá nhiều đối tượng (tối đa ${MAX_ADOPT}) để chép một lần.`); return; }
    const ents = this.selEnts().map(strip);
    const b = unionBounds(ents.map((e) => boundsOf(e.shape)));
    if (!b) return;
    const names = new Set(ents.map((e) => e.layer));
    this.clip = { ents, layers: [...names].map((name) => ({ name, color: this.view.layerColor(name) })), x: b.minX, y: b.minY };
    this.cb.onClip?.(this.clip);
    const n = ents.length;
    if (cut) this.eraseNow();
    this.cb.onMessage(`Đã ${cut ? 'cắt' : 'chép'} ${n} đối tượng. Dán bằng Ctrl+V (lệnh PASTECLIP) — kể cả sang bản vẽ khác.`);
    this.changed();
  }

  pasteAt(x: number, y: number) {
    const c = this.clip;
    if (!c) return;
    const m: Mat = { a: 1, b: 0, c: 0, d: 1, e: x - c.x, f: y - c.y };
    for (const l of c.layers) {
      if (this.view.layerIndex(l.name) >= 0) continue;
      this.view.ensureLayer(l.name, l.color);
      if (!this.sk.layers.some((q) => q.name === l.name)) this.sk.layers.push({ name: l.name, color: l.color });
    }
    const ids = this.sk.addEnts(c.ents.map((e) => ({ ...e, shape: transformShape(e.shape, m) })));
    this.clearSel();
    for (const id of ids) this.sel.add(id);
    this.cb.onMessage(`Đã dán ${ids.length} đối tượng.`);
  }

  /* ------------------------------ điểm nắm (grip) ------------------------------ */

  /** Điểm nắm của các đối tượng đang chọn (khi không chạy lệnh nào). */
  grips(): Grip[] {
    if (this.cmd || this.ask || !this.selCount || this.selCount > 60) return [];
    const out: Grip[] = [];
    const put = (s: Shape, id: number, key: number) => {
      const g = gripsOf(s);
      if (g.length > 400) return;
      for (let i = 0; i < g.length; i += 2) out.push({ x: g[i], y: g[i + 1], id, key, i: i / 2 });
    };
    if (this.sel.size) for (const e of this.sk.ents) if (this.sel.has(e.id)) put(e.shape, e.id, -1);
    const b = this.base();
    if (b) for (const k of this.bsel) put(b.proto(k).shape, -1, k);
    return out;
  }

  gripAt(sx: number, sy: number): Grip | null {
    const r = this.fine ? 8 : 20;
    let best: Grip | null = null, bd = r;
    for (const g of this.grips()) {
      const [x, y] = this.v.toScreen(g.x, g.y);
      const d = Math.max(Math.abs(x - sx), Math.abs(y - sy));
      if (d <= bd) { bd = d; best = g; }
    }
    return best;
  }

  gripShape(g: Grip): Shape | null {
    if (g.id >= 0) return this.sk.get(g.id)?.shape ?? null;
    return this.base()?.proto(g.key).shape ?? null;
  }

  startGrip(g: Grip) {
    this.grip = g;
    this.hotGrip = null;
    this.cmd = 'grip';
    this.stage = 'pt';
    this.pts = [g.x, g.y];
    this.cursor = this.fine ? { x: g.x, y: g.y, type: null, ent: -1 } : null;
    this.view.hot = -1;
    this.hotBase = -1;
  }

  dropGrip(x: number, y: number) {
    const g = this.grip;
    if (!g) return;
    this.sk.batch(() => {
      let id = g.id;
      if (id < 0) {
        id = this.adopt(g.key);
        this.bsel.delete(g.key);
        this.sel.add(id);
      }
      this.sk.replace([id], (e) => [moveGrip(e.shape, g.i, x, y)]);
    });
  }

  /* ------------------------------ bảng thuộc tính ------------------------------ */

  /** Sửa hình học các đối tượng đang chọn (fn trả về null = giữ nguyên). Một bước hoàn tác. */
  editShapes(fn: (s: Shape) => Shape | null) {
    if (!this.selCount) return;
    this.sk.batch(() => {
      if (!this.materialize()) return;
      this.sk.replace([...this.sel], (e) => { const r = fn(e.shape); return r && r !== e.shape ? [r] : null; });
    });
    this.changed();
  }

  applyMat(m: Mat, copy = false) {
    if (copy) {
      // bản sao của đối tượng gốc: không cần ẩn bản gốc
      this.sk.addEnts(this.selEnts().map((e) => ({ ...strip(e), shape: transformShape(e.shape, m) })));
      return;
    }
    this.sk.batch(() => {
      if (!this.materialize()) return;
      this.sk.replace([...this.sel], (e) => [transformShape(e.shape, m)]);
    });
  }

  addPoint(x: number, y: number) {
    const P = this.pts;
    const n = P.length / 2;
    const same = n > 0 && Math.hypot(x - P[2 * n - 2], y - P[2 * n - 1]) < 1e-9;
    switch (this.cmd) {
      case 'line':
        if (same) return;
        if (n) this.sk.add([{ t: 'line', x1: P[2 * n - 2], y1: P[2 * n - 1], x2: x, y2: y }]);
        P.push(x, y);
        break;
      case 'pline':
        if (!same) P.push(x, y);
        break;
      case 'rect':
        if (!n) P.push(x, y);
        else if (Math.abs(x - P[0]) > 1e-9 && Math.abs(y - P[1]) > 1e-9) {
          this.sk.add([{ t: 'pline', pts: [P[0], P[1], x, P[1], x, y, P[0], y], closed: true }]);
          this.restart();
        }
        break;
      case 'polygon':
        if (!n) P.push(x, y);
        else if (!same) {
          this.sk.add([polygonShape(P[0], P[1], x, y, this.sides)]);
          this.restart();
        }
        break;
      case 'circle':
        if (this.mode === '3p') {
          if (same) return;
          P.push(x, y);
          if (P.length === 6) {
            const c3 = circle3(P[0], P[1], P[2], P[3], P[4], P[5]);
            if (c3) this.sk.add([c3]);
            else this.cb.onMessage('Ba điểm thẳng hàng, không tạo được đường tròn.');
            this.restartKeep();
          }
        } else if (!n) P.push(x, y);
        else if (!same) {
          if (this.mode === '2p') this.sk.add([{ t: 'circle', cx: (P[0] + x) / 2, cy: (P[1] + y) / 2, r: Math.hypot(x - P[0], y - P[1]) / 2 }]);
          else this.sk.add([{ t: 'circle', cx: P[0], cy: P[1], r: Math.hypot(x - P[0], y - P[1]) }]);
          this.restartKeep();
        }
        break;
      case 'arc':
        if (same) return;
        P.push(x, y);
        if (P.length === 6) {
          const a = this.arcFrom(P[4], P[5]);
          if (a) this.sk.add([a]);
          else this.cb.onMessage(this.mode ? 'Không tạo được cung với ba điểm này.' : 'Ba điểm thẳng hàng, không tạo được cung.');
          this.restartKeep();
        }
        break;
      case 'text':
        this.pts = [x, y];
        this.stage = 'txt';
        break;
      case 'dimlin': case 'dimali':
        if (n < 2) { if (!same) P.push(x, y); }
        else {
          const d = this.dimFrom(x, y);
          this.sk.add([d]);
          this.lastDim = d as DimShape;
          this.restart();
        }
        break;
      case 'dimcont': {
        const d = this.contDim(x, y);
        if (d && Math.hypot(x - d.x1, y - d.y1) > 1e-9) { this.sk.add([d]); this.lastDim = d; }
        break;
      }
      case 'dimrad': case 'dimdia': {
        const c = this.picked?.e.shape;
        if (c && (c.t === 'circle' || c.t === 'arc')) this.sk.add([radialDim(c, x, y, this.cmd === 'dimdia', this.sk.textH, this.sk.dim)]);
        this.restart();
        break;
      }
      case 'dimang': {
        const d = this.angA && this.angB ? angularDim(this.angA, this.angB, x, y, this.sk.textH, this.sk.dim) : null;
        if (d) this.sk.add([d]);
        this.restart();
        break;
      }
      case 'leader':
        if (same) return;
        P.push(x, y);
        if (P.length >= 4) this.stage = 'txt';
        break;
      case 'hatch':
        if (!same) P.push(x, y);
        break;
      case 'paste':
        this.pasteAt(x, y);
        this.exit(false);
        break;
      case 'grip':
        this.dropGrip(x, y);
        this.exit(false);
        break;
      case 'window':
        if (!n) P.push(x, y);
        else if (Math.abs(x - P[0]) > 1e-9 && Math.abs(y - P[1]) > 1e-9) {
          const done = this.onWindow, r = rectOf(P[0], P[1], x, y);
          this.onWindow = null;
          this.exit(false);
          done?.(r);
        }
        break;
      case 'array':
        if (n) return;
        P.push(x, y);
        this.stage = 'val';
        this.askNum('Tổng số phần tử (kể cả đối tượng gốc)', this.arr.n, (v) => (v >= 2 && v <= 1000 && v === Math.floor(v) ? null : 'Hãy nhập số nguyên từ 2 đến 1000.'), (cnt) => {
          this.arr.n = cnt;
          this.askNum('Góc phủ (độ; 360 = trọn vòng, số âm = cùng chiều kim đồng hồ)', this.arr.ang, (v) => (v !== 0 && Math.abs(v) <= 360 ? null : 'Góc phải khác 0 và không quá 360.'), (ang) => {
            this.arr.ang = ang;
            this.arrayPolar(P[0], P[1]);
            this.exit(true);
          });
        });
        break;
      case 'stretch':
        if (n === 0) P.push(x, y);
        else if (n === 1) {
          if (same) return;
          const r = rectOf(P[0], P[1], x, y);
          this.clearSel();
          for (const e of this.sk.ents) if (this.view.layerPickable(e.layer) && hitRect(e.shape, r, true)) this.sel.add(e.id);
          const bi = this.base(), idx = this.v.snapIndex();
          if (bi && idx) for (const k of bi.inRect(r, true, idx.tree, this.pickable)) this.bsel.add(k);
          if (!this.selCount) { this.cb.onMessage('Khung chọn không chạm đối tượng nào.'); this.pts = []; }
          else P.push(x, y);
        } else if (n === 2) P.push(x, y);
        else {
          const r = rectOf(P[0], P[1], P[2], P[3]);
          const dx = x - P[4], dy = y - P[5];
          this.sk.batch(() => {
            if (!this.materialize()) return;
            this.sk.replace([...this.sel], (e) => { const q = stretchShape(e.shape, r, dx, dy); return q === e.shape ? null : [q]; });
          });
          this.exit(true);
        }
        break;
      case 'move':
        if (!n) P.push(x, y);
        else {
          this.applyMat({ a: 1, b: 0, c: 0, d: 1, e: x - P[0], f: y - P[1] });
          this.exit(true);
        }
        break;
      case 'copy':
        if (!n) P.push(x, y);
        else if (!same) this.applyMat({ a: 1, b: 0, c: 0, d: 1, e: x - P[0], f: y - P[1] }, true);
        break;
      case 'rotate':
        if (!n) P.push(x, y);
        else if (!same) {
          this.applyMat(rotateMat(P[0], P[1], Math.atan2(y - P[1], x - P[0])));
          this.exit(true);
        }
        break;
      case 'mirror':
        if (!n) P.push(x, y);
        else if (!same) {
          this.applyMat(mirrorMat(P[0], P[1], x, y), !this.eraseSrc);
          this.exit(true);
        }
        break;
      case 'scale':
        if (!n) { P.push(x, y); this.stage = 'val'; }
        break;
      default:
        if (this.cmd) EXT[this.cmd]?.point?.(this, x, y, n);
    }
  }

  /* ------------------------------ chọn đối tượng ------------------------------ */

  /** Đối tượng vẽ thêm gần (x,y) nhất trong bán kính r; -1 nếu không có. */
  pickAt(x: number, y: number, r = this.snapRadiusWorld(this.fine ? this.pickbox + 5 : 22), textOnly = false): number {
    let best = -1, bd = r;
    for (const e of this.sk.ents) {
      if (!(this.anyLayer ? this.view.layerVisible(e.layer) : this.view.layerPickable(e.layer))) continue;
      if (textOnly && e.shape.t !== 'text' && e.shape.t !== 'dim') continue;
      const d = distTo(e.shape, x, y);
      if (d < bd) { bd = d; best = e.id; }
    }
    return best;
  }

  applyBox() {
    const b = this.box;
    this.box = null;
    if (!b) return;
    const r: Bounds = { minX: Math.min(b.x0, b.x1), minY: Math.min(b.y0, b.y1), maxX: Math.max(b.x0, b.x1), maxY: Math.max(b.y0, b.y1) };
    if (r.maxX - r.minX < 1e-12 || r.maxY - r.minY < 1e-12) return;
    const crossing = b.x1 < b.x0;
    for (const e of this.sk.ents) {
      if (!this.view.layerPickable(e.layer) || !hitRect(e.shape, r, crossing)) continue;
      this.sel.add(e.id);
    }
    const bi = this.base(), idx = this.v.snapIndex();
    if (bi && idx) for (const k of bi.inRect(r, crossing, idx.tree, this.pickable)) this.bsel.add(k);
  }

  /** Hình học bản vẽ gốc trong khung b (làm dao cắt cho TRIM / EXTEND). */
  baseGeom(b: Bounds, skipKey = -1): Geom {
    const g: Geom = { segs: [], arcs: [] };
    const sp = this.v.space, idx = this.v.snapIndex();
    if (!sp || !idx || this.v.spaceIdx !== 0) return g;
    const items = idx.tree.search(b);
    if (items.length > 30000) return g;
    const p = sp.prims;
    const bi = skipKey >= 0 ? this.base() : null;
    const skip = (ent: number) => !this.v.entVisible(ent) || (bi !== null && bi.key(ent) === skipKey);
    for (const it of items) {
      if (it.k === 0) {
        if (skip(p.segEnt[it.i])) continue;
        g.segs.push(p.segs[4 * it.i], p.segs[4 * it.i + 1], p.segs[4 * it.i + 2], p.segs[4 * it.i + 3]);
      } else if (it.k === 1) {
        if (skip(p.arcEnt[it.i])) continue;
        g.arcs.push(arcAt(p, it.i));
      }
    }
    return g;
  }

  cuttersFor(pk: Picked, b: Bounds): Geom[] {
    const out: Geom[] = [];
    for (const e of this.sk.ents) {
      if (e.id === pk.id || !this.view.layerVisible(e.layer) || e.shape.t === 'text' || e.shape.t === 'dim' || e.shape.t === 'fill') continue;
      const eb = boundsOf(e.shape);
      if (eb.maxX < b.minX || eb.minX > b.maxX || eb.maxY < b.minY || eb.minY > b.maxY) continue;
      out.push(geomOf(e.shape));
    }
    out.push(this.baseGeom(b, pk.key));
    return out;
  }

  /** FILLET: chọn lần lượt hai đường thẳng. */
  filletAt(x: number, y: number) {
    const pk = this.pickAny(x, y);
    if (!pk) { this.cb.onMessage('Hãy nhấp vào một đường thẳng.'); return; }
    if (pk.e.shape.t !== 'line') { this.cb.onMessage('Bo góc hiện chỉ làm được với hai đường thẳng (phá polyline, block bằng X trước).'); return; }
    const a = this.picked;
    if (!a || (a.id === pk.id && a.key === pk.key) || (a.id >= 0 && !this.sk.get(a.id))) {
      this.picked = pk;
      this.target = 0;
      this.pickPt = [x, y];
      return;
    }
    const r = filletLines(a.e.shape as LineShape, this.pickPt, pk.e.shape, [x, y], this.filletR);
    this.picked = null;
    this.target = -1;
    if (typeof r === 'string') { this.cb.onMessage(r); return; }
    this.sk.batch(() => {
      this.swap(a, r.arc ? [r.l1, r.arc] : [r.l1]);
      this.swap(pk, [r.l2]);
    });
  }

  /** Trạng thái hiện / ẩn layer trước lần LAYISO gần nhất. */
  isoPrev: boolean[] | null = null;

  /** LAYOFF / LAYLCK / LAYULK / LAYMCUR: nhấp vào đối tượng để chọn layer. */
  layerPick(x: number, y: number) {
    const pk = this.pickAny(x, y);
    if (!pk) { this.cb.onMessage('Hãy nhấp vào một đối tượng.'); return; }
    const name = pk.e.layer, i = this.view.layerIndex(name);
    if (i < 0) return;
    if (this.cmd === 'layoff') {
      this.v.layerVisible[i] = false;
      this.cb.onMessage(`Đã tắt layer “${name}”${name === this.sk.curLayer ? ' (đang là layer hiện hành)' : ''}. Gõ LAYON để bật lại tất cả.`);
    } else if (this.cmd === 'laylck') {
      this.v.layerLocked[i] = true;
      this.cb.onMessage(`Đã khoá layer “${name}”.`);
    } else if (this.cmd === 'layulk') {
      this.v.layerLocked[i] = false;
      this.cb.onMessage(`Đã mở khoá layer “${name}”.`);
    } else {
      this.sk.curLayer = name;
      this.sk.touch();
      this.cb.onMessage(`Layer hiện hành: “${name}”.`);
      this.cb.onLayers?.();
      this.exit();
      return;
    }
    this.clearSel();
    this.cb.onLayers?.();
  }

  /** Lệnh layer không cần nhấp: LAYON, LAYTHW, LAYUNISO, LAYULKALL. Trả về true nếu đã xử lý. */
  layerAction(name: string): boolean {
    const v = this.v;
    if (name === 'layon' || name === 'laythw') {
      v.layerVisible = v.layerVisible.map(() => true);
      this.cb.onMessage('Đã bật tất cả layer.');
    } else if (name === 'layuniso') {
      if (!this.isoPrev || this.isoPrev.length !== v.layerVisible.length) { this.cb.onMessage('Chưa dùng LAYISO nên không có gì để khôi phục.'); return true; }
      v.layerVisible = this.isoPrev;
      this.isoPrev = null;
      this.cb.onMessage('Đã hiện lại các layer như trước khi cô lập.');
    } else if (name === 'layulkall') {
      v.layerLocked = v.layerLocked.map(() => false);
      this.cb.onMessage('Đã mở khoá tất cả layer.');
    } else return false;
    this.cb.onLayers?.();
    this.changed();
    return true;
  }

  /** TEXTEDIT: sửa nội dung chữ. */
  editTextAt(x: number, y: number) {
    const pk = this.pickAny(x, y, true);
    const sh = pk?.e.shape;
    if (pk && sh && sh.t === 'dim') {
      const cur = sh.tx ?? '<>';
      this.askValue('Chữ kích thước (<> = số đo thật; ví dụ <> mm, hoặc gõ số khác)', cur, (str) => {
        const tx = str.trim();
        this.swap(pk, [{ ...sh, tx: !tx || tx === '<>' ? undefined : tx }]);
        return null;
      }, { text: true });
      return;
    }
    if (!pk || !sh || sh.t !== 'text') {
      this.cb.onMessage(sh?.t === 'group' ? 'Chữ này nằm trong khối (block, kích thước). Phá khối bằng X rồi sửa.' : 'Hãy nhấp vào một dòng chữ.');
      return;
    }
    const cur = textString(sh);
    this.askValue('Nội dung chữ mới', cur, (str) => {
      if (!str.trim()) return 'Nội dung chữ không được để trống.';
      if (str !== cur) this.swap(pk, [withText(sh, str)]);
      return null;
    }, { text: true });
  }

  /** Chạm đúp / nhấp đúp: sửa chữ hoặc kích thước tại đó. */
  onDoubleTap(sx: number, sy: number): boolean {
    return this.editAt(sx, sy);
  }

  /** Cho người dùng chỉ hai góc của một khung chữ nhật (chọn vùng in). */
  pickWindow(done: (r: Bounds) => void) {
    this.exit(false);
    this.onWindow = done;
    this.cmd = 'window';
    this.stage = 'pt';
    this.pts = [];
    this.changed();
  }

  /** Nhấp đúp: sửa chữ tại chỗ. Trả về true nếu có chữ ở đó. */
  editAt(sx: number, sy: number): boolean {
    if (this.cmd || !this.v.space) return false;
    const [x, y] = this.v.toWorld(sx, sy);
    const pk = this.pickAny(x, y, true);
    if (!pk || (pk.e.shape.t !== 'text' && pk.e.shape.t !== 'dim')) return false;
    this.clearSel();
    this.editTextAt(x, y);
    return true;
  }

  trimAt(x: number, y: number) {
    const pk = this.pickAny(x, y);
    if (!pk) { this.cb.onMessage('Hãy chạm vào một nét.'); return; }
    const e = pk.e;
    const extend = this.cmd === 'extend';
    const bb = boundsOf(e.shape);
    let far = 0;
    let area = bb;
    if (extend) {
      const ex = this.v.extents() ?? bb;
      far = Math.hypot(ex.maxX - ex.minX, ex.maxY - ex.minY) * 2 + 1;
      area = { minX: Math.min(ex.minX, bb.minX) - far, minY: Math.min(ex.minY, bb.minY) - far, maxX: Math.max(ex.maxX, bb.maxX) + far, maxY: Math.max(ex.maxY, bb.maxY) + far };
    }
    const cutters = this.cuttersFor(pk, area);
    const one = (s: Shape, cut: Geom[]): Shape[] | null => {
      if (extend) {
        if (s.t === 'arc') { const r = extendArc(s, x, y, circleHits(s, cut)); return r ? [r] : null; }
        if (s.t !== 'line') return null;
        const r = extendLine(s, x, y, cut, far);
        return r ? [r] : null;
      }
      return trimShape(s, x, y, cut);
    };
    let res: Shape[] | null = null;
    const s = e.shape;
    if (s.t === 'pline') {
      // polyline: tách thành các đoạn rồi xử lý đoạn được chạm
      const parts = explodeShape(s) ?? [];
      let k = -1, bd = Infinity;
      parts.forEach((p, i) => { const d = distTo(p, x, y); if (d < bd) { bd = d; k = i; } });
      if (k >= 0) {
        const others = parts.filter((_, i) => i !== k);
        const r = one(parts[k], [...cutters, ...others.map(geomOf)]);
        if (r) res = [...others, ...r];
      }
    } else if (s.t === 'line' || s.t === 'arc' || s.t === 'circle') res = one(s, cutters);
    else { this.cb.onMessage(extend ? 'Chỉ kéo dài được đường thẳng, cung và đoạn của polyline.' : 'Chỉ cắt được đường thẳng, polyline, cung và đường tròn.'); return; }
    if (!res) {
      this.cb.onMessage(extend
        ? (s.t === 'circle' ? 'Đường tròn không kéo dài được.' : 'Không gặp nét nào phía trước để kéo dài tới.')
        : 'Không có giao điểm với nét khác để cắt. Dùng Xoá nếu muốn bỏ cả nét.');
      return;
    }
    this.swap(pk, res);
  }

  /* ------------------------------ sự kiện chạm / chuột ------------------------------ */

  onTap(sx: number, sy: number) {
    if (!this.v.space) return;
    const [x, y] = this.v.toWorld(sx, sy);
    if (this.stage === 'pt') {
      this.cursor = this.snapAt(sx, sy);
      if (this.quickPlace || this.fine) this.place();
      this.changed();
      return;
    }
    if (this.stage === 'pick') {
      if (this.cmd && EXT[this.cmd]) EXT[this.cmd]!.pick?.(this, x, y);
      else if (this.cmd === 'offset') {
        const pk = this.pickAny(x, y);
        const t = pk?.e.shape.t;
        if (!pk) this.cb.onMessage('Hãy chạm vào một nét.');
        else if (t !== 'line' && t !== 'pline' && t !== 'circle' && t !== 'arc') this.cb.onMessage('Chỉ tạo song song được cho đường thẳng, polyline, cung và đường tròn.');
        else { this.picked = pk; this.stage = 'side'; }
      } else if (this.cmd === 'fillet') this.filletAt(x, y);
      else if (this.cmd === 'ed') this.editTextAt(x, y);
      else if (LAYER_PICK.has(this.cmd!)) this.layerPick(x, y);
      else if (this.cmd === 'hatch') this.hatchAt(x, y);
      else if (this.cmd === 'matchprop') this.matchAt(x, y);
      else if (this.cmd === 'dimrad' || this.cmd === 'dimdia') this.radialPick(x, y);
      else if (this.cmd === 'dimang') this.angPick(x, y);
      else this.trimAt(x, y);
      this.changed();
      return;
    }
    if (this.stage === 'side') {
      const e = this.picked?.e;
      const s = e ? offsetShape(e.shape, this.offsetDist, x, y) : null;
      if (e && s) this.sk.addEnts([{ ...strip(e), shape: s }]);
      else this.cb.onMessage('Không tạo được nét song song ở phía đó.');
      this.picked = null;
      this.stage = 'pick';
      this.changed();
      return;
    }
    if (this.stage === 'txt' || this.stage === 'val') return;
    // chưa có lệnh, hoặc đang chọn đối tượng
    if (this.box && !this.box.drag) {
      this.box.x1 = x; this.box.y1 = y;
      this.applyBox();
      this.changed();
      return;
    }
    const g = !this.cmd ? this.gripAt(sx, sy) : null;
    if (g) { this.startGrip(g); this.changed(); return; }
    if (!this.toggleAt(x, y)) {
      const any = this.sk.ents.length > 0 || this.v.space.ents.length > 0;
      if (this.fine && any) {
        // máy tính: nhấp vào chỗ trống → bắt đầu khung chọn, nhấp lần nữa để kết thúc
        this.box = { x0: x, y0: y, x1: x, y1: y, drag: false };
      } else if (!any && !this.cmd) {
        this.cb.onMessage('Chọn một lệnh vẽ (Đường thẳng, Chữ nhật, Đường tròn…) để bắt đầu.');
      }
    }
    this.changed();
  }

  /** Chọn / bỏ chọn đối tượng tại (x,y). Trả về false nếu không có gì ở đó. */
  toggleAt(x: number, y: number): boolean {
    const id = this.pickAt(x, y);
    if (id >= 0) {
      if (this.sel.has(id)) this.sel.delete(id);
      else this.sel.add(id);
      return true;
    }
    const key = this.pickBase(x, y);
    if (key < 0) return false;
    if (this.bsel.has(key)) this.bsel.delete(key);
    else this.bsel.add(key);
    return true;
  }

  onHover(sx: number, sy: number) {
    if (!this.fine) return;
    this.mouse = [sx, sy];
    const [x, y] = this.v.toWorld(sx, sy);
    if (this.stage === 'pt') {
      this.cursor = this.snapAt(sx, sy);
      this.view.hot = -1;
      this.hotBase = -1;
    } else {
      this.cursor = this.stage === 'side' ? { x, y, type: null, ent: -1 } : null;
      if (this.box && !this.box.drag) { this.box.x1 = x; this.box.y1 = y; }
      const idle = this.stage === 'txt' || this.stage === 'val' || this.stage === 'side' || !!this.box || !!this.ask;
      this.hotGrip = !this.cmd && !this.box ? this.gripAt(sx, sy) : null;
      this.view.hot = idle || this.hotGrip ? -1 : this.pickAt(x, y);
      this.hotBase = idle || this.hotGrip || this.view.hot >= 0 ? -1 : this.pickBase(x, y);
    }
    this.changed();
  }

  onHoverEnd() {
    if (!this.fine) return;
    this.mouse = null;
    this.cursor = null;
    this.view.hot = -1;
    this.hotBase = -1;
    this.changed();
  }

  onSecondary(sx?: number, sy?: number) {
    if (this.menuOnRight && this.cb.onMenu && sx !== undefined && sy !== undefined) this.cb.onMenu(sx, sy);
    else this.enter();
  }

  /** Bước lưới (đơn vị bản vẽ). */
  gridUnit(): number {
    if (this.gridStep > 0) return this.gridStep;
    const h = this.sk.textH > 0 ? this.sk.textH : 2.5;
    return Math.pow(10, Math.round(Math.log10(h * 4)));
  }

  drawGrid(ctx: CanvasRenderingContext2D, v: Viewer) {
    let st = this.gridUnit();
    if (!(st > 0) || !(v.s > 0)) return;
    const mul = [5, 2];
    for (let i = 0; st * v.s < 12 && i < 40; i++) st *= mul[i % 2];
    const [x0, y1] = v.toWorld(0, 0), [x1, y0] = v.toWorld(v.W, v.H);
    const i0 = Math.ceil(x0 / st), i1 = Math.floor(x1 / st), j0 = Math.ceil(y0 / st), j1 = Math.floor(y1 / st);
    if ((i1 - i0 + 1) * (j1 - j0 + 1) > 40000) return;
    ctx.save();
    ctx.fillStyle = this.dark ? 'rgba(255,255,255,0.34)' : 'rgba(0,0,0,0.34)';
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const [px, py] = v.toScreen(i * st, j * st);
      const big = i % 5 === 0 && j % 5 === 0;
      ctx.fillRect(Math.round(px) - (big ? 1 : 0), Math.round(py) - (big ? 1 : 0), big ? 3 : 1, big ? 3 : 1);
    }
    ctx.restore();
  }

  onPointerDown(sx: number, sy: number): boolean {
    const selecting = (this.stage === '' || this.stage === 'sel') && !this.ask;
    if (this.fine && this.cad && this.dragSelect && selecting && !(this.box && !this.box.drag)) {
      // máy tính: giữ chuột trái rồi kéo = quét khung chọn; chỉ nhấp thì xử lý như một cú nhấp
      const [x, y] = this.v.toWorld(sx, sy);
      this.box = { x0: x, y0: y, x1: x, y1: y, drag: true };
      return true;
    }
    if (this.boxMode && (this.stage === '' || this.stage === 'sel')) {
      const [x, y] = this.v.toWorld(sx, sy);
      this.box = { x0: x, y0: y, x1: x, y1: y, drag: true };
      return true;
    }
    if (this.fine || !this.cursor || this.stage !== 'pt') return false;
    const [cx, cy] = this.v.toScreen(this.cursor.x, this.cursor.y);
    if (Math.hypot(sx - cx, sy - (cy + HANDLE_OFFSET)) <= HANDLE_R + 10) {
      this.dragging = true;
      return true;
    }
    return false;
  }

  onPointerMove(sx: number, sy: number) {
    if (this.box?.drag) {
      [this.box.x1, this.box.y1] = this.v.toWorld(sx, sy);
      if (this.fine) this.mouse = [sx, sy];
      this.v.requestRender();
      return;
    }
    if (!this.dragging) return;
    this.cursor = this.snapAt(sx, sy - HANDLE_OFFSET);
    this.changed();
  }

  onPointerUp(sx: number, sy: number): void | 'tap' {
    if (this.box?.drag) {
      const [x, y] = this.v.toWorld(sx, sy);
      const tiny = Math.hypot(x - this.box.x0, y - this.box.y0) * this.v.s < (this.fine ? 5 : 10);
      if (tiny) {
        // chỉ chạm: chọn / bỏ chọn một đối tượng
        this.box = null;
        if (this.fine) { this.v.requestRender(); return 'tap'; }
        this.toggleAt(x, y);
      } else {
        this.box.x1 = x; this.box.y1 = y;
        this.applyBox();
      }
      this.changed();
      return;
    }
    this.dragging = false;
    this.v.requestRender();
  }

  loupe() {
    if (this.fine || !this.cursor || this.stage !== 'pt') return null;
    return { x: this.cursor.x, y: this.cursor.y };
  }

  /* ------------------------------ xem trước ------------------------------ */

  /** Hình xem trước theo vị trí con trỏ. */
  preview(): Shape[] {
    const c = this.cursor;
    const P = this.pts;
    const n = P.length / 2;
    const out: Shape[] = [];
    if (this.stage === 'side' && c) {
      const e = this.picked?.e;
      const s = e ? offsetShape(e.shape, this.offsetDist, c.x, c.y) : null;
      if (s) out.push(s);
      return out;
    }
    if (this.stage !== 'pt' && this.stage !== 'txt' && this.stage !== 'val') return out;
    if (this.cmd && EXT[this.cmd]) return c && EXT[this.cmd]!.preview ? EXT[this.cmd]!.preview!(this, c.x, c.y, n) : out;
    const lineTo = (x: number, y: number) => out.push({ t: 'line', x1: P[2 * n - 2], y1: P[2 * n - 1], x2: x, y2: y });
    switch (this.cmd) {
      case 'line':
        if (n && c) lineTo(c.x, c.y);
        break;
      case 'pline':
        if (n) out.push({ t: 'pline', pts: c ? [...P, c.x, c.y] : P.slice(), closed: false });
        break;
      case 'rect':
        if (n && c) out.push({ t: 'pline', pts: [P[0], P[1], c.x, P[1], c.x, c.y, P[0], c.y], closed: true });
        break;
      case 'polygon':
        if (n && c && Math.hypot(c.x - P[0], c.y - P[1]) > 0) out.push(polygonShape(P[0], P[1], c.x, c.y, this.sides));
        break;
      case 'circle':
        if (n && c && this.mode === '3p') {
          const c3 = n === 2 ? circle3(P[0], P[1], P[2], P[3], c.x, c.y) : null;
          if (c3) out.push(c3); else lineTo(c.x, c.y);
        } else if (n && c && this.mode === '2p') {
          const r = Math.hypot(c.x - P[0], c.y - P[1]) / 2;
          if (r > 0) out.push({ t: 'circle', cx: (P[0] + c.x) / 2, cy: (P[1] + c.y) / 2, r }, { t: 'line', x1: P[0], y1: P[1], x2: c.x, y2: c.y });
        } else if (n && c) {
          const r = Math.hypot(c.x - P[0], c.y - P[1]);
          if (r > 0) out.push({ t: 'circle', cx: P[0], cy: P[1], r }, { t: 'line', x1: P[0], y1: P[1], x2: c.x, y2: c.y });
        }
        break;
      case 'arc':
        if (n === 1 && c) lineTo(c.x, c.y);
        else if (n === 2 && c) {
          const a = this.arcFrom(c.x, c.y);
          if (a) out.push(a);
          if (this.mode) lineTo(c.x, c.y);
        }
        break;
      case 'dimlin': case 'dimali':
        if (n === 1 && c) lineTo(c.x, c.y);
        else if (n === 2 && c) out.push(this.dimFrom(c.x, c.y));
        break;
      case 'dimcont': {
        const d = c ? this.contDim(c.x, c.y) : null;
        if (d) out.push(d);
        break;
      }
      case 'dimrad': case 'dimdia': {
        const q = this.picked?.e.shape;
        if (c && q && (q.t === 'circle' || q.t === 'arc')) out.push(radialDim(q, c.x, c.y, this.cmd === 'dimdia', this.sk.textH, this.sk.dim));
        break;
      }
      case 'dimang': {
        const d = c && this.angA && this.angB ? angularDim(this.angA, this.angB, c.x, c.y, this.sk.textH, this.sk.dim) : null;
        if (d) out.push(d);
        break;
      }
      case 'leader':
        if (n === 1 && c) { const d = leaderShape([P[0], P[1], c.x, c.y], '', this.sk.textH, this.sk.dim); if (d) out.push(d); }
        else if (n >= 2) { const d = leaderShape(P, '', this.sk.textH, this.sk.dim); if (d) out.push(d); }
        break;
      case 'hatch':
        if (n) out.push({ t: 'pline', pts: c ? [...P, c.x, c.y] : P.slice(), closed: n >= 2 });
        break;
      case 'paste':
        if (c && this.clip) {
          const m: Mat = { a: 1, b: 0, c: 0, d: 1, e: c.x - this.clip.x, f: c.y - this.clip.y };
          for (const e of this.clip.ents.slice(0, 300)) out.push(transformShape(e.shape, m));
        }
        break;
      case 'grip': {
        const q = this.grip ? this.gripShape(this.grip) : null;
        if (c && q && this.grip) { out.push(moveGrip(q, this.grip.i, c.x, c.y)); lineTo(c.x, c.y); }
        break;
      }
      case 'window':
        if (n === 1 && c) out.push({ t: 'pline', pts: [P[0], P[1], c.x, P[1], c.x, c.y, P[0], c.y], closed: true });
        break;
      case 'stretch':
        if (n === 1 && c) out.push({ t: 'pline', pts: [P[0], P[1], c.x, P[1], c.x, c.y, P[0], c.y], closed: true });
        else if (n === 3 && c) {
          const r = rectOf(P[0], P[1], P[2], P[3]);
          for (const e of this.selEnts(300)) out.push(stretchShape(e.shape, r, c.x - P[4], c.y - P[5]));
          lineTo(c.x, c.y);
        }
        break;
      case 'move': case 'copy': case 'rotate': case 'mirror': {
        if (!n || !c) break;
        let m: Mat | null = null;
        if (this.cmd === 'move' || this.cmd === 'copy') m = { a: 1, b: 0, c: 0, d: 1, e: c.x - P[0], f: c.y - P[1] };
        else if (Math.hypot(c.x - P[0], c.y - P[1]) > 1e-9) {
          m = this.cmd === 'rotate' ? rotateMat(P[0], P[1], Math.atan2(c.y - P[1], c.x - P[0])) : mirrorMat(P[0], P[1], c.x, c.y);
        }
        if (m) for (const e of this.selEnts(300)) out.push(transformShape(e.shape, m));
        lineTo(c.x, c.y);
        break;
      }
    }
    return out;
  }

  /** Số đo tạm thời cạnh con trỏ (độ dài, góc, bán kính). */
  readout(): string {
    const c = this.cursor, ref = this.ref();
    if (!c || !ref || this.stage !== 'pt') return '';
    const dx = c.x - ref[0], dy = c.y - ref[1];
    const L = Math.hypot(dx, dy);
    if (!(L > 0)) return '';
    const ang = ((Math.atan2(dy, dx) * 180) / Math.PI + 360) % 360;
    switch (this.cmd) {
      case 'circle': return `R ${fmt(L)} · D ${fmt(2 * L)}`;
      case 'polygon': return `R ${fmt(L)}`;
      case 'rect': return `${fmt(Math.abs(dx))} × ${fmt(Math.abs(dy))}`;
      case 'rotate': return `${fmt(ang)}°`;
      case 'arc': case 'dimlin': case 'dimali': return this.pts.length === 2 ? fmt(L) : '';
      case 'stretch': return this.pts.length === 6 ? `${fmt(L)}  ∠ ${fmt(ang)}°` : '';
      case 'hatch': case 'array': return '';
      case 'window': return `${fmt(Math.abs(dx))} × ${fmt(Math.abs(dy))}`;
      default: return `${fmt(L)}  ∠ ${fmt(ang)}°`;
    }
  }

  drawOverlay(ctx: CanvasRenderingContext2D, v: Viewer) {
    const map: MapFn = (x, y) => v.toScreen(x, y);
    if (this.grid && !v.printing) this.drawGrid(ctx, v);
    this.drawBaseSel(ctx, map, v);
    const tr = this.track;
    if (tr && this.stage === 'pt' && this.cursor) {
      // tia dẫn hướng polar
      const [x0, y0] = map(tr.x, tr.y);
      const far = Math.hypot(v.W, v.H);
      ctx.save();
      ctx.strokeStyle = '#39d353';
      ctx.lineWidth = 1;
      ctx.setLineDash([2, 5]);
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x0 + Math.cos(tr.a) * far, y0 - Math.sin(tr.a) * far);
      ctx.stroke();
      ctx.restore();
    }
    if (this.stage === 'pt' && (this.acq.length || this.trackLines.length)) {
      ctx.save();
      ctx.strokeStyle = '#39d353';
      ctx.lineWidth = 1;
      const far = Math.hypot(v.W, v.H);
      ctx.setLineDash([2, 5]);
      ctx.beginPath();
      for (const t of this.trackLines) {
        const [ax, ay] = map(t.x, t.y), [bx, by] = map(t.tx, t.ty);
        const L = Math.hypot(bx - ax, by - ay) || 1;
        ctx.moveTo(ax, ay);
        ctx.lineTo(ax + ((bx - ax) / L) * far, ay + ((by - ay) / L) * far);
      }
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      for (const a of this.acq) {
        const [ax, ay] = map(a.x, a.y);
        ctx.moveTo(ax - 5, ay); ctx.lineTo(ax + 5, ay);
        ctx.moveTo(ax, ay - 5); ctx.lineTo(ax, ay + 5);
      }
      ctx.stroke();
      ctx.restore();
    }
    this.drawPreview(ctx, map, v.s);
    const gl = this.grips();
    if (gl.length) {
      ctx.save();
      ctx.lineWidth = 1;
      for (const g of gl) {
        const [x, y] = map(g.x, g.y);
        if (x < -10 || y < -10 || x > v.W + 10 || y > v.H + 10) continue;
        const hot = this.hotGrip && this.hotGrip.id === g.id && this.hotGrip.key === g.key && this.hotGrip.i === g.i;
        const r = this.fine ? 4.5 : 6.5;
        ctx.fillStyle = hot ? '#ff5252' : '#2f7df6';
        ctx.strokeStyle = '#ffffff';
        ctx.fillRect(Math.round(x) - r, Math.round(y) - r, 2 * r, 2 * r);
        ctx.strokeRect(Math.round(x) - r + 0.5, Math.round(y) - r + 0.5, 2 * r - 1, 2 * r - 1);
      }
      ctx.restore();
    }
    // khung chọn
    const b = this.box;
    if (b) {
      const [x0, y0] = map(b.x0, b.y0), [x1, y1] = map(b.x1, b.y1);
      const crossing = b.x1 < b.x0;
      ctx.save();
      ctx.fillStyle = crossing ? 'rgba(57,211,83,0.14)' : 'rgba(77,171,247,0.16)';
      ctx.strokeStyle = crossing ? '#39d353' : '#4dabf7';
      ctx.lineWidth = 1.2;
      if (crossing) ctx.setLineDash([6, 4]);
      ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
      ctx.strokeRect(x0, y0, x1 - x0, y1 - y0);
      ctx.restore();
    }
    // các điểm đã đặt
    ctx.save();
    ctx.fillStyle = '#4dabf7';
    for (let i = 0; i < this.pts.length; i += 2) {
      const [x, y] = map(this.pts[i], this.pts[i + 1]);
      ctx.beginPath();
      ctx.arc(x, y, 3.5, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
    const c = this.cursor;
    if (this.cad && this.fine && this.mouse) {
      // con trỏ kiểu CAD: chữ thập dài, ô vuông chọn khi chưa ở bước đặt điểm
      const [mx, my] = c && this.stage === 'pt' ? map(c.x, c.y) : this.mouse;
      const picking = this.stage !== 'pt';
      const pb = Math.max(2, this.pickbox);
      const g = picking ? pb : 0;
      const arm = this.cursorSize >= 100 ? 1e5 : Math.max(pb + 10, (this.v.W * this.cursorSize) / 100);
      ctx.save();
      ctx.strokeStyle = this.dark ? 'rgba(255,255,255,0.92)' : 'rgba(0,0,0,0.88)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      const X = Math.round(mx) + 0.5, Y = Math.round(my) + 0.5;
      ctx.moveTo(X - arm, Y); ctx.lineTo(X - g, Y);
      ctx.moveTo(X + g, Y); ctx.lineTo(X + arm, Y);
      ctx.moveTo(X, Y - arm); ctx.lineTo(X, Y - g);
      ctx.moveTo(X, Y + g); ctx.lineTo(X, Y + arm);
      ctx.stroke();
      if (picking) ctx.strokeRect(X - pb, Y - pb, 2 * pb, 2 * pb);
      ctx.restore();
    }
    if (!c || this.stage !== 'pt') return;
    const [cx, cy] = map(c.x, c.y);
    if (!(this.cad && this.fine)) drawCrosshair(ctx, cx, cy, this.dark);
    if (c.type) drawSnapMarker(ctx, cx, cy, c.type);
    const ro = this.readout();
    if (this.fine) {
      const tip = this.dyn && this.typed ? '› ' + this.typed : [c.type ? SNAP_LABEL[c.type] : '', ro].filter(Boolean).join(' · ');
      if (tip) drawTip(ctx, cx + 14, cy + 14, tip, this.dark);
      return;
    }
    if (ro) drawTip(ctx, cx + 14, cy - 34, ro, this.dark);
    // tay cầm để kéo chỉnh điểm
    ctx.save();
    ctx.strokeStyle = '#4dabf7';
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(cx, cy + 8);
    ctx.lineTo(cx, cy + HANDLE_OFFSET - HANDLE_R);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = 'rgba(77,171,247,0.35)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(cx, cy + HANDLE_OFFSET, HANDLE_R, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 15px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('✥', cx, cy + HANDLE_OFFSET + 1);
    ctx.restore();
  }

  /** Tô sáng các đối tượng của bản vẽ gốc đang chọn / đang rê chuột qua. */
  drawBaseSel(ctx: CanvasRenderingContext2D, map: MapFn, v: Viewer) {
    const b = this.base();
    const pk = this.picked && this.picked.key >= 0 ? this.picked : null;
    if (!b || (!this.bsel.size && this.hotBase < 0 && !pk)) return;
    const [x0, y1] = v.toWorld(0, 0), [x1, y0] = v.toWorld(v.W, v.H);
    const seen = (s: Shape) => {
      const bb = boundsOf(s);
      return !(bb.maxX < x0 || bb.minX > x1 || bb.maxY < y0 || bb.minY > y1);
    };
    ctx.save();
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#ff9f1a';
    ctx.fillStyle = 'rgba(255,159,26,0.3)';
    ctx.lineWidth = 2.2;
    ctx.setLineDash([7, 5]);
    ctx.beginPath();
    let n = 0;
    for (const k of this.bsel) {
      const s = b.proto(k).shape;
      if (!seen(s)) continue;
      if (++n > 5000) break;
      pathSelection(ctx, s, map, v.s);
    }
    if (pk) pathSelection(ctx, pk.e.shape, map, v.s);
    ctx.stroke();
    ctx.beginPath();
    n = 0;
    for (const k of this.bsel) {
      const s = b.proto(k).shape;
      if ((s.t !== 'fill' && s.t !== 'group') || !seen(s)) continue;
      if (++n > 1500) break;
      pathFill(ctx, s, map);
    }
    ctx.fill();
    if (this.hotBase >= 0 && !this.bsel.has(this.hotBase)) {
      const s = b.proto(this.hotBase).shape;
      ctx.setLineDash([]);
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(255,159,26,0.75)';
      ctx.beginPath();
      pathSelection(ctx, s, map, v.s);
      ctx.stroke();
    }
    ctx.restore();
  }

  drawPreview(ctx: CanvasRenderingContext2D, map: MapFn, scale: number) {
    const shapes = this.preview();
    if (!shapes.length) return;
    ctx.save();
    ctx.strokeStyle = '#4dabf7';
    ctx.fillStyle = '#4dabf7';
    ctx.lineWidth = 1.6;
    ctx.setLineDash([6, 4]);
    ctx.beginPath();
    for (const s of shapes) pathShape(ctx, s, map, scale);
    ctx.stroke();
    ctx.setLineDash([]);
    for (const s of shapes) fillShapeText(ctx, s, map, scale);
    ctx.restore();
  }

  drawLoupe(ctx: CanvasRenderingContext2D, v: Viewer, map: (x: number, y: number) => [number, number]) {
    const c = this.cursor;
    if (!c) return;
    // tỉ lệ trong kính lúp suy ra từ hai điểm
    const [ax] = map(c.x, c.y), [bx] = map(c.x + 1, c.y);
    this.drawPreview(ctx, map, Math.abs(bx - ax) || v.s);
    const [x, y] = map(c.x, c.y);
    if (c.type) drawSnapMarker(ctx, x, y, c.type, 1.2);
  }
}
