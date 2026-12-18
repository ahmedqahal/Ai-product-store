import type { AiCopy, AiProvider, CopyRequest, CopyResult } from "./types";

/**
 * Deterministic offline provider. Used when no AI key is configured, in tests,
 * and as the last-resort fallback when a live model returns unusable output.
 * It only reuses facts the merchant gave; it never invents claims.
 */
export class MockProvider implements AiProvider {
  readonly name = "mock";

  async generateCopy(req: CopyRequest): Promise<CopyResult> {
    return { copy: mockCopy(req), provider: this.name };
  }
}

function firstSentences(text: string, n: number): string[] {
  return text
    .split(/(?<=[.!?؟\n])\s*/u)
    .map((s) => s.trim())
    .filter((s) => s.length > 3)
    .slice(0, n);
}

export function mockCopy(req: CopyRequest): AiCopy {
  const { input } = req;
  const ar = input.locale === "ar";
  const name = input.product.name || (ar ? "منتجنا المميز" : "Our signature product");
  const facts = firstSentences(`${input.product.description}\n${req.importedFacts ?? ""}`, 6);
  const summary = facts.slice(0, 2).join(" ") || (ar ? `اطلب ${name} وادفع عند الاستلام.` : `Order ${name} and pay on delivery.`);

  const benefitTitles = ar
    ? ["مصمم لك", "سهل الاستخدام", "طلب سهل", "دفع عند الاستلام"]
    : ["Made for you", "Easy to use", "Easy ordering", "Pay on delivery"];
  const icons = ["star", "spark", "truck", "shield"] as const;
  const benefits = benefitTitles.map((title, i) => ({
    title,
    body: facts[i] ?? (ar ? "صُمم ليجعل يومك أسهل." : "Designed to make your day easier."),
    icon: icons[i],
  }));

  return ar
    ? {
        productName: name,
        tagline: `${name} — الخيار الذكي`,
        summary,
        announcement: "الدفع عند الاستلام",
        heroHeadline: `${name}`,
        heroSubheadline: summary,
        ctaLabel: "اطلب الآن",
        problem: { title: "تعبت من الحلول التي لا تدوم؟", body: "كثير من المنتجات تبدو جيدة في الصور ثم تخيب الظن." },
        solution: { title: `الحل: ${name}`, body: summary },
        benefits,
        howItWorks: [
          { title: "اطلب", body: "اختر العرض المناسب وأدخل بياناتك." },
          { title: "نؤكد", body: "نتواصل معك لتأكيد الطلب." },
          { title: "استلم وادفع", body: "ادفع نقدًا عند وصول طلبك." },
        ],
        faqs: [
          { q: "كم يستغرق التوصيل؟", a: "يختلف حسب المدينة، وسنؤكد لك موعد التوصيل عند الاتصال." },
          { q: "هل يتوفر الدفع عند الاستلام؟", a: "نعم، تدفع عند استلام الطلب." },
          { q: "ماذا لو واجهت مشكلة في الطلب؟", a: "تواصل معنا وسنساعدك." },
        ],
        comparison: { leftLabel: "البدائل العادية", rightLabel: name, rows: [{ left: "تدفع قبل أن ترى المنتج", right: "تدفع عند الاستلام" }] },
        deliveryLine: "الدفع عند الاستلام · نؤكد طلبك بالاتصال",
        guaranteeLine: "",
      }
    : {
        productName: name,
        tagline: `${name}, the smart choice`,
        summary,
        announcement: "Cash on delivery available",
        heroHeadline: name,
        heroSubheadline: summary,
        ctaLabel: "Order now",
        problem: { title: "Tired of things that don't last?", body: "Too many products look great in photos and disappoint in real life." },
        solution: { title: `Meet ${name}`, body: summary },
        benefits,
        howItWorks: [
          { title: "Order", body: "Pick your bundle and enter your details." },
          { title: "We confirm", body: "We contact you to confirm your order." },
          { title: "Receive & pay", body: "Pay cash when your order arrives." },
        ],
        faqs: [
          { q: "How long is delivery?", a: "It depends on your city; we confirm the delivery time when we call you." },
          { q: "Can I pay cash on delivery?", a: "Yes, you pay when your order arrives." },
          { q: "What if there is a problem with my order?", a: "Contact us and we will help." },
        ],
        comparison: { leftLabel: "Ordinary options", rightLabel: name, rows: [{ left: "Pay before you see it", right: "Pay on delivery" }] },
        deliveryLine: "Cash on delivery · We call to confirm your order",
        guaranteeLine: "",
      };
}
