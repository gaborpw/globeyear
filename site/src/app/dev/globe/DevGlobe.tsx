"use client";
// The development page's live part: the globe filling the window (Peter, 2 December 2026: as big as MapTap's), and,
// small in its corners, a plain palette switch, a switch that takes the globe off the page and puts it back (to check
// it leaves nothing running), and the tapped country's name.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Globe } from "@/components/Globe";
import type { Frame, StartView } from "@/components/Globe";
import type { PlayFile } from "@/components/globe/draw";
import type { Names } from "@/components/globe/labels";
import { usePalette } from "@/components/usePalette";
import { PALETTES, PALETTE_LABELS, isPaletteName } from "@/game/palette";
import styles from "./page.module.css";

declare global {
  interface Window {
    /** The frames the globe drew on this page, newest last: read by the browser tests. */
    __globeFrames?: Frame[];
  }
}

type Props = { mapText: string; names: Names; view: StartView };

export function DevGlobe({ mapText, names, view }: Props) {
  const map = useMemo(() => JSON.parse(mapText) as PlayFile, [mapText]);
  const [palette, setPalette] = usePalette();
  const [shown, setShown] = useState(true);
  const [picked, setPicked] = useState<{ index: number | null } | null>(null);
  const pageRef = useRef<HTMLDivElement>(null);

  // the page takes the palette's paper, as the prototype's did, so the globe sits on its own page colour
  useEffect(() => {
    pageRef.current?.style.setProperty("--paper", PALETTES[palette].paper);
    pageRef.current?.style.setProperty("--ink", PALETTES[palette].ink);
  }, [palette]);

  const onFrame = useCallback((frame: Frame) => {
    const frames = (window.__globeFrames ??= []);
    frames.push(frame);
    if (frames.length > 5000) frames.splice(0, frames.length - 5000);
  }, []);
  const onPick = useCallback((index: number | null) => setPicked({ index }), []);
  const start = useMemo(() => ({ lon: view.lon, lat: view.lat }), [view.lon, view.lat]);

  const shapes = map.objects.w.geometries.length, named = names.filter((n) => n.name).length;
  const tapped = picked === null ? "Tap a country to see its name." : picked.index === null ? "The sea." : names[picked.index]?.name ?? "Unclaimed land";
  const ruler = picked?.index != null ? names[picked.index]?.ruler : null;
  const occupied = picked?.index != null && names[picked.index]?.occupied === true;

  return (
    <div ref={pageRef} className={styles.page}>
      <section className={styles.globe} aria-label="Globe">
        {shown ? <Globe map={map} names={names} view={start} palette={palette} onPick={onPick} onFrame={onFrame} /> : null}
        <div className={styles.corner}>
          <h1>Globe</h1>
          <p>Development page. The newest map: {shapes} shapes, {named} named.</p>
          <label>
            Colours{" "}
            <select value={palette} onChange={(e) => { if (isPaletteName(e.target.value)) setPalette(e.target.value); }}>
              {Object.entries(PALETTE_LABELS).map(([name, label]) => (
                <option key={name} value={name}>{label}</option>
              ))}
            </select>
          </label>{" "}
          <button type="button" onClick={() => setShown((s) => !s)}>{shown ? "Hide the globe" : "Show the globe"}</button>
        </div>
        <p role="status" className={styles.status}>
          {tapped}
          {ruler ? <span> {occupied ? "occupied by" : "ruled by"} {ruler}</span> : null}
        </p>
      </section>
      <section className={styles.below}>
        <h2>Below the globe</h2>
        <p>This space makes the page taller than the screen, so the browser tests can check that dragging or pinching the globe never scrolls or zooms the page.</p>
      </section>
    </div>
  );
}
