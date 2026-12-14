/**
 * PiCAD Pro – công cụ vẽ và sửa theo kiểu lệnh AutoCAD.
 * Điện thoại: chạm → con trỏ (có bắt điểm) + kính lúp → kéo tay cầm → "Đặt điểm".
 * Máy tính: con trỏ theo chuột, nhấp để đặt điểm, gõ lệnh / toạ độ / độ dài vào dòng lệnh.
 */
import type { SketchLayer, Tool, Viewer } from '../render/viewer';
import { SnapIndex, SKETCH_ENT_BASE, arcAt, type SnapResult, type SnapSource, type SnapType } from '../geometry/snap';
import type { Bounds } from '../model/types';
import { cssColor } from '../model/aci';
import { FG_COLOR } from '../model/types';
import type { Mat } from '../geometry/math';
import {
  Sketch, arc3, boundsOf, buildPrims, distTo, explodeShape, extendLine, geomOf, hitRect, mirrorMat, offsetShape,
  rotateMat, scaleMat, transformShape, trimShape, type Geom, type SEnt, type Shape,
} from './model';
import { drawSketch, fillShapeText, pathShape, type MapFn } from './render';
import {
  HANDLE_OFFSET, HANDLE_R, SNAP_DEFAULT, SNAP_LABEL, drawCrosshair, drawSnapMarker, drawTip,
} from '../tools/measure';

export type Cmd =
  | 'line' | 'pline' | 'rect' | 'polygon' | 'circle' | 'arc' | 'text' | 'dimali' | 'dimlin'
  | 'erase' | 'move' | 'copy' | 'rotate' | 'mirror' | 'scale' | 'offset' | 'trim' | 'extend' | 'fillet' | 'explode';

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
  text: { name: 'TEXT', label: 'Chữ', alias: ['t', 'dt', 'mt', 'text'], group: 'draw' },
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
  explode: { name: 'EXPLODE', label: 'Phá khối', alias: ['x', 'explode'], group: 'edit' },
  erase: { name: 'ERASE', label: 'Xoá', alias: ['e', 'erase', 'del', 'delete'], group: 'edit' },
};

const ALIAS = new Map<string, Cmd>();
for (const k of Object.keys(CMDS) as Cmd[]) for (const a of CMDS[k].alias) ALIAS.set(a, k);

/** Lệnh cần chọn đối tượng trước. */
const NEEDS_SEL = new Set<Cmd>(['erase', 'move', 'copy', 'rotate', 'mirror', 'scale', 'explode']);
/** Lệnh áp dụng Ortho khi chọn điểm tiếp theo. */
const ORTHO_CMDS = new Set<Cmd>(['line', 'pline', 'move', 'copy', 'mirror', 'rotate']);

type Stage = '' | 'sel' | 'pt' | 'txt' | 'val' | 'pick' | 'side';

export interface DrawCallbacks {
  onChange(): void;
  onMessage(msg: string): void;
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
  }

  draw(ctx: CanvasRenderingContext2D, map: MapFn, scale: number) {
    drawSketch(ctx, this.sketch.ents, map, scale, { colorOf: this.colorOf, selected: this.selected, hot: this.hot });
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
  /** Vị trí chuột trên màn hình (để vẽ con trỏ chữ thập). */
  mouse: [number, number] | null = null;
  /** Câu hỏi nhập giá trị (ví dụ chiều cao chữ). */
  ask: { prompt: string; init: string; apply: (s: string) => string | null } | null = null;

  private dragging = false;
  private box: { x0: number; y0: number; x1: number; y1: number; drag: boolean } | null = null;
  private target = -1;
  private pickPt: [number, number] = [0, 0];

  constructor(private v: Viewer, public sk: Sketch, public view: SketchView, private cb: DrawCallbacks) {}

  get sel(): Set<number> { return this.view.selected; }

  private changed() {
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
    this.syncSel();
    if (!this.sk.ents.length && (CMDS[c].group === 'edit')) {
      this.cmd = null;
      this.stage = '';
      this.cb.onMessage('Chưa có nét vẽ nào để sửa. Lệnh sửa chỉ áp dụng cho nét bạn vẽ thêm.');
      this.changed();
      return;
    }
    if (NEEDS_SEL.has(c)) {
      if (this.sel.size) this.afterSelect();
      else this.stage = 'sel';
    } else if (c === 'offset' || c === 'polygon') this.stage = 'val';
    else if (c === 'trim' || c === 'extend' || c === 'fillet') this.stage = 'pick';
    else this.stage = 'pt';
    this.changed();
  }

  /** Thoát lệnh đang chạy. */
  exit(clearSel = false) {
    this.cmd = null;
    this.stage = '';
    this.pts = [];
    this.target = -1;
    this.box = null;
    this.ask = null;
    if (!this.fine) this.cursor = null;
    if (clearSel) this.sel.clear();
    this.changed();
  }

  /** Vẽ tiếp đối tượng mới của cùng lệnh. */
  private restart() {
    this.pts = [];
    this.target = -1;
    this.stage = this.cmd === 'offset' || this.cmd === 'trim' || this.cmd === 'extend' || this.cmd === 'fillet' ? 'pick' : 'pt';
    if (!this.fine) this.cursor = null;
    this.changed();
  }

  private afterSelect() {
    const ids = [...this.sel];
    if (this.cmd === 'erase') {
      this.sk.remove(ids);
      this.cb.onMessage(`Đã xoá ${ids.length} đối tượng.`);
      this.exit(true);
    } else if (this.cmd === 'explode') {
      const made = this.sk.replace(ids, (e) => explodeShape(e.shape));
      this.cb.onMessage(made.length ? `Đã phá thành ${made.length} đối tượng.` : 'Chỉ phá được polyline và kích thước.');
      this.exit(true);
    } else {
      this.stage = 'pt';
      this.changed();
    }
  }

  /** Bỏ các đối tượng không còn tồn tại khỏi danh sách chọn. */
  syncSel() {
    if (!this.sel.size) return;
    const live = new Set(this.sk.ents.map((e) => e.id));
    for (const id of [...this.sel]) if (!live.has(id)) this.sel.delete(id);
  }

  private selEnts(): SEnt[] {
    return this.sk.ents.filter((e) => this.sel.has(e.id));
  }

  /** Điểm tham chiếu cho toạ độ tương đối, ortho, bắt vuông góc. */
  private ref(): [number, number] | null {
    const n = this.pts.length;
    return n >= 2 ? [this.pts[n - 2], this.pts[n - 1]] : null;
  }

  /** Câu nhắc lệnh. */
  get prompt(): string {
    if (this.ask) return this.ask.prompt;
    const tap = this.fine ? 'Nhấp' : 'Chạm';
    const c = this.cmd;
    if (!c) {
      return this.sel.size
        ? `Đã chọn ${this.sel.size} đối tượng — chọn lệnh ở thẻ Sửa, hoặc ${tap.toLowerCase()} tiếp để chọn thêm.`
        : this.fine ? 'Gõ lệnh (L, PL, REC, C, M, CO, TR…) hoặc chọn lệnh bên trên.'
          : this.boxMode ? 'Kéo ngón tay để vẽ khung chọn: trái → phải chọn nét nằm trọn trong khung, phải → trái chọn cả nét chạm khung.'
            : 'Chọn lệnh để vẽ. Chạm vào nét đã vẽ để chọn.';
    }
    const n = this.pts.length / 2;
    if (this.stage === 'sel') return `Chọn đối tượng (${this.sel.size}) rồi bấm ${this.fine ? 'Enter' : '“Xong”'}.`;
    switch (c) {
      case 'line': return n === 0 ? 'Điểm đầu' : 'Điểm tiếp theo — hoặc nhập độ dài';
      case 'pline': return n === 0 ? 'Điểm đầu' : 'Điểm tiếp theo — hoặc nhập độ dài';
      case 'rect': return n === 0 ? 'Góc thứ nhất' : 'Góc đối diện — hoặc nhập rộng,cao';
      case 'polygon':
        if (this.stage === 'val') return `Nhập số cạnh <${this.sides}>`;
        return n === 0 ? `Tâm đa giác (${this.sides} cạnh)` : 'Nhập bán kính đường tròn ngoại tiếp — hoặc chọn điểm';
      case 'fillet':
        if (this.stage === 'val') return `Nhập bán kính bo góc <${fmt(this.filletR)}>`;
        return this.target < 0 ? `${tap} vào đường thẳng thứ nhất (bán kính ${fmt(this.filletR)})` : `${tap} vào đường thẳng thứ hai`;
      case 'circle': return n === 0 ? 'Tâm đường tròn' : this.diam ? 'Nhập đường kính — hoặc chọn điểm' : 'Nhập bán kính — hoặc chọn điểm';
      case 'arc': return ['Điểm đầu cung', 'Điểm thứ hai trên cung', 'Điểm cuối cung'][n] ?? '';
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
    if (this.ask) return [];
    const n = this.pts.length / 2;
    const o: CmdOption[] = [];
    if (this.stage === 'sel') o.push({ key: 'ALL', label: 'Chọn tất cả' });
    if ((this.cmd === 'line' || this.cmd === 'pline') && this.stage === 'pt') {
      if (n >= 3) o.push({ key: 'C', label: 'Đóng' });
      if (n >= 1) o.push({ key: 'U', label: 'Lùi điểm' });
    }
    if (this.cmd === 'circle' && n === 1) o.push({ key: 'D', label: 'Đường kính', on: this.diam });
    if (this.cmd === 'mirror' && this.stage === 'pt') o.push({ key: 'X', label: 'Xoá gốc', on: this.eraseSrc });
    if (this.cmd === 'offset' && this.stage !== 'val') o.push({ key: 'D', label: 'Đổi khoảng cách' });
    if (this.cmd === 'fillet' && this.stage !== 'val') o.push({ key: 'R', label: 'Bán kính' });
    return o;
  }

  option(key: string) {
    const n = this.pts.length / 2;
    switch (key) {
      case 'ALL':
        for (const e of this.sk.ents) if (this.view.layerVisible(e.layer)) this.sel.add(e.id);
        break;
      case 'C':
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
      case 'R':
        if (this.cmd === 'fillet') { this.stage = 'val'; this.target = -1; }
        break;
    }
    this.changed();
  }

  /** Có bước "Xong / Enter" có ý nghĩa không (để hiện nút). */
  get canFinish(): boolean {
    if (!this.cmd) return false;
    if (this.stage === 'sel') return this.sel.size > 0;
    if (this.cmd === 'pline') return this.pts.length >= 4;
    if (this.cmd === 'line') return this.pts.length >= 2;
    if (this.cmd === 'copy') return this.pts.length >= 2;
    if (this.cmd === 'offset') return this.stage === 'val' ? this.offsetDist > 0 : true;
    if (this.cmd === 'polygon') return this.stage === 'val';
    return this.cmd === 'trim' || this.cmd === 'extend' || this.cmd === 'fillet';
  }

  /** Enter / chuột phải / nút "Xong". */
  enter() {
    if (this.ask) { this.ask = null; this.changed(); return; }
    const c = this.cmd;
    if (!c) {
      if (this.lastCmd) this.start(this.lastCmd);
      return;
    }
    if (this.stage === 'sel') {
      if (this.sel.size) this.afterSelect();
      else { this.cb.onMessage('Chưa chọn đối tượng nào.'); this.exit(); }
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
    if ((c === 'line' || c === 'pline' || c === 'rect' || c === 'polygon' || c === 'circle' || c === 'arc' || c === 'dimlin' || c === 'dimali') && this.pts.length) {
      this.restart();
      return;
    }
    this.exit(CMDS[c].group === 'edit');
  }

  /** Esc. Trả về true nếu có gì để huỷ. */
  cancel(): boolean {
    if (this.ask) { this.ask = null; this.changed(); return true; }
    if (this.box) { this.box = null; this.changed(); return true; }
    if (this.cmd) {
      if (CMDS[this.cmd].group === 'draw' && (this.pts.length || this.stage === 'txt')) this.restart();
      else this.exit();
      return true;
    }
    if (this.sel.size) { this.sel.clear(); this.changed(); return true; }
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
    if (!this.sel.size) { this.start('erase'); return; }
    const n = this.sel.size;
    this.sk.remove([...this.sel]);
    this.sel.clear();
    this.cb.onMessage(`Đã xoá ${n} đối tượng.`);
    this.changed();
  }

  /** Hỏi một giá trị bằng ô nhập (ví dụ chiều cao chữ). */
  askValue(prompt: string, init: string, apply: (s: string) => string | null) {
    this.ask = { prompt, init, apply };
    this.changed();
  }

  /* ------------------------------ nhập từ bàn phím ------------------------------ */

  /** Ô nhập đang chờ chữ tự do (không hiểu là lệnh). */
  get freeText(): boolean {
    return !this.ask && this.cmd === 'text' && this.stage === 'txt';
  }

  /** Xử lý nội dung gõ vào ô lệnh. Trả về true nếu đã nhận. */
  submit(text: string): boolean {
    if (this.ask) {
      const err = this.ask.apply(text.trim());
      if (err) { this.cb.onMessage(err); return false; }
      this.ask = null;
      this.changed();
      return true;
    }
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
      this.cb.onMessage(`Không có lệnh “${s}”. Thử: L, PL, REC, POL, C, A, T, DLI, M, CO, RO, MI, SC, O, TR, EX, F, X, E.`);
      return false;
    }
    const up = s.toUpperCase();
    if (this.options.some((o) => o.key === up)) { this.option(up); return true; }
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
    const ref = this.ref();
    const plain = parseNum(s);
    if (plain !== null && ref) {
      if (this.cmd === 'circle') {
        const r = this.diam ? plain / 2 : plain;
        if (!(r > 0)) { this.cb.onMessage('Bán kính phải lớn hơn 0.'); return false; }
        this.sk.add([{ t: 'circle', cx: ref[0], cy: ref[1], r }]);
        this.restart();
        return true;
      }
      if (this.cmd === 'rotate') {
        const [c, sn] = trigDeg(plain);
        this.applyMat({ a: c, b: sn, c: -sn, d: c, e: ref[0] - c * ref[0] + sn * ref[1], f: ref[1] - sn * ref[0] - c * ref[1] });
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
    this.addPoint(x, y);
    if (!this.fine) this.cursor = null;
    this.changed();
    return true;
  }

  /* ------------------------------ đặt điểm ------------------------------ */

  private snapRadiusWorld(px = 26) {
    return px / this.v.s;
  }

  snapAt(sx: number, sy: number): SnapResult {
    const [x, y] = this.v.toWorld(sx, sy);
    const ref = this.ref();
    let r: SnapResult = { x, y, type: null, ent: -1 };
    if (this.snapOn) r = this.v.snap(x, y, { enabled: this.snaps, radius: this.snapRadiusWorld(this.fine ? 16 : 26), from: ref });
    // Ortho: chỉ điểm bắt "cứng" (mút, giao, tâm…) mới được lệch khỏi phương ngang/đứng
    if (this.orthoActive(ref) && (!r.type || r.type === 'near' || r.type === 'perp')) {
      if (Math.abs(x - ref![0]) >= Math.abs(y - ref![1])) r = { x, y: ref![1], type: null, ent: -1 };
      else r = { x: ref![0], y, type: null, ent: -1 };
    }
    return r;
  }

  private orthoActive(ref: [number, number] | null): boolean {
    return this.ortho && !!ref && !!this.cmd && ORTHO_CMDS.has(this.cmd);
  }

  /** Xác nhận điểm tại con trỏ (nút "Đặt điểm"). */
  place() {
    const c = this.cursor;
    if (!c || this.stage !== 'pt') return;
    if (!this.fine) this.cursor = null;
    this.addPoint(c.x, c.y);
    this.changed();
  }

  private dimFrom(px: number, py: number): Shape {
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
    return { t: 'dim', x1, y1, x2, y2, px, py, ang, h: this.sk.textH };
  }

  private applyMat(m: Mat, copy = false) {
    const ids = [...this.sel];
    if (copy) this.sk.addEnts(this.selEnts().map((e) => ({ layer: e.layer, shape: transformShape(e.shape, m) })));
    else this.sk.replace(ids, (e) => [transformShape(e.shape, m)]);
  }

  private addPoint(x: number, y: number) {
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
        if (!n) P.push(x, y);
        else if (!same) {
          this.sk.add([{ t: 'circle', cx: P[0], cy: P[1], r: Math.hypot(x - P[0], y - P[1]) }]);
          this.restart();
        }
        break;
      case 'arc':
        if (same) return;
        P.push(x, y);
        if (P.length === 6) {
          const a = arc3(P[0], P[1], P[2], P[3], P[4], P[5]);
          if (a) this.sk.add([a]);
          else this.cb.onMessage('Ba điểm thẳng hàng, không tạo được cung.');
          this.restart();
        }
        break;
      case 'text':
        this.pts = [x, y];
        this.stage = 'txt';
        break;
      case 'dimlin': case 'dimali':
        if (n < 2) { if (!same) P.push(x, y); }
        else {
          this.sk.add([this.dimFrom(x, y)]);
          this.restart();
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
    }
  }

  /* ------------------------------ chọn đối tượng ------------------------------ */

  /** Đối tượng vẽ thêm gần (x,y) nhất trong bán kính r; -1 nếu không có. */
  pickAt(x: number, y: number, r = this.snapRadiusWorld(this.fine ? 10 : 22)): number {
    let best = -1, bd = r;
    for (const e of this.sk.ents) {
      if (!this.view.layerVisible(e.layer)) continue;
      const d = distTo(e.shape, x, y);
      if (d < bd) { bd = d; best = e.id; }
    }
    return best;
  }

  private applyBox() {
    const b = this.box;
    this.box = null;
    if (!b) return;
    const r: Bounds = { minX: Math.min(b.x0, b.x1), minY: Math.min(b.y0, b.y1), maxX: Math.max(b.x0, b.x1), maxY: Math.max(b.y0, b.y1) };
    if (r.maxX - r.minX < 1e-12 || r.maxY - r.minY < 1e-12) return;
    const crossing = b.x1 < b.x0;
    let n = 0;
    for (const e of this.sk.ents) {
      if (!this.view.layerVisible(e.layer) || !hitRect(e.shape, r, crossing)) continue;
      if (!this.sel.has(e.id)) n++;
      this.sel.add(e.id);
    }
    if (!n && !this.sk.ents.length) this.cb.onMessage('Chỉ chọn được nét bạn vẽ thêm (bản vẽ gốc không sửa được).');
  }

  /** Hình học bản vẽ gốc trong khung b (làm dao cắt cho TRIM / EXTEND). */
  private baseGeom(b: Bounds): Geom {
    const g: Geom = { segs: [], arcs: [] };
    const sp = this.v.space, idx = this.v.snapIndex();
    if (!sp || !idx || this.v.spaceIdx !== 0) return g;
    const items = idx.tree.search(b);
    if (items.length > 30000) return g;
    const p = sp.prims;
    for (const it of items) {
      if (it.k === 0) {
        if (!this.v.entVisible(p.segEnt[it.i])) continue;
        g.segs.push(p.segs[4 * it.i], p.segs[4 * it.i + 1], p.segs[4 * it.i + 2], p.segs[4 * it.i + 3]);
      } else if (it.k === 1) {
        if (!this.v.entVisible(p.arcEnt[it.i])) continue;
        g.arcs.push(arcAt(p, it.i));
      }
    }
    return g;
  }

  private cuttersFor(id: number, b: Bounds): Geom[] {
    const out: Geom[] = [];
    for (const e of this.sk.ents) {
      if (e.id === id || !this.view.layerVisible(e.layer) || e.shape.t === 'text' || e.shape.t === 'dim') continue;
      out.push(geomOf(e.shape));
    }
    out.push(this.baseGeom(b));
    return out;
  }

  /** FILLET: chọn lần lượt hai đường thẳng. */
  private filletAt(x: number, y: number) {
    const id = this.pickAt(x, y);
    const e = id >= 0 ? this.sk.get(id) : null;
    if (!e) { this.cb.onMessage('Hãy nhấp vào đường thẳng bạn đã vẽ.'); return; }
    if (e.shape.t !== 'line') { this.cb.onMessage('Bo góc hiện chỉ làm được với hai đường thẳng (phá polyline bằng X trước).'); return; }
    if (this.target < 0 || this.target === id || !this.sk.get(this.target)) {
      this.target = id;
      this.pickPt = [x, y];
      return;
    }
    const a = this.sk.get(this.target)!;
    const r = filletLines(a.shape as LineShape, this.pickPt, e.shape, [x, y], this.filletR);
    if (typeof r === 'string') { this.cb.onMessage(r); this.target = -1; return; }
    const first = this.target;
    this.sk.replace([first, id], (o) => (o.id === first ? (r.arc ? [r.l1, r.arc] : [r.l1]) : [r.l2]));
    this.target = -1;
  }

  private trimAt(x: number, y: number) {
    const id = this.pickAt(x, y);
    const e = id >= 0 ? this.sk.get(id) : null;
    if (!e) { this.cb.onMessage('Hãy chạm vào nét bạn đã vẽ (bản vẽ gốc không cắt được).'); return; }
    const extend = this.cmd === 'extend';
    const bb = boundsOf(e.shape);
    let far = 0;
    let area = bb;
    if (extend) {
      const ex = this.v.extents() ?? bb;
      far = Math.hypot(ex.maxX - ex.minX, ex.maxY - ex.minY) * 2 + 1;
      area = { minX: Math.min(ex.minX, bb.minX) - far, minY: Math.min(ex.minY, bb.minY) - far, maxX: Math.max(ex.maxX, bb.maxX) + far, maxY: Math.max(ex.maxY, bb.maxY) + far };
    }
    const cutters = this.cuttersFor(id, area);
    const one = (s: Shape, cut: Geom[]): Shape[] | null => {
      if (extend) {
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
    else { this.cb.onMessage(extend ? 'Chỉ kéo dài được đường thẳng.' : 'Chỉ cắt được đường thẳng, polyline, cung và đường tròn.'); return; }
    if (!res) {
      this.cb.onMessage(extend
        ? (s.t === 'line' || s.t === 'pline' ? 'Không gặp nét nào phía trước để kéo dài tới.' : 'Chỉ kéo dài được đường thẳng.')
        : 'Không có giao điểm với nét khác để cắt. Dùng Xoá nếu muốn bỏ cả nét.');
      return;
    }
    const keep = res;
    this.sk.replace([id], () => keep);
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
      if (this.cmd === 'offset') {
        const id = this.pickAt(x, y);
        const e = id >= 0 ? this.sk.get(id) : null;
        if (!e) this.cb.onMessage('Hãy chạm vào nét bạn đã vẽ.');
        else if (e.shape.t === 'text' || e.shape.t === 'dim') this.cb.onMessage('Không tạo song song được cho chữ và kích thước.');
        else { this.target = id; this.stage = 'side'; }
      } else if (this.cmd === 'fillet') this.filletAt(x, y);
      else this.trimAt(x, y);
      this.changed();
      return;
    }
    if (this.stage === 'side') {
      const e = this.sk.get(this.target);
      const s = e ? offsetShape(e.shape, this.offsetDist, x, y) : null;
      if (e && s) this.sk.addEnts([{ layer: e.layer, shape: s }]);
      else this.cb.onMessage('Không tạo được nét song song ở phía đó.');
      this.target = -1;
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
    const id = this.pickAt(x, y);
    if (id >= 0) {
      if (this.sel.has(id)) this.sel.delete(id);
      else this.sel.add(id);
    } else if (this.fine && this.sk.ents.length) {
      // máy tính: nhấp vào chỗ trống → bắt đầu khung chọn, nhấp lần nữa để kết thúc
      this.box = { x0: x, y0: y, x1: x, y1: y, drag: false };
    } else if (!this.sk.ents.length && !this.cmd) {
      this.cb.onMessage('Chọn một lệnh vẽ (Đường thẳng, Chữ nhật, Đường tròn…) để bắt đầu.');
    }
    this.changed();
  }

  onHover(sx: number, sy: number) {
    if (!this.fine) return;
    this.mouse = [sx, sy];
    const [x, y] = this.v.toWorld(sx, sy);
    if (this.stage === 'pt') {
      this.cursor = this.snapAt(sx, sy);
      this.view.hot = -1;
    } else {
      this.cursor = this.stage === 'side' ? { x, y, type: null, ent: -1 } : null;
      if (this.box && !this.box.drag) { this.box.x1 = x; this.box.y1 = y; }
      this.view.hot = this.stage === 'txt' || this.stage === 'val' || this.stage === 'side' ? -1 : this.pickAt(x, y);
    }
    this.changed();
  }

  onHoverEnd() {
    if (!this.fine) return;
    this.mouse = null;
    this.cursor = null;
    this.view.hot = -1;
    this.changed();
  }

  onSecondary() {
    this.enter();
  }

  onPointerDown(sx: number, sy: number): boolean {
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
      this.v.requestRender();
      return;
    }
    if (!this.dragging) return;
    this.cursor = this.snapAt(sx, sy - HANDLE_OFFSET);
    this.changed();
  }

  onPointerUp(sx: number, sy: number) {
    if (this.box?.drag) {
      const [x, y] = this.v.toWorld(sx, sy);
      const tiny = Math.hypot(x - this.box.x0, y - this.box.y0) * this.v.s < 10;
      if (tiny) {
        // chỉ chạm: chọn / bỏ chọn một đối tượng
        this.box = null;
        const id = this.pickAt(x, y);
        if (id >= 0) { if (this.sel.has(id)) this.sel.delete(id); else this.sel.add(id); }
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
  private preview(): Shape[] {
    const c = this.cursor;
    const P = this.pts;
    const n = P.length / 2;
    const out: Shape[] = [];
    if (this.stage === 'side' && c) {
      const e = this.sk.get(this.target);
      const s = e ? offsetShape(e.shape, this.offsetDist, c.x, c.y) : null;
      if (s) out.push(s);
      return out;
    }
    if (this.stage !== 'pt' && this.stage !== 'txt' && this.stage !== 'val') return out;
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
        if (n && c) {
          const r = Math.hypot(c.x - P[0], c.y - P[1]);
          if (r > 0) out.push({ t: 'circle', cx: P[0], cy: P[1], r }, { t: 'line', x1: P[0], y1: P[1], x2: c.x, y2: c.y });
        }
        break;
      case 'arc':
        if (n === 1 && c) lineTo(c.x, c.y);
        else if (n === 2 && c) {
          const a = arc3(P[0], P[1], P[2], P[3], c.x, c.y);
          if (a) out.push(a);
        }
        break;
      case 'dimlin': case 'dimali':
        if (n === 1 && c) lineTo(c.x, c.y);
        else if (n === 2 && c) out.push(this.dimFrom(c.x, c.y));
        break;
      case 'move': case 'copy': case 'rotate': case 'mirror': {
        if (!n || !c) break;
        let m: Mat | null = null;
        if (this.cmd === 'move' || this.cmd === 'copy') m = { a: 1, b: 0, c: 0, d: 1, e: c.x - P[0], f: c.y - P[1] };
        else if (Math.hypot(c.x - P[0], c.y - P[1]) > 1e-9) {
          m = this.cmd === 'rotate' ? rotateMat(P[0], P[1], Math.atan2(c.y - P[1], c.x - P[0])) : mirrorMat(P[0], P[1], c.x, c.y);
        }
        if (m) for (const e of this.selEnts().slice(0, 300)) out.push(transformShape(e.shape, m));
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
      default: return `${fmt(L)}  ∠ ${fmt(ang)}°`;
    }
  }

  drawOverlay(ctx: CanvasRenderingContext2D, v: Viewer) {
    const map: MapFn = (x, y) => v.toScreen(x, y);
    this.drawPreview(ctx, map, v.s);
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
      const g = picking ? 5 : 0, arm = 56;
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
      if (picking) ctx.strokeRect(X - 5, Y - 5, 10, 10);
      ctx.restore();
    }
    if (!c || this.stage !== 'pt') return;
    const [cx, cy] = map(c.x, c.y);
    if (!(this.cad && this.fine)) drawCrosshair(ctx, cx, cy, this.dark);
    if (c.type) drawSnapMarker(ctx, cx, cy, c.type);
    const ro = this.readout();
    if (this.fine) {
      const tip = [c.type ? SNAP_LABEL[c.type] : '', ro].filter(Boolean).join(' · ');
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

  private drawPreview(ctx: CanvasRenderingContext2D, map: MapFn, scale: number) {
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
