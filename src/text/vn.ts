/**
 * Chuyển chữ tiếng Việt mã TCVN3 (ABC) và VNI sang Unicode.
 *
 * Bản vẽ cũ ở Việt Nam hay dùng font .VnTime (TCVN3) hoặc VNI-Times. Chữ trong
 * file được lưu dưới dạng các ký tự Latin-1 (ví dụ "Bª t«ng" = "Bê tông"),
 * nên phải biết font của chữ mới đổi đúng được.
 */

/** detect = font không rõ: tự đoán bảng mã cho từng dòng chữ. */
export type VnEnc = 'none' | 'tcvn3' | 'tcvn3h' | 'vni' | 'detect';

const TCVN3_SRC =
  '¸µ¶·¹¨¾»¼½Æ©ÊÇÈÉË®ÐÌÎÏÑªÕÒÓÔÖÝ×ØÜÞãßáâä«èåæçé¬íêëìîóïñòô­øõö÷ùýúûüþ¡¢§£¤¥¦';
const TCVN3_DST =
  'áàảãạăắằẳẵặâấầẩẫậđéèẻẽẹêếềểễệíìỉĩịóòỏõọôốồổỗộơớờởỡợúùủũụưứừửữựýỳỷỹỵĂÂĐÊÔƠƯ';

const TCVN3_MAP = new Map<string, string>();
{
  const s = [...TCVN3_SRC], d = [...TCVN3_DST];
  if (s.length !== d.length) throw new Error('Bảng TCVN3 sai độ dài');
  s.forEach((c, i) => TCVN3_MAP.set(c, d[i]));
}

export function tcvn3ToUnicode(s: string, upper = false): string {
  let out = '';
  for (const ch of s) out += TCVN3_MAP.get(ch) ?? ch;
  // Font .VnTimeH, .VnArialH... hiển thị chữ thường thành chữ hoa
  return upper ? out.toLocaleUpperCase('vi') : out;
}

/* ------------------------------ VNI ------------------------------ */

// Dấu thanh và dấu phụ VNI (chữ thường / chữ hoa)
const VNI_TONES: [string, string, string][] = [
  // [vni thường, vni hoa, tên]
  ['ù', 'Ù', 'sac'],
  ['ø', 'Ø', 'huyen'],
  ['û', 'Û', 'hoi'],
  ['õ', 'Õ', 'nga'],
  ['ï', 'Ï', 'nang'],
];

// nguyên âm gốc → các dạng có dấu (không, sắc, huyền, hỏi, ngã, nặng)
const UNI: Record<string, string[]> = {
  a: ['a', 'á', 'à', 'ả', 'ã', 'ạ'],
  ă: ['ă', 'ắ', 'ằ', 'ẳ', 'ẵ', 'ặ'],
  â: ['â', 'ấ', 'ầ', 'ẩ', 'ẫ', 'ậ'],
  e: ['e', 'é', 'è', 'ẻ', 'ẽ', 'ẹ'],
  ê: ['ê', 'ế', 'ề', 'ể', 'ễ', 'ệ'],
  o: ['o', 'ó', 'ò', 'ỏ', 'õ', 'ọ'],
  ô: ['ô', 'ố', 'ồ', 'ổ', 'ỗ', 'ộ'],
  ơ: ['ơ', 'ớ', 'ờ', 'ở', 'ỡ', 'ợ'],
  u: ['u', 'ú', 'ù', 'ủ', 'ũ', 'ụ'],
  ư: ['ư', 'ứ', 'ừ', 'ử', 'ữ', 'ự'],
  y: ['y', 'ý', 'ỳ', 'ỷ', 'ỹ', 'ỵ'],
};

const VNI2 = new Map<string, string>();
const VNI1 = new Map<string, string>();

{
  const add2 = (k: string, v: string) => {
    VNI2.set(k, v);
    // chữ hoa: cả 2 ký tự đều hoa
    VNI2.set(k.toUpperCase(), v.toUpperCase());
  };
  // a, e, o, u, y + dấu thanh
  for (const base of ['a', 'e', 'o', 'u', 'y']) {
    VNI_TONES.forEach(([t], i) => add2(base + t, UNI[base][i + 1]));
  }
  // ă = aê, kèm dấu thanh: aé aè aú aü aë
  add2('aê', 'ă');
  ['é', 'è', 'ú', 'ü', 'ë'].forEach((t, i) => add2('a' + t, UNI['ă'][i + 1]));
  // â, ê, ô = xâ ; kèm dấu: á à å ã ä
  for (const base of ['a', 'e', 'o']) {
    const hat = base === 'a' ? 'â' : base === 'e' ? 'ê' : 'ô';
    add2(base + 'â', hat);
    ['á', 'à', 'å', 'ã', 'ä'].forEach((t, i) => add2(base + t, UNI[hat][i + 1]));
  }
  // ơ = ô, ư = ö ; kèm dấu thanh
  VNI_TONES.forEach(([t], i) => {
    add2('ô' + t, UNI['ơ'][i + 1]);
    add2('ö' + t, UNI['ư'][i + 1]);
  });
  // ký tự đơn
  const singles: [string, string][] = [
    ['ô', 'ơ'], ['ö', 'ư'], ['ñ', 'đ'],
    ['í', 'í'], ['ì', 'ì'], ['æ', 'ỉ'], ['ó', 'ĩ'], ['ò', 'ị'], ['î', 'ỵ'],
  ];
  for (const [k, v] of singles) {
    VNI1.set(k, v);
    VNI1.set(k.toUpperCase(), v.toUpperCase());
  }
}

export function vniToUnicode(s: string): string {
  let out = '';
  for (let i = 0; i < s.length; i++) {
    const two = s.substr(i, 2);
    const m2 = two.length === 2 ? VNI2.get(two) : undefined;
    if (m2) {
      out += m2;
      i++;
      continue;
    }
    out += VNI1.get(s[i]) ?? s[i];
  }
  return out;
}

/** Nhận biết bảng mã theo tên font (tên file font hoặc tên họ font). */
export function encOfFont(font: string | undefined | null): VnEnc {
  if (!font) return 'none';
  const f = font.trim().toLowerCase().replace(/\.(ttf|shx|otf)$/, '');
  if (/^vni[-_ ]?/.test(f) || /(^|[^a-z])vni/.test(f)) return 'vni';
  if (/^\.?vn[a-z]/.test(f)) {
    // Font chữ hoa TCVN3: .VnTimeH, .VnArialH, VNTIMEH, VNARIALHB...
    return /^\.?vn[a-z]{2,}h(b|i|bi)?$/.test(f) ? 'tcvn3h' : 'tcvn3';
  }
  return 'none';
}

/* ------------------- bảng mã (codepage) của file ------------------- */

// File DWG/DXF đời cũ (trước 2007) lưu chữ theo codepage của máy Windows tạo ra nó
// (ví dụ ANSI_1258 trên Windows tiếng Việt). Thư viện đọc file đã giải mã theo
// codepage đó, nên chữ TCVN3/VNI bị "dịch" sai thêm một lần. Ta đổi ngược về
// byte gốc rồi mới đổi TCVN3/VNI → Unicode.
let inverse: Map<string, number> | null = null;

/** Đặt codepage nguồn, ví dụ 'ANSI_1258'. Gọi với undefined cho file Unicode (2007+). */
export function setSourceCodepage(cp?: string | null): void {
  inverse = null;
  const m = /^ANSI_(125\d)$/i.exec(cp ?? '');
  if (!m || typeof TextDecoder === 'undefined') return;
  try {
    const dec = new TextDecoder('windows-' + m[1]);
    inverse = new Map();
    for (let b = 0x80; b <= 0xff; b++) {
      const ch = dec.decode(new Uint8Array([b]));
      if (ch.length === 1 && ch !== '�' && ch.charCodeAt(0) !== b) inverse.set(ch, b);
    }
  } catch {
    inverse = null;
  }
}

/** Chuỗi → dạng "byte gốc" (mỗi ký tự ≤ 0xFF). null nếu chuỗi thật sự là Unicode. */
function toBytes(s: string): string | null {
  let out = '';
  for (const ch of s) {
    const c = ch.charCodeAt(0);
    if (c < 0x80) { out += ch; continue; }
    const b = inverse?.get(ch);
    if (b !== undefined) out += String.fromCharCode(b);
    else if (c <= 0xff) out += ch;
    else return null;
  }
  return out;
}

/* ------------------- tự nhận biết TCVN3 / VNI ------------------- */

const TONE_RE = /[̣̀́̃̉]/g;
// Vần tiếng Việt (đã bỏ dấu thanh): nhóm nguyên âm có thể có phụ âm cuối / chỉ đứng cuối
const NUC_ANY = 'uyê iê yê uô ươ oa oă oe uâ uê uy oo a ă â e ê i o ô ơ u ư y'.split(' ');
const NUC_OPEN = 'oai oay oao oeo uây uôi ươi ươu uyu iêu yêu uya ai ao au ay âu ây eo êu ia iu oi ôi ơi ua ui ưa ưi ưu'.split(' ');
const ONSET = '(?:ngh|ng|nh|ch|gh|gi|kh|ph|qu|th|tr|[bcdđghklmnpqrstvx])?';
const SYL_RE = new RegExp(`^${ONSET}(?:(?:${NUC_ANY.join('|')})(?:ng|nh|ch|[cmnpt])?|(?:${NUC_OPEN.join('|')}))$`);
const VN_MARK_RE = /[ăâêôơưđ]/;
const VN_ANY_RE = /[ăâêôơưđ̣̀́̃̉]/;

/** Điểm "giống tiếng Việt": âm tiết hợp lệ có dấu được cộng, từ có dấu nhưng sai vần bị trừ. */
function vnScore(s: string): number {
  let score = 0;
  for (const w of s.toLowerCase().split(/[^\p{L}̀-ͯ]+/u)) {
    if (w.length < 2) continue;
    const d = w.normalize('NFD');
    const tones = d.match(TONE_RE)?.length ?? 0;
    const base = d.replace(TONE_RE, '').normalize('NFC');
    const marked = tones > 0 || VN_MARK_RE.test(base);
    if (tones <= 1 && SYL_RE.test(base)) { if (marked) score += 2; }
    else if (VN_ANY_RE.test(d.normalize('NFC')) || tones) score -= 2;
  }
  // ký tự Latin-1 lạ (ª « » Æ ¸ µ …) thường là dấu hiệu chữ chưa đổi mã; Ø × ° ± là ký hiệu kỹ thuật
  const junk = s.match(/[¡-¯´-¿ÆÇÐÞßæð÷þ]/g)?.length ?? 0;
  return score - junk;
}

/** Đoán bảng mã của một dòng chữ khi font không cho biết. */
export function detectVn(s: string): string {
  const uni = s.normalize('NFC');
  if (!/[\u0080-￿]/.test(s)) return uni; // toàn ASCII
  const b = toBytes(s);
  if (b === null) return uni; // có ký tự ngoài codepage → đã là Unicode
  const best = { t: uni, sc: vnScore(uni) };
  for (const t of [tcvn3ToUnicode(b), vniToUnicode(b)]) {
    const sc = vnScore(t);
    if (sc > best.sc) { best.t = t; best.sc = sc; }
  }
  return best.t.normalize('NFC');
}

export function convertVn(s: string, enc: VnEnc): string {
  if (!s) return s;
  if (enc === 'detect') return detectVn(s);
  if (enc === 'none') return s.normalize('NFC');
  const b = toBytes(s) ?? s;
  switch (enc) {
    case 'tcvn3': return tcvn3ToUnicode(b, false).normalize('NFC');
    case 'tcvn3h': return tcvn3ToUnicode(b, true).normalize('NFC');
    case 'vni': return vniToUnicode(b).normalize('NFC');
  }
  return s;
}

/** Bỏ dấu tiếng Việt, dùng cho tìm kiếm không phân biệt dấu. */
export function stripVn(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D');
}
