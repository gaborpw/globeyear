// The proxy (Next.js 16's name for middleware): it runs before every page and API answer, and does four things.
//
// 1. The Content Security Policy (src/server/security-headers.ts). A page's policy carries a nonce made fresh here
//    for each answer. It goes on the request, where Next.js reads it while rendering and puts it on each inline
//    script it writes, and on the response, where the browser reads it. The other security headers are fixed and come
//    from next.config.ts.
//
//    Why this works with the prerendered pages: with Cache Components, Next.js keeps its inline scripts out of a
//    page's prerendered shell and writes them only when it finishes the page for a request, with that request's
//    nonce (the shell's two fixed scripts, React's and the theme's, are allowed by their hashes, security-headers.ts).
//    The root layout holds a part that waits for the request (src/app/layout.tsx), so every page is finished per
//    request: its shell is still prerendered at build time and sent at once, and the inline scripts follow it.
//
// 2. The development pages (src/app/dev/) answer 404 with the not-found page unless they are switched on
//    (src/server/devflag.ts). A page under Cache Components sends its prerendered shell, with status 200, before its
//    own check can run; this answers before the page is touched.
//
// 3. The eras' pages (src/app/era/[era]/: the modern era's own since docs/all-eras-daily.md, section 5, and the older
//    eras') answer 404 with the not-found page for a name that is no era, for the same reason: their own notFound()
//    would come after the shell's status 200.
//
// 4. The account page (src/app/account) answers 404 with the not-found page while sign-in is dark
//    (src/server/signin-flag.ts), for the same reason. Read here, per request, so the switch needs no new build.
import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { isEra } from "./game/eras";
import { devPagesOn, isDevPage } from "./server/devflag";
import { isAccountPage, signInOn } from "./server/signin-flag";
import { contentSecurityPolicy, newNonce } from "./server/security-headers";

/** Whether an address is the game API's, whose JSON answers hold no HTML and so need no nonce. */
const isApi = (pathname: string) => pathname === "/api" || pathname.startsWith("/api/");

/**
 * True for /era/<name> or /era/<name>/random whose name is not one of the four eras' (the modern one included). The name
 * is read decoded, as the route reads its parameter (so /era/%6dedieval is the medieval era); a malformed escape is no
 * era's name.
 */
export function isUnknownEra(pathname: string): boolean {
  const match = /^\/era\/([^/]+)(?:\/random)?\/?$/.exec(pathname);
  if (match === null) return false;
  let name: string;
  try {
    name = decodeURIComponent(match[1]);
  } catch {
    return true;
  }
  return !isEra(name);
}

export function proxy(request: NextRequest): NextResponse {
  const { pathname } = request.nextUrl;
  const dev = process.env.NODE_ENV === "development";
  const policy = contentSecurityPolicy({ nonce: isApi(pathname) ? undefined : newNonce(), dev });

  // Set on the request in place of anything the browser sent under that name, so only the proxy's nonce is used.
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("content-security-policy", policy);

  const response =
    (isDevPage(pathname) && !devPagesOn()) || isUnknownEra(pathname) || (isAccountPage(pathname) && !signInOn())
      ? NextResponse.rewrite(new URL("/_not-found", request.url), { request: { headers: requestHeaders } })
      : NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set("Content-Security-Policy", policy);
  return response;
}

export const config = {
  // Every address except the build's own files (scripts, styles, fonts under /_next/static) and the image optimiser,
  // which the site does not use: those are files, not pages, and next.config.ts gives them their headers.
  matcher: ["/((?!_next/static|_next/image).*)"],
};
