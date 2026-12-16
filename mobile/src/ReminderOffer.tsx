// The one offer of the daily reminder, on the day card of the first All eras daily the player finishes in the app.
import { useEffect, useState } from "react";
import { ReminderSettingsLink } from "./ReminderSettingsLink";
import { clockText, reminder } from "./reminder";
import type { ReminderState } from "./reminder";

type View = "none" | "offer" | "asking" | ReminderState;

export function ReminderOffer() {
  const [view, setView] = useState<View>("none");
  useEffect(() => {
    let live = true;
    void reminder.mayOffer().then(
      (offer) => live && offer && setView("offer"),
      () => {},
    );
    return () => {
      live = false;
    };
  }, []);
  // only once it is drawn: a player who left before that has not had the offer
  const shown = view === "offer";
  useEffect(() => {
    if (shown) void reminder.offerShown().catch(() => {});
  }, [shown]);

  const accept = async () => {
    setView("asking");
    try {
      await reminder.turnOn();
      setView(await reminder.state());
    } catch {
      setView("none");
    }
  };

  if (view === "none") return null;
  if (typeof view === "object") {
    if (view.refused) return <ReminderSettingsLink />;
    return view.on ? (
      <p className="app-note" role="status">
        You’ll get a reminder at {clockText(view.hour, view.minute)}. Change it under Account.
      </p>
    ) : null;
  }
  return (
    <div className="app-offer">
      <p>Want a reminder when each day’s maps are ready?</p>
      <button type="button" disabled={view === "asking"} onClick={() => void accept()}>
        Remind me daily
      </button>
      <button type="button" disabled={view === "asking"} onClick={() => setView("none")}>
        No thanks
      </button>
    </div>
  );
}
