// The hourly clean-up (src/server/sweeper.ts): it sweeps at once and then on its clock, and a failed sweep is logged
// and does not stop the next one.
import { afterEach, expect, test, vi } from "vitest";
import { startSweeping } from "../src/server/sweeper";

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

test("sweeps at once, then every interval, until stopped", async () => {
  vi.useFakeTimers();
  const run = vi.fn(async () => {});
  const stop = startSweeping({ run, every: 1000 });
  expect(run).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(3000);
  expect(run).toHaveBeenCalledTimes(4);
  stop();
  await vi.advanceTimersByTimeAsync(5000);
  expect(run).toHaveBeenCalledTimes(4);
});

test("a failed sweep is logged, and the next one still runs", async () => {
  vi.useFakeTimers();
  const logged = vi.spyOn(console, "error").mockImplementation(() => {});
  const run = vi.fn().mockRejectedValueOnce(new Error("database away")).mockResolvedValue(undefined);
  const stop = startSweeping({ run, every: 1000 });
  await vi.advanceTimersByTimeAsync(1000);
  expect(logged).toHaveBeenCalled();
  expect(run).toHaveBeenCalledTimes(2);
  stop();
});
