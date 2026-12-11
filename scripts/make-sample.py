"""Tạo bản vẽ mẫu samples/mat-bang-mau.dxf để kiểm thử PiCAD:
tiếng Việt TCVN3/VNI/Unicode, block lồng + mirror, toạ độ lớn, hatch, dim, polyline có cung và bề rộng, layout."""
import ezdxf
from ezdxf.enums import TextEntityAlignment

TCVN3_SRC = '¸µ¶·¹¨¾»¼½Æ©ÊÇÈÉË®ÐÌÎÏÑªÕÒÓÔÖÝ×ØÜÞãßáâä«èåæçé¬íêëìîóïñòô­øõö÷ùýúûüþ¡¢§£¤¥¦'
TCVN3_DST = 'áàảãạăắằẳẵặâấầẩẫậđéèẻẽẹêếềểễệíìỉĩịóòỏõọôốồổỗộơớờởỡợúùủũụưứừửữựýỳỷỹỵĂÂĐÊÔƠƯ'
TO_TCVN3 = {d: s for s, d in zip(TCVN3_SRC, TCVN3_DST)}

def tcvn3(s):
    return ''.join(TO_TCVN3.get(c, c) for c in s)

OX, OY = 500000.0, 1200000.0
doc = ezdxf.new('R2018', setup=True)
doc.header['$INSUNITS'] = 4
msp = doc.modelspace()
for name, color, lt in [('TRUC', 1, 'CENTER'), ('COT', 4, 'Continuous'), ('DAM', 3, 'Continuous'),
                        ('CHU', 7, 'Continuous'), ('KICH THUOC', 2, 'Continuous'), ('THEP', 1, 'Continuous'),
                        ('HATCH', 8, 'Continuous'), ('LO MO', 6, 'Continuous')]:
    doc.layers.add(name, color=color, linetype=lt)
doc.styles.add('VNTIME', font='VNTIME.TTF')
doc.styles.add('VNI', font='VNI-Times.ttf')
doc.styles.add('ARIAL', font='arial.ttf')

xs = [OX + i * 8000 for i in range(4)]
ys = [OY + j * 7000 for j in range(3)]

# trục
for i, x in enumerate(xs):
    msp.add_line((x, ys[0] - 2500), (x, ys[-1] + 2500), dxfattribs={'layer': 'TRUC'})
for j, y in enumerate(ys):
    msp.add_line((xs[0] - 2500, y), (xs[-1] + 2500, y), dxfattribs={'layer': 'TRUC'})

# block ký hiệu trục có thuộc tính
blk = doc.blocks.new('KH_TRUC')
blk.add_circle((0, 0), 500, dxfattribs={'layer': '0'})
blk.add_attdef('TEN', (0, 0), dxfattribs={'height': 400, 'layer': '0'}).set_placement((0, 0), align=TextEntityAlignment.MIDDLE_CENTER)
for i, x in enumerate(xs):
    msp.add_blockref('KH_TRUC', (x, ys[-1] + 3000), dxfattribs={'layer': 'TRUC'}).add_auto_attribs({'TEN': str(i + 1)})
for j, y in enumerate(ys):
    msp.add_blockref('KH_TRUC', (xs[0] - 3000, y), dxfattribs={'layer': 'TRUC'}).add_auto_attribs({'TEN': 'ABC'[j]})

# block cột lồng: COT = khung + block THEP_COT (4 thanh thép)
thep = doc.blocks.new('THEP_COT')
for dx, dy in [(-140, -140), (140, -140), (140, 140), (-140, 140)]:
    thep.add_circle((dx, dy), 11, dxfattribs={'layer': 'THEP', 'color': 1})
cot = doc.blocks.new('COT400', base_point=(0, 0))
cot.add_lwpolyline([(-200, -200), (200, -200), (200, 200), (-200, 200)], close=True, dxfattribs={'layer': '0'})
h = cot.add_hatch(color=8, dxfattribs={'layer': '0'})
h.set_pattern_fill('ANSI31', scale=10)
h.paths.add_polyline_path([(-200, -200), (200, -200), (200, 200), (-200, 200)], is_closed=True)
cot.add_blockref('THEP_COT', (0, 0))
cot.add_line((-200, -200), (-80, -80), dxfattribs={'layer': '0', 'color': 0})  # màu ByBlock
for i, x in enumerate(xs):
    for j, y in enumerate(ys):
        attrs = {'layer': 'COT'}
        if (i, j) == (3, 2):
            attrs.update({'xscale': -1.5, 'yscale': 1.5, 'rotation': 30})  # mirror + co giãn + xoay
        msp.add_blockref('COT400', (x, y), dxfattribs=attrs)

# dầm (2 nét) giữa các cột
for j, y in enumerate(ys):
    for i in range(3):
        for off in (-110, 110):
            msp.add_line((xs[i] + 200, y + off), (xs[i + 1] - 200, y + off), dxfattribs={'layer': 'DAM'})

# lỗ mở: polyline có cung (bulge) + đường tròn + cung
msp.add_lwpolyline([(OX + 2000, OY + 2000, 0, 0, 0), (OX + 5000, OY + 2000, 0, 0, 1), (OX + 5000, OY + 4000, 0, 0, 0),
                    (OX + 2000, OY + 4000, 0, 0, 0)], format='xyseb', close=True, dxfattribs={'layer': 'LO MO'})
msp.add_circle((OX + 12000, OY + 3500), 600, dxfattribs={'layer': 'LO MO'})
msp.add_arc((OX + 20000, OY + 3500), 1500, 30, 200, dxfattribs={'layer': 'LO MO'})
msp.add_ellipse((OX + 12000, OY + 10500), major_axis=(1500, 500), ratio=0.4, dxfattribs={'layer': 'LO MO'})
msp.add_spline([(OX + 17000, OY + 9000), (OX + 18500, OY + 11500), (OX + 20500, OY + 9500), (OX + 22000, OY + 11000)],
               dxfattribs={'layer': 'LO MO'})

# polyline kiểu cũ (POLYLINE 2D) kín
msp.add_polyline2d([(OX + 17000, OY + 2000), (OX + 19000, OY + 2000), (OX + 19000, OY + 2600), (OX + 17000, OY + 2600)], close=True, dxfattribs={'layer': 'LO MO'})

# thép sàn: polyline có bề rộng
msp.add_lwpolyline([(OX + 1000, OY + 8000), (OX + 7000, OY + 8000), (OX + 7000, OY + 8400)],
                   dxfattribs={'layer': 'THEP', 'const_width': 16})

# vùng tô đặc
hs = msp.add_hatch(color=5, dxfattribs={'layer': 'HATCH'})
hs.paths.add_polyline_path([(OX + 9000, OY + 8000), (OX + 15000, OY + 8000), (OX + 15000, OY + 9000), (OX + 9000, OY + 9000)], is_closed=True)

# chữ tiếng Việt: TCVN3 (.VnTime), VNI, Unicode
msp.add_text(tcvn3('Mặt bằng kết cấu sàn tầng 2'), dxfattribs={'layer': 'CHU', 'style': 'VNTIME', 'height': 700}).set_placement((OX, OY + 18000))
msp.add_text('Tyû leä 1/100 - Coät C1 400x400', dxfattribs={'layer': 'CHU', 'style': 'VNI', 'height': 350}).set_placement((OX, OY + 17000))
msp.add_mtext('Dầm D1 (220x500)\\PBê tông B25, thép CB400-V\\PGhi chú: %%c12a200', dxfattribs={
    'layer': 'CHU', 'style': 'ARIAL', 'char_height': 300, 'insert': (OX + 26000, OY + 12000), 'width': 6000})
msp.add_text('C1', dxfattribs={'layer': 'CHU', 'height': 250}).set_placement((xs[1] + 300, ys[1] + 300))
msp.add_text('D300x600', dxfattribs={'layer': 'CHU', 'height': 250, 'rotation': 90}).set_placement((xs[2] - 400, ys[0] + 3000))

# kích thước
dimstyle = 'EZDXF'
for i in range(3):
    msp.add_linear_dim(base=(xs[i], ys[0] - 1800), p1=(xs[i], ys[0]), p2=(xs[i + 1], ys[0]),
                       dimstyle=dimstyle, override={'dimtxt': 300, 'dimasz': 200, 'dimexe': 100, 'dimlfac': 1}, dxfattribs={'layer': 'KICH THUOC'}).render()
for j in range(2):
    msp.add_linear_dim(base=(xs[-1] + 1800, ys[j]), p1=(xs[-1], ys[j]), p2=(xs[-1], ys[j + 1]), angle=90,
                       dimstyle=dimstyle, override={'dimtxt': 300, 'dimasz': 200, 'dimlfac': 1}, dxfattribs={'layer': 'KICH THUOC'}).render()

# layout có viewport
lay = doc.layouts.new('Bản in A3')
lay.add_viewport(center=(200, 140), size=(380, 260), view_center_point=(OX + 12000, OY + 7000), view_height=30000)
lay.add_text('KHUNG TÊN - PiCAD', dxfattribs={'height': 5}).set_placement((15, 10))
lay.add_lwpolyline([(5, 5), (415, 5), (415, 292), (5, 292)], close=True)

doc.saveas('samples/mat-bang-mau.dxf')
print('ok')
