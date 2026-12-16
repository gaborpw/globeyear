import { LocalNotifications } from "@capacitor/local-notifications";
import { useEffect } from "react";
import { Round } from "@/components/Round";
import { ThemeSync } from "@/components/useTheme";
import { version } from "../package.json";
import { AccountButton } from "./AccountButton";
import { AccountScreen } from "./AccountScreen";
import { CreditsScreen } from "./CreditsScreen";
import { ReminderOffer } from "./ReminderOffer";
import { UpdateScreen } from "./UpdateScreen";
import { onWake } from "./open-day";
import { reminder } from "./reminder";
import { followPlainLink, navigate, screenFor, usePath, useRefreshes } from "./router";
import { isTooOld, useStatus } from "./status";
import { onWidgetTap, widget } from "./widget";

export function App() {
  const path = usePath();
  const { minVersion, signIn, signedIn } = useStatus();
  const screen = screenFor(path);

  useEffect(() => {
    document.addEventListener("click", followPlainLink);
    return () => document.removeEventListener("click", followPlainLink);
  }, []);
  // the reminders are set afresh at the start, on waking and after a sign-in or out; after a map, main.tsx does it
  const refreshes = useRefreshes();
  useEffect(() => {
    const reset = () => void reminder.reset().catch(() => {});
    reset();
    return onWake(reset);
  }, [refreshes]);
  // a tap on one, or on the widget, opens the All eras daily, on the day the round then picks (open-day.ts)
  useEffect(() => {
    const tapped = LocalNotifications.addListener("localNotificationActionPerformed", () => navigate("/"));
    const stop = onWidgetTap(() => navigate("/"));
    return () => {
      void tapped.then((listener) => listener.remove());
      stop();
    };
  }, []);
  // somebody signed in or out: the widget must not go on showing the last player's numbers
  useEffect(() => {
    if (refreshes > 0) widget.clear();
  }, [refreshes]);
  // each screen starts at its top, as a page does
  useEffect(() => window.scrollTo(0, 0), [path]);

  if (isTooOld(version, minVersion)) {
    return (
      <>
        <ThemeSync />
        <div className="site">
          <UpdateScreen />
        </div>
      </>
    );
  }
  return (
    <>
      <ThemeSync />
      <div className="site">
        {screen.at === "round" ? <Round key={path} kind={screen.kind} era={screen.era} account={<AccountButton signedIn={signedIn} />} dayOffer={<ReminderOffer />} /> : null}
        {screen.at === "account" ? <AccountScreen signIn={signIn} /> : null}
        {screen.at === "credits" ? <CreditsScreen /> : null}
      </div>
    </>
  );
}
