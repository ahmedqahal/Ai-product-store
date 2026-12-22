import "server-only";

export type Email = { to: string; subject: string; text: string; html: string; idempotencyKey?: string };
export type EmailSender = (m: Email) => Promise<void>;

/** Sending needs a Resend key and a sender address on a domain verified there. */
export function emailConfigured(): boolean {
  return Boolean(process.env.RESEND_API_KEY && process.env.EMAIL_FROM);
}

/** Send through Resend's HTTP API. Throws when the message wasn't accepted. */
export const resendSender: EmailSender = async (m) => {
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    signal: AbortSignal.timeout(10_000),
    headers: {
      authorization: `Bearer ${process.env.RESEND_API_KEY}`,
      "content-type": "application/json",
      // Resend drops a repeat of the same key for 24 hours, so a retry after a timeout can't send twice.
      ...(m.idempotencyKey ? { "idempotency-key": m.idempotencyKey } : {}),
    },
    body: JSON.stringify({ from: process.env.EMAIL_FROM, to: m.to, subject: m.subject, text: m.text, html: m.html }),
  });
  if (!res.ok) throw new Error(`email_http_${res.status}: ${(await res.text()).slice(0, 200)}`);
  await res.body?.cancel().catch(() => {});
};
