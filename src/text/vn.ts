/**
 * Chuyển chữ tiếng Việt mã TCVN3 (ABC) và VNI sang Unicode.
 *
 * Bản vẽ cũ ở Việt Nam hay dùng font .VnTime (TCVN3) hoặc VNI-Times. Chữ trong
 * file được lưu dưới dạng các ký tự Latin-1 (ví dụ "Bª t«ng" = "Bê tông"),
 * nên phải biết font của chữ mới đổi đúng được.
 */

export type VnEnc = 'none' | 'tcvn3' | 'tcvn3h' | 'vni';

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

export function convertVn(s: string, enc: VnEnc): string {
  switch (enc) {
    case 'tcvn3': return tcvn3ToUnicode(s, false);
    case 'tcvn3h': return tcvn3ToUnicode(s, true);
    case 'vni': return vniToUnicode(s);
    default: return s;
  }
}

/** Bỏ dấu tiếng Việt, dùng cho tìm kiếm không phân biệt dấu. */
export function stripVn(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D');
}
