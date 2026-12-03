// Credits (Task 11 of the site plan): the sources of the borders and their licences, and the rules the border data
// follows (design section 8 and docs/data-build-rulings.md), in plain words. The facts about the sources are the root
// README's "Sources and licences"; the links are the ones it gives, and Natural Earth's terms-of-use page (opened on
// 2 December 2026). The repository is private for now, so nothing here links to it.
import type { Metadata } from "next";
import Link from "next/link";
import { PageColours } from "@/components/PageColours";

export const metadata: Metadata = {
  title: "Credits · Globeyear",
  description: "Where Globeyear's borders come from, their licences, and the rules they follow.",
};

export default function Credits() {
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
          educational and commercial use, with no permission or credit needed. Every border from 1945 to today is
          built by joining its countries and provinces.
        </li>
        <li>
          <a href="https://github.com/aourednik/historical-basemaps">historical-basemaps</a>, by A. Ourednik, is
          licensed under GPL-3.0. It is used only for the eras before 1880, which are not in the game yet: the maps you
          play today use none of it.
        </li>
      </ul>
      <p>The border data and the code that builds it will be published under GPL-3.0.</p>

      <h2>How the borders are drawn</h2>
      <ul>
        <li>The map shows recognised borders, not front lines.</li>
        <li>
          Wartime occupations are not drawn: an occupied country is still shown as itself. Germany from 1945 to 1949
          and Korea from 1945 to 1948 are the exceptions, since neither had a state of its own then.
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
