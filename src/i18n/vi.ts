/** Chữ giao diện tiếng Việt dùng ở nhiều nơi. */

export const APP_NAME = 'PiCAD';
export const AUTHOR = 'Nguyễn Văn Quang';
export const APP_VERSION = '1.0.0';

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
  dist: 'Chạm gần điểm cần đo → kéo nút tròn để chỉnh → bấm "Đặt điểm". Cần 2 điểm.',
  path: 'Đặt lần lượt các điểm của đường gấp khúc, xong bấm "Xong".',
  area: 'Đặt các đỉnh của hình rồi bấm "Xong", hoặc bấm "Chọn hình kín" và chạm vào bên trong hình.',
  angle: 'Điểm 1 là đỉnh góc, điểm 2 và 3 nằm trên hai cạnh.',
  radius: 'Chạm vào đường tròn hoặc cung tròn.',
} as const;

export const ERR_DWG_HELP =
  'Nếu không mở được: trong AutoCAD dùng lệnh SAVEAS, chọn "AutoCAD 2018 Drawing (*.dwg)" hoặc "AutoCAD 2018 DXF (*.dxf)" rồi mở lại.';
