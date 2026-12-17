// What may be sent to TestFlight (scripts/testflight.ts): the latest main, playing on globeyear.com.
import { expect, test } from "vitest";
import { exportOptions, packedWrong, refusal } from "../scripts/testflight";

const MAIN = "a129f415c91ee0f934a58d76c53605be5b1507e5";
const OLD = "de3bd3cd2d8cec35ba5c9800d308271632751136";

test("the latest main with nothing changed may be sent", () => {
  expect(refusal({ head: MAIN, main: MAIN, changed: false })).toBeNull();
});

test("an older copy is refused, and told how to catch up", () => {
  expect(refusal({ head: OLD, main: MAIN, changed: false })).toBe(
    "This copy is at de3bd3c, and main is a129f41. Run: git switch --detach origin/main",
  );
});

test("a copy with changes is refused, also at the latest main", () => {
  expect(refusal({ head: MAIN, main: MAIN, changed: true })).toMatch(/changes that are not on main/);
});

test("screens packed for the practice server are refused", () => {
  expect(packedWrong('api:"https://localhost:3443"')).toMatch(/practice server/);
  expect(packedWrong('api:"https://globeyear.com",old:"https://localhost:3443"')).toMatch(/practice server/);
  expect(packedWrong("")).toMatch(/do not name/);
  expect(packedWrong('api:"https://globeyear.com"')).toBeNull();
});

test("Xcode uploads only when told to, and keeps our build number", () => {
  expect(exportOptions("upload")).toContain("<key>destination</key>\n\t<string>upload</string>");
  expect(exportOptions("export")).toContain("<key>destination</key>\n\t<string>export</string>");
  expect(exportOptions("upload")).toContain("<key>manageAppVersionAndBuildNumber</key>\n\t<false/>");
});
