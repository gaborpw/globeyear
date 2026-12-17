// The words the iPhone app (mobile/) shares with the site: the credits, which both must give whole, and How to play,
// which in the app drops the web address and says how a streak comes over from the site.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, expect, test } from "vitest";
import { CreditsText } from "../src/components/CreditsText";
import { HowToPlay } from "../src/components/HowToPlay";
import { device, setDevice } from "../src/lib/device";

const web = device();
afterEach(() => setDevice(web));

/** What an element reads as: its markup with the tags dropped and the entities put back. */
function words(element: Parameters<typeof renderToStaticMarkup>[0]): string {
  return renderToStaticMarkup(element)
    .replace(/<[^>]*>/g, "")
    .replaceAll("&quot;", '"')
    .replaceAll("&#x27;", "'")
    .replaceAll("&amp;", "&");
}

// CLIOPATRIA_CREDIT in the data build (src/compile-eras.ts at the root), which this folder's own build cannot import
const CREDIT =
  'Borders before 1880: Cliopatria v0.2.2, Seshat Global History Databank (Bennett et al., "Cliopatria - A geospatial database of world-wide political entities from 3400BCE to 2024CE", Scientific Data 12, 247, 2025, doi:10.1038/s41597-025-04516-9), CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/), https://github.com/Seshat-Global-History-Databank/cliopatria. Changed by Globeyear: clipped to Natural Earth\'s coastline, simplified, recoloured (colonies in their empire\'s colour), with some names corrected, and grouped into maps; land with no recorded polity drawn from Natural Earth (public domain).';

const BRING_STREAK = "Already play on globeyear.com? Sign in there first, then here, and your streak comes with you.";

test("the credits carry the older eras' credit whole, and the modern era's first year", () => {
  const text = words(createElement(CreditsText, { firstYear: 1880 }));
  expect(text).toContain(CREDIT);
  expect(text).toContain("Every border from 1880 to today");
  expect(text).toContain("From 1880 to 1944 the map shows who held most of each country");
});

test("data from 1945 has no line on the years before it", () => {
  const text = words(createElement(CreditsText, { firstYear: 1945 }));
  expect(text).toContain("Every border from 1945 to today");
  expect(text).not.toContain("OpenHistoricalMap");
});

const howTo = (allEras: boolean) => words(createElement(HowToPlay, { open: true, onClose: () => {}, fiveMaps: true, olderEras: true, allEras }));

test("on the site How to play gives the Modern daily's address, and nothing on bringing a streak", () => {
  expect(howTo(true)).toContain("The Modern daily, with your streak, is under Change era, at globeyear.com/era/modern.");
  expect(howTo(true)).not.toContain(BRING_STREAK);
  expect(howTo(false)).not.toContain(BRING_STREAK);
});

test("in the app How to play drops the address and says how to bring a streak", () => {
  setDevice({ ...web, kind: "app" });
  expect(howTo(true)).toContain("The Modern daily, with your streak, is under Change era.");
  expect(howTo(true)).not.toContain("globeyear.com/era/modern");
  expect(howTo(true)).toContain(BRING_STREAK);
  expect(howTo(false)).toContain(BRING_STREAK);
});
