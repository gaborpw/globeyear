// Builds the app and sends it to App Store Connect, where it becomes the next TestFlight build.
//
//   npm run testflight              from the latest main alone: build, sign, upload
//   npm run testflight -- --try     from any copy: build and sign, and upload nothing
//
// Only the latest main, because TestFlight gives testers the highest build number and a build cannot be told from its
// number to be old: Peter's app Playthroughd once lost 40 merges of fixes on his phone to a build made from an old copy.
// The number here is how many commits main has, so an older copy can never get a higher one, and the same commit cannot
// be sent twice (Apple refuses a number it has seen).
//
// Signing needs the Apple account in Xcode (Settings, Accounts). Xcode makes the profiles and certificates it lacks. The
// archive is built unsigned and given its entitlements here, and Xcode signs it for the store at the last step: to sign
// the archive itself it wants a test iPhone registered with Apple, which TestFlight has no need of.
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/** The Apple developer team the app belongs to. */
const TEAM = "WZ5MUGNA77";

export type Copy = {
  /** The commit this copy is at, and GitHub's latest main. */
  head: string;
  main: string;
  /** Files changed or added since the commit. */
  changed: boolean;
};

/** Why this copy must not be sent, and what to do; null when it is the latest main with nothing changed. */
export function refusal({ head, main, changed }: Copy): string | null {
  if (changed) return "This copy has changes that are not on main. Commit and merge them first, or build from a clean copy.";
  if (head !== main) return `This copy is at ${head.slice(0, 7)}, and main is ${main.slice(0, 7)}. Run: git switch --detach origin/main`;
  return null;
}

/** What is wrong with the packed screens, or null when they play on globeyear.com and nowhere else. */
export function packedWrong(code: string): string | null {
  if (code.includes("localhost:3443")) return "The packed screens play against the practice server, not globeyear.com.";
  if (!code.includes("https://globeyear.com")) return "The packed screens do not name https://globeyear.com.";
  return null;
}

/** Xcode's options for the last step. The number is ours, so Xcode must not choose another. */
export function exportOptions(destination: "upload" | "export"): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
	<key>method</key>
	<string>app-store-connect</string>
	<key>destination</key>
	<string>${destination}</string>
	<key>teamID</key>
	<string>${TEAM}</string>
	<key>signingStyle</key>
	<string>automatic</string>
	<key>manageAppVersionAndBuildNumber</key>
	<false/>
</dict>
</plist>
`;
}

const MOBILE = join(import.meta.dirname, "..");
const SITE = join(MOBILE, "../site");
const OUT = join(MOBILE, ".local/testflight");

// a practice server's address left in the terminal must not reach players
const { VITE_API_ORIGIN: _, ...env } = process.env;
const run = (cwd: string, command: string, ...args: string[]) => void execFileSync(command, args, { cwd, env, stdio: "inherit" });
const git = (...args: string[]) => execFileSync("git", args, { cwd: MOBILE, encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] }).trim();

function stop(why: string): never {
  console.error(`\n${why}\nNothing was sent to Apple.`);
  process.exit(1);
}

function main(upload: boolean): void {
  if (upload) {
    try {
      git("fetch", "--quiet", "origin", "main");
    } catch {
      stop("GitHub could not be reached to check that this copy is up to date.");
    }
    const why = refusal({ head: git("rev-parse", "HEAD"), main: git("rev-parse", "origin/main"), changed: git("status", "--porcelain") !== "" });
    if (why !== null) stop(why);
  }
  const { version } = JSON.parse(readFileSync(join(MOBILE, "package.json"), "utf8")) as { version: string };
  const build = git("rev-list", "--count", "HEAD");
  console.log(`Globeyear ${version} (${build}), from ${git("rev-parse", "--short", "HEAD")}${upload ? "" : ", not to be sent"}`);

  // the packages the lockfiles name, not what an older copy left here
  run(SITE, "npm", "ci", "--ignore-scripts");
  run(MOBILE, "npm", "ci", "--ignore-scripts");
  run(MOBILE, "npm", "run", "check");
  run(MOBILE, "npx", "cap", "sync", "ios");
  const assets = join(MOBILE, "ios/App/App/public/assets");
  const code = readdirSync(assets).filter((name) => name.endsWith(".js")).map((name) => readFileSync(join(assets, name), "utf8"));
  const wrong = packedWrong(code.join("\n"));
  if (wrong !== null) stop(wrong);

  rmSync(OUT, { recursive: true, force: true });
  mkdirSync(OUT, { recursive: true });
  const archive = join(OUT, "Globeyear.xcarchive");
  const options = join(OUT, "ExportOptions.plist");
  writeFileSync(options, exportOptions(upload ? "upload" : "export"));
  run(
    MOBILE, "xcodebuild", "archive", "-quiet", "-project", "ios/App/App.xcodeproj", "-scheme", "App", "-configuration", "Release",
    "-destination", "generic/platform=iOS", "-archivePath", archive, "CODE_SIGNING_ALLOWED=NO",
    `MARKETING_VERSION=${version}`, `CURRENT_PROJECT_VERSION=${build}`,
  );
  // the widget first: the app's signature covers it
  const app = join(archive, "Products/Applications/App.app");
  const entitle = (bundle: string, file: string) => run(MOBILE, "codesign", "--force", "--sign", "-", "--entitlements", join("ios/App", file), bundle);
  entitle(join(app, "PlugIns/GlobeyearWidget.appex"), "GlobeyearWidget/GlobeyearWidget.entitlements");
  entitle(app, "App/App.entitlements");
  run(
    MOBILE, "xcodebuild", "-exportArchive", "-archivePath", archive, "-exportOptionsPlist", options,
    "-exportPath", join(OUT, "export"), "-allowProvisioningUpdates",
  );
  console.log(upload ? `\nSent. Apple works on it, then build ${build} is in TestFlight.` : `\nBuilt and signed, not sent: ${join(OUT, "export")}`);
}

if (import.meta.main) {
  try {
    main(!process.argv.includes("--try"));
  } catch {
    // the command that failed has said why, above
    stop("The build stopped at the step above.");
  }
}
