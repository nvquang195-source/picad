/** Lưu file gần đây, trạng thái xem và cài đặt trong IndexedDB (chỉ trên máy). */
import { openDB, type IDBPDatabase } from 'idb';

export interface RecentFile {
  id: string;
  name: string;
  size: number;
  opened: number;
}

interface FileRec extends RecentFile {
  data: ArrayBuffer;
}

export interface FileState {
  space: number;
  views: Record<number, { cx: number; cy: number; s: number }>;
  hidden: string[];
  locked?: string[];
  /** Màu layer do người dùng đổi (tên → màu). */
  colors?: Record<string, number>;
}

const MAX_FILES = 10;
const MAX_BYTES = 400 * 1024 * 1024;

let dbp: Promise<IDBPDatabase> | null = null;
function db() {
  dbp ??= openDB('picad', 1, {
    upgrade(d) {
      d.createObjectStore('files', { keyPath: 'id' });
      d.createObjectStore('state');
      d.createObjectStore('kv');
    },
  });
  return dbp;
}

export const fileId = (name: string, size: number, lastModified: number) => `${name}|${size}|${lastModified}`;

export async function saveFile(id: string, name: string, data: ArrayBuffer) {
  try {
    const d = await db();
    await d.put('files', { id, name, size: data.byteLength, opened: Date.now(), data } as FileRec);
    // dọn bớt file cũ
    const all = (await d.getAll('files')) as FileRec[];
    all.sort((a, b) => b.opened - a.opened);
    let total = 0;
    for (let i = 0; i < all.length; i++) {
      total += all[i].size;
      if (i >= MAX_FILES || (i > 0 && total > MAX_BYTES)) {
        await d.delete('files', all[i].id);
        await d.delete('state', all[i].id);
      }
    }
  } catch (e) {
    console.warn('Không lưu được file gần đây', e);
  }
}

export async function touchFile(id: string) {
  try {
    const d = await db();
    const rec = (await d.get('files', id)) as FileRec | undefined;
    if (rec) {
      rec.opened = Date.now();
      await d.put('files', rec);
    }
  } catch { /* bỏ qua */ }
}

export async function listRecent(): Promise<RecentFile[]> {
  try {
    const d = await db();
    const tx = d.transaction('files');
    const out: RecentFile[] = [];
    let cur = await tx.store.openCursor();
    while (cur) {
      const { id, name, size, opened } = cur.value as FileRec;
      out.push({ id, name, size, opened });
      cur = await cur.continue();
    }
    return out.sort((a, b) => b.opened - a.opened);
  } catch {
    return [];
  }
}

export async function loadFile(id: string): Promise<{ name: string; data: ArrayBuffer } | null> {
  const d = await db();
  const rec = (await d.get('files', id)) as FileRec | undefined;
  return rec ? { name: rec.name, data: rec.data } : null;
}

export async function deleteFile(id: string) {
  const d = await db();
  await d.delete('files', id);
  await d.delete('state', id);
}

export async function getState(id: string): Promise<FileState | null> {
  try {
    return ((await (await db()).get('state', id)) as FileState) ?? null;
  } catch {
    return null;
  }
}

export async function putState(id: string, s: FileState) {
  try {
    await (await db()).put('state', s, id);
  } catch { /* bỏ qua */ }
}

export async function getKV<T>(key: string, def: T): Promise<T> {
  try {
    const v = await (await db()).get('kv', key);
    return v === undefined ? def : (v as T);
  } catch {
    return def;
  }
}

export async function putKV(key: string, v: unknown) {
  try {
    await (await db()).put('kv', v, key);
  } catch { /* bỏ qua */ }
}
