// The app's start. The device goes in first, so nothing is ever asked of the web view's own network.
import { CapacitorHttp } from "@capacitor/core";
import { Haptics } from "@capacitor/haptics";
import { Share } from "@capacitor/share";
import { createRoot } from "react-dom/client";
import { setDevice } from "@/lib/device";
import "@/app/globals.css";
import "./app.css";
import { version } from "../package.json";
import { App } from "./App";
import { nativeDevice } from "./native-device";
import { reminder } from "./reminder";
import { widget } from "./widget";

const device = nativeDevice({
  api: import.meta.env.VITE_API_ORIGIN ?? "https://globeyear.com",
  version,
  request: (options) => CapacitorHttp.request(options),
  share: (options) => Share.share(options),
  haptics: Haptics,
});
setDevice({
  ...device,
  dayProgress(progress) {
    device.dayProgress(progress);
    // a finished day needs no reminder
    if (progress.era === "all") void reminder.reset().catch(() => {});
    widget.progress(progress);
  },
});
createRoot(document.getElementById("app")!).render(<App />);
