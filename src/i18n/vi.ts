/** Chữ giao diện tiếng Việt dùng ở nhiều nơi. */

export const APP_NAME = 'PiCAD';
export const AUTHOR = 'Nguyễn Văn Quang';
export const APP_VERSION = '1.2.0';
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

export const ERR_DWG_HELP =
  'Nếu không mở được: trong AutoCAD dùng lệnh SAVEAS, chọn "AutoCAD 2018 Drawing (*.dwg)" hoặc "AutoCAD 2018 DXF (*.dxf)" rồi mở lại.';
