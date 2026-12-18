/**
 * Context & token budgeting.
 *
 * Long merchant descriptions, scraped pages and (later) multi-turn edit
 * histories are trimmed to a budget before they reach a model, while the
 * "pinned" product facts (name, price, currency, language) are always kept.
 *
 * Estimates are deliberately conservative and need no tokenizer: Arabic
 * script tokenizes denser than Latin, so it is counted at ~2 chars/token
 * versus ~4 for Latin text.
 */

const ARABIC = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/g;

export function estimateTokens(text: string): number {
  if (!text) return 0;
  const arabic = (text.match(ARABIC) ?? []).length;
  const other = text.length - arabic;
  return Math.ceil(arabic / 2 + other / 4);
}

/** Collapse whitespace and drop exact duplicate lines (common in scraped pages). */
export function normalize(text: string): string {
  const seen = new Set<string>();
  return text
    .replace(/\r/g, "")
    .split("\n")
    .map((l) => l.replace(/[ \t\u00A0]+/g, " ").trim())
    .filter((l) => {
      if (!l) return false;
      const k = l.toLowerCase();
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    })
    .join("\n");
}

/**
 * Trim text to roughly `maxTokens`, keeping whole sentences from the start
 * (most important for product copy) and a short tail (often specs/sizes).
 */
export function trimToBudget(text: string, maxTokens: number): { text: string; trimmed: boolean } {
  const clean = normalize(text);
  if (estimateTokens(clean) <= maxTokens) return { text: clean, trimmed: false };

  const sentences = clean.split(/(?<=[.!?؟。\n])\s*/u).filter(Boolean);
  const headBudget = Math.floor(maxTokens * 0.8);
  const tailBudget = maxTokens - headBudget;

  const head: string[] = [];
  let used = 0;
  let i = 0;
  for (; i < sentences.length; i++) {
    const cost = estimateTokens(sentences[i]);
    if (used + cost > headBudget) break;
    head.push(sentences[i]);
    used += cost;
  }

  const tail: string[] = [];
  used = 0;
  for (let j = sentences.length - 1; j > i; j--) {
    const cost = estimateTokens(sentences[j]);
    if (used + cost > tailBudget) break;
    tail.unshift(sentences[j]);
    used += cost;
  }

  // A single giant "sentence": hard-cut by characters.
  if (head.length === 0) {
    const approxChars = maxTokens * 2;
    return { text: clean.slice(0, approxChars) + " …", trimmed: true };
  }
  return { text: [...head, "…", ...tail].join(" ").trim(), trimmed: true };
}

export type PinnedFacts = Record<string, string | number | undefined>;

/**
 * Build a prompt section: pinned facts always survive; free text is trimmed
 * to whatever budget is left.
 */
export function budgetPrompt(pinned: PinnedFacts, freeText: string, maxTokens: number): string {
  const facts = Object.entries(pinned)
    .filter(([, v]) => v !== undefined && v !== "")
    .map(([k, v]) => `${k}: ${v}`)
    .join("\n");
  const remaining = Math.max(200, maxTokens - estimateTokens(facts));
  const { text } = trimToBudget(freeText, remaining);
  return text ? `${facts}\n\nDetails:\n${text}` : facts;
}
