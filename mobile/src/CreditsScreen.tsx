// Credits inside the app: the older eras' licence asks for credit where their borders are shown. The text is the site's;
// the modern era's first year comes from the API's list of eras.
import { useEffect, useState } from "react";
import { CreditsText } from "@/components/CreditsText";
import { getDay, localDate } from "@/lib/api";
import { Screen } from "./Screen";

/** The first year until the API has answered, and when it cannot: that of the data the app was released with. */
const FIRST_YEAR = 1880;

export function CreditsScreen() {
  const [firstYear, setFirstYear] = useState(FIRST_YEAR);
  useEffect(() => {
    let live = true;
    getDay(localDate(), "all")
      .then((day) => {
        const min = day.eras.find((e) => e.era === "modern")?.min;
        if (live && Number.isInteger(min)) setFirstYear(min!);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);
  return (
    <Screen title="Credits">
      <CreditsText firstYear={firstYear} />
    </Screen>
  );
}
