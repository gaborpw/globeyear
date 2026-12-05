// Random sets on the page (docs/five-map-daily.md, section 5, "Random sets"; Peter, 5 December 2026: "I just want the
// base game to have 5 guesses that then shows your total score and average"). A set is five random maps of one era,
// played in order as a five-map day is; its card shows what a day card shows of its maps (daySummary in
// src/game/day.ts: the five scores, their total out of 500 and their average, which the server's stats use too).
// Pure, so the words are tested on their own (test/set.test.ts).
import { DAY_MAPS } from "./day";

/** The maps in a random set: as many as a five-map day's (DAY_MAPS). */
export const SET_MAPS = DAY_MAPS;

/** The round's name on the era line, beside "Map 3 of 5": "Random set". */
export const SET_LABEL = "Random set";

/** The reveal's main button after a set's fifth map, which shows the set card. */
export const SEE_SET = "See your set";
