// The daily reminder on the account screen: on or off, and its time.
import { useCallback, useEffect, useRef, useState } from "react";
import type { ChangeEvent } from "react";
import { ReminderSettingsLink } from "./ReminderSettingsLink";
import { onWake } from "./open-day";
import { reminder } from "./reminder";
import type { ReminderState } from "./reminder";

const two = (n: number) => String(n).padStart(2, "0");

export function ReminderRow() {
  const [state, setState] = useState<ReminderState | null>(null);
  const [busy, setBusy] = useState(false);

  // counts the reads and the times picked: a read that a later read has overtaken is dropped, and one that a pick has
  // overtaken must not put the old time back
  const reads = useRef(0);
  const picks = useRef(0);

  const show = useCallback(() => {
    const mine = ++reads.current;
    const picked = picks.current;
    return reminder.state().then(
      (read) => {
        if (mine !== reads.current) return;
        setState((shown) => (shown === null || picked === picks.current ? read : { ...read, hour: shown.hour, minute: shown.minute }));
      },
      () => {},
    );
  }, []);
  useEffect(() => {
    void show();
    // back from Settings, where the answer may have changed
    return onWake(() => void reminder.reset().then(show, show));
  }, [show]);

  const change = async (run: () => Promise<void>) => {
    setBusy(true);
    await run().catch(() => {});
    await show();
    setBusy(false);
  };
  const onSwitch = (event: ChangeEvent<HTMLInputElement>) => {
    void change(event.target.checked ? reminder.turnOn : reminder.turnOff);
  };
  const onTime = (event: ChangeEvent<HTMLInputElement>) => {
    const [hour, minute] = event.target.value.split(":").map(Number);
    // emptied with iOS's Reset: the time stays as it was
    if (event.target.value === "" || state === null) return;
    // shown at once and the field left as it is: each wheel that turns comes here, and to disable it would shut the picker
    picks.current += 1;
    setState({ ...state, hour, minute });
    void reminder.setTime(hour, minute).catch(() => {});
  };

  if (state === null) return null;
  return (
    <section aria-label="Daily reminder">
      <label className="app-row">
        <span>Daily reminder</span>
        {/* `switch` draws iOS's own switch (iOS 17.4 on); before that it is a checkbox */}
        <input type="checkbox" role="switch" {...{ switch: "" }} checked={state.on} disabled={busy} onChange={onSwitch} />
      </label>
      {state.on ? (
        <label className="app-row">
          <span>Time</span>
          <input type="time" value={`${two(state.hour)}:${two(state.minute)}`} onChange={onTime} />
        </label>
      ) : null}
      {state.refused ? <ReminderSettingsLink /> : null}
    </section>
  );
}
