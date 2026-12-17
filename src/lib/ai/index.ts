import { ClaudeProvider } from "./claude";
import { MockProvider } from "./mock";
import type { AiProvider } from "./types";

export type AiMode = "mock" | "claude";

/**
 * Picks the provider from env. `AI_PROVIDER=mock` forces offline mode.
 * With no credentials configured we fall back to mock instead of failing,
 * so the app always works in a fresh checkout.
 */
export function getAiProvider(): AiProvider {
  const mode = (process.env.AI_PROVIDER ?? "auto").toLowerCase();
  if (mode === "mock") return new MockProvider();
  const hasKey = Boolean(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN);
  if (mode === "claude" || hasKey) return new ClaudeProvider();
  return new MockProvider();
}
