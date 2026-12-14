/** Chữ giao diện tiếng Việt dùng ở nhiều nơi. */

export const APP_NAME = 'PiCAD';
export const AUTHOR = 'Nguyễn Văn Quang';
export const APP_VERSION = '3.2.0';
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
  ['C → 2P / 3P', 'Đường tròn qua 2 điểm đầu đường kính / qua 3 điểm'],
  ['A', 'ARC – cung tròn qua 3 điểm; chọn C để cho tâm trước (tâm, đầu, cuối) hoặc đầu, tâm, cuối'],
  ['EL / SPL', 'ELLIPSE / SPLINE đường cong qua các điểm'],
  ['XL / RAY / PO', 'XLINE đường dựng hình (H ngang, V đứng) / RAY tia / POINT điểm'],
  ['DO / RC', 'DONUT vành khuyên, chấm tròn đặc / REVCLOUD đám mây đánh dấu'],
  ['MT', 'MTEXT – chữ nhiều dòng trong khung, tự xuống dòng (\\P = xuống dòng)'],
  ['B / I', 'BLOCK tạo block từ các đối tượng đang chọn / INSERT chèn block (S tỉ lệ, R xoay)'],
  ['H', 'HATCH – tô mặt cắt / tô đặc: nhấp vào trong hình kín (P đổi mẫu, S đổi khoảng cách, V tự vẽ đường bao)'],
  ['T / ED', 'TEXT viết chữ / TEXTEDIT sửa chữ, sửa số kích thước (hoặc nhấp đúp vào chữ)'],
  ['DLI / DAL / DCO / DBA', 'Kích thước ngang-đứng / xiên / nối tiếp / chung gốc (baseline)'],
  ['DRA / DDI / DAN', 'Kích thước bán kính / đường kính / góc'],
  ['LE', 'LEADER – mũi tên ghi chú'],
  ['D', 'DIMSTYLE – kiểu kích thước: đầu mũi tên, số lẻ, hệ số'],
  ['M / CO', 'MOVE di chuyển / COPY sao chép'],
  ['RO / MI / SC', 'ROTATE xoay / MIRROR đối xứng / SCALE tỉ lệ'],
  ['S', 'STRETCH – kéo giãn: khoanh các đỉnh cần kéo rồi chỉ hướng'],
  ['AR', 'ARRAY – nhân bản theo hàng × cột hoặc quanh tâm'],
  ['O', 'OFFSET – tạo nét song song'],
  ['TR / EX', 'TRIM cắt / EXTEND kéo dài'],
  ['CHA', 'CHAMFER – vát góc hai đường thẳng (D = hai khoảng vát)'],
  ['BR / J', 'BREAK ngắt giữa hai điểm (@ = tách đôi) / JOIN nối các nét chạm đầu thành một'],
  ['LEN', 'LENGTHEN – đổi độ dài: DE thêm bớt, T tổng dài, P phần trăm'],
  ['PE', 'PEDIT – polyline: C đóng, O mở, J nối thêm, R đảo chiều'],
  ['AL', 'ALIGN – di chuyển + xoay (+ co giãn) theo hai cặp điểm'],
  ['DIV / ME', 'DIVIDE chia đều / MEASURE rải điểm theo độ dài'],
  ['DR', 'DRAWORDER – đưa lên trên / xuống dưới'],
  ['F', 'FILLET – bo góc hai đường thẳng (R = đổi bán kính, 0 = nối nhọn)'],
  ['MA', 'MATCHPROP – chép layer, màu, kiểu nét từ đối tượng này sang đối tượng khác'],
  ['PR / Ctrl+1', 'Bảng thuộc tính: layer, màu, kiểu nét, toạ độ, kích thước'],
  ['X', 'EXPLODE – phá block, polyline, kích thước, hatch'],
  ['E / Delete', 'ERASE – xoá (cả đối tượng của bản vẽ gốc)'],
  ['Ctrl+C / Ctrl+X / Ctrl+V', 'Chép / cắt / dán – dán được sang bản vẽ khác'],
  ['PLOT / Ctrl+P', 'In ra PDF đúng tỉ lệ'],
  ['Z', 'ZOOM – xem toàn bộ bản vẽ'],
  ['LA / DI / AA', 'Bảng layer (khoá, đổi màu, đổi tên, xoá) / đo khoảng cách / đo diện tích'],
  ['LAYISO / LAYUNISO', 'Chỉ hiện layer của đối tượng đang chọn / hiện lại'],
  ['LAYOFF / LAYON', 'Nhấp vào đối tượng để tắt layer của nó / hiện tất cả layer'],
  ['LAYLCK / LAYULK / LAYMCUR', 'Khoá / mở khoá layer của đối tượng / đặt làm layer hiện hành'],
  ['QSELECT / SS', 'Chọn nhanh theo loại và layer / chọn các đối tượng tương tự đối tượng đang chọn'],
  ['FIND', 'Tìm chữ và thay thế'],
  ['SAVE / NEW / OPEN', 'Xuất DXF / bản vẽ mới / mở file'],
  ['Enter / Space / chuột phải', 'Kết thúc, hoặc lặp lại lệnh vừa dùng'],
  ['Esc', 'Huỷ lệnh, bỏ chọn, thoát chế độ vẽ'],
  ['Ctrl+Z / Ctrl+Y', 'Hoàn tác / làm lại'],
  ['F8 / F10', 'Ortho (chỉ ngang, đứng) / Polar tracking (bám góc 90°, 45°, 30°, 15°)'],
  ['F11', 'Object Snap Tracking – dừng chuột trên điểm bắt rồi kéo ngang / đứng để dóng'],
  ['F7 / F9 / F12', 'Lưới chấm / bắt vào lưới / Dynamic input (chữ đang gõ hiện cạnh con trỏ)'],
  ['FROM / M2P', 'Giữa lệnh: điểm lệch từ một điểm gốc / điểm giữa hai điểm'],
  ['END MID CEN INT PER TAN NEA QUA', 'Giữa lệnh: chỉ bắt đúng một kiểu điểm cho lần nhấp kế tiếp'],
  ['F3', 'Bật/tắt bắt điểm'],
  ['5000', 'Độ dài theo hướng con trỏ'],
  ['3000,2000', 'Toạ độ tương đối so với điểm trước (ΔX, ΔY)'],
  ['#100,200', 'Toạ độ tuyệt đối'],
  ['5000<45', 'Độ dài và góc (độ)'],
  ['Ctrl+A', 'Chọn tất cả'],
  ['Kéo chuột trái', 'Quét khung chọn: trái → phải = Window (nằm trọn trong khung), phải → trái = Crossing (chạm khung)'],
  ['Nút giữa chuột', 'Giữ rồi kéo để di chuyển bản vẽ; lăn để phóng to / thu nhỏ; nhấp đúp để xem toàn bộ'],
  ['OP', 'OPTIONS – màu nền, con trỏ, ô chọn, Ortho / Polar, lưới, menu chuột phải, lệnh tắt riêng, bắt điểm, đơn vị'],
  ['CLOSE', 'Đóng tab bản vẽ đang mở (mở nhiều bản vẽ: bấm tab để chuyển)'],
];

export const ERR_DWG_HELP =
  'Nếu không mở được: trong AutoCAD dùng lệnh SAVEAS, chọn "AutoCAD 2018 Drawing (*.dwg)" hoặc "AutoCAD 2018 DXF (*.dxf)" rồi mở lại.';
