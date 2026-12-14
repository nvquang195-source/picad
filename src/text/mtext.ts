import type { TextRun } from '../model/types';
import { aciColor } from '../model/aci';
import { convertVn, encOfFont, type VnEnc } from './vn';

/** Thay các mã đặc biệt %%c, %%d, %%p, %%nnn của AutoCAD. */
export function specialCodes(s: string): string {
  if (!s.includes('%%')) return s;
  return s.replace(/%%(\d{3}|[cdpouCDPOU%])/g, (_, c: string) => {
    switch (c.toLowerCase()) {
      case 'c': return 'Ø';
      case 'd': return '°';
      case 'p': return '±';
      case 'o':
      case 'u': return '';
      case '%': return '%';
      default: return String.fromCharCode(parseInt(c, 10));
    }
  });
}

/** Giải mã \U+XXXX trong chuỗi. */
export function unicodeEscapes(s: string): string {
  return s.replace(/\\U\+([0-9a-fA-F]{4})/g, (_, h: string) => String.fromCharCode(parseInt(h, 16)));
}

/** Chữ TEXT một dòng: đổi mã tiếng Việt + mã đặc biệt. */
export function plainText(raw: string, enc: VnEnc): string {
  let s = unicodeEscapes(raw ?? '');
  // ^I, ^J… là ký tự điều khiển trong TEXT
  s = s.replace(/\^([@-_])/g, (_, c: string) => (c === 'I' ? ' ' : c === 'J' ? ' ' : ''));
  s = s.replace(/\^ /g, '^');
  return specialCodes(convertVn(s, enc));
}

interface State {
  h: number;
  c?: number;
  enc: VnEnc;
}

/**
 * Phân tích nội dung MTEXT thành các dòng gồm nhiều đoạn chữ.
 * Hỗ trợ các mã định dạng thường gặp: \P, \~, \f, \H, \C, \c, \S, \U+, {}.
 */
export function parseMText(raw: string, baseH: number, enc: VnEnc): TextRun[][] {
  const lines: TextRun[][] = [[]];
  const stack: State[] = [];
  let st: State = { h: baseH, enc };
  let buf = '';

  const flush = () => {
    if (!buf) return;
    const t = specialCodes(convertVn(buf, st.enc));
    const line = lines[lines.length - 1];
    const last = line[line.length - 1];
    if (last && last.h === st.h && last.c === st.c) last.t += t;
    else line.push(st.c === undefined ? { t, h: st.h } : { t, h: st.h, c: st.c });
    buf = '';
  };
  const readArg = (i: number): [string, number] => {
    const end = raw.indexOf(';', i);
    if (end < 0) return [raw.slice(i), raw.length];
    return [raw.slice(i, end), end + 1];
  };

  let i = 0;
  const n = raw.length;
  while (i < n) {
    const ch = raw[i];
    if (ch === '\\' && i + 1 < n) {
      const code = raw[i + 1];
      i += 2;
      switch (code) {
        case 'P':
        case 'X':
          flush();
          lines.push([]);
          break;
        case 'N':
          flush();
          lines.push([]);
          break;
        case '~':
          buf += ' ';
          break;
        case '\\':
        case '{':
        case '}':
          buf += code;
          break;
        case 'U': {
          const m = /^\+([0-9a-fA-F]{4})/.exec(raw.slice(i, i + 5));
          if (m) {
            flush();
            const save = st.enc;
            st.enc = 'none';
            buf += String.fromCharCode(parseInt(m[1], 16));
            flush();
            st.enc = save;
            i += 5;
          } else buf += '\\U';
          break;
        }
        case 'M': {
          // \M+nXXXX: ký tự đa byte theo trang mã; bỏ qua
          const m = /^\+\d[0-9a-fA-F]{4}/.exec(raw.slice(i, i + 6));
          if (m) i += 6;
          break;
        }
        case 'f':
        case 'F': {
          const [arg, j] = readArg(i);
          i = j;
          flush();
          const name = arg.split('|')[0];
          const e = encOfFont(name);
          // font thường (Arial, Times New Roman) → tự đoán (thường là Unicode);
          // nếu không nhận ra font thì giữ mã đang dùng.
          st.enc = e !== 'none' ? e : isKnownUnicodeFont(name) ? 'detect' : st.enc;
          break;
        }
        case 'H': {
          const [arg, j] = readArg(i);
          i = j;
          flush();
          const v = parseFloat(arg);
          if (v > 0) st.h = /x$/i.test(arg.trim()) ? st.h * v : v;
          break;
        }
        case 'C': {
          const [arg, j] = readArg(i);
          i = j;
          flush();
          const v = parseInt(arg, 10);
          st.c = v === 256 || v === 0 || isNaN(v) ? undefined : aciColor(v);
          break;
        }
        case 'c': {
          const [arg, j] = readArg(i);
          i = j;
          flush();
          const v = parseInt(arg, 10);
          // \c dùng thứ tự BGR
          if (!isNaN(v)) st.c = ((v & 255) << 16) | (v & 0xff00) | ((v >> 16) & 255);
          break;
        }
        case 'S': {
          const [arg, j] = readArg(i);
          i = j;
          const parts = arg.split(/[\^/#]/);
          buf += parts.map((p) => p.trim()).filter(Boolean).join('/');
          break;
        }
        case 'A':
        case 'Q':
        case 'T':
        case 'W':
        case 'p': {
          const [, j] = readArg(i);
          i = j;
          break;
        }
        case 'L':
        case 'l':
        case 'O':
        case 'o':
        case 'K':
        case 'k':
          break;
        default:
          buf += code;
      }
      continue;
    }
    if (ch === '{') {
      flush();
      stack.push({ ...st });
      i++;
      continue;
    }
    if (ch === '}') {
      flush();
      st = stack.pop() ?? st;
      i++;
      continue;
    }
    if (ch === '\n') {
      flush();
      lines.push([]);
      i++;
      continue;
    }
    if (ch === '\t') {
      buf += '    ';
      i++;
      continue;
    }
    if (ch === '^' && i + 1 < n) {
      const c2 = raw[i + 1];
      if (c2 === 'I') buf += '    ';
      else if (c2 === 'J') {
        flush();
        lines.push([]);
      } else if (c2 === ' ') buf += '^';
      else buf += '^' + c2;
      i += 2;
      continue;
    }
    buf += ch;
    i++;
  }
  flush();
  return lines;
}

function isKnownUnicodeFont(name: string): boolean {
  return /arial|times|tahoma|verdana|calibri|cambria|segoe|roboto|helvetica|courier new|isocpeur|simplex|romans|txt|gdt/i.test(name);
}

/** Ghép các dòng thành chuỗi thuần (dùng cho tìm kiếm, hiển thị thông tin). */
export function runsToString(lines: TextRun[][]): string {
  return lines.map((l) => l.map((r) => r.t).join('')).join('\n');
}
