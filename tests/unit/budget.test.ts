import { describe, expect, it } from "vitest";
import { budgetPrompt, estimateTokens, trimToBudget } from "@/lib/ai/budget";

describe("token budget", () => {
  it("counts Arabic denser than Latin", () => {
    expect(estimateTokens("مرحبا بكم")).toBeGreaterThan(estimateTokens("hello you"));
  });

  it("leaves short text alone and trims long text near the budget", () => {
    expect(trimToBudget("Short.", 100).trimmed).toBe(false);
    const long = Array.from({ length: 400 }, (_, i) => `Sentence number ${i} about the product.`).join(" ");
    const out = trimToBudget(long, 300);
    expect(out.trimmed).toBe(true);
    expect(estimateTokens(out.text)).toBeLessThanOrEqual(320);
    expect(out.text.startsWith("Sentence number 0")).toBe(true);
    expect(out.text).toContain("Sentence number 399");
  });

  it("always keeps pinned facts", () => {
    const prompt = budgetPrompt({ "Product name": "Fan", Price: "149 SAR" }, "x ".repeat(50_000), 300);
    expect(prompt).toContain("Product name: Fan");
    expect(prompt).toContain("Price: 149 SAR");
    expect(estimateTokens(prompt)).toBeLessThan(600);
  });

  it("removes duplicate scraped lines", () => {
    expect(trimToBudget("Buy now\nBuy now\nGreat fan", 100).text).toBe("Buy now\nGreat fan");
  });
});
