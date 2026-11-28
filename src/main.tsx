import { render } from "preact";
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { addFolders, combine, onlySource } from "./data/dataset.ts";
import type { FolderFiles } from "./data/dataset.ts";
import { smdhLang, T } from "./i18n.ts";
import { allowed, canRemember, fromDrop, fromEmbedded, fromFileList, fromHandle, pickFolder } from "./load.ts";
import type { DirHandle } from "./load.ts";
import { forget, remember, remembered } from "./remember.ts";
import { Classic } from "./views/Classic.tsx";
import { Overview } from "./views/Overview.tsx";
import { Profile } from "./views/Profile.tsx";
import "./style.css";

type View = "profile" | "classic" | "overview";

function App() {
  const [folders, setFolders] = useState<FolderFiles[]>([]);
  const [saved, setSaved] = useState<DirHandle[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [view, setView] = useState<View>("profile");
  const [system, setSystem] = useState(false);
  const [source, setSource] = useState("");
  const [over, setOver] = useState(false);
  const dirInput = useRef<HTMLInputElement>(null);
  const zipInput = useRef<HTMLInputElement>(null);

  const ds = useMemo(() => (folders.length ? combine(folders, smdhLang) : null), [folders]);
  const shown = useMemo(() => (ds ? onlySource(ds, source) : null), [ds, source]);

  /** new folders come on top of what is there; `replace`: start again with these */
  const load = async (get: () => Promise<FolderFiles[]>, replace = false): Promise<boolean> => {
    setBusy(true);
    setError("");
    try {
      const add = await get();
      if (!add.length) { setError(T.nothing); return false; }
      setFolders((have) => addFolders(replace ? [] : have, add));
      return true;
    } catch (e) {
      setError(String(e));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const readSaved = async (list: DirHandle[], ask: boolean, replace: boolean) => {
    const ok: DirHandle[] = [];
    for (const h of list) if (await allowed(h, ask)) ok.push(h);
    if (!ok.length) return false;
    return load(async () => (await Promise.all(ok.map(fromHandle))).flat(), replace);
  };

  useEffect(() => {
    // opened from Azahar-Link / melonDS-Link ("Open dashboard"): the files are in the page
    const embedded = (window as unknown as { __LINK_FILES__?: Record<string, string> }).__LINK_FILES__;
    if (embedded) { load(async () => fromEmbedded(embedded)); return; }
    // the folders of last time: shown at once when the browser still lets us read them
    remembered().then((list) => { setSaved(list); if (list.length) readSaved(list, false, true); });
  }, []);

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setOver(false);
    const dt = e.dataTransfer;
    if (!dt) return;
    // (a dropped folder is not remembered: asking the browser for it shows dialogs, and for
    // folders in AppData even an error - "Choose folder" remembers)
    load(() => fromDrop(dt));
  };
  const choose = async () => {
    if (!canRemember) { dirInput.current?.click(); return; }
    const h = await pickFolder();
    if (h && (await load(() => fromHandle(h)))) setSaved(await remember([h]));
  };
  const clear = async () => { await forget(); setSaved([]); setFolders([]); setSource(""); };

  const inputs = (
    <>
      <input ref={dirInput} type="file" hidden {...{ webkitdirectory: "" }} multiple
        onChange={(e) => { const f = (e.target as HTMLInputElement).files; if (f) load(() => fromFileList(f)); }} />
      <input ref={zipInput} type="file" hidden accept=".zip"
        onChange={(e) => { const f = (e.target as HTMLInputElement).files; if (f) load(() => fromFileList(f)); }} />
    </>
  );

  if (!ds || !shown)
    return (
      <main class="start">
        <h1>{T.title}</h1>
        <p>{T.intro}</p>
        <div
          class={"dropzone" + (over ? " over" : "")}
          onDragOver={(e) => { e.preventDefault(); setOver(true); }}
          onDragLeave={() => setOver(false)}
          onDrop={onDrop}
        >
          <b>{busy ? T.reading : T.drop}</b>
          <span class="muted">{T.dropHint}</span>
          <div class="buttons">
            {saved.length > 0 && <button onClick={() => readSaved(saved, true, true)}>{T.loadSaved(saved.length)}</button>}
            <button onClick={choose}>{T.choose}</button>
            <button onClick={() => zipInput.current?.click()}>{T.chooseZip}</button>
          </div>
          {inputs}
        </div>
        {error && <p class="error">{error}</p>}
        <p class="muted small">{T.privacy}</p>
      </main>
    );

  return (
    <main
      class={over ? "dropping" : ""}
      onDragOver={(e) => { e.preventDefault(); setOver(true); }}
      onDragLeave={(e) => { if (!e.relatedTarget) setOver(false); }}
      onDrop={onDrop}
    >
      <header class="top">
        <h1>{T.title}</h1>
        <nav>
          <button class={view === "profile" ? "active" : ""} onClick={() => setView("profile")}>{T.viewProfile}</button>
          <button class={view === "classic" ? "active" : ""} onClick={() => setView("classic")}>{T.viewClassic}</button>
          <button class={view === "overview" ? "active" : ""} onClick={() => setView("overview")}>{T.viewOverview}</button>
        </nav>
        {ds.sources.length > 1 && (
          <select class="small" value={source} onChange={(e) => setSource((e.target as HTMLSelectElement).value)}>
            <option value="">{T.allSources}</option>
            {ds.sources.map((s) => <option key={s.console.id || s.console.name} value={s.console.id || s.console.name}>{s.console.name}</option>)}
          </select>
        )}
        <label class="small"><input type="checkbox" checked={system} onChange={(e) => setSystem((e.target as HTMLInputElement).checked)} /> {T.showSystem}</label>
        <span class="small">
          {busy ? T.reading : (
            <>
              <button class="link" onClick={choose} title={T.addHint}>{T.add}</button>
              {saved.length > 0 && <> · <button class="link" onClick={() => readSaved(saved, true, false)}>{T.refresh}</button></>}
              {" · "}<button class="link" onClick={clear}>{T.clear}</button>
            </>
          )}
        </span>
        {inputs}
      </header>
      {error && <p class="error">{error}</p>}
      {ds.notes.map((n) => <p class="note" key={n}>{T.noteLabel}: {n}</p>)}
      {view === "profile" && <Profile ds={shown} system={system} />}
      {view === "classic" && <Classic ds={shown} system={system} />}
      {view === "overview" && <Overview ds={shown} system={system} />}
    </main>
  );
}

render(<App />, document.getElementById("app")!);
