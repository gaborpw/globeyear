// The globe on its own, for building and testing it (Task 8): the newest map, a palette switch, and the name of a
// tapped country. A development page (src/server/devpages.ts): it answers only in `next dev` or when
// GLOBEYEAR_DEV_PAGES is "1" (the browser tests), and otherwise shows the not-found page and sends no map.
//
// The view can be set in the address, for the tests and screenshots: /dev/globe?lon=0&lat=0 (degrees). It starts
// over Europe and Africa (15 E, 20 N). The page never holds the map's id, years or clues: newestMap() returns
// only the play file and the names.
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { devPagesOn, newestMap } from "@/server/devpages";
import { DevGlobe } from "./DevGlobe";

export const metadata: Metadata = {
  title: "Globe (development page)",
  robots: { index: false, follow: false },
};

/** A number from the address, kept between lo and hi, or the fallback when it is missing or not a number. */
function numberIn(value: string | string[] | undefined, lo: number, hi: number, fallback: number): number {
  const n = typeof value === "string" && value.trim() !== "" ? Number(value) : NaN;
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : fallback;
}

async function Loaded({ searchParams }: { searchParams: PageProps<"/dev/globe">["searchParams"] }) {
  // Decided per request, never when the site is built, so one build serves the tests with the page and players without it.
  await connection();
  if (!devPagesOn()) notFound();
  const query = await searchParams;
  const view = { lon: numberIn(query.lon, -180, 180, 15), lat: numberIn(query.lat, -88, 88, 20) };
  const { map, names } = await newestMap();
  return <DevGlobe mapText={map} names={names} view={view} />;
}

export default function Page({ searchParams }: PageProps<"/dev/globe">) {
  return (
    <Suspense fallback={<p>Loading the globe.</p>}>
      <Loaded searchParams={searchParams} />
    </Suspense>
  );
}
