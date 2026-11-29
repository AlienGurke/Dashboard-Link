// Getting the files in: a dropped or chosen folder (one or several activity folders inside),
// or a ZIP of it. Everything stays in the browser.

import { unzipSync } from "fflate";
import type { FolderFiles } from "./data/dataset.ts";

const WANTED = /^(playhistory\.bin|pld\.dat|steps\.bin|idb\.dat|idbt\.dat|clock\.txt|console\.txt|pc\.txt|titles\.txt|azahar\.bin|melonds\.bin|[0-9a-f]{16}\.(?:smdh|bnr))$/i;

/** path -> data, for the files we read; grouped by the folder they are in */
export function group(files: { path: string; data: ArrayBuffer }[]): FolderFiles[] {
  const dirs = new Map<string, FolderFiles>();
  for (const f of files) {
    const parts = f.path.replace(/\\/g, "/").split("/");
    const name = parts.pop()!.toLowerCase();
    if (!WANTED.test(name)) continue;
    // icons/<title id>.smdh belong to the activity folder above them
    if ((name.endsWith(".smdh") || name.endsWith(".bnr")) && parts[parts.length - 1]?.toLowerCase() === "icons") parts.pop();
    const dir = parts.join("/");
    if (!dirs.has(dir)) dirs.set(dir, new Map());
    dirs.get(dir)!.set(name, f.data);
  }
  return [...dirs.values()].filter((d) => d.has("playhistory.bin") || d.has("pld.dat") || d.has("azahar.bin") || d.has("melonds.bin"));
}

async function fromZip(buf: ArrayBuffer): Promise<{ path: string; data: ArrayBuffer }[]> {
  const out: { path: string; data: ArrayBuffer }[] = [];
  const z = unzipSync(new Uint8Array(buf), { filter: (f) => WANTED.test(f.name.split("/").pop() ?? "") });
  for (const [path, d] of Object.entries(z)) out.push({ path, data: d.buffer.slice(d.byteOffset, d.byteOffset + d.byteLength) as ArrayBuffer });
  return out;
}

export async function fromFileList(list: FileList | File[]): Promise<FolderFiles[]> {
  const files: { path: string; data: ArrayBuffer }[] = [];
  for (const f of Array.from(list)) {
    const path = (f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name;
    if (/\.zip$/i.test(f.name)) files.push(...(await fromZip(await f.arrayBuffer())));
    else if (WANTED.test(f.name)) files.push({ path, data: await f.arrayBuffer() });
  }
  return group(files);
}

/** a drop: folders are walked */
export async function fromDrop(dt: DataTransfer): Promise<FolderFiles[]> {
  const files: File[] = [];
  const paths = new Map<File, string>();
  const walk = async (entry: FileSystemEntry, path: string): Promise<void> => {
    if (entry.isFile) {
      const f = await new Promise<File>((res, rej) => (entry as FileSystemFileEntry).file(res, rej));
      files.push(f);
      paths.set(f, path + f.name);
    } else if (entry.isDirectory) {
      const reader = (entry as FileSystemDirectoryEntry).createReader();
      for (;;) {
        const batch = await new Promise<FileSystemEntry[]>((res, rej) => reader.readEntries(res, rej));
        if (!batch.length) break;
        for (const e of batch) await walk(e, path + entry.name + "/");
      }
    }
  };
  const entries = Array.from(dt.items).map((i) => i.webkitGetAsEntry()).filter(Boolean) as FileSystemEntry[];
  if (entries.length) for (const e of entries) await walk(e, "");
  else files.push(...Array.from(dt.files));
  const all: { path: string; data: ArrayBuffer }[] = [];
  for (const f of files) {
    if (/\.zip$/i.test(f.name)) all.push(...(await fromZip(await f.arrayBuffer())));
    else if (WANTED.test(f.name)) all.push({ path: paths.get(f) ?? f.name, data: await f.arrayBuffer() });
  }
  return group(all);
}

// ------------------------------------------------------------------ folders the browser can read again (Chrome, Edge)

/* eslint-disable @typescript-eslint/no-explicit-any */
export type DirHandle = any;

export const canRemember = typeof (window as any).showDirectoryPicker === "function";

export async function pickFolder(): Promise<DirHandle | null> {
  try { return await (window as any).showDirectoryPicker({ id: "activity", mode: "read" }); }
  catch { return null; } // cancelled
}

/** asks for reading again (needs a click); false when not allowed */
export async function allowed(h: DirHandle, ask: boolean): Promise<boolean> {
  try {
    if ((await h.queryPermission({ mode: "read" })) === "granted") return true;
    return ask && (await h.requestPermission({ mode: "read" })) === "granted";
  } catch { return false; }
}

export async function fromHandle(h: DirHandle): Promise<FolderFiles[]> {
  const files: { path: string; data: ArrayBuffer }[] = [];
  const walk = async (dir: DirHandle, path: string, depth: number): Promise<void> => {
    for await (const e of dir.values()) {
      if (e.kind === "file") {
        if (WANTED.test(e.name)) files.push({ path: path + e.name, data: await (await e.getFile()).arrayBuffer() });
      } else if (depth < 4) await walk(e, path + e.name + "/", depth + 1);
    }
  };
  await walk(h, h.name + "/", 0);
  return group(files);
}

/** the files put into the page by the emulator: path (inside "activity") -> base64 */
export function fromEmbedded(files: Record<string, string>): FolderFiles[] {
  const out: { path: string; data: ArrayBuffer }[] = [];
  for (const [path, b64] of Object.entries(files)) {
    const bin = atob(b64);
    const u = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
    out.push({ path, data: u.buffer });
  }
  return group(out);
}
