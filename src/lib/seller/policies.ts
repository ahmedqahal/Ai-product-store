import type { Locale, StoreBlueprint } from "@/lib/blueprint/schema";
import { nationalAddressMode } from "@/lib/orders/national-address";
import type { SellerProfile } from "./schema";

export type PolicySection = { id: "seller" | "returns" | "privacy"; title: string; rows?: { label: string; value: string; href?: string; ltr?: boolean }[]; points: string[] };

const PIXEL_NAMES = { meta: "Meta", tiktok: "TikTok", snap: "Snapchat", ga4: "Google Analytics" } as const;
const PLATFORM_NAMES = { shopify: "Shopify", salla: "Salla", zid: "Zid" } as const;

export const SELLER_TEXT = {
  ar: { seller: "بيانات البائع", returns: "الاسترجاع والإلغاء", privacy: "الخصوصية", cr: "السجل التجاري", vat: "الرقم الضريبي", soldBy: "البائع", agree: "قبل الطلب، اطّلع على", and: "و", back: "العودة للمتجر", title: "بيانات البائع والسياسات" },
  en: { seller: "Seller details", returns: "Returns & cancellation", privacy: "Privacy", cr: "Commercial registration", vat: "VAT number", soldBy: "Sold by", agree: "Before you order, see", and: "and", back: "Back to store", title: "Seller details and policies" },
} as const;

const telHref = (p: string) => `tel:${p.replace(/[ \-]/g, "")}`;

/** The return policy exactly as shoppers read it. The business form shows the same lines before saving. */
export function returnPoints(locale: Locale, seller: SellerProfile, saudi: boolean): string[] {
  const ar = locale === "ar";
  const { days, shippingPaidBy, note } = seller.returns;
  const contact = seller.phone || seller.email;
  return [
    ar ? `يمكنك إرجاع المنتج خلال ${days} ${days <= 10 ? "أيام" : "يومًا"} من استلامه، بشرط ألا يكون قد استُخدم.` : `You can return the product within ${days} days of receiving it, as long as it hasn't been used.`,
    shippingPaidBy === "customer" ? (ar ? "تكلفة شحن الإرجاع على المشتري." : "The buyer pays for return shipping.") : ar ? "تكلفة شحن الإرجاع على البائع." : "The seller pays for return shipping.",
    ...(contact ? [ar ? `لبدء الإرجاع، تواصل معنا: \u2068${contact}\u2069` : `To start a return, contact us: ${contact}`] : []),
    // Saudi E-Commerce Law, Art. 14.
    ...(saudi ? [ar ? "إذا تأخر التوصيل أكثر من 15 يومًا عن الموعد المتفق عليه، فلك إلغاء الطلب واسترداد ما دفعته." : "If delivery is more than 15 days later than agreed, you can cancel and get back what you paid."] : []),
    ...note.split("\n").map((l) => l.trim()).filter(Boolean),
  ];
}

/**
 * The store's policy page, written only from what is true: the merchant's own
 * details and return terms, and what this app really collects and shares with
 * the options this store has switched on. A returns section appears only once
 * the merchant has stated a policy.
 */
export function policySections(bp: StoreBlueprint, seller: SellerProfile | null, opts: { syncPlatform?: keyof typeof PLATFORM_NAMES | null; serverAds?: (keyof typeof PIXEL_NAMES)[] } = {}): PolicySection[] {
  const ar = bp.locale === "ar";
  const x = SELLER_TEXT[bp.locale];
  const out: PolicySection[] = [];

  if (seller) {
    const rows = [
      { label: ar ? "الاسم" : "Name", value: seller.name },
      { label: x.cr, value: seller.crNumber, ltr: true },
      { label: x.vat, value: seller.vatNumber, ltr: true },
      { label: ar ? "العنوان" : "Address", value: seller.address },
      { label: ar ? "الهاتف" : "Phone", value: seller.phone, href: telHref(seller.phone), ltr: true },
      { label: ar ? "البريد" : "Email", value: seller.email, href: `mailto:${seller.email}`, ltr: true },
    ].filter((r) => r.value !== "");
    if (rows.length) out.push({ id: "seller", title: x.seller, rows, points: [] });
  }

  if (seller?.returns.enabled) out.push({ id: "returns", title: x.returns, points: returnPoints(bp.locale, seller, bp.product.currency === "SAR") });

  const pixels = (Object.keys(PIXEL_NAMES) as (keyof typeof PIXEL_NAMES)[]).filter((k) => bp.growth.pixels[k]).map((k) => PIXEL_NAMES[k]);
  const sep = ar ? "، " : ", ";
  const collected = [
    ar ? "الاسم" : "name",
    ar ? "رقم الجوال" : "phone number",
    ar ? "المدينة والعنوان" : "city and address",
    ...(nationalAddressMode(bp) !== "off" ? [ar ? "العنوان الوطني إن أدخلته" : "national address if you enter it"] : []),
    ...(bp.offers.gift.enabled ? [ar ? "رسالة الهدية إن كتبتها" : "gift message if you write one"] : []),
  ].join(sep);
  const platform = opts.syncPlatform ? PLATFORM_NAMES[opts.syncPlatform] : null;
  const privacyContact = seller ? seller.email || seller.phone : "";
  out.push({
    id: "privacy",
    title: x.privacy,
    points: [
      ar ? `عند الطلب نجمع: ${collected}، وتفاصيل طلبك.` : `When you order, we collect your ${collected}, and what you ordered.`,
      ar ? "نستخدمها لتأكيد طلبك وتوصيله وخدمتك بعد الشراء." : "We use it to confirm and deliver your order, and to help you afterwards.",
      ar ? "نشارك بيانات التوصيل مع شركة الشحن، ومع مزوّدي الخدمات الذين يشغّلون المتجر." : "We share delivery details with the courier, and with the service providers that run this store.",
      ...(platform ? [ar ? `تُنسخ الطلبات المؤكدة إلى حساب المتجر في ${platform}.` : `Confirmed orders are copied to the store's ${platform} account.`] : []),
      ar ? "نستخدم ملف ارتباط برقم عشوائي لمدة سنة لعدّ الزيارات. لا يحتوي على اسمك أو رقمك." : "We use a cookie with a random number for one year to count visits. It doesn't contain your name or phone.",
      ...(pixels.length
        ? [
            bp.growth.consent.required
              ? ar ? `إذا وافقت، نستخدم أدوات قياس الإعلانات من: ${pixels.join(sep)}.` : `If you agree, we use ad measurement tools from: ${pixels.join(sep)}.`
              : ar ? `نستخدم أدوات قياس الإعلانات من: ${pixels.join(sep)}.` : `We use ad measurement tools from: ${pixels.join(sep)}.`,
          ]
        : []),
      ...(opts.serverAds?.length
        ? [
            ((names: string) =>
              bp.growth.consent.required
                ? ar ? `وعند الطلب، إذا وافقت، نرسل إلى ${names} قيمة الطلب ورقم جوالك بصيغة مشفّرة (Hash) وعنوان الإنترنت (IP) ونوع متصفحك لقياس الإعلان.` : `If you agree, when you order we also send ${names} the order value, your phone number in hashed form, your IP address and browser type, to measure the ad.`
                : ar ? `وعند الطلب نرسل إلى ${names} قيمة الطلب ورقم جوالك بصيغة مشفّرة (Hash) وعنوان الإنترنت (IP) ونوع متصفحك لقياس الإعلان.` : `When you order, we also send ${names} the order value, your phone number in hashed form, your IP address and browser type, to measure the ad.`)(opts.serverAds.map((k) => PIXEL_NAMES[k]).join(sep)),
          ]
        : []),
      ...(privacyContact ? [ar ? `لطلب نسخة من بياناتك أو تصحيحها أو حذفها، تواصل معنا: \u2068${privacyContact}\u2069` : `To get a copy of your data, correct it or ask us to delete it, contact us: ${privacyContact}`] : []),
    ],
  });
  return out;
}

export const policyHref = (slug: string, id?: PolicySection["id"]) => `/s/${slug}/policies${id ? `#${id}` : ""}`;
