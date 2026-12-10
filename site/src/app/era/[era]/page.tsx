// An era's daily: /era/modern (the modern daily's own address, docs/all-eras-daily.md, section 5; the home page plays it
// too until the All eras daily takes the home page), /era/classical-ancient, /era/medieval and /era/early-modern, one
// page per era built ahead. Like the home page, the HTML holds no puzzle: the round asks the API for the era's puzzle
// of the day from the browser. Any other name is not found. When the data has no such era, the round says so.
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { AccountSlot } from "@/components/AccountButton";
import { Round } from "@/components/Round";
import { ERAS, ERA_NAMES, isEra } from "@/game/eras";
import { pageMetadata } from "@/lib/page-metadata";

export function generateStaticParams() {
  return ERAS.map((era) => ({ era }));
}

export async function generateMetadata({ params }: PageProps<"/era/[era]">): Promise<Metadata> {
  const { era } = await params;
  return isEra(era) ? pageMetadata({ title: `Globeyear, ${ERA_NAMES[era].toLowerCase()} daily`, path: `/era/${era}` }) : {};
}

export default async function EraDaily({ params }: PageProps<"/era/[era]">) {
  const { era } = await params;
  if (!isEra(era)) notFound();
  return <Round key={era} kind="daily" era={era} account={<AccountSlot />} />;
}
