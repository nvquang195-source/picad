/** Chữ giao diện tiếng Việt dùng ở nhiều nơi. */

export const APP_NAME = 'PiCAD';
export const AUTHOR = 'Nguyễn Văn Quang';
export const APP_VERSION = '2.1.0';
/** Địa chỉ bản web (GitHub Pages) để gửi cho bạn bè từ bản APK / bản cài máy tính. */
export const WEB_URL = 'https://nvquang195-source.github.io/picad/';

export const ENT_NAME: Record<string, string> = {
  LINE: 'Đường thẳng',
  CIRCLE: 'Đường tròn',
  ARC: 'Cung tròn',
  ELLIPSE: 'Elip',
  POLYLINE: 'Polyline',
  POLYLINE3D: 'Polyline 3D',
  SPLINE: 'Spline',
  TEXT: 'Chữ (TEXT)',
  MTEXT: 'Chữ nhiều dòng (MTEXT)',
  ATTRIB: 'Thuộc tính block',
  DIMENSION: 'Kích thước (DIM)',
  TABLE: 'Bảng',
  HATCH: 'Mặt cắt (HATCH)',
  SOLID: 'Vùng tô (SOLID)',
  POINT: 'Điểm',
  LEADER: 'Đường dẫn (LEADER)',
  MULTILEADER: 'Đường dẫn (MLEADER)',
};

export const MODE_NAME = {
  inspect: 'Xem thông tin',
  dist: 'Khoảng cách',
  path: 'Gấp khúc',
  area: 'Diện tích',
  angle: 'Góc',
  radius: 'Bán kính',
} as const;

export const MODE_HINT = {
  inspect: 'Chạm vào đối tượng để xem thông tin.',
  dist: 'Chạm gần điểm cần đo, kéo nút tròn để chỉnh, rồi bấm “Đặt điểm”.',
  path: 'Đặt lần lượt các điểm, xong bấm “Xong”.',
  area: 'Đặt các đỉnh rồi bấm “Xong” — hoặc “Chọn hình kín” rồi chạm vào trong hình.',
  angle: 'Điểm 1 là đỉnh góc, điểm 2 và 3 nằm trên hai cạnh.',
  radius: 'Chạm vào đường tròn hoặc cung tròn.',
} as const;

/** Gợi ý khi dùng chuột (máy tính). */
export const MODE_HINT_MOUSE = {
  inspect: 'Nhấp vào đối tượng để xem thông tin.',
  dist: 'Nhấp điểm đầu và điểm cuối. Esc để huỷ.',
  path: 'Nhấp các điểm. Nhấp chuột phải hoặc Enter để kết thúc.',
  area: 'Nhấp các đỉnh, chuột phải/Enter để kết thúc — hoặc “Chọn hình kín”.',
  angle: 'Nhấp đỉnh góc, rồi một điểm trên mỗi cạnh.',
  radius: 'Nhấp vào đường tròn hoặc cung tròn.',
} as const;

/** Phím tắt trên máy tính. */
export const SHORTCUTS: [string, string][] = [
  ['D', 'Đo khoảng cách'],
  ['P', 'Đo đường gấp khúc'],
  ['A', 'Đo diện tích'],
  ['G', 'Đo góc'],
  ['R', 'Đo bán kính'],
  ['I', 'Xem thông tin đối tượng'],
  ['Enter / chuột phải', 'Kết thúc phép đo'],
  ['Esc', 'Huỷ / thoát chế độ đo'],
  ['Ctrl+Z / Backspace', 'Hoàn tác'],
  ['F3', 'Bật/tắt bắt điểm'],
  ['F', 'Xem toàn bộ bản vẽ'],
  ['+ / −', 'Phóng to / thu nhỏ'],
  ['L', 'Bảng layer'],
  ['Ctrl+F', 'Tìm chữ'],
  ['Ctrl+O', 'Mở file'],
  ['Lăn chuột', 'Phóng to / thu nhỏ tại con trỏ'],
  ['Kéo chuột trái/giữa', 'Di chuyển bản vẽ'],
];

/** Phím tắt và lệnh trong chế độ Vẽ (PiCAD Pro). */
export const DRAW_SHORTCUTS: [string, string][] = [
  ['L', 'LINE – đường thẳng'],
  ['PL', 'PLINE – polyline'],
  ['REC / POL', 'RECTANG hình chữ nhật / POLYGON đa giác đều'],
  ['C', 'CIRCLE – đường tròn (gõ số = bán kính, D = đường kính)'],
  ['A', 'ARC – cung tròn qua 3 điểm'],
  ['T', 'TEXT – chữ'],
  ['DLI / DAL', 'Kích thước ngang-đứng / theo phương xiên'],
  ['M / CO', 'MOVE di chuyển / COPY sao chép'],
  ['RO / MI / SC', 'ROTATE xoay / MIRROR đối xứng / SCALE tỉ lệ'],
  ['O', 'OFFSET – tạo nét song song'],
  ['TR / EX', 'TRIM cắt / EXTEND kéo dài'],
  ['F', 'FILLET – bo góc hai đường thẳng (R = đổi bán kính, 0 = nối nhọn)'],
  ['Z', 'ZOOM – xem toàn bộ bản vẽ'],
  ['LA / DI / AA', 'Bảng layer / đo khoảng cách / đo diện tích'],
  ['SAVE / NEW / OPEN', 'Xuất DXF / bản vẽ mới / mở file'],
  ['X', 'EXPLODE – phá polyline, kích thước'],
  ['E / Delete', 'ERASE – xoá'],
  ['Enter / Space / chuột phải', 'Kết thúc, hoặc lặp lại lệnh vừa dùng'],
  ['Esc', 'Huỷ lệnh, bỏ chọn, thoát chế độ vẽ'],
  ['Ctrl+Z / Ctrl+Y', 'Hoàn tác / làm lại'],
  ['F8', 'Ortho – chỉ vẽ ngang / đứng'],
  ['F3', 'Bật/tắt bắt điểm'],
  ['5000', 'Độ dài theo hướng con trỏ'],
  ['3000,2000', 'Toạ độ tương đối so với điểm trước (ΔX, ΔY)'],
  ['#100,200', 'Toạ độ tuyệt đối'],
  ['5000<45', 'Độ dài và góc (độ)'],
  ['Ctrl+A', 'Chọn tất cả nét đã vẽ'],
];

export const ERR_DWG_HELP =
  'Nếu không mở được: trong AutoCAD dùng lệnh SAVEAS, chọn "AutoCAD 2018 Drawing (*.dwg)" hoặc "AutoCAD 2018 DXF (*.dxf)" rồi mở lại.';
