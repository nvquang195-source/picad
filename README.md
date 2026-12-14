# PiCAD Pro

**Xem bản vẽ DWG/DXF, đo khoảng cách, diện tích, góc và vẽ thêm bằng lệnh như AutoCAD — trên iPhone, Samsung/Android và máy tính.**

Tác giả: **Nguyễn Văn Quang** · Phiên bản 3.2.0

PiCAD là ứng dụng web cài được như app (PWA). Mở một lần, cài lên màn hình chính, sau đó dùng được cả khi không có mạng. File bản vẽ được đọc ngay trên máy và **không gửi lên đâu cả**.

![Biểu tượng PiCAD](public/icons/icon-192.png)

![Ảnh màn hình: trang đầu, đo khoảng cách có kính lúp, đo diện tích, layout, giao diện sáng](docs/screenshots.png)

---

## Có gì mới ở bản Pro 3.2 — bổ sung các chức năng cơ bản còn thiếu so với AutoCAD

**Trợ giúp đặt điểm**
- **Object Snap Tracking (F11)**: dừng chuột ¼ giây trên một điểm bắt (hiện dấu +) rồi kéo ngang / đứng để dóng; dóng từ hai điểm cho giao của hai đường dóng.
- Bắt **tiếp tuyến**; giữa lệnh gõ `FROM` (lệch từ điểm gốc), `M2P` (giữa hai điểm), `END MID CEN INT PER TAN NEA QUA` (chỉ bắt một kiểu cho lần nhấp kế).
- **Lưới** (F7), **bắt vào lưới** (F9), chữ đang gõ hiện cạnh con trỏ (F12).

**Layer**: khoá / mở khoá, đổi màu, đổi tên, xoá, đặt hiện hành ngay trong bảng layer; lệnh `LAYISO`, `LAYUNISO`, `LAYOFF`, `LAYON`, `LAYLCK`, `LAYULK`, `LAYMCUR`. Trạng thái layer được nhớ theo từng file và ghi vào DXF.

**Block**: `BLOCK` (B) gom các đối tượng đang chọn thành block có tên; `INSERT` (I) chèn lại với tỉ lệ, góc xoay.

**Lệnh vẽ / sửa mới**: `CHAMFER`, `BREAK`, `JOIN`, `LENGTHEN`, `PEDIT`, `ALIGN`, `DIVIDE`, `MEASURE`, `DRAWORDER`, `ELLIPSE`, `SPLINE`, `XLINE`, `RAY`, `POINT`, `DONUT`, `REVCLOUD`, `MTEXT`, `DIMBASELINE`; đường tròn `2P` / `3P`; cung cho tâm trước; `EXTEND` kéo dài được cung.

**Hatch**: nhấp vào vùng kín tạo bởi các nét rời (không cần polyline kín), tự trừ các đảo bên trong; thêm mẫu ANSI32, ANSI37, lưới vuông, bê tông.

**Chọn và tìm**: `QSELECT` chọn nhanh theo loại / layer, `SS` chọn tương tự, `FIND` tìm và thay chữ.

**In**: bảng nét bút — mỗi màu (7 màu chuẩn + màu khác) một bề dày nét, giống CTB.

**Máy tính**: tab nhiều bản vẽ (bấm để chuyển, mỗi bản tự lưu), menu chuột phải (bật trong Options), lệnh tắt riêng (`CC=COPY`…), tab ribbon **Thêm lệnh**.

**Chưa làm được** (nói rõ để khỏi mất công tìm): ghi file DWG (chỉ xuất DXF), PDF dạng vector, tạo Layout / Viewport mới, BEDIT và thuộc tính block (attribute), polyline có đoạn cung hoặc bề rộng, FILLET trên cung / polyline, đường tròn TTR, MLINE, TABLE, QDIM, nhiều kiểu kích thước có tên, sửa hatch đã tô, kiểu chữ (STYLE), Xref / ảnh / PDF underlay, UCS, lineweight theo từng đối tượng, LISP, Sheet Set, annotative, 3D.

## Có gì mới ở bản Pro 3.1 — thao tác chuột và dòng lệnh giống AutoCAD hơn

- **Thông báo nằm gọn trong dòng lệnh** (trên máy tính): "Đã xoá 1 đối tượng", "Ortho: bật"… hiện ở cửa sổ Command, không còn ô thông báo nổi che bản vẽ.
- **Giữ chuột trái rồi kéo để quét chọn** như AutoCAD: kéo từ trái sang phải = *Window* (khung xanh, chỉ chọn đối tượng nằm trọn trong khung); kéo từ phải sang trái = *Crossing* (khung xanh lá nét đứt, chọn cả đối tượng chạm khung). Nhấp một lần vẫn chọn từng đối tượng; nhấp – thả – nhấp vẫn quét được như cũ. **Kéo bản vẽ bằng nút giữa chuột**, lăn chuột để phóng to / thu nhỏ.
- **Options** (bánh răng hoặc gõ `OP`): màu nền **Đen / Xám đậm / Trắng**, cỡ con trỏ chữ thập (1–100 % màn hình), cỡ ô chọn (pickbox), bật/tắt kéo chuột để quét chọn, Ortho / Polar và bước góc, các kiểu bắt điểm, đơn vị và số chữ số thập phân. Cài đặt được ghi nhớ cho lần mở sau.

## Có gì mới ở bản Pro 3.0 — sửa bản vẽ có sẵn, hatch, in PDF đúng tỉ lệ

**Sửa trực tiếp bản vẽ DWG/DXF đã mở**

- Nhấp / chạm vào bất kỳ nét nào của bản vẽ gốc để chọn; chọn bằng khung; `Ctrl+A`.
- `E`/Delete xoá, `M` di chuyển, `CO` sao chép, `RO` xoay, `MI`, `SC`, `O` song song, `TR` cắt, `EX` kéo dài, `F` bo góc — làm được trên cả nét có sẵn.
- **Nhấp đúp vào chữ** (hoặc lệnh `ED`) để sửa nội dung chữ, ghi đè số kích thước.
- **Block** là một khối: di chuyển, sao chép, xoay, xoá; `X` để phá khối rồi sửa từng nét.
- Đổi **layer, màu, kiểu nét** của đối tượng có sẵn (bảng thuộc tính, `MA` chép thuộc tính).
- Hoàn tác / làm lại cho mọi thao tác; thay đổi lưu tự động, mở lại file là còn nguyên.
- **Xuất DXF “cả bản vẽ”**: bản vẽ gốc sau khi đã xoá/sửa + nét vẽ thêm, mở và sửa tiếp được trong AutoCAD hoặc PiCAD.

**Công cụ vẽ thêm**

- **Grip**: chọn đối tượng rồi kéo ô vuông xanh để chỉnh đỉnh, tâm, bán kính.
- **Bảng thuộc tính** (`PR`, `Ctrl+1`): layer, màu, kiểu nét, toạ độ, chiều dài, bán kính, nội dung chữ…
- **Kiểu nét**: liền, đứt (DASHED), khuất (HIDDEN), tâm (CENTER), chấm (DOT); màu riêng cho từng đối tượng.
- `S` **STRETCH**, `AR` **ARRAY** (hàng × cột, quanh tâm), `H` **HATCH** (gạch chéo ANSI31, ANSI37, ngang, đứng, tô đặc), `MA` **MATCHPROP**.
- Kích thước **bán kính** `DRA`, **đường kính** `DDI`, **góc** `DAN`, **nối tiếp** `DCO`; **LEADER** `LE`; **kiểu kích thước** `D` (gạch chéo / mũi tên / chấm, số lẻ, hệ số).
- **Polar tracking** (F10): bám hướng 90° / 45° / 30° / 15°.
- **Chép – dán** (`Ctrl+C`, `Ctrl+X`, `Ctrl+V`) giữa các bản vẽ.

**In PDF đúng tỉ lệ** (`PLOT`, `Ctrl+P`)

- Khổ A4, A3, A2, A1, A0, ngang / dọc; tỉ lệ 1:1 … 1:1000, tỉ lệ tự nhập, hoặc vừa khổ giấy.
- Vùng in: toàn bộ bản vẽ, khung nhìn hiện tại, hoặc khung tự chọn bằng hai điểm.
- Đen trắng (monochrome) hoặc giữ màu. File PDF có đúng khổ giấy — khi in chọn *Actual size / 100%*.

**Giới hạn hiện tại** (nói rõ để dùng cho đúng việc)

- PiCAD **chưa ghi được file DWG**: lưu ra DXF, cần DWG thì mở DXF bằng AutoCAD rồi *Save As*.
- Khi xuất DXF, block được phá thành nét rời; polyline có đoạn cong thành đường thẳng + cung; kích thước của bản vẽ gốc thành nét + chữ.
- HATCH cần vùng kín là một polyline kín / đường tròn (hoặc tự chỉ các đỉnh bằng lựa chọn `V`); chưa tự dò vùng giữa nhiều nét rời, chưa trừ lỗ bên trong.
- FILLET mới làm với hai đường thẳng. Kích thước bán kính / góc và leader không tự cập nhật khi kéo hình.
- PDF là ảnh độ phân giải cao (150–300 dpi tuỳ khổ), không phải nét vector.
- Chưa có: layout/viewport tự tạo, xref, bảng (TABLE), object snap tracking, lineweight khi in.

## Có gì mới ở bản Pro 2.1 — giao diện máy tính kiểu AutoCAD

Trên máy tính (cửa sổ rộng từ 1000 px, dùng chuột), PiCAD chuyển sang bố cục quen thuộc với người dùng AutoCAD:

- **Ribbon** phía trên: thẻ Home (Draw, Modify, Annotation, Layers, Properties, Clipboard, Utilities), Annotate, View, Output.
- **Cửa sổ dòng lệnh** phía dưới: lịch sử lệnh, câu nhắc kèm lựa chọn dạng `[Đóng(C)/Lùi điểm(U)]`, gõ lệnh ở bất cứ đâu.
- **Tab Model / Layout** và **thanh trạng thái**: toạ độ con trỏ, ORTHO (F8), OSNAP (F3), đơn vị.
- **Con trỏ chữ thập** với ô chọn; mở bản vẽ là vẽ được ngay, không cần bấm “Vẽ”.
- Lệnh mới: **POLYGON** (POL), **FILLET** (F, lựa chọn R để đổi bán kính; bán kính 0 = nối nhọn hai đường).
- Gõ thêm được: `Z` (xem toàn bộ), `LA` (layer), `DI`, `AA` (đo), `LI` (xem thông tin đối tượng gốc), `SAVE`, `NEW`, `OPEN`, `ST` (cao chữ).

Điện thoại và cửa sổ hẹp vẫn dùng giao diện chạm như bản 2.0. Biểu tượng trên ribbon là của PiCAD tự vẽ.

## Có gì mới ở bản Pro 2.0 — vẽ bằng lệnh như AutoCAD

Bấm nút **Vẽ** trên thanh công cụ (hoặc **Bản vẽ mới** ở trang đầu để vẽ từ tờ giấy trắng).

| Nhóm | Lệnh (gõ trên máy tính) |
|---|---|
| Vẽ | `L` đường thẳng · `PL` polyline · `REC` chữ nhật · `C` đường tròn (số = bán kính, `D` = đường kính) · `A` cung 3 điểm · `T` chữ · `DLI` kích thước ngang/đứng · `DAL` kích thước xiên |
| Sửa | `M` di chuyển · `CO` sao chép · `RO` xoay · `MI` đối xứng · `SC` tỉ lệ · `O` song song (offset) · `TR` cắt · `EX` kéo dài · `X` phá khối · `E`/`Delete` xoá |
| Chung | `Enter`/`Space`/chuột phải kết thúc hoặc lặp lệnh · `Esc` huỷ · `Ctrl+Z`/`Ctrl+Y` hoàn tác/làm lại · `F8` Ortho · `F3` bắt điểm · `Ctrl+A` chọn tất cả |

- **Nhập chính xác**: `5000` (độ dài theo hướng con trỏ) · `3000,2000` (ΔX, ΔY so với điểm trước) · `#100,200` (toạ độ tuyệt đối) · `5000<45` (độ dài và góc).
- **Bắt điểm** vào cả bản vẽ gốc lẫn nét vừa vẽ: điểm mút, trung điểm, tâm, giao điểm, vuông góc…
- **Điện thoại**: chọn lệnh → chạm gần vị trí → kéo nút tròn để chỉnh (có kính lúp ×4) → **Đặt điểm**; nhập độ dài vào ô rồi bấm **OK**. Bật **Chọn vùng** để kéo khung chọn nhiều nét.
- **Máy tính**: gõ lệnh và toạ độ thẳng từ bàn phím, nhấp chuột để đặt điểm, nhấp chỗ trống hai lần để chọn bằng khung (trái→phải: nằm trọn trong khung; phải→trái: chạm khung).
- **Layer**: chọn layer đang vẽ, tạo layer mới có màu, đổi layer cho nét đang chọn.
- **Lưu & xuất**: nét vẽ được lưu tự động trên máy theo từng bản vẽ. **Xuất DXF** (R12) mở được bằng AutoCAD và các phần mềm CAD khác; mở lại file đó bằng PiCAD vẫn sửa tiếp được.

> Lưu ý: bản vẽ gốc (DWG/DXF đã mở) **không bị sửa** — bạn vẽ thêm lên trên và bắt điểm vào nó. Lệnh sửa chỉ áp dụng cho nét bạn vẽ. Khi xuất "DXF – cả bản vẽ", phần bản vẽ gốc được ghi ở dạng nét rời (không còn block, vùng tô đặc), kích thước ghi thành nét + chữ.

## Có gì mới ở bản 1.2
- **Giao diện mới**: font Be Vietnam Pro, thanh đo gọn với biểu tượng, số đo to dễ đọc, thước tỉ lệ, đổi nhanh mm/cm/m, hướng dẫn 4 bước cho người mới.
- **Không còn lỗi font**: tự nhận chữ TCVN3 (.VnTime), VNI và Unicode, kể cả khi bản vẽ gán font sai (vd. chữ TCVN3 nhưng style để Arial), bản vẽ cũ lưu bảng mã 1258, chữ có dấu tách rời.
- **Dùng trên máy tính**: nhấp chuột để đo (không cần nút "Đặt điểm"), rê chuột thấy điểm bắt, chuột phải = kết thúc, lăn chuột phóng to, kéo thả file vào cửa sổ, phím tắt (D, P, A, G, R, Esc, Ctrl+Z, F…). Bảng Layer/Kết quả mở bên phải, không che bản vẽ.
- **Kết quả đo**: đánh số, sao chép, **xuất Excel (CSV)**, chụp ảnh gửi Zalo.
- Nút **Xem thử bản vẽ mẫu**, hướng dẫn cài cho iPhone/Samsung/máy tính, nút **Gửi PiCAD cho bạn bè**.
- Cảnh báo khi mở link trong Zalo/Facebook (nên mở bằng Safari/Chrome để cài được app).

---

## Tính năng

### Mở bản vẽ
- Đọc **DWG** (R13 → 2018, gồm AutoCAD 2000/2004/2007/2010/2013/2018) và **DXF** ASCII.
- Hiển thị:
  - Đường thẳng, cung, tròn, elip, polyline (kể cả có cung và bề rộng), spline.
  - Text, MText, block lồng nhau (cả block lật/mirror), dim.
  - Hatch (tô đặc và mẫu gạch), solid, leader, bảng (table).
- Chữ tiếng Việt cũ **TCVN3 (.VnTime…)** và **VNI** được tự đổi sang Unicode theo tên font.
- Đọc cả không gian **Model** và các **Layout** (khung in có viewport).
- Bật/tắt **Layer**, hoặc chỉ hiện một layer.
- **Tìm chữ** trong bản vẽ và nhảy tới vị trí đó.
- Mở lại nhanh 10 file gần nhất. Mỗi file nhớ vị trí xem cũ.
- Chạm 2 lần để xem toàn bộ, dùng 2 ngón để phóng to/thu nhỏ.

### Đo
| Chế độ | Cách dùng |
|---|---|
| **Khoảng cách** | Hiện độ dài, ΔX, ΔY và góc |
| **Gấp khúc** | Đo tổng chiều dài nhiều đoạn |
| **Diện tích** | Đặt từng đỉnh, hoặc bấm **Chọn hình kín** rồi chạm vào polyline, hình tròn hay hatch. Hình có cung được tính chính xác. |
| **Góc** | Chạm 3 điểm |
| **Bán kính** | Chạm vào cung hoặc đường tròn |
| **Thông tin** | Chạm vào đối tượng để xem loại, layer, độ dài, diện tích… |

- **Bắt điểm** tự động:
  - Điểm mút, trung điểm, tâm, điểm góc phần tư.
  - Giao điểm, chân đường vuông góc.
  - Điểm gần nhất, điểm nút, điểm chèn block.
- **Kính lúp** phóng to ×4 và **nút kéo** nằm dưới ngón tay, giúp đặt điểm chính xác. Bấm **Đặt điểm** để xác nhận.
- Đơn vị:
  - Đơn vị bản vẽ: tự nhận, hoặc chọn mm / cm / m / inch / feet.
  - Đơn vị hiển thị: mm / cm / m.
  - Có hệ số tỉ lệ cho chi tiết vẽ phóng to/thu nhỏ.
- Số hiển thị kiểu Việt Nam, ví dụ `8.000,0 mm`.
- Kết quả đo:
  - Được giữ lại trên bản vẽ.
  - Sao chép được dạng chữ.
  - **Chia sẻ ảnh** chụp màn hình qua Zalo, Messenger…

### Khác
- Có giao diện tối và sáng.
- Nhận file khi bấm **Chia sẻ → PiCAD** từ Zalo hoặc trình quản lý file trên Android (cần cài app trước).

---

## Cài lên điện thoại

Ứng dụng phải chạy trên một địa chỉ **https** (xem phần *Đưa lên mạng*).

- **Android (Chrome):** mở địa chỉ app → menu ⋮ → **Cài đặt ứng dụng** (hoặc *Thêm vào màn hình chính*).
- **iPhone (Safari):** mở địa chỉ app → nút **Chia sẻ** → **Thêm vào MH chính**.

- **Máy tính (Chrome/Edge):** mở địa chỉ app → biểu tượng **Cài đặt** ở cuối thanh địa chỉ. Hoặc chỉ cần mở trong trình duyệt và kéo thả file .dwg/.dxf vào.
- Mở link nhận qua **Zalo/Facebook**: bấm ⋯ → **Mở bằng trình duyệt** trước, vì trình duyệt bên trong Zalo không cài được app.

Mở app một lần khi có mạng là đủ. Sau đó app chạy được khi không có mạng, vì bộ đọc DWG khoảng 8 MB được lưu sẵn trong máy.

---

## App Android (file APK)

Ngoài bản web, PiCAD còn có file **APK** để cài thẳng lên Android (8.0 trở lên). Bản APK chứa sẵn toàn bộ app, kể cả bộ đọc DWG, nên **không cần mạng** và cũng không cần đưa web lên đâu.

**Cách cài:**
1. Gửi file `PiCAD-3.2.0.apk` sang điện thoại (Zalo, Google Drive, cáp USB…).
2. Mở file đó. Nếu máy hỏi, cho phép **Cài ứng dụng không rõ nguồn gốc** với ứng dụng đang dùng để mở (Zalo, Files…).
3. Nếu Google Play Protect cảnh báo “ứng dụng chưa được quét”, chọn **Chi tiết → Vẫn cài đặt**. Cảnh báo này xuất hiện vì app không tải từ CH Play.

Trong app Android:
- Bấm vào file `.dwg` hoặc `.dxf` trong Zalo hay trình quản lý file → **Mở bằng PiCAD**. Hoặc dùng **Chia sẻ → PiCAD**.
- Nút **Chụp ảnh** mở bảng chia sẻ của Android để gửi ngay qua Zalo, Messenger.
- Nút **Back** sẽ lần lượt đóng bảng đang mở, rồi về trang đầu, rồi mới thoát app.

Bản 3.2.0 được ký bằng cùng khoá với các bản trước nên **cài đè lên được, không mất dữ liệu**.

**Build lại APK** (cần JDK 21 và Android SDK; xem thêm `capacitor.config.json` và thư mục `android/`):

```bash
npm run android    # → android/app/build/outputs/apk/release/app-release.apk
```

Để ký APK, cần file khoá `release/picad-release.jks` và file `android/keystore.properties`. Hai file này không đưa lên GitHub. Mọi bản cập nhật phải ký bằng **cùng một khoá** thì mới cài đè lên bản cũ được.

---

## Bản cài máy tính Windows

- **`PiCAD-Setup-3.2.0.exe`** (khoảng 4 MB): bộ cài cho Windows 10/11. Không cần quyền quản trị: app cài vào thư mục của người dùng, tạo biểu tượng trên Desktop và Start Menu. Gỡ trong *Cài đặt → Ứng dụng*.
  - PiCAD mở trong một cửa sổ riêng của **Microsoft Edge**, trình duyệt có sẵn trên Windows 10/11 (nếu không có Edge thì dùng Chrome). App chạy hoàn toàn trên máy, không cần mạng, không gửi bản vẽ đi đâu.
  - Nếu Windows SmartScreen báo *"Windows đã bảo vệ máy tính của bạn"*, bấm **Thông tin thêm → Vẫn chạy**. Cảnh báo này xuất hiện vì file cài chưa có chữ ký số mua từ hãng.
  - Sau khi cài, chuột phải vào file `.dwg`/`.dxf` → **Mở bằng → PiCAD**. App chỉ thêm vào danh sách *Mở bằng*, không giành quyền mở mặc định của AutoCAD.
- **`PiCAD-3.2.0-Windows-khong-can-cai.zip`**: chỉ có một file `PiCAD.exe`. Giải nén rồi bấm đúp là chạy, dùng được cả trên máy không cho cài phần mềm.

Build lại: `npm run desktop` (cần Go và NSIS) → thư mục `desktop-out/`. Mã nguồn của bản máy tính nằm trong `desktop/`:
- `lite/main.go`: PiCAD.exe nhúng sẵn giao diện, chạy máy chủ nội bộ 127.0.0.1:51730 và mở cửa sổ Edge.
- `installer.nsi`: bộ cài NSIS.
- `main.cjs`: bản Electron đầy đủ, khoảng 100 MB, build bằng `npm run desktop:full`.

---

## Chạy trên máy tính (dành cho người lập trình)

Cần **Node.js 20 trở lên**.

```bash
npm install
npm run dev        # chạy thử ở http://localhost:5173
npm test           # chạy kiểm thử
npm run build      # đóng gói vào thư mục dist/
npm run preview    # xem bản đã đóng gói
npm run icons      # tạo lại biểu tượng từ scripts/make-icons.mjs
```

Để thử trên điện thoại trong cùng mạng Wi-Fi, chạy `npm run dev -- --host` rồi mở địa chỉ IP máy tính. Lưu ý: chức năng cài app và chạy offline chỉ hoạt động trên https.

File mẫu nằm trong `samples/`:
- `mat-bang-mau.dxf`: mặt bằng kết cấu có chữ TCVN3/VNI, block lật, dim, hatch và layout. File này được tạo bằng `scripts/make-sample.py`.
- `example_*.dwg`: file DWG mẫu các đời từ 2000 đến 2018, lấy từ bộ thử nghiệm của LibreDWG.

---

## Đưa lên mạng (miễn phí)

`npm run build` tạo thư mục `dist/` gồm toàn file tĩnh. Đường dẫn trong đó là tương đối, nên đặt ở bất kỳ đâu cũng chạy được.

- **Netlify:** kéo thả thư mục `dist` vào <https://app.netlify.com/drop>.
- **Vercel:** `npx vercel` → Build command `npm run build`, Output `dist`.
- **GitHub Pages:** repo phải ở chế độ Public. Mỗi lần đẩy mã lên nhánh `main`, workflow `.github/workflows/pages.yml` tự build và đẩy thư mục `dist` lên nhánh `gh-pages`; GitHub phát trang web từ nhánh đó.
- **Cloudflare Pages:** Build command `npm run build`, Output `dist`.

Nếu muốn dùng chức năng mở DWG thì máy chủ cần trả về file `.wasm` với kiểu `application/wasm`. Các dịch vụ kể trên đều đã làm sẵn việc này.

---

## Cấu trúc mã nguồn

```
src/
  parsers/   worker.ts (đọc DWG/DXF bằng LibreDWG WASM trong Web Worker), build.ts (chuyển sang dữ liệu vẽ)
  render/    gl.ts (WebGL), text.ts (vẽ chữ), viewer.ts (camera, cử chỉ, kính lúp, chụp ảnh)
  geometry/  math.ts (cung, bulge, giao điểm, diện tích), snap.ts (bắt điểm)
  tools/     measure.ts (các chế độ đo)
  sketch/    PiCAD Pro: model.ts (đối tượng vẽ thêm, hình học, hoàn tác), tool.ts (lệnh vẽ/sửa, nhập toạ độ),
             render.ts (vẽ lên canvas), dxf.ts (xuất/đọc DXF R12)
  text/      vn.ts (TCVN3/VNI → Unicode), mtext.ts (định dạng MText)
  model/     kiểu dữ liệu, bảng màu ACI, đơn vị
  storage/   db.ts (IndexedDB: file gần đây, vị trí xem, cài đặt)
  ui/        App.tsx (giao diện Preact), DrawBar.tsx (bảng lệnh vẽ)
  sw.ts      service worker (offline, nhận file chia sẻ)
tests/       kiểm thử Vitest
```

Một số điểm kỹ thuật:
- **Toạ độ lớn** (ví dụ VN-2000, hàng trăm nghìn mét):
  - Khi vẽ, toạ độ được tính tương đối so với một gốc gần bản vẽ, nên hình không bị rung.
  - Khi đo, phép tính dùng số thực 64-bit nên luôn chính xác.
- **Hiệu năng:**
  - Mỗi cặp layer/màu được gộp thành một lô vẽ WebGL.
  - Đối tượng được lập chỉ mục không gian (R-tree) để bắt điểm nhanh.
  - Khi đang kéo hoặc phóng to mà bản vẽ nặng, chữ tạm thời được ẩn cho mượt.

---

## Hạn chế hiện tại

- Chưa vẽ kiểu nét (nét đứt, nét chấm gạch) và độ dày nét in. Mọi nét đều là nét liền.
- Chưa hiển thị XLINE, RAY, REGION, 3DSOLID, WIPEOUT, ảnh chèn (IMAGE), dung sai, MLINE. App sẽ báo số đối tượng bị bỏ qua.
- Không đọc được DWG đời R12 trở về trước và DXF dạng nhị phân. Hãy lưu lại bằng phiên bản CAD mới hơn.
- Chữ dùng font Roboto, nên không giống hệt font SHX trong CAD.
- Chưa có đo trên file PDF.
- Phần vẽ (Pro): chưa ghi file DWG (chỉ xuất DXF); PDF in ra là ảnh, chưa phải vector; polyline chưa có đoạn cong / bề rộng; chưa tạo Layout / Viewport; chưa có BEDIT, attribute, Xref, UCS, TABLE, MLINE — xem danh sách đầy đủ ở mục bản 3.2.
- File rất lớn (hơn 50 MB) có thể làm điện thoại cấu hình yếu bị chậm hoặc hết bộ nhớ.

---

## Giấy phép

- PiCAD dùng thư viện **LibreDWG** (qua `@mlightcad/libredwg-web`), phát hành theo giấy phép **GPL-3.0**. Vì vậy PiCAD cũng theo giấy phép **GPL-3.0-or-later**: được dùng, sửa và chia sẻ tự do, nhưng khi phát hành bản sửa đổi phải kèm mã nguồn.
- AutoCAD và DWG là thương hiệu của Autodesk, Inc. PiCAD là phần mềm độc lập, không liên quan tới Autodesk.
- Biểu tượng PiCAD được vẽ riêng: chữ π cùng hình ảnh quen thuộc của phần mềm CAD (lưới, con trỏ chữ thập, ô bắt điểm, đường kích thước). Biểu tượng không dùng logo của Autodesk.

© Nguyễn Văn Quang
