import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { COPY_SYSTEM_PROMPT, buildCopyUserPrompt } from "./prompts";
import { AiCopy, type AiProvider, type CopyRequest, type CopyResult, type StudioAiRequest } from "./types";
import { AiStudio } from "@/lib/studio/schema";

export const DEFAULT_CLAUDE_MODEL = "claude-opus-5-5";

/**
 * Claude provider: structured output validated against `AiCopy`, with photos
 * passed as vision input. Server-side refusal fallbacks are on, so a policy
 * decline is retried on a fallback model inside the same call.
 */
export class ClaudeProvider implements AiProvider {
  readonly name = "claude";
  private client: Anthropic;

  constructor(
    private model: string = process.env.AI_MODEL || DEFAULT_CLAUDE_MODEL,
    client?: Anthropic,
  ) {
    this.client = client ?? new Anthropic({ timeout: 90_000, maxRetries: 2 });
  }

  async generateCopy(req: CopyRequest): Promise<CopyResult> {
    const content: Anthropic.Beta.BetaContentBlockParam[] = [
      ...req.images.map(
        (img): Anthropic.Beta.BetaImageBlockParam => ({
          type: "image",
          source: { type: "base64", media_type: img.mediaType, data: img.base64 },
        }),
      ),
      { type: "text", text: buildCopyUserPrompt(req) },
    ];

    const response = await this.client.beta.messages.parse({
      model: this.model,
      max_tokens: 8000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      system: [{ type: "text", text: COPY_SYSTEM_PROMPT, cache_control: { type: "ephemeral" } }],
      output_config: { effort: "low", format: betaZodOutputFormat(AiCopy) },
      messages: [{ role: "user", content }],
    });

    if (response.stop_reason === "refusal") {
      throw new Error(`AI declined: ${response.stop_details?.category ?? "unknown"}`);
    }
    // parsed_output can be null if parsing failed; hand back the raw text so
    // the repair step can try, then fall back.
    const raw =
      response.parsed_output ??
      response.content.map((b) => (b.type === "text" ? b.text : "")).join("");
    return { copy: raw, provider: this.name, model: response.model };
  }

  async generateStudio(req: StudioAiRequest): Promise<unknown> {
    const response = await this.client.beta.messages.parse({
      model: this.model,
      max_tokens: 12000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      system: [{ type: "text", text: req.system, cache_control: { type: "ephemeral" } }],
      output_config: { effort: "low", format: betaZodOutputFormat(AiStudio) },
      messages: [{ role: "user", content: req.prompt }],
    });
    if (response.stop_reason === "refusal") throw new Error(`AI declined: ${response.stop_details?.category ?? "unknown"}`);
    return response.parsed_output ?? response.content.map((b) => (b.type === "text" ? b.text : "")).join("");
  }
}
