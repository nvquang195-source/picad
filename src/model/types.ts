/**
 * Mô hình dữ liệu chung của PiCAD.
 * Mọi bộ đọc (DWG, DXF) đều chuyển về dạng này để bộ vẽ và công cụ đo
 * không phụ thuộc định dạng file.
 */

export interface Bounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

/** Màu "tiền cảnh" (ACI 7): trắng trên nền tối, đen trên nền sáng. */
export const FG_COLOR = 0x1000000;

export interface LayerInfo {
  name: string;
  /** Màu RGB 24 bit, hoặc FG_COLOR. */
  color: number;
  off: boolean;
  frozen: boolean;
  /** Khoá: vẫn hiện và bắt điểm được nhưng không chọn / sửa được. */
  locked?: boolean;
  /** Màu gốc trong file (chỉ có khi người dùng đã đổi màu layer). */
  color0?: number;
}

/** Một lô hình học cùng layer và cùng màu, để vẽ bằng một lệnh WebGL. */
export interface Batch {
  layer: number;
  color: number;
  /** Cặp điểm (x1,y1,x2,y2,...) đã trừ gốc toạ độ của không gian. */
  lines: Float32Array;
  /** Tam giác (x1,y1,x2,y2,x3,y3,...) đã trừ gốc toạ độ. */
  tris: Float32Array;
  /** Số hiệu đối tượng của từng đoạn thẳng trong `lines` (mỗi đoạn 4 số). */
  lineEnt: Int32Array;
  /** Số hiệu đối tượng của từng tam giác trong `tris` (mỗi tam giác 6 số). */
  triEnt: Int32Array;
}

/** Một đoạn chữ có cùng chiều cao / màu trong một dòng. */
export interface TextRun {
  t: string;
  /** Chiều cao chữ (đơn vị bản vẽ). */
  h: number;
  /** Màu riêng của đoạn (RGB hoặc FG_COLOR); không có thì dùng màu của chữ. */
  c?: number;
}

export interface TextItem {
  /** Điểm neo (toạ độ thật của bản vẽ). */
  x: number;
  y: number;
  /** Góc xoay (radian). */
  rot: number;
  /** Chiều cao chữ cơ sở. */
  h: number;
  /** Các dòng, mỗi dòng gồm nhiều đoạn. */
  lines: TextRun[][];
  /** Căn ngang: 0 trái, 1 giữa, 2 phải. */
  ha: number;
  /** Căn dọc: 0 chân chữ, 1 đáy, 2 giữa, 3 đỉnh. */
  va: number;
  /** Bề rộng khung MTEXT để xuống dòng tự động (0 = không). */
  wrap: number;
  /** Khoảng cách dòng (đơn vị bản vẽ). */
  lineH: number;
  /** Hệ số chiều rộng chữ. */
  wf: number;
  /** Với chữ căn ALIGNED/FIT: độ dài cần vừa khít (đơn vị bản vẽ). */
  fit?: number;
  layer: number;
  color: number;
  ent: number;
  /** Có phải MTEXT không (căn theo khối nhiều dòng). */
  m?: boolean;
}

/** Loại điểm bắt (snap) gắn sẵn trên bản vẽ. */
export const enum PtKind {
  End = 0,
  Center = 1,
  Node = 2,
  Insert = 3,
}

/** Hình học độ chính xác kép dùng để bắt điểm và đo. */
export interface Prims {
  /** x1,y1,x2,y2 */
  segs: Float64Array;
  segEnt: Int32Array;
  /** 0 = đoạn thẳng thật (bắt đầu mút, trung điểm), 1 = mảnh của đường cong. */
  segKind: Uint8Array;
  /** cx,cy,r,a0,a1 (radian, ngược chiều kim đồng hồ từ a0 tới a1). */
  arcs: Float64Array;
  arcEnt: Int32Array;
  /** x,y */
  pts: Float64Array;
  ptKind: Uint8Array;
  ptEnt: Int32Array;
}

export interface EntInfo {
  /** Loại đối tượng (LINE, ARC, ...). */
  t: string;
  layer: number;
  /** Tên block chứa đối tượng (nếu nằm trong block). */
  b?: string;
  /** Số hiệu lần chèn block ngoài cùng: các đối tượng cùng số này được chọn như một khối. */
  g?: number;
  /** Thuộc tính để hiển thị khi chạm vào. */
  p?: Record<string, number | string>;
  /** Đa giác kín (x,y,...) đã làm mịn cung, dùng để đo diện tích khi chạm vào. */
  poly?: number[];
}

export interface Viewport {
  /** Tâm và kích thước khung nhìn trên giấy. */
  cx: number;
  cy: number;
  w: number;
  h: number;
  /** Tâm vùng mô hình được nhìn và chiều cao vùng nhìn (đơn vị mô hình). */
  vx: number;
  vy: number;
  vh: number;
  /** Góc xoay vùng nhìn (radian). */
  twist: number;
}

export interface Space {
  name: string;
  paper: boolean;
  bounds: Bounds;
  /** Gốc toạ độ đã trừ khỏi dữ liệu WebGL để tránh sai số float32. */
  ox: number;
  oy: number;
  batches: Batch[];
  texts: TextItem[];
  prims: Prims;
  ents: EntInfo[];
  viewports: Viewport[];
}

export interface Drawing {
  fileName: string;
  format: 'DWG' | 'DXF';
  version: string;
  /** Giá trị $INSUNITS của file (0 = không xác định, 4 = mm, 5 = cm, 6 = m, 1 = inch...). */
  insunits: number;
  layers: LayerInfo[];
  spaces: Space[];
  warnings: string[];
  stats: { entities: number; ms: number; skipped: Record<string, number> };
}
