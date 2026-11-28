// The folders chosen or dropped (Chrome, Edge): kept in the browser (IndexedDB), so the
// dashboard shows them again next time. Only the browser's permission to read them is kept,
// never their content.

import type { DirHandle } from "./load.ts";

const open = () => new Promise<IDBDatabase>((res, rej) => {
  const r = indexedDB.open("dashboard-link", 1);
  r.onupgradeneeded = () => r.result.createObjectStore("folders");
  r.onsuccess = () => res(r.result);
  r.onerror = () => rej(r.error);
});

async function tx<T>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  return new Promise<T>((res, rej) => {
    const r = f(db.transaction("folders", mode).objectStore("folders"));
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}

export async function remembered(): Promise<DirHandle[]> {
  try { return ((await tx("readonly", (s) => s.get("list"))) as DirHandle[] | undefined) ?? []; } catch { return []; }
}

export async function remember(add: DirHandle[]): Promise<DirHandle[]> {
  const list = await remembered();
  for (const h of add) {
    let known = false;
    for (const k of list) if (await k.isSameEntry(h)) { known = true; break; }
    if (!known) list.push(h);
  }
  try { await tx("readwrite", (s) => s.put(list, "list")); } catch { /* private mode: not kept */ }
  return list;
}

export async function forget(): Promise<void> {
  try { await tx("readwrite", (s) => s.delete("list")); } catch { /* nothing kept */ }
}
