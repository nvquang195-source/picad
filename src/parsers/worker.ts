/// <reference lib="webworker" />
/**
 * Web Worker đọc file DWG/DXF bằng LibreDWG (WebAssembly) rồi chuyển sang mô hình chung.
 * Chạy ngoài luồng giao diện để app không bị đơ khi mở file lớn.
 */
import { Dwg_File_Type, LibreDwg, createModule } from '@mlightcad/libredwg-web';
import wasmUrl from '@libredwg-wasm/libredwg-web.wasm?url';
import { buildDrawing, type BuildOptions } from './build';
import type { Drawing } from '../model/types';

/* eslint-disable @typescript-eslint/no-explicit-any */
let libPromise: Promise<any> | null = null;

function getLib() {
  libPromise ??= (createModule as any)({ locateFile: () => wasmUrl }).then((m: any) => LibreDwg.createByWasmInstance(m));
  return libPromise!;
}

export interface LoadRequest {
  id: number;
  name: string;
  data: ArrayBuffer;
  opts: BuildOptions;
}

export type LoadMessage =
  | { id: number; type: 'progress'; stage: string }
  | { id: number; type: 'done'; drawing: Drawing }
  | { id: number; type: 'error'; message: string };

const post = (m: LoadMessage, transfer: Transferable[] = []) => (self as any).postMessage(m, transfer);

const VERSIONS: Record<string, string> = {
  AC1009: 'R12', AC1012: 'R13', AC1014: 'R14', AC1015: '2000', AC1018: '2004',
  AC1021: '2007', AC1024: '2010', AC1027: '2013', AC1032: '2018',
};

function detectVersion(bytes: Uint8Array, dxf: boolean): string {
  if (!dxf) {
    const sig = String.fromCharCode(...bytes.slice(0, 6));
    return VERSIONS[sig] ?? sig;
  }
  const head = new TextDecoder('latin1').decode(bytes.slice(0, 4000));
  const m = /\$ACADVER\s*\r?\n\s*1\s*\r?\n\s*(AC\d{4})/.exec(head);
  return m ? VERSIONS[m[1]] ?? m[1] : '';
}

function isBinaryDxf(bytes: Uint8Array) {
  return String.fromCharCode(...bytes.slice(0, 18)) === 'AutoCAD Binary DXF';
}

self.onmessage = async (ev: MessageEvent<LoadRequest>) => {
  const { id, name, data, opts } = ev.data;
  try {
    const bytes = new Uint8Array(data);
    const sig = String.fromCharCode(...bytes.slice(0, 2));
    const dxf = sig !== 'AC';
    if (dxf && /\.dwg$/i.test(name)) throw new Error('File không phải DWG hợp lệ (có thể bị hỏng hoặc chưa tải xong).');
    if (dxf && isBinaryDxf(bytes)) throw new Error('Chưa hỗ trợ DXF dạng nhị phân. Hãy lưu lại DXF dạng văn bản (ASCII).');
    const version = detectVersion(bytes, dxf);
    if (!dxf && /^AC10(0|1[0-1])/.test(String.fromCharCode(...bytes.slice(0, 6)))) {
      throw new Error(`Phiên bản DWG quá cũ (${version}). Hãy lưu lại dạng DWG 2018 hoặc DXF rồi mở lại.`);
    }
    post({ id, type: 'progress', stage: 'Đang nạp bộ đọc DWG…' });
    const lib = await getLib();
    post({ id, type: 'progress', stage: 'Đang đọc file…' });
    const dwg = lib.dwg_read_data(data, dxf ? Dwg_File_Type.DXF : Dwg_File_Type.DWG);
    if (!dwg) throw new Error(`Không đọc được file. Phiên bản ${version || 'này'} có thể chưa được hỗ trợ; hãy lưu lại dạng DWG 2018 hoặc DXF rồi mở lại.`);
    post({ id, type: 'progress', stage: 'Đang giải mã đối tượng…' });
    let db: any;
    try {
      db = lib.convert(dwg);
    } finally {
      try { lib.dwg_free(dwg); } catch { /* bỏ qua */ }
    }
    post({ id, type: 'progress', stage: 'Đang dựng hình…' });
    // file trước 2007 lưu chữ theo codepage Windows (ví dụ ANSI_1258 tiếng Việt)
    const legacy = ['R13', 'R14', '2000', '2004'].includes(version);
    const legacyCodepage = legacy ? String(db?.header?.DWGCODEPAGE ?? '') : undefined;
    const drawing = buildDrawing(db, name, dxf ? 'DXF' : 'DWG', { ...opts, legacyCodepage });
    drawing.version = version;
    const transfer: Transferable[] = [];
    for (const s of drawing.spaces) {
      for (const b of s.batches) transfer.push(b.lines.buffer, b.tris.buffer, b.lineEnt.buffer, b.triEnt.buffer);
      const p = s.prims;
      transfer.push(p.segs.buffer, p.segEnt.buffer, p.segKind.buffer, p.arcs.buffer, p.arcEnt.buffer, p.pts.buffer, p.ptKind.buffer, p.ptEnt.buffer);
    }
    post({ id, type: 'done', drawing }, transfer);
  } catch (err) {
    post({ id, type: 'error', message: (err as Error)?.message ?? String(err) });
  }
};
