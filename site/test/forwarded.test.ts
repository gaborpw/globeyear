// What /dev/forwarded shows (src/server/forwarded.ts): the forwarding headers one request arrived with, and the
// client address and site host the server takes from them. It is for measuring the platform's proxy once deployed
// (docs/deploy.md, the Step 4 checks), so it shows those headers and nothing else of the request.
import { describe, expect, test } from "vitest";
import { FORWARDED_HEADERS, MAX_SHOWN, forwardedReport } from "../src/server/forwarded";
import { TRUSTED_PROXY_HOPS } from "../src/server/http";

function request(headers: Record<string, string>): Request {
  return new Request("http://10.0.0.7:8080/dev/forwarded", { headers });
}

describe("forwardedReport", () => {
  test("shows each forwarding header as it arrived, and the client address and host the server takes from them", () => {
    const report = forwardedReport(
      request({
        "x-forwarded-for": "198.51.100.7, 203.0.113.9",
        "x-real-ip": "198.51.100.7",
        "x-forwarded-host": "globeyear.example",
        "x-forwarded-proto": "https",
        host: "globeyear.example",
      }),
    );
    expect(report.headers["x-forwarded-for"]).toBe("198.51.100.7, 203.0.113.9");
    expect(report.headers["x-real-ip"]).toBe("198.51.100.7");
    expect(report.headers["x-forwarded-host"]).toBe("globeyear.example");
    expect(report.headers["x-forwarded-proto"]).toBe("https");
    expect(report.headers.host).toBe("globeyear.example");
    expect(report.trustedProxyHops).toBe(TRUSTED_PROXY_HOPS);
    // TRUSTED_PROXY_HOPS is 2: the second entry from the right, the one before Railway's edge
    expect(report.clientIp).toBe("198.51.100.7");
    expect(report.siteHost).toBe("globeyear.example");
    // every entry of X-Forwarded-For, numbered from the right, so the hop to trust can be read off
    expect(report.forwardedForFromRight).toEqual(["203.0.113.9", "198.51.100.7"]);
  });

  test("a header that did not arrive is null, and no header beyond the forwarding ones is shown", () => {
    const report = forwardedReport(
      request({
        cookie: "gy_player=secret-cookie-value",
        authorization: "Bearer secret-token",
        "user-agent": "probe",
        "x-forwarded-for": "198.51.100.7",
      }),
    );
    expect(Object.keys(report.headers).sort()).toEqual([...FORWARDED_HEADERS].sort());
    expect(report.headers["x-real-ip"]).toBeNull();
    expect(report.headers["cf-connecting-ip"]).toBeNull();
    const shown = JSON.stringify(report);
    expect(shown).not.toContain("secret-cookie-value");
    expect(shown).not.toContain("secret-token");
    expect(shown).not.toContain("probe");
  });

  test("a long header is cut to MAX_SHOWN characters", () => {
    const long = Array.from({ length: 200 }, (_, i) => `10.0.${i >> 8}.${i & 255}`).join(", ");
    const report = forwardedReport(request({ "x-forwarded-for": long }));
    expect(report.headers["x-forwarded-for"]!.length).toBe(MAX_SHOWN);
    expect(report.forwardedForFromRight.length).toBeLessThanOrEqual(20);
  });
});
