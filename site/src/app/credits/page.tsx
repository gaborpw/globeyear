// Credits (Task 11 of the site plan): the sources of the borders and their licences, and the rules the border data
// follows (design section 8 and docs/data-build-rulings.md), in plain words. The facts about the sources are the root
// README's "Sources and licences"; the links are the ones it gives, and Natural Earth's terms-of-use page (opened on
// 2 December 2026). The repository is private for now, so nothing here links to it.
// The older eras' borders come from Cliopatria (CC BY 4.0). Its credit line is CLIOPATRIA_CREDIT in the data build
// (src/compile-eras.ts at the root of the repository), word for word, so the page and the data release say the same:
// Cliopatria's licence (CC BY 4.0, its LICENSE.md) asks for appropriate credit to the authors and the source, a link
// to the licence and a note of the changes made, which that line gives; Cliopatria asks for no wording of its own.
// Its addresses are links.
// The modern era's first year is the data index's (src/lib/credits.ts): "from 1945" in today's data, "from 1880" once
// the 1880 to 1944 rows are released, with a line on how those years are drawn (docs/1880-1944-plan.md, sections 5
// and 7). The index is read when the page is built, from the same data/ the image serves (site/Dockerfile).
import type { Metadata } from "next";
import Link from "next/link";
import { PageColours } from "@/components/PageColours";
import { RECOGNISED_FROM, creditsFor } from "@/lib/credits";
import { loadCatalogue } from "@/server/catalogue";

export const metadata: Metadata = {
  title: "Credits · Globeyear",
  description: "Where Globeyear's borders come from, their licences, and the rules they follow.",
};

export default function Credits() {
  const { firstYear, before } = creditsFor(loadCatalogue().firstYear);
  return (
    <main className="plain">
      <PageColours />
      <p className="plain-home">
        <Link href="/" prefetch={false}>Globeyear</Link>
      </p>
      <h1>Credits</h1>
      <p className="plain-lead">Borders are approximate, drawn for world scale.</p>
      <p>
        Some small islands are drawn smaller than they are, and a few of the smallest places are not drawn at all.
      </p>

      <h2>Sources and licences</h2>
      <ul>
        <li>
          <a href="https://www.naturalearthdata.com/">Natural Earth</a>, version 5.1.2, is in the public domain. Its{" "}
          <a href="https://www.naturalearthdata.com/about/terms-of-use/">terms of use</a> make it free for personal,
          educational and commercial use, with no permission or credit needed. Every border from {firstYear} to today
          is built by joining its countries and provinces
          {before ? ", cut along older borders where they do not follow them" : ""}.
        </li>
        {before ? (
          <li>
            Some borders of {before.from} to {before.to} follow lines from{" "}
            <a href="https://www.openhistoricalmap.org/">OpenHistoricalMap</a> contributors, dedicated to the public
            domain (<a href="https://creativecommons.org/publicdomain/zero/1.0/">CC0 1.0</a>); the other lines are
            traced from public-domain maps and treaty texts.
          </li>
        ) : null}
        <li>
          Borders before 1880: Cliopatria v0.2.2, Seshat Global History Databank (Bennett et al., &quot;Cliopatria - A
          geospatial database of world-wide political entities from 3400BCE to 2024CE&quot;, Scientific Data 12, 247,
          2025, doi:10.1038/s41597-025-04516-9), CC BY 4.0 (
          <a href="https://creativecommons.org/licenses/by/4.0/">https://creativecommons.org/licenses/by/4.0/</a>),{" "}
          <a href="https://github.com/Seshat-Global-History-Databank/cliopatria">
            https://github.com/Seshat-Global-History-Databank/cliopatria
          </a>
          . Changed by Globeyear: clipped to Natural Earth&apos;s coastline, simplified, recoloured (colonies in their
          empire&apos;s colour) and grouped into maps; land with no recorded polity drawn from Natural Earth (public
          domain).
        </li>
      </ul>
      <p>The border data and the code that builds it are not published, so that every puzzle&apos;s answer stays secret.</p>

      <h2>How the borders are drawn</h2>
      <ul>
        {before ? (
          <li>
            From {before.from} to {before.to} the map shows who held most of each country on 31 December of the year,
            occupations included: occupied land keeps its own name, with its occupier in brackets, such as Norway (Ger.
            occ.), in a lighter tint of the occupier&apos;s colour. The dates of those years are approximate in places.
          </li>
        ) : null}
        <li>{before ? `From ${RECOGNISED_FROM} the map` : "The map"} shows recognised borders, not front lines.</li>
        <li>
          {before ? `From ${RECOGNISED_FROM}, wartime` : "Wartime"} occupations are not drawn: an occupied country is
          still shown as itself. The Allied occupations after
          the Second World War are the exception, and so are the wartime occupations that ran on past 1944: Libya,
          Eritrea and Italian Somaliland stay British-occupied to 1947, and Japan&apos;s former Pacific mandate American-occupied to 1947. Germany to 1949, Austria to 1955 and Japan to 1952 are each one shape
          with its own name and the occupier in brackets, such as Germany (Allied occ.), drawn in a lighter tint of its
          own colour. Korea to 1948 is drawn in its two zones, Korea (U.S. occ.) and Korea (U.S.S.R. occ.), in a lighter
          tint of each occupier&apos;s colour. The zones of Germany and Austria are not drawn.
        </li>
        <li>
          Disputed territories follow the source for that period. A place that broke away and runs itself is drawn on
          its own from the date it separated in fact. The game takes no position on any dispute.
        </li>
        <li>
          A colony, protectorate, mandate or other dependency is drawn in a lighter tint of its ruler&apos;s colour,
          with the ruler in brackets after its name when there is room. Self-governing dominions, puppet states and
          satellite states get their own colour.
        </li>
        <li>Names are the common English name of the time, such as Burma, Zaire or Transjordan.</li>
        <li>
          Before 1880 the maps show the states Cliopatria records, and land where it records none is drawn plain. A
          colony takes a lighter tint of its empire&apos;s colour there too.
        </li>
        <li>
          A change too small to see at globe scale does not make a new puzzle: land under 3,000 square kilometres is
          left out when one year&apos;s map is told from another, so Hong Kong&apos;s return to China in 1997 does not
          start a new map.
        </li>
      </ul>

      <p className="plain-back">
        <Link href="/" prefetch={false}>Play today&apos;s puzzle</Link>
      </p>
    </main>
  );
}
