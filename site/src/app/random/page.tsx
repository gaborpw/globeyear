// A random year: a new random puzzle every time the page opens, and every time "Play a random year" is pressed on it.
// Like the home page, the HTML holds no puzzle: the round posts for a new one from the browser.
import type { Metadata } from "next";
import { Round } from "@/components/Round";

export const metadata: Metadata = {
  title: "Globeyear, random year",
};

export default function RandomYear() {
  return <Round kind="random" />;
}
