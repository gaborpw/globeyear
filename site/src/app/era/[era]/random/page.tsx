// An older era's random rounds: a new random puzzle of the era every time the page opens, and every time "Play a random
// year" is pressed on it. One page per era built ahead; any other name is not found.
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { AccountSlot } from "@/components/AccountButton";
import { Round } from "@/components/Round";
import { ERA_NAMES, OLDER_ERAS, isOlderEra } from "@/game/eras";
import { pageMetadata } from "@/lib/page-metadata";

export function generateStaticParams() {
  return OLDER_ERAS.map((era) => ({ era }));
}

export async function generateMetadata({ params }: PageProps<"/era/[era]/random">): Promise<Metadata> {
  const { era } = await params;
  return isOlderEra(era) ? pageMetadata({ title: `Globeyear, ${ERA_NAMES[era].toLowerCase()} random year`, path: `/era/${era}/random` }) : {};
}

export default async function EraRandom({ params }: PageProps<"/era/[era]/random">) {
  const { era } = await params;
  if (!isOlderEra(era)) notFound();
  return <Round key={era} kind="random" era={era} account={<AccountSlot />} />;
}
