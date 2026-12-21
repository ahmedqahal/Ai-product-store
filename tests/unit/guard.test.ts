import { describe, expect, it } from "vitest";
import { MemoryRateLimitStore, clientIp, rateLimit } from "@/lib/guard/rate-limit";
import { sniffImage } from "@/lib/media/uploads";
import { assertPublicUrl } from "@/lib/media/import-url";

describe("rateLimit", () => {
  it("blocks after the limit within the window", () => {
    const store = new MemoryRateLimitStore();
    const results = Array.from({ length: 9 }, () => rateLimit("checkout", "1.2.3.4", store));
    expect(results.slice(0, 8).every((r) => r.ok)).toBe(true);
    expect(results[8].ok).toBe(false);
    expect(rateLimit("checkout", "5.6.7.8", store).ok).toBe(true);
  });
});

describe("upload sniffing", () => {
  it("trusts magic bytes, not names", () => {
    expect(sniffImage(new Uint8Array([0xff, 0xd8, 0xff, 0, 0, 0, 0, 0, 0, 0, 0, 0]))?.ext).toBe("jpg");
    expect(sniffImage(new TextEncoder().encode("<svg onload=alert(1)>   "))).toBeNull();
  });
});

describe("URL import SSRF guard", () => {
  it.each(["http://127.0.0.1/", "http://169.254.169.254/latest", "http://10.0.0.5/", "file:///etc/passwd", "http://user:pw@example.com/"])(
    "blocks %s",
    async (u) => {
      await expect(assertPublicUrl(u)).rejects.toThrow();
    },
  );
});

describe("clientIp", () => {
  it("prefers the proxy's X-Real-IP, then the last X-Forwarded-For hop", () => {
    expect(clientIp(new Headers({ "x-real-ip": "203.0.113.9", "x-forwarded-for": "1.1.1.1, 203.0.113.9" }))).toBe("203.0.113.9");
    // A forged first entry doesn't change the bucket.
    expect(clientIp(new Headers({ "x-forwarded-for": "6.6.6.6, 198.51.100.4" }))).toBe("198.51.100.4");
    expect(clientIp(new Headers())).toBe("local");
  });
});
