/**
 * A/B assignment and read-out. Pure functions, shared by server and tests.
 */

/** FNV-1a 32-bit. Stable, fast, good enough to spread visitor ids evenly. */
export function fnv1a(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/** A visitor always lands in the same arm of a given test. */
export function armFor(visitorId: string, testId: string, splitPct: number): "a" | "b" {
  return fnv1a(`${testId}:${visitorId}`) % 100 < splitPct ? "b" : "a";
}

export type ArmStats = { visitors: number; orders: number; revenue: number };

export type AbReadout = {
  a: ArmStats & { rate: number };
  b: ArmStats & { rate: number };
  /** Relative change of B's conversion rate over A's (0.12 = +12%). null if A has no orders. */
  lift: number | null;
  /** Two-sided p-value of a two-proportion z-test; null until both arms have data. */
  pValue: number | null;
  verdict: "collecting" | "no_difference_yet" | "b_wins" | "a_wins";
};

/** Standard normal CDF (Abramowitz–Stegun 7.1.26 via erf). */
export function normalCdf(z: number): number {
  const t = 1 / (1 + 0.3275911 * Math.abs(z) / Math.SQRT2);
  const y = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-(z * z) / 2);
  return z >= 0 ? (1 + y) / 2 : (1 - y) / 2;
}

/** Minimum visitors per arm before we say anything; small samples mislead. */
export const MIN_VISITORS_PER_ARM = 100;

export function readout(a: ArmStats, b: ArmStats): AbReadout {
  const rate = (x: ArmStats) => (x.visitors > 0 ? Math.min(1, x.orders / x.visitors) : 0);
  const ra = rate(a);
  const rb = rate(b);
  const lift = ra > 0 ? (rb - ra) / ra : null;
  let pValue: number | null = null;
  if (a.visitors > 0 && b.visitors > 0) {
    const pooled = (Math.min(a.orders, a.visitors) + Math.min(b.orders, b.visitors)) / (a.visitors + b.visitors);
    const se = Math.sqrt(pooled * (1 - pooled) * (1 / a.visitors + 1 / b.visitors));
    pValue = se > 0 ? 2 * (1 - normalCdf(Math.abs(rb - ra) / se)) : 1;
  }
  let verdict: AbReadout["verdict"] = "collecting";
  if (a.visitors >= MIN_VISITORS_PER_ARM && b.visitors >= MIN_VISITORS_PER_ARM && pValue !== null) {
    verdict = pValue < 0.05 ? (rb > ra ? "b_wins" : "a_wins") : "no_difference_yet";
  }
  return { a: { ...a, rate: ra }, b: { ...b, rate: rb }, lift, pValue, verdict };
}
