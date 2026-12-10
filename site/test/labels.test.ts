// Country names on the globe (src/components/globe/labels.ts): worked out once per map by labelsFor, set each frame
// by drawLabels. Text is measured by a fixed rule (fixedMeasure), and drawing goes into a fake canvas that records
// every fillText, so these tests do not depend on fonts or a browser.
import { geoArea, geoContains } from "d3-geo";
import { describe, expect, test } from "vitest";
import { PALETTES } from "../src/game/palette";
import { LABEL, REFERENCE_RADIUS, RULER_TAG, SHORT, drawLabels, floorOf, labelsFor, scaledFont } from "../src/components/globe/labels";
import type { Label, Names, Place, Placed } from "../src/components/globe/labels";
import type { View } from "../src/components/globe/view";
import { MARGIN, projectionFor, radiusOf, unit as unitOf } from "../src/components/globe/view";
import { box, drawnNames, fixedMeasure, recordingContext, shape } from "./globe-fixtures";

const ink = PALETTES["ink-and-wash"];
const RAD = Math.PI / 180;

// The fixture: five shapes, in this order.
const BIG = 0, STRIP = 1, TINY = 2, COLONY = 3, UNNAMED = 4;
const features = [
  shape([box(-40, -10, 20, 40)], 0), // a big square, 60 by 50 degrees, with a long name of four words
  shape([box(40, -35, 42, 25)], 1), // a long thin strip running north and south, 2 by 60 degrees
  shape([box(100, 0, 101, 1)], 2), // a tiny square, 1 degree
  shape([box(-80, -10, -70, 0)], 3, 1), // a dependent territory, 10 degrees
  shape([box(-60, -40, -50, -30)], 8), // unclaimed land, no name
];
const names: Names = [
  { name: "Northern Democratic Republic Islands", ruler: null },
  { name: "Chilea", ruler: null },
  { name: "Tiny", ruler: null },
  { name: "Colonia", ruler: "United Kingdom" },
  { name: null, ruler: null },
];
// Eight small neighbours, 4 degrees square, in two rows of four, with long names: at most zooms their names cannot all
// fit, and set at the smallest size they run over the borders into each other's, so names must give way.
const cluster = Array.from({ length: 8 }, (_, i) => shape([box(4 * (i % 4), 4 * Math.floor(i / 4), 4 * (i % 4) + 4, 4 * Math.floor(i / 4) + 4)], i));
const clusterNames: Names = ["Westmarch", "Lowland Republic", "Saint Aurelia", "Eastmarch", "Grand Duchy", "Northern Federation", "Riverland", "Upper Territory"].map((name) => ({ name, ruler: null }));

/** Fresh labels: drawLabels remembers each name's place and turn from frame to frame, so every test starts anew. */
const fresh = (): Label[] => labelsFor(features, names, fixedMeasure);

/** The canvas side that gives a globe of radius r at zoom 1 (the globe is the side less a 2.5% margin a side). */
const sideFor = (r: number) => r / (0.5 - MARGIN);
const PHONE = 412 * (0.5 - MARGIN); // the globe's radius on a Pixel 7, 412 px wide: 195.7 px

function view(lon: number, lat: number, zoom = 1, size = 400): View {
  return { lon, lat, zoom, size };
}

/** Draws the labels once and returns what was placed and what the fake canvas recorded. */
function frame(labels: Label[], v: View, reference?: number | null) {
  const rec = recordingContext(v.size);
  const placed = drawLabels(rec.ctx, labels, v, ink, reference);
  return { placed, names: drawnNames(rec.texts), texts: rec.texts };
}
const strip = (s: string) => s.replace(/\s/g, "");
const drew = (f: ReturnType<typeof frame>, text: string) => f.names.some((n) => strip(n.text).includes(strip(text)));

/** The four corners of a placed name's box, on the canvas. */
function corners(p: Placed): Array<[number, number]> {
  const { x, y, hw, hh, c, n } = p.box;
  return [[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh]].map(([u, v]) => [x + u * c - v * n, y + u * n + v * c]);
}
/** Whether two boxes overlap by more than a hair, by separating axes on their corners. Written apart from the code under test. */
function overlap(a: Placed, b: Placed): boolean {
  const ca = corners(a), cb = corners(b);
  for (const p of [a, b]) {
    for (const [ax, ay] of [[p.box.c, p.box.n], [-p.box.n, p.box.c]]) {
      const pa = ca.map(([x, y]) => x * ax + y * ay), pb = cb.map(([x, y]) => x * ax + y * ay);
      if (Math.max(...pa) <= Math.min(...pb) + 1e-6 || Math.max(...pb) <= Math.min(...pa) + 1e-6) return false;
    }
  }
  return true;
}
const unit = ([lon, lat]: [number, number]) => [Math.cos(lat * RAD) * Math.cos(lon * RAD), Math.cos(lat * RAD) * Math.sin(lon * RAD), Math.sin(lat * RAD)];
const dot = (a: number[], b: number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
/** The angle on the sphere between a point and the middle of the view, in degrees. */
const fromMiddle = (v: View, lonlat: [number, number]) => Math.acos(Math.min(1, dot(unit(lonlat), unit([v.lon, v.lat])))) / RAD;

describe("labelsFor", () => {
  test("the fixture's shapes are small, so their rings go the right way round", () => {
    for (const f of features) expect(geoArea(f)).toBeLessThan(1);
  });

  test("an unnamed shape gets no label; the others are largest first", () => {
    const labels = fresh();
    expect(labels.map((l) => l.index)).not.toContain(UNNAMED);
    expect(labels.map((l) => l.index)).toEqual([BIG, STRIP, COLONY, TINY]);
  });

  test("every anchor and spare place lies inside its own shape, turned ones too, and a big shape has up to three anchors", () => {
    const labels = fresh();
    for (const l of labels) {
      expect(l.anchors.length).toBeGreaterThan(0);
      expect(l.anchors.length).toBeLessThanOrEqual(3);
      expect(l.spares.length).toBeLessThanOrEqual(LABEL.spares);
      for (const a of [...l.anchors, ...l.spares]) {
        expect(geoContains(features[l.index], a.lonlat), `${names[l.index].name} at ${a.lonlat}`).toBe(true);
        if (a.turn) expect(geoContains(features[l.index], a.turn.lonlat)).toBe(true);
      }
    }
    expect(labels.find((l) => l.index === BIG)!.anchors).toHaveLength(3);
    expect(labels.find((l) => l.index === BIG)!.spares.length).toBeGreaterThan(3);
  });

  test("the big square's name is level; the strip's is turned along it", () => {
    const labels = fresh();
    const big = labels.find((l) => l.index === BIG)!.anchors;
    expect(big.length).toBeGreaterThan(0);   // every() is true for an empty list
    expect(big.every((a) => a.turn === null)).toBe(true);
    expect(labels.find((l) => l.index === STRIP)!.anchors.some((a) => a.turn !== null)).toBe(true);
  });

  test("a thin box near 60 degrees north gets anchors only where d3 draws it: its edges are great circles, which bow north", () => {
    // From 15 W to 15 E the box's southern edge, drawn as a great circle, passes 60.86 N at 0 E, not 60 N; a place
    // found on the flat map at about 60.6 N, 0 E is in the sea south of the drawn shape.
    const thin = shape([box(-15, 60, 15, 61.2)], 0);
    expect(geoArea(thin)).toBeLessThan(1);
    expect(geoContains(thin, [0, 60.6])).toBe(false);
    const [l] = labelsFor([thin], [{ name: "Norland", ruler: null }], fixedMeasure);
    expect(l?.anchors.length).toBeGreaterThan(0);
    for (const a of l.anchors) {
      expect(geoContains(thin, a.lonlat), `anchor at ${a.lonlat}`).toBe(true);
      if (a.turn) expect(geoContains(thin, a.turn.lonlat), `turned anchor at ${a.turn.lonlat}`).toBe(true);
    }
  });

  test("a country is set in capitals; a dependency in its own case, with its ruler's short form as its tag", () => {
    const labels = fresh();
    const colony = labels.find((l) => l.index === COLONY)!;
    expect(colony.dependent).toBe(true);
    expect(colony.variants[0].text).toBe("Colonia");
    expect(colony.tag?.text).toBe("(Br.)");
    const chilea = labels.find((l) => l.index === STRIP)!;
    expect(chilea.dependent).toBe(false);
    expect(chilea.variants.map((v) => v.text)).toEqual(["CHILEA"]);   // nothing in it to shorten
    expect(chilea.tag).toBeNull();
  });

  test("occupied land names its occupier with occ. in the tag, in the occupier's short form", () => {
    const tagOf = (ruler: string) => labelsFor([features[COLONY]], [{ name: "Germany", ruler, occupied: true }], fixedMeasure)[0].tag?.text;
    expect(tagOf("Allied Powers")).toBe("(Allied occ.)");
    expect(tagOf("United States")).toBe("(U.S. occ.)");
    expect(tagOf("Soviet Union")).toBe("(U.S.S.R. occ.)");
    expect(tagOf("Germany")).toBe("(Ger. occ.)");
    const [l] = labelsFor([features[COLONY]], [{ name: "Germany", ruler: "Allied Powers", occupied: true }], fixedMeasure);
    expect(l.dependent).toBe(true);
    expect(l.variants[0].text).toBe("Germany");
    // a colony's tag is unchanged
    expect(labelsFor([features[COLONY]], [{ name: "Colonia", ruler: "Germany" }], fixedMeasure)[0].tag?.text).toBe("(Ger.)");
  });

  test("a ruler not in the table is printed in full", () => {
    const labels = labelsFor([features[COLONY]], [{ name: "Colonia", ruler: "Ruritania" }], fixedMeasure);
    expect(labels[0].tag?.text).toBe("(Ruritania)");
    // an occupier not in the table too, still with occ., and the name itself is unchanged
    const [occupied] = labelsFor([features[COLONY]], [{ name: "Colonia", ruler: "Ruritania", occupied: true }], fixedMeasure);
    expect(occupied.tag?.text).toBe("(Ruritania occ.)");
    expect(occupied.variants[0].text).toBe("Colonia");
    expect(occupied.dependent).toBe(true);
  });

  // The rulers and occupiers of the 1880 to 1944 rows (docs/1880-1944-plan.md, section 7): the reveal names a ruler by
  // its name on that day (polityNameAt in the data build's src/names.ts), so the keys are names, not polity ids.
  test("the 1880 to 1944 rulers and occupiers have printed short forms", () => {
    const tagOf = (ruler: string, occupied = false) =>
      labelsFor([features[COLONY]], [{ name: "Colonia", ruler, ...(occupied ? { occupied: true } : {}) }], fixedMeasure)[0].tag?.text;
    const colonies: Array<[string, string]> = [
      ["United Kingdom", "(Br.)"], ["France", "(Fr.)"], ["Germany", "(Ger.)"], ["Italy", "(It.)"], ["Belgium", "(Belg.)"],
      ["Portugal", "(Port.)"], ["Spain", "(Sp.)"], ["Netherlands", "(Neth.)"], ["United States", "(U.S.)"], ["Japan", "(Jap.)"],
      ["Ottoman Empire", "(Ott.)"], ["Russia", "(Russ.)"], ["Austria-Hungary", "(Aus.-Hung.)"], ["Egypt", "(Eg.)"],
      ["Vichy France", "(Fr.)"], ["Nationalist Spain", "(Sp.)"],
    ];
    for (const [ruler, tag] of colonies) expect(tagOf(ruler), ruler).toBe(tag);
    const occupiers: Array<[string, string]> = [
      ["Germany", "(Ger. occ.)"], ["Japan", "(Jap. occ.)"], ["Italy", "(It. occ.)"], ["Austria-Hungary", "(Aus.-Hung. occ.)"],
      ["Russia", "(Russ. occ.)"], ["Ottoman Empire", "(Ott. occ.)"], ["Bulgaria", "(Bulg. occ.)"], ["Romania", "(Rom. occ.)"],
      ["Hungary", "(Hung. occ.)"], ["Greece", "(Gr. occ.)"], ["Serbia", "(Serb. occ.)"], ["Montenegro", "(Mont. occ.)"],
      ["Yugoslavia", "(Yugo. occ.)"], ["Kingdom of Serbs, Croats and Slovenes", "(S.C.S. occ.)"], ["Soviet Union", "(U.S.S.R. occ.)"],
      ["Finland", "(Fin. occ.)"], ["Turkey", "(Turk. occ.)"], ["France", "(Fr. occ.)"], ["United Kingdom", "(Br. occ.)"],
      ["Allied Powers", "(Allied occ.)"],
    ];
    for (const [ruler, tag] of occupiers) expect(tagOf(ruler, true), ruler).toBe(tag);
  });

  test("every short form is shorter than its name and ends in a full stop, but Allied", () => {
    for (const [ruler, tag] of RULER_TAG) {
      expect(tag.length, ruler).toBeLessThan(ruler.length);
      if (ruler !== "Allied Powers") expect(tag.endsWith("."), ruler).toBe(true);
    }
  });

  test("a name of four long words has a shorter printed form that changes only the listed words", () => {
    const big = fresh().find((l) => l.index === BIG)!;
    expect(big.variants.map((v) => v.text)).toEqual(["NORTHERN DEMOCRATIC REPUBLIC ISLANDS", "NORTHERN DEM. REP. IS."]);
    const full = names[BIG].name!.split(" "), short = "Northern Dem. Rep. Is.".split(" ");
    full.forEach((w, i) => expect(short[i]).toBe(SHORT.get(w) ?? w));
    // the long name also has layouts on two and three lines, as a printed map stacks a long name
    expect(big.variants[0].layouts.map((l) => l.rows.length)).toEqual([1, 2, 3]);
  });
});

describe("drawLabels", () => {
  test("at 1x the tiny square's name is not drawn; zoomed to 4x on it, it is", () => {
    const labels = fresh();
    expect(drew(frame(labels, view(100.5, 0.5, 1)), "TINY")).toBe(false);
    expect(drew(frame(labels, view(100.5, 0.5, 4)), "TINY")).toBe(true);
  });

  test("a dependency's name is drawn in italic and lighter, with its tag when there is room", () => {
    const f = frame(fresh(), view(-75, -5, 4));
    const colony = f.names.find((n) => n.text.startsWith("Colonia"))!;
    expect(colony.text).toBe("Colonia(Br.)");
    expect(colony.calls.every((c) => c.font.startsWith("italic "))).toBe(true);
  });

  test("a Germany-sized occupied land at world zoom on a phone shows its name and its occupier", () => {
    // Germany is about 9 degrees of longitude by 8 of latitude, centred near 10 E, 51 N
    const germany = shape([box(6, 47.3, 15, 55)], 3, 1);
    const f = frame(labelsFor([germany], [{ name: "Germany", ruler: "Allied Powers", occupied: true }], fixedMeasure), view(10, 51, 1, sideFor(PHONE)));
    expect(f.names.map((n) => strip(n.text))).toEqual(["Germany(Alliedocc.)"]);
  });

  test("an occupied name shrunk to stay clear of the rim keeps its occupier", () => {
    // seen from 50 degrees east at 2x on a 1200 px canvas, the Germany-sized shape lies near the rim, so its name is set
    // smaller than its area asks (22 px) to stay out of the fade
    const germany = shape([box(6, 47.3, 15, 55)], 3, 1);
    const f = frame(labelsFor([germany], [{ name: "Germany", ruler: "Allied Powers", occupied: true }], fixedMeasure), view(50, 51, 2, 1200));
    expect(f.placed).toHaveLength(1);
    expect(f.placed[0].font).toBeLessThan(22);
    expect(f.placed[0].tagged).toBe(true);
    expect(f.names.map((n) => strip(n.text))).toEqual(["Germany(Alliedocc.)"]);
  });

  test("names are drawn where the placements say, each letter inside its own box", () => {
    // each view is centred near one shape, whose name must be among those drawn, so the test cannot pass on no names
    for (const [v, known] of [[view(-10, 15), BIG], [view(30, 0, 2), STRIP], [view(-75, -5, 4), COLONY]] as const) {
      const f = frame(fresh(), v);
      expect(f.placed.map((p) => p.index), names[known].name!).toContain(known);
      expect(f.names).toHaveLength(f.placed.length);
      for (const p of f.placed) {
        const drawn = f.names.find((n) => Math.abs(n.x - p.x) < 1e-6 && Math.abs(n.y - p.y) < 1e-6)!;
        expect(drawn, names[p.index].name!).toBeDefined();
        expect(drawn.angle).toBeCloseTo(p.angle, 6);
        for (const call of drawn.calls) {
          // the letter's origin, taken back into the box's own frame
          const dx = call.x - p.box.x, dy = call.y - p.box.y;
          expect(Math.abs(dx * p.box.c + dy * p.box.n)).toBeLessThanOrEqual(p.box.hw + 1e-6);
          expect(Math.abs(-dx * p.box.n + dy * p.box.c)).toBeLessThanOrEqual(p.box.hh + 1e-6);
        }
      }
    }
  });

  test.each([["desktop", 400], ["phone", sideFor(PHONE)]])("no two drawn names overlap, over a sweep of views (%s)", (_, size) => {
    let pairs = 0;
    for (const zoom of [1, 2, 4]) {
      const labels = fresh();
      for (let lon = -110; lon <= 110; lon += 2.5) {
        for (const lat of [-20, 0, 20]) {
          const { placed } = frame(labels, view(lon, lat, zoom, size));
          for (let i = 0; i < placed.length; i++) {
            for (let j = i + 1; j < placed.length; j++) {
              pairs++;
              expect(overlap(placed[i], placed[j]), `${names[placed[i].index].name} and ${names[placed[j].index].name} at ${lon}, ${lat}, ${zoom}x`).toBe(false);
            }
          }
        }
      }
    }
    expect(pairs).toBeGreaterThan(100);   // the sweep did put names side by side
  });

  test.each([["desktop", 400], ["phone", sideFor(PHONE)]])("small neighbours' names never overlap: one gives way (%s)", (_, size) => {
    let pairs = 0, crowded = 0;
    for (const zoom of [1, 1.5, 2, 3, 4]) {
      const labels = labelsFor(cluster, clusterNames, fixedMeasure);
      for (let lon = 0; lon <= 16; lon += 1) {
        const { placed } = frame(labels, view(lon, 4, zoom, size));
        if (placed.length < labels.length) crowded++;
        for (let i = 0; i < placed.length; i++) {
          for (let j = i + 1; j < placed.length; j++) {
            pairs++;
            expect(overlap(placed[i], placed[j]), `${clusterNames[placed[i].index].name} and ${clusterNames[placed[j].index].name} at ${lon}, ${zoom}x`).toBe(false);
          }
        }
      }
    }
    expect(pairs).toBeGreaterThan(200);
    expect(crowded).toBeGreaterThan(0);   // some names did have to wait for a closer zoom
  });

  test.each([["desktop", 400], ["phone", sideFor(PHONE)]])("a name whose places are on the far side is not drawn, and no name is set on the far side (%s)", (_, size) => {
    const labels = fresh();
    const behind = frame(labels, view(170, -15, 1, size));   // the big square's middle is near the antipode
    expect(drew(behind, "NORTHERN")).toBe(false);
    expect(drew(behind, "NORTHERN DEM.")).toBe(false);
    // and the same name is drawn from its own side, so the checks above cannot pass by drawing nothing at all
    expect(drew(frame(labels, view(-10, 15, 1, size)), "NORTHERN")).toBe(true);
    let seen = 0;
    for (let lon = -180; lon < 180; lon += 5) {
      const v = view(lon, 10, 1, size);
      for (const p of frame(labels, v).placed) {
        seen++;
        const l = labels.find((x) => x.index === p.index)!;
        const a = [...l.anchors, ...l.spares][p.place];
        const where = p.turned ? a.turn!.lonlat : a.lonlat;
        expect(fromMiddle(v, where), `${names[p.index].name} from ${lon}`).toBeLessThan(90);
      }
    }
    expect(seen).toBeGreaterThan(50);   // the sweep did place names (measured: 76 and 77 over its 72 views)
  });

  test("the strip's name lies along it and is never upside down, from any view", () => {
    const labels = fresh();
    let seen = 0;
    for (let lat = -60; lat <= 60; lat += 10) {
      for (let lon = -30; lon <= 110; lon += 0.5) {
        const p = frame(labels, view(lon, lat, 2)).placed.find((x) => x.index === STRIP);
        if (!p) continue;
        seen++;
        expect(p.turned).toBe(true);
        // the prototype's rule: a turned name reads from -135 to 45 degrees, and keeps its way up to 20 degrees past
        // either end so a small drag cannot flip it; anything else is upside down
        expect(p.angle, `from ${lon}, ${lat}`).toBeGreaterThan(-155);
        expect(p.angle, `from ${lon}, ${lat}`).toBeLessThanOrEqual(65);
        expect(Math.abs(p.angle)).toBeGreaterThan(45);   // along a strip that runs north and south
      }
    }
    expect(seen).toBeGreaterThan(500);
  });

  /**
   * A label for `name` whose places are made by hand: each at a longitude on the equator, with room for the name's
   * one-line layout at `px` pixels on a globe of radius r, and height for it at `tallPx`. The rest is labelsFor's.
   */
  function handmade(name: string, r: number, places: Array<{ lon: number; px: number; tallPx: number }>): Label {
    const [l] = labelsFor([features[TINY]], [{ name, ruler: null }], fixedMeasure);
    const lay = l.variants[0].layouts[0];
    l.anchors = places.map(({ lon, px, tallPx }): Place => ({ lonlat: [lon, 0], vec: unitOf([lon, 0]), room: (px * lay.w1) / r, tall: (tallPx * lay.h1) / r, turn: null }));
    l.size = 1;   // a big country, so the size its area asks for is never what limits the name
    l.biggest = Math.max(...places.map((p) => Math.min(p.px, p.tallPx))) / r;
    return l;
  }

  test("a name that fits a place only under the floor is not taken as fitting there, though its size rounds up to it", () => {
    // In the middle the name fits at 7.8 px, just under the 8 px floor; 25 degrees out it fits at 9 px. Only the
    // second holds it inside its land, so it wins, though the first is nearer the middle.
    const v = view(0, 0), r = radiusOf(v);
    const l = handmade("Tiny", r, [{ lon: 0, px: 7.8, tallPx: 50 }, { lon: 25, px: 9, tallPx: 50 }]);
    const placed = frame([l], v).placed;
    expect(placed).toHaveLength(1);
    expect(placed[0].place).toBe(1);
    expect(placed[0].font).toBe(9);
  });

  test("near the rim, a full name too wide to show tries its short form before the place is given up", () => {
    // "DEMOCRATIC LAND" fits its place at 8.5 px, "DEM. LAND" at 14 px; the height keeps both on one line.
    const v = view(0, 0), r = radiusOf(v);
    const at = (lon: number) => frame([handmade("Democratic Land", r, [{ lon, px: 8.5, tallPx: 14 }])], v).placed;
    // 54 degrees out the full name reaches past the rim even at the 8 px floor; the short one, at 8 px, does not
    const rim = at(54);
    expect(rim.map((p) => p.text)).toEqual(["DEM. LAND"]);
    expect(rim[0].font).toBe(LABEL.floor[0]);
    // nearer the middle the full name fits and is kept first
    expect(at(30).map((p) => p.text)).toEqual(["DEMOCRATIC LAND"]);
  });

  // "Well in view": one of its places within 45 degrees of the view's middle, that is within 71% of the radius from
  // the disc's middle. Further out the prototype's rule applies: a name whose box would reach past 85% of the radius
  // shrinks, then fades, and the big square's places near its edges have only 3 degrees of height, so its name there
  // is small and stacked on three lines and reaches the rim from about 48 degrees out.
  test("turning in half-degree steps, the big square's name is drawn whenever one of its places is well in view, and moves only a few times", () => {
    const labels = fresh();
    const big = labels.find((l) => l.index === BIG)!;
    let inView = 0, changes = 0, last: number | null = null;
    const missed: number[] = [];
    for (let lon = -110; lon <= 90; lon += 0.5) {
      const v = view(lon, 15);
      const p = frame(labels, v).placed.find((x) => x.index === BIG);
      if (big.anchors.some((a) => fromMiddle(v, a.lonlat) < 45)) {
        inView++;
        if (!p) missed.push(lon);
      }
      if (p) {
        if (last !== null && p.place !== last) changes++;
        last = p.place;
      }
    }
    expect(inView).toBeGreaterThan(200);
    expect(missed).toEqual([]);
    expect(changes).toBe(2);   // measured: once from each end place to the middle one and on to the other end
  });

  test("a name fades only past 85% of the radius, and is drawn in full inside it", () => {
    const labels = fresh();
    let faded = 0;
    for (let lon = 41; lon >= -60; lon -= 0.5) {
      const v = view(lon, -5);
      const p = frame(labels, v).placed.find((x) => x.index === STRIP);
      if (!p) continue;
      // how far the name's farthest corner reaches, as a share of the disc's radius (the prototype's measure)
      const half = v.size / 2, b = p.box.aabb;
      const reach = Math.hypot(Math.max(Math.abs(b[0] - half), Math.abs(b[2] - half)), Math.max(Math.abs(b[1] - half), Math.abs(b[3] - half))) / radiusOf(v);
      if (p.alpha < 1) {
        faded++;
        expect(reach).toBeGreaterThan(0.85);
        expect(p.alpha).toBeGreaterThanOrEqual(LABEL.faint);
      } else expect(reach).toBeLessThanOrEqual(0.85 + 1e-9);
    }
    expect(faded).toBeGreaterThan(0);
  });

  // Peter's phone test, 9 December 2026: a name near the rim (PEOPLE'S REPUBLIC OF CHINA) faded until it could not be
  // read. A name in the fade is drawn no fainter than LABEL.faint, and one that would reach past the rim not at all.
  // Readable is taken here as at least half opaque, apart from LABEL.faint, so lowering the floor fails the test.
  test.each([["desktop", 400], ["phone", sideFor(PHONE)]])("turning the globe right round, no name is ever drawn fainter than readable (%s)", (_, size) => {
    const labels = fresh();
    let faintest = 1;
    for (let lon = -180; lon < 180; lon += 2) {
      for (const lat of [-30, 0, 30]) {
        const v = view(lon, lat, 1, size), half = v.size / 2;
        for (const p of frame(labels, v).placed) {
          faintest = Math.min(faintest, p.alpha);
          // its box reaches no further than the rim
          const b = p.box.aabb;
          expect(Math.hypot(Math.max(Math.abs(b[0] - half), Math.abs(b[2] - half)), Math.max(Math.abs(b[1] - half), Math.abs(b[3] - half)))).toBeLessThan(radiusOf(v));
        }
      }
    }
    expect(faintest).toBeGreaterThanOrEqual(0.5);
    expect(faintest).toBeGreaterThanOrEqual(LABEL.faint);
    // names were drawn deep in the fade, near the rim, so the floor was reached for
    expect(faintest).toBeLessThan(0.7);
  });
});

// Peter's decision, 2 December 2026: on a globe smaller than the prototype's reference one, names shrink with it.
describe("names follow the globe's size", () => {
  test("scaledFont: the prototype's size at the reference radius and above, in proportion below it, never under 9 px", () => {
    expect(REFERENCE_RADIUS).toBe(277);
    expect(scaledFont(22, REFERENCE_RADIUS)).toBe(22);
    expect(scaledFont(22, 2 * REFERENCE_RADIUS)).toBe(22);
    expect(scaledFont(22, REFERENCE_RADIUS / 2)).toBe(11);
    expect(scaledFont(14, REFERENCE_RADIUS / 2)).toBe(9);
    expect(scaledFont(8.5, REFERENCE_RADIUS / 2)).toBe(8.5);   // already under 9: the prototype's own small sizes stay
    expect(scaledFont(LABEL.floor[0], 10)).toBe(LABEL.floor[0]);
  });

  test("at the reference radius every name is drawn exactly as the prototype draws it", () => {
    expect(radiusOf(view(0, 0, 1, sideFor(REFERENCE_RADIUS)))).toBe(REFERENCE_RADIUS);
    for (const v of [view(-10, 15, 1, sideFor(REFERENCE_RADIUS)), view(40, 0, 1, sideFor(REFERENCE_RADIUS)), view(-75, -5, 2, sideFor(REFERENCE_RADIUS))]) {
      const ours = frame(fresh(), v), prototype = frame(fresh(), v, null);
      expect(ours.texts).toEqual(prototype.texts);
      expect(ours.placed.length).toBeGreaterThan(0);
    }
  });

  test("at half the reference radius the largest name is smaller, and no name the shrink touched is under 9 px", () => {
    const at = (r: number) => frame(fresh(), view(-10, 15, 1, sideFor(r)));
    const full = at(REFERENCE_RADIUS), half = at(REFERENCE_RADIUS / 2);
    const largest = (f: typeof full) => Math.max(...f.placed.map((p) => p.font));
    expect(largest(full)).toBeGreaterThan(9);
    expect(largest(half)).toBeLessThan(largest(full));
    for (const p of half.placed) {
      // the floor (8 px capitals, 8.5 px italic, on a globe this small) is the least any name gets, as before
      expect(p.font).toBeGreaterThanOrEqual(LABEL.floor[0]);
      // what the prototype would have set at this radius, and what the shrink made of it
      const unscaled = frame(fresh(), view(-10, 15, 1, sideFor(REFERENCE_RADIUS / 2)), null).placed.find((q) => q.index === p.index);
      if (unscaled && unscaled.font >= 9) expect(p.font).toBeGreaterThanOrEqual(9);
    }
    expect(half.placed.find((p) => p.index === BIG)!.font).toBeGreaterThanOrEqual(9);
  });

  // Peter's report, 5 December 2026: beside a 22 px China, Nepal, Bhutan and Laos were set at 7 px and hard to read,
  // on a desktop's big globe most of all. No name is set under 8 px (8.5 px italic) on a phone's globe, nor under 9 px
  // (9.5 px italic) on one bigger than the reference globe, at any zoom; a name with no room at that size gives way.
  test.each([["phone", PHONE, 8, 8.5], ["desktop", 466, 9, 9.5]])("no name is set under the floor for its globe, at any zoom (%s, radius %f)", (_, radius, caps, italic) => {
    expect(floorOf(false, radius)).toBe(caps);
    expect(floorOf(true, radius)).toBe(italic);
    let drawn = 0, atFloor = 0;
    for (const [shapes, list] of [[features, names], [cluster, clusterNames]] as const) {
      for (let lon = -100; lon <= 120; lon += 20) {
        for (const lat of [-20, 0, 20, 40]) {
          const labels = labelsFor(shapes, list, fixedMeasure);
          for (const zoom of [1, Math.SQRT2, 2, 2 * Math.SQRT2, 4]) {
            for (const p of frame(labels, view(lon, lat, zoom, sideFor(radius))).placed) {
              const dependent = labels.find((l) => l.index === p.index)!.dependent;
              expect(p.font, `${list[p.index].name} at ${lon}, ${lat}, ${zoom.toFixed(2)}x`).toBeGreaterThanOrEqual(dependent ? italic : caps);
              drawn++;
              if (p.font === (dependent ? italic : caps)) atFloor++;
            }
          }
        }
      }
    }
    expect(drawn).toBeGreaterThan(200);
    expect(atFloor).toBeGreaterThan(0);   // small names were drawn, at the floor itself
  });
});

// Peter's report, 4 December 2026: zooming in, names he had been reading vanished, and names changed size and moved a
// lot from one zoom to the next. Zooming in must only ever add names, and a name grows slowly and in a few steps.
describe("zooming in", () => {
  /** The zooms of a pinch from 1x to 4x, in steps of a sixteenth of a doubling, and of the + button, in half doublings. */
  const pinch = Array.from({ length: 33 }, (_, k) => 2 ** (k / 16));
  const presses = [1, Math.SQRT2, 2, 2 * Math.SQRT2, 4];

  /** Whether one of a label's places lies well inside the visible disc: within 60% of its radius from the middle. */
  function wellInView(l: Label, v: View): boolean {
    const projection = projectionFor(v), half = v.size / 2, rim = Math.min(radiusOf(v), half - 2);
    return l.anchors.some((a) => {
      const p = projection(a.lonlat);
      return p !== null && Math.hypot(p[0] - half, p[1] - half) < 0.6 * rim;
    });
  }

  test.each([["desktop", 400, "pinch"], ["phone", sideFor(PHONE), "pinch"], ["desktop", 400, "+ button"], ["phone", sideFor(PHONE), "+ button"]])(
    "over the small neighbours, a name once drawn stays drawn while one of its places is well in view (%s, %i px, %s)",
    (_, size, how) => {
      const zooms = how === "pinch" ? pinch : presses;
      const lost: string[] = [];
      let kept = 0;
      for (let lon = 0; lon <= 16; lon += 2) {
        for (const lat of [0, 4, 8, 20]) {
          const labels = labelsFor(cluster, clusterNames, fixedMeasure);
          let before = new Set<number>();
          for (const zoom of zooms) {
            const v = view(lon, lat, zoom, size);
            const now = new Set(frame(labels, v).placed.map((p) => p.index));
            for (const i of before) {
              if (now.has(i)) kept++;
              else if (wellInView(labels.find((l) => l.index === i)!, v)) lost.push(`${clusterNames[i].name} at ${lon}, ${lat}, ${zoom.toFixed(2)}x`);
            }
            before = now;
          }
        }
      }
      expect(lost).toEqual([]);
      expect(kept).toBeGreaterThan(100);   // names were drawn and carried from zoom to zoom
    },
  );

  // An 8-degree country with a short name, on its own at the middle of the view: its name's size is what its area asks
  // for (or the largest size), never limited by the room inside it.
  const midland = () => labelsFor([shape([box(10, 0, 18, 8)], 0)], [{ name: "Mid", ruler: null }], fixedMeasure);

  // Each case's country is sized so its name at 1x is above the floor and below the largest size, so a name growing
  // with the zoom itself (LABEL.grow 1) would fail the bound at 2x: on the desktop canvas the 8-degree Mid, on the
  // phone, whose shrink sets names smaller, a 16-degree one (9 px at 1x; 14 px at 2x if it grew with the zoom).
  test.each([["desktop", 800, 8], ["phone", sideFor(PHONE), 16]])("a name grows with the square root of the zoom, not the zoom itself (%s)", (_, size, side) => {
    const labels = labelsFor([shape([box(10, 0, 10 + side, side)], 0)], [{ name: "Mid", ruler: null }], fixedMeasure);
    const font = (zoom: number) => frame(labels, view(10 + side / 2, side / 2, zoom, size)).placed[0].font;
    const one = font(1);
    expect(one).toBeGreaterThan(LABEL.floor[0]);
    expect(one).toBeLessThan(LABEL.max);
    for (const zoom of [2, 4]) {
      expect(font(zoom), `${zoom}x`).toBeGreaterThanOrEqual(one);
      expect(font(zoom) / one, `${zoom}x`).toBeLessThanOrEqual(1.05 * Math.sqrt(zoom));
    }
  });

  test.each([["desktop", 800], ["phone", sideFor(PHONE)]])("over a pinch a name takes only the set sizes, never shrinks, and changes only a few times (%s)", (_, size) => {
    const labels = midland();
    const fonts = pinch.map((zoom) => frame(labels, view(14, 4, zoom, size)).placed[0].font);
    for (const f of fonts) expect(LABEL.sizes).toContain(f);
    for (let k = 1; k < fonts.length; k++) expect(fonts[k]).toBeGreaterThanOrEqual(fonts[k - 1]);
    expect(new Set(fonts).size).toBeLessThanOrEqual(6);
  });

  test.each([["desktop", 400], ["phone", sideFor(PHONE)]])("zoomed in on one corner of a big country, its name is set on the part in view (%s)", (_, size) => {
    // the big square runs from 40 W to 20 E and 10 S to 40 N; at 4x only about 15 degrees round the middle are seen,
    // and none of its three usual places is among them
    for (const [lon, lat] of [[-36, -6], [16, 36], [16, 20], [-36, 12]]) {
      const labels = fresh(), v = view(lon, lat, 4, size);
      const big = labels.find((l) => l.index === BIG)!;
      expect(big.anchors.some((a) => fromMiddle(v, a.lonlat) < 20), `${lon}, ${lat}`).toBe(false);
      const p = frame(labels, v).placed.find((x) => x.index === BIG);
      expect(p, `${lon}, ${lat}`).toBeDefined();
      expect(p!.alpha).toBe(1);
    }
  });

  test("a zoom held at a size's threshold, moving by a hair either way, does not make the name flip between two sizes", () => {
    const labels = midland(), size = 800;
    const font = (zoom: number) => frame(labels, view(14, 4, zoom, size)).placed[0].font;
    // find the zoom where the name first steps up, coming from 1x
    let zoom = 1;
    const first = font(zoom);
    while (font(zoom) === first && zoom < 4) zoom *= 1.002;
    const stepped = font(zoom);
    expect(stepped, "the name steps up somewhere between 1x and 4x").toBeGreaterThan(first);
    const seen = new Set<number>();
    for (let k = 0; k < 20; k++) seen.add(font(zoom * (k % 2 ? 0.99 : 1.01)));
    // either size may be shown while the zoom wavers, but only one of them: it does not change frame by frame
    expect(seen.size).toBe(1);
    expect([first, stepped]).toContain([...seen][0]);
  });
});

test("projection sanity: the view's middle projects to the canvas middle", () => {
  const v = view(-10, 15);
  const [x, y] = projectionFor(v)([-10, 15])!;
  expect(x).toBeCloseTo(200, 0);
  expect(y).toBeCloseTo(200, 0);
});
