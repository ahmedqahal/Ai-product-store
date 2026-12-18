import { describe, expect, it } from "vitest";
import { normalizePhone } from "@/lib/orders/phone";

describe("normalizePhone", () => {
  it.each([
    ["0551234567", "+966551234567", "SA"],
    ["٠٥٥١٢٣٤٥٦٧", "+966551234567", "SA"],
    ["+966 55 123 4567", "+966551234567", "SA"],
    ["00966551234567", "+966551234567", "SA"],
    ["966551234567", "+966551234567", "SA"],
    ["+971501234567", "+971501234567", "AE"],
    ["+96550123456", "+96550123456", "KW"],
    ["01012345678", "+201012345678", "EG"],
  ])("%s -> %s", (raw, e164, country) => {
    const r = normalizePhone(raw);
    expect(r.ok && r.e164).toBe(e164);
    expect(r.ok && r.country).toBe(country);
  });

  it("rejects junk", () => {
    expect(normalizePhone("").ok).toBe(false);
    expect(normalizePhone("12345").ok).toBe(false);
    expect(normalizePhone("abc").ok).toBe(false);
    expect(normalizePhone("0451234567").ok).toBe(false);
  });

  it("flags obviously fake numbers without blocking", () => {
    const r = normalizePhone("0555555555");
    expect(r.ok).toBe(true);
    expect(r.ok && r.flags).toContain("repeated_digits");
  });

  it("accepts but flags unknown international numbers", () => {
    const r = normalizePhone("+447700900123");
    expect(r.ok && r.flags).toContain("unrecognized_country");
  });
});
