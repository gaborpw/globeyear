"use client";
// The globe: a map drawn on a canvas, turned by dragging, zoomed by the wheel, a pinch, its + and − buttons or the
// + and − keys, and a tap names a country. The name stays only while that country is under the spot tapped (pick.ts,
// keep): turning or zooming the globe until another country or the sea is there takes it away, and so does a mouse
// moved off the country (Peter, 5 December 2026).
// It fills the box its page gives it, however big (Peter, 2 December 2026): the page decides the globe's size.
// The prototype's globe (~/Globeyear/prototype/index.html) as a React component. Drawing, picking and the names live
// in ./globe/; this file only wires the canvas to the page.
//
// Nothing about a frame is React state: the view, the map and the labels sit in one object the effects share, and
// every change asks for one redraw in the next animation frame, so a drag never re-renders the component. The one
// exception is which zoom buttons are enabled, and that changes only when the zoom reaches or leaves a limit.
import { useEffect, useRef, useState } from "react";
import { drag } from "d3-drag";
import type { D3DragEvent } from "d3-drag";
import { pointer, select } from "d3-selection";
// gives selections their transition(), which a zoom button's step runs on
import "d3-transition";
import { zoom, zoomIdentity } from "d3-zoom";
import type { D3ZoomEvent } from "d3-zoom";
import { PALETTES } from "../game/palette";
import type { Theme } from "../game/theme";
import { draw, prepare } from "./globe/draw";
import type { GlobeMap, PlayFile } from "./globe/draw";
import { labelsFor } from "./globe/labels";
import type { Label, Names } from "./globe/labels";
import { holdAt, keep, resized } from "./globe/pick";
import type { Hold } from "./globe/pick";
import { ZOOM_EXTENT, canvasSide, startTurn, turnTo } from "./globe/view";
import type { Turn, View } from "./globe/view";
import { stepZoom, zoomKey, zoomRoom } from "./globe/zoom";
import styles from "./Globe.module.css";

/** Where a round starts: the point at the middle of the globe, in degrees (the API's view). */
export type StartView = { lon: number; lat: number };

/** One drawn frame: how long draw() took in milliseconds, and how many names it set. */
export type Frame = { ms: number; names: number };

type Props = {
  /** The play file, as the API sends it. */
  map: PlayFile;
  /** One name per shape, in the play file's order. */
  names: Names;
  /** The view a round starts from. A new view (a new round) also zooms back out. */
  view: StartView;
  /** The theme the page shows (useTheme.ts): the globe is drawn in its palette. */
  theme: Theme;
  /**
   * Called with the index of the shape tapped (in the play file's order), or null for the sea or off the globe, and
   * with null once that shape is no longer under the spot it was tapped at: the globe turned or zoomed, or a mouse
   * moved off it.
   */
  onPick?: (index: number | null) => void;
  /** Called after each frame is drawn, for the development page and the browser tests. */
  onFrame?: (frame: Frame) => void;
  /**
   * The + and − buttons over the globe and the + and − keys (Peter's request, 2 December 2026). On unless false. The
   * page places the buttons with the CSS variable --globe-zoom-inset (Globe.module.css).
   */
  controls?: boolean;
};

/** A tap is a press that moves less than this many pixels in all (the prototype's). */
const TAP = 5;

/** How long one zoom button's step takes, in milliseconds. */
const STEP_MS = 200;

export function Globe({ map, names, view, theme, onPick, onFrame, controls = true }: Props) {
  const boxRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  // the room below the page's --globe-top, which the canvas is sized to (Globe.module.css)
  const spaceRef = useRef<HTMLDivElement>(null);
  const controlsRef = useRef<HTMLDivElement>(null);
  // Which zoom buttons have room to act: the one React state of the globe's, changed only at the limits.
  const [room, setRoom] = useState(() => zoomRoom(ZOOM_EXTENT[0]));
  // The theme the globe is first drawn in, so its state starts in the page's theme; the theme effect below keeps it
  // up to date after that. A ref, so the set-up effect, which runs once, can read it.
  const firstTheme = useRef(theme);
  // What every frame reads. Filled by the effects below, never during render.
  const live = useRef<{
    map: GlobeMap | null;
    labels: Label[] | null;
    view: View;
    theme: Theme;
    onPick?: Props["onPick"];
    onFrame?: Props["onFrame"];
    /** The shape whose name is showing and the spot it was tapped or pointed at, or null. */
    hold: Hold | null;
    /** Lets go of the hold, if there is one, and tells the page the name is gone. */
    letGo: () => void;
    redraw: () => void;
    resetZoom: () => void;
    zoomBy: (direction: 1 | -1) => void;
  } | null>(null);

  // The canvas, its size, and its input. Set up once; everything is taken down on unmount.
  useEffect(() => {
    const box = boxRef.current, canvas = canvasRef.current, space = spaceRef.current;
    const ctx = canvas?.getContext("2d");
    if (!box || !canvas || !ctx) return;
    let frameId = 0;
    const state = {
      map: null as GlobeMap | null,
      labels: null as Label[] | null,
      view: { lon: 0, lat: 0, zoom: 1, size: 0 } as View,
      theme: firstTheme.current,
      onPick: undefined as Props["onPick"],
      onFrame: undefined as Props["onFrame"],
      hold: null as Hold | null,
      letGo: () => {},
      redraw: () => {},
      resetZoom: () => {},
      zoomBy: (() => {}) as (direction: 1 | -1) => void,
    };
    live.current = state;

    // The view the hold was last checked at. Every change of view (a drag, a pinch, the wheel, a zoom button's or key's
    // step) makes a new view object and asks for a frame; the frame looks at the tapped spot again before drawing, so
    // the name goes in the same frame as the country leaves the spot.
    let heldView: View | null = null;
    state.letGo = () => {
      if (!state.hold) return;
      state.hold = null;
      heldView = null;
      state.onPick?.(null);
    };
    const recheck = () => {
      if (!state.hold || !state.map || state.view === heldView) return;
      heldView = state.view;
      const next = keep(state.map, state.view, state.hold);
      if (next) state.hold = next;
      else state.letGo();
    };

    const paint = () => {
      if (!state.map || !state.view.size) return;
      recheck();
      const start = performance.now();
      const names = draw(ctx, state.map, state.view, PALETTES[state.theme], state.labels);
      // where the globe is turned, as data-zoom gives its zoom, for the browser tests
      canvas.dataset.lon = String(state.view.lon);
      canvas.dataset.lat = String(state.view.lat);
      state.onFrame?.({ ms: performance.now() - start, names });
    };
    // one redraw per animation frame, however many changes asked for it
    state.redraw = () => {
      if (!frameId) frameId = requestAnimationFrame(() => { frameId = 0; paint(); });
    };

    // The canvas is the largest square that fits the box (the globe inside it keeps a margin, view.ts), below the line
    // the page may set with --globe-top (Globe.module.css), and never clipped (canvasSide), and its pixels follow the
    // screen's pixel ratio. It is drawn at once after a resize: resizing a canvas clears it.
    const resize = () => {
      const rect = box.getBoundingClientRect();
      const top = parseFloat(getComputedStyle(canvas).top) || 0;
      const size = canvasSide(rect.width, rect.height, top);
      const pixels = Math.round(size * (window.devicePixelRatio || 1));
      if (size === state.view.size && canvas.width === pixels) return;
      // the globe grows or shrinks about the canvas's middle, so the land under a tapped spot moves with the spot; the
      // frame drawn below looks at the moved spot again, as the view is new: zoomed in, the disc's rim is not in
      // proportion (2 px inside the canvas), so a spot at the rim can fall off it (CodeRabbit, pull request 53)
      if (state.hold && state.view.size) state.hold = resized(state.hold, state.view.size, size);
      state.view = { ...state.view, size };
      canvas.style.width = canvas.style.height = size + "px";
      canvas.width = canvas.height = pixels;
      if (frameId) { cancelAnimationFrame(frameId); frameId = 0; }
      paint();
    };
    // the box changes size with the window and when the bar under the globe grows or shrinks; the room below
    // --globe-top also when the page moves that line, its box unchanged (the round's header taking another line)
    const observer = new ResizeObserver(resize);
    observer.observe(box);
    if (space) observer.observe(space);
    // a move to a screen with another pixel ratio changes no box size, but does fire resize on the window
    window.addEventListener("resize", resize);

    // A wheel or trackpad pinch over the globe never scrolls or zooms the page, even when the globe's zoom is already
    // at its limit (d3-zoom then lets the event through). Added before d3-zoom's own listener, which stops the event.
    const stopWheel = (event: WheelEvent) => event.preventDefault();
    canvas.addEventListener("wheel", stopWheel, { passive: false });

    const selection = select(canvas);
    let pinchTurn: { id: number; turn: Turn } | null = null;

    // Where the zoom buttons' and keys' steps are heading while one is on its way, so quick presses add up to whole
    // steps; null when none is. The number tells the latest step from the ones it took over from.
    let aim: number | null = null, aimNumber = 0;
    let shownRoom = zoomRoom(ZOOM_EXTENT[0]);
    // The buttons follow where the zoom is heading; React renders them again only when one reaches or leaves a limit.
    const showRoom = () => {
      const next = zoomRoom(aim ?? state.view.zoom);
      if (next.zoomIn !== shownRoom.zoomIn || next.zoomOut !== shownRoom.zoomOut) setRoom((shownRoom = next));
    };
    // every new zoom, whatever made it: the view takes it, the canvas reports it (data-zoom, for the browser tests)
    const zoomed = (k: number) => {
      state.view = { ...state.view, zoom: k };
      canvas.dataset.zoom = String(k);
      showRoom();
    };
    canvas.dataset.zoom = String(state.view.zoom);

    // A wheel or a pinch takes over from a zoom button's or key's step on its way: the step stops where it is, before
    // d3-zoom handles the event, and the buttons then follow the zoom itself. d3-zoom (3.0.1) interrupts a transition
    // only when a wheel gesture or a pinch starts, not at the later events of one under way, so a step pressed in the
    // middle of a scroll or a pinch went on and overwrote it at each tick (CodeRabbit, pull request 17). With no step
    // on its way nothing is done. A drag is left alone: it only turns the globe, and a step goes on through it.
    // Added before d3-zoom's listeners and in the capture phase, so it comes first.
    const takeOver = (event: Event) => {
      if (aim === null) return;
      if (event.type !== "wheel" && (event as TouchEvent).touches.length < 2) return;
      selection.interrupt();
    };
    const takeOverOn = ["wheel", "touchstart", "touchmove"] as const;
    for (const type of takeOverOn) canvas.addEventListener(type, takeOver, { capture: true, passive: true });

    // Zoom: the wheel (ctrl+wheel is a trackpad pinch) and a two-finger pinch, clamped to 1 to 4. Only the scale of
    // d3-zoom's transform is used; the globe stays centred. Its filter leaves the mouse and one finger to the drag.
    // It is attached before the drag, so a second finger reaches it first and the drag never sees the pinch.
    const zoomer = zoom<HTMLCanvasElement, unknown>()
      .scaleExtent([ZOOM_EXTENT[0], ZOOM_EXTENT[1]])
      .filter((event: Event) => event.type === "wheel" || (event.type === "touchstart" && (event as TouchEvent).touches.length >= 2))
      .on("zoom", (event: D3ZoomEvent<HTMLCanvasElement, unknown>) => {
        zoomed(event.transform.k);
        // After a pinch, the finger still down turns the globe, as a drag would (d3-zoom keeps the gesture until the
        // last finger lifts, so the drag behaviour does not see it).
        const source = event.sourceEvent as TouchEvent | null;
        if (source?.type === "touchmove" && source.touches.length === 1) {
          const touch = source.touches[0], at = pointer(touch, canvas);
          if (!pinchTurn || pinchTurn.id !== touch.identifier) pinchTurn = { id: touch.identifier, turn: startTurn(state.view, at) };
          else state.view = { ...state.view, ...turnTo(pinchTurn.turn, at, state.view) };
        } else pinchTurn = null;
        state.redraw();
      })
      .on("end", () => { pinchTurn = null; });
    selection.call(zoomer).on("dblclick.zoom", null);
    state.resetZoom = () => zoomer.transform(selection, zoomIdentity);

    // A zoom button or key: one step on from where the zoom is heading, through d3-zoom, so it shares the wheel's and
    // the pinch's zoom and their limits. It runs as d3's unnamed transition, the one a wheel, a pinch (takeOver above,
    // at every event) or a new round interrupts; a player who asks the system for less motion gets the step at once. Only the scale is used, so like every zoom here it is about the disc's centre.
    const lessMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
    state.zoomBy = (direction) => {
      const from = aim ?? state.view.zoom, to = stepZoom(from, direction);
      if (to === from) return;
      const number = ++aimNumber;
      aim = to;
      showRoom();
      const step = selection.transition().duration(lessMotion.matches ? 0 : STEP_MS);
      zoomer.scaleTo(step, to);
      step.on("end.step interrupt.step cancel.step", () => {
        if (number !== aimNumber) return;
        aim = null;
        showRoom();
      });
    };

    // Drag to turn, with the mouse or one finger; a press that hardly moves is a tap.
    let turn: Turn | null = null, moved = 0;
    const dragger = drag<HTMLCanvasElement, unknown>()
      .container(() => canvas)
      .filter((event: Event) => (event.type === "mousedown" ? !(event as MouseEvent).ctrlKey && !(event as MouseEvent).button : (event as TouchEvent).touches?.length === 1))
      .on("start", (event: D3DragEvent<HTMLCanvasElement, unknown, unknown>) => {
        turn = startTurn(state.view, [event.x, event.y]);
        moved = 0;
        canvas.classList.add(styles.dragging);
      })
      .on("drag", (event: D3DragEvent<HTMLCanvasElement, unknown, unknown>) => {
        if (!turn) return;
        moved += Math.abs(event.dx) + Math.abs(event.dy);
        // the view as it is now: a zoom during the drag (the wheel, or a + or − key's step, which reaches the view
        // through the zoomer's "zoom" event above at each tick) has changed its radius
        state.view = { ...state.view, ...turnTo(turn, [event.x, event.y], state.view) };
        state.redraw();
      })
      .on("end", (event: D3DragEvent<HTMLCanvasElement, unknown, unknown>) => {
        canvas.classList.remove(styles.dragging);
        if (turn && moved < TAP && state.map) {
          state.hold = holdAt(state.map, state.view, event.x, event.y);
          heldView = state.view;
          state.onPick?.(state.hold?.index ?? null);
        }
        turn = null;
      });
    selection.call(dragger);

    // A mouse that moves with no button down points at the globe: the spot follows it while it stays on the tapped
    // country, and the name goes once it is over another one or the sea. A finger never hovers, so only a mouse does.
    const hover = (event: PointerEvent) => {
      if (event.pointerType !== "mouse" || event.buttons !== 0 || !state.hold || !state.map) return;
      const [x, y] = pointer(event, canvas);
      const next = keep(state.map, state.view, state.hold, x, y);
      if (next) state.hold = next;
      else state.letGo();
    };
    canvas.addEventListener("pointermove", hover);

    resize();
    return () => {
      if (frameId) cancelAnimationFrame(frameId);
      frameId = 0;
      observer.disconnect();
      window.removeEventListener("resize", resize);
      canvas.removeEventListener("wheel", stopWheel);
      canvas.removeEventListener("pointermove", hover);
      for (const type of takeOverOn) canvas.removeEventListener(type, takeOver, { capture: true });
      // a step on its way stops; then the behaviours' DOM listeners, then their own, so a wheel timer that ends after
      // unmount calls nothing
      selection.interrupt();
      selection.on(".zoom", null).on(".drag", null);
      zoomer.on("start zoom end", null);
      dragger.on("start drag end", null);
      state.redraw = () => {};
      state.zoomBy = () => {};
      state.letGo = () => {};
      live.current = null;
    };
  }, []);

  // The + and − keys zoom as the buttons do, wherever the focus is on the page, except in a field that takes them (the
  // year box, the slider, a menu) or in a dialog over the globe. With Ctrl, Cmd or Alt they are left to the browser.
  useEffect(() => {
    if (!controls) return;
    const onKey = (event: KeyboardEvent) => {
      const direction = zoomKey(event.key);
      if (!direction || event.defaultPrevented || event.isComposing || event.ctrlKey || event.metaKey || event.altKey) return;
      const target = event.target instanceof HTMLElement ? event.target : null;
      if (target && (target.isContentEditable || target.closest("input, select, textarea, dialog"))) return;
      event.preventDefault();
      live.current?.zoomBy(direction);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [controls]);

  // A wheel or trackpad pinch over the buttons zooms the globe, as it would just beside them, and never the page.
  useEffect(() => {
    const group = controlsRef.current, canvas = canvasRef.current;
    if (!group || !canvas) return;
    const pass = (event: WheelEvent) => {
      event.preventDefault();
      canvas.dispatchEvent(new WheelEvent(event.type, event));
    };
    group.addEventListener("wheel", pass, { passive: false });
    return () => group.removeEventListener("wheel", pass);
  }, [controls]);

  // A new map: made ready to draw, and its names worked out, once.
  useEffect(() => {
    const state = live.current;
    if (!state) return;
    // a name tapped on another map means nothing on this one
    state.letGo();
    state.map = prepare(map);
    state.labels = labelsFor(state.map.features, names);
    state.redraw();
  }, [map, names]);

  // A new starting view: the globe turns there and zooms back out.
  useEffect(() => {
    const state = live.current;
    if (!state) return;
    state.view = { ...state.view, lon: view.lon, lat: view.lat };
    state.resetZoom();
    state.redraw();
  }, [view.lon, view.lat]);

  useEffect(() => {
    const state = live.current;
    if (!state) return;
    state.theme = theme;
    state.redraw();
  }, [theme]);

  useEffect(() => {
    const state = live.current;
    if (!state) return;
    state.onPick = onPick;
    state.onFrame = onFrame;
  }, [onPick, onFrame]);

  return (
    <div ref={boxRef} className={styles.box}>
      <div ref={spaceRef} className={styles.space} aria-hidden="true" />
      <canvas ref={canvasRef} className={styles.canvas} role="img" aria-label="A globe with borders from an unknown year. Drag to turn it." />
      {/* beside the canvas, not on it, so a press here never reaches the drag or the tap on the globe */}
      {controls ? (
        <div ref={controlsRef} className={styles.zoom}>
          <button type="button" className={styles.zoomButton} aria-label="Zoom in" disabled={!room.zoomIn} onClick={() => live.current?.zoomBy(1)}>
            +
          </button>
          <button type="button" className={styles.zoomButton} aria-label="Zoom out" disabled={!room.zoomOut} onClick={() => live.current?.zoomBy(-1)}>
            {"\u2212"}
          </button>
        </div>
      ) : null}
    </div>
  );
}
