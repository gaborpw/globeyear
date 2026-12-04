// X-Forwarded-For as Railway's edge sends it, for the tests. Measured on the test address on 4 December 2026
// (docs/deploy.md, "Measuring the forwarded headers"): the edge throws away any X-Forwarded-For the client sent and
// writes "<client>, <edge>", the client's address followed by an address of Railway's own that changes with the edge
// the request came in on. So the server takes the second entry from the right (TRUSTED_PROXY_HOPS in
// src/server/http.ts), and a test request names its client the same way.

/** An address of Railway's edge, as the measurement saw it in the right-most entry. */
export const RAILWAY_EDGE = "152.233.30.102";

/**
 * X-Forwarded-For for a request from `client` that came through Railway's edge. `client` may also be a list that ends
 * with the client's address, for a test of entries further left, which the server must never take.
 */
export function viaRailway(client: string): string {
  return `${client}, ${RAILWAY_EDGE}`;
}
