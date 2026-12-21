/**
 * Gulf / MENA mobile number normalization and basic fake-order flagging.
 * Accepts Arabic-Indic and Persian digits, spaces, dashes, 00/+ prefixes,
 * and local formats like 05XXXXXXXX (KSA).
 */

type CountryRule = { iso: string; cc: string; nsn: RegExp; local?: RegExp };

// nsn = national significant number for mobiles (no leading 0).
const RULES: CountryRule[] = [
  { iso: "SA", cc: "966", nsn: /^5\d{8}$/, local: /^05\d{8}$/ },
  { iso: "AE", cc: "971", nsn: /^5[024568]\d{7}$/, local: /^05[024568]\d{7}$/ },
  { iso: "KW", cc: "965", nsn: /^[569]\d{7}$/ },
  { iso: "QA", cc: "974", nsn: /^[3567]\d{7}$/ },
  { iso: "BH", cc: "973", nsn: /^[36]\d{7}$/ },
  { iso: "OM", cc: "968", nsn: /^[79]\d{7}$/ },
  { iso: "EG", cc: "20", nsn: /^1[0125]\d{8}$/, local: /^01[0125]\d{8}$/ },
  { iso: "JO", cc: "962", nsn: /^7[789]\d{7}$/, local: /^07[789]\d{7}$/ },
];

export function toLatinDigits(input: string): string {
  return input
    .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[\u06F0-\u06F9]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
}

export type PhoneResult =
  | { ok: true; e164: string; country: string; flags: string[] }
  | { ok: false; reason: "empty" | "invalid" };

export function normalizePhone(raw: string, defaultCountry = "SA"): PhoneResult {
  const cleaned = toLatinDigits(raw).replace(/[\s\-().\u200E\u200F]/g, "");
  if (!cleaned) return { ok: false, reason: "empty" };
  if (!/^\+?\d{7,15}$/.test(cleaned) && !/^00\d{7,15}$/.test(cleaned)) return { ok: false, reason: "invalid" };

  let digits = cleaned.replace(/^\+/, "").replace(/^00/, "");
  const international = cleaned.startsWith("+") || cleaned.startsWith("00");

  let match: { rule: CountryRule; nsn: string } | null = null;
  if (international) {
    for (const rule of RULES) {
      if (digits.startsWith(rule.cc) && rule.nsn.test(digits.slice(rule.cc.length))) {
        match = { rule, nsn: digits.slice(rule.cc.length) };
        break;
      }
    }
  } else {
    // Local format: try the store's country first, then any rule whose local pattern fits.
    const ordered = [...RULES].sort((a, b) => Number(b.iso === defaultCountry) - Number(a.iso === defaultCountry));
    for (const rule of ordered) {
      if (rule.local?.test(digits)) {
        match = { rule, nsn: digits.slice(1) };
        break;
      }
      if (rule.iso === defaultCountry && rule.nsn.test(digits)) {
        match = { rule, nsn: digits };
        break;
      }
    }
    // Someone typed the country code without "+".
    if (!match) {
      for (const rule of RULES) {
        if (digits.startsWith(rule.cc) && rule.nsn.test(digits.slice(rule.cc.length))) {
          match = { rule, nsn: digits.slice(rule.cc.length) };
          break;
        }
      }
    }
  }

  const flags: string[] = [];
  if (!match) {
    // Not a recognised regional mobile. Accept plausible international numbers but flag them.
    if (!international || digits.length < 8) return { ok: false, reason: "invalid" };
    flags.push("unrecognized_country");
    digits = digits.replace(/^0+/, "");
    return { ok: true, e164: `+${digits}`, country: "??", flags: [...flags, ...suspicion(digits)] };
  }

  return {
    ok: true,
    e164: `+${match.rule.cc}${match.nsn}`,
    country: match.rule.iso,
    flags: suspicion(match.nsn),
  };
}

/** Cheap signals that a number is fake. Flags only; never blocks the order. */
function suspicion(nsn: string): string[] {
  const flags: string[] = [];
  const body = nsn.slice(1);
  if (/^(\d)\1+$/.test(body)) flags.push("repeated_digits");
  if ("0123456789".includes(body) || "9876543210".includes(body)) flags.push("sequential_digits");
  if (new Set(body).size <= 2) flags.push("low_digit_variety");
  return flags;
}

/** "+966512345678" -> { cc: "966", nsn: "512345678" } for APIs that want them apart. */
export function splitE164(e164: string): { cc: string; nsn: string } | null {
  const digits = e164.replace(/^\+/, "");
  const rule = RULES.find((r) => digits.startsWith(r.cc) && r.nsn.test(digits.slice(r.cc.length)));
  return rule ? { cc: rule.cc, nsn: digits.slice(rule.cc.length) } : null;
}
