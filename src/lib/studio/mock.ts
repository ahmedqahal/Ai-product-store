import type { StoreBlueprint } from "@/lib/blueprint/schema";
import { formatAmount } from "@/lib/money";
import type { AiStudio, HookAngle, StudioTone } from "./schema";

/**
 * Deterministic Ad-Hook & Listing Studio generator. Works with no API key and
 * is the fallback when a model returns unusable output. Uses only facts in
 * the blueprint (name, price, bundle discount, benefits, summary): "proof"
 * beats show the product working on camera instead of inventing numbers.
 */

type Facts = {
  name: string;
  price: string;
  bestDiscount: number;
  bestQty: number;
  benefit1: string;
  benefit2: string;
  benefit3: string;
  summary: string;
  cod: boolean;
};

function facts(bp: StoreBlueprint, tone: StudioTone): Facts {
  const loc = tone === "en" ? "en" : "ar";
  const best = bp.bundles.enabled ? [...bp.bundles.tiers].sort((a, b) => b.discountPct - a.discountPct)[0] : undefined;
  const titles = bp.copy.benefits.map((b) => b.title).filter(Boolean);
  const fallback = loc === "ar" ? ["سهل الاستخدام", "عملي", "مناسب للاستخدام اليومي"] : ["Easy to use", "Practical", "Made for every day"];
  const [b1, b2, b3] = [titles[0] ?? fallback[0], titles[1] ?? fallback[1], titles[2] ?? fallback[2]];
  return {
    name: bp.product.name,
    price: formatAmount(bp.product.price, bp.product.currency, loc),
    bestDiscount: best?.discountPct ?? 0,
    bestQty: best?.qty ?? 1,
    benefit1: b1,
    benefit2: b2,
    benefit3: b3,
    summary: bp.product.summary || bp.copy.heroSubheadline || bp.product.tagline || bp.product.name,
    cod: bp.checkout.paymentMethods.includes("cod"),
  };
}

type Pack = {
  hooks: Record<HookAngle, { text: string; onScreen: string }>;
  script: (angle: HookAngle, hook: string) => AiStudio["scripts"][number]["beats"];
  scriptTitle: Record<HookAngle, string>;
  listing: AiStudio["listing"];
  faqs: AiStudio["faqs"];
};

function pack(f: Facts, tone: StudioTone): Pack {
  const offer = f.bestDiscount > 0;
  if (tone === "en") {
    return {
      hooks: {
        pain_point: { text: `If you're tired of things that promise a lot and don't deliver, watch this ${f.name} for 10 seconds.`, onScreen: "Tired of disappointing buys?" },
        curiosity_demo: { text: `I didn't expect this to work this well. Here's the ${f.name} in real use.`, onScreen: "Watch what happens 👀" },
        comparison: { text: `Ordinary option vs ${f.name}: same job, very different experience.`, onScreen: `Ordinary vs ${f.name}` },
        objection: { text: `"Is it worth ${f.price}?" Fair question. Let me show you, then you decide.${f.cod ? " And you pay on delivery." : ""}`, onScreen: `Worth ${f.price}?` },
        seasonal_offer: {
          text: offer ? `Buy ${f.bestQty} and save ${f.bestDiscount}% on ${f.name}: for you, and one to gift.` : `The ${f.name} is the easy gift this season.`,
          onScreen: offer ? `Save ${f.bestDiscount}% on ${f.bestQty}` : "This season's easy gift",
        },
      },
      scriptTitle: { pain_point: "Problem → fix", curiosity_demo: "First-try demo", comparison: "Side by side", objection: "Answer the doubt", seasonal_offer: "Bundle offer" },
      script: (angle, hook) => [
        { label: "hook", seconds: 3, voiceover: hook, shot: "Close-up of face reacting, product enters frame", caption: hook.split(/[.:!?]/)[0].slice(0, 60) },
        {
          label: "problem_demo",
          seconds: 10,
          voiceover: angle === "comparison" ? `Left: the ordinary way. Right: ${f.name}. ${f.benefit1}, ${f.benefit2}.` : `Here's how it works: ${f.benefit1}. ${f.benefit2}.`,
          shot: angle === "comparison" ? "Split screen, same task both sides" : "Hands-on demo in a real home setting, natural light",
          caption: f.benefit1,
        },
        { label: "proof", seconds: 8, voiceover: `No filters, no edits. This is it working. ${f.benefit3}.`, shot: "One continuous take showing the result up close", caption: "Real use, one take" },
        {
          label: "cta",
          seconds: 5,
          voiceover: `Get yours${offer ? `, buy ${f.bestQty} and save ${f.bestDiscount}%` : ""}${f.cod ? ", pay when it arrives" : ""}. Tap the link.`,
          shot: "Product on table, finger taps screen",
          caption: f.cod ? "Pay on delivery · tap the link" : "Tap the link",
        },
      ],
      listing: {
        headline: f.name,
        subheadline: f.summary,
        bullets: [f.benefit1, f.benefit2, f.benefit3, ...(f.cod ? ["Pay cash on delivery"] : []), ...(offer ? [`Save ${f.bestDiscount}% when you buy ${f.bestQty}`] : [])],
        description: `${f.summary} ${f.name} is built around three things: ${f.benefit1.toLowerCase()}, ${f.benefit2.toLowerCase()} and ${f.benefit3.toLowerCase()}.${f.cod ? " Order now and pay when it arrives." : ""}`,
      },
      faqs: [
        { q: `How do I use the ${f.name}?`, a: `It is ready to use out of the box. ${f.benefit1}.` },
        { q: "Can I pay on delivery?", a: f.cod ? "Yes. You pay cash when your order arrives." : "Payment options are shown at checkout." },
        { q: "How long does delivery take?", a: "It depends on your city. We confirm timing when we contact you." },
        ...(offer ? [{ q: "Is there a bundle discount?", a: `Yes. Buy ${f.bestQty} and save ${f.bestDiscount}%.` }] : []),
        { q: "What if something is wrong with my order?", a: "Contact us and we will sort it out." },
      ],
    };
  }

  const gulf = tone === "gulf";
  const g = (msa: string, khaleeji: string) => (gulf ? khaleeji : msa);
  return {
    hooks: {
      pain_point: {
        text: g(`إذا تعبت من منتجات تَعِد كثيرًا ولا تفي، شاهد ${f.name} لعشر ثوانٍ فقط.`, `إذا زهقت من أغراض شكلها حلو وما تنفع، عطني ١٠ ثواني مع ${f.name}.`),
        onScreen: g("تعبت من المشتريات المخيبة؟", "زهقت من الأغراض اللي ما تنفع؟"),
      },
      curiosity_demo: {
        text: g(`لم أتوقع أن يعمل بهذه الطريقة. هذا ${f.name} أثناء الاستخدام الحقيقي.`, `والله ما توقعته كذا! شوفوا ${f.name} وهو يشتغل قدامكم.`),
        onScreen: g("شاهد ماذا يحدث 👀", "شوفوا وش صار 👀"),
      },
      comparison: {
        text: g(`الخيار العادي مقابل ${f.name}: نفس المهمة، تجربة مختلفة تمامًا.`, `العادي ضد ${f.name}: نفس الشغلة، بس الفرق واضح.`),
        onScreen: g(`العادي مقابل ${f.name}`, `العادي ضد ${f.name}`),
      },
      objection: {
        text: g(`"هل يستحق ${f.price}؟" سؤال منطقي. شاهد ثم قرّر.${f.cod ? " والدفع عند الاستلام." : ""}`, `"يستاهل ${f.price}؟" سؤالك في محله. شوف وبعدين قرر.${f.cod ? " وتدفع لين يوصلك." : ""}`),
        onScreen: g(`هل يستحق ${f.price}؟`, `يستاهل ${f.price}؟`),
      },
      seasonal_offer: {
        text: offer
          ? g(`اشترِ ${f.bestQty} من ${f.name} ووفّر ${f.bestDiscount}٪: واحدة لك وأخرى هدية.`, `خذ ${f.bestQty} من ${f.name} ووفّر ${f.bestDiscount}٪: وحدة لك ووحدة هدية.`)
          : g(`${f.name} هدية سهلة ومناسبة لهذا الموسم.`, `${f.name} أسهل هدية هالموسم.`),
        onScreen: offer ? g(`وفّر ${f.bestDiscount}٪ عند شراء ${f.bestQty}`, `وفّر ${f.bestDiscount}٪ على ${f.bestQty}`) : g("هدية الموسم السهلة", "هدية الموسم"),
      },
    },
    scriptTitle: {
      pain_point: g("مشكلة ← حل", "المشكلة والحل"),
      curiosity_demo: g("تجربة أولى", "أول تجربة"),
      comparison: g("مقارنة جنبًا إلى جنب", "مقارنة"),
      objection: g("الرد على التردد", "رد على الشك"),
      seasonal_offer: g("عرض الكمية", "عرض الحبتين"),
    },
    script: (angle, hook) => [
      { label: "hook", seconds: 3, voiceover: hook, shot: g("لقطة قريبة لوجه يتفاعل ثم يظهر المنتج", "لقطة قريبة للوجه وردة الفعل، المنتج يدخل الكادر"), caption: hook.split(/[.:!؟?]/)[0].slice(0, 60) },
      {
        label: "problem_demo",
        seconds: 10,
        voiceover:
          angle === "comparison"
            ? g(`على اليمين الطريقة العادية، وعلى اليسار ${f.name}. ${f.benefit1}، ${f.benefit2}.`, `يمين الطريقة العادية، يسار ${f.name}. ${f.benefit1}، و${f.benefit2}.`)
            : g(`هكذا يعمل: ${f.benefit1}. ${f.benefit2}.`, `شوفوا كيف يشتغل: ${f.benefit1}. ${f.benefit2}.`),
        shot: angle === "comparison" ? g("شاشة مقسومة، نفس المهمة في الجهتين", "شاشة مقسومة لنفس الشغلة") : g("تجربة باليد في البيت بإضاءة طبيعية", "تجربة باليد في البيت، إضاءة طبيعية"),
        caption: f.benefit1,
      },
      {
        label: "proof",
        seconds: 8,
        voiceover: g(`بدون فلاتر أو مونتاج. هذا أداؤه الحقيقي. ${f.benefit3}.`, `بدون فلتر ولا مونتاج، هذا هو على طبيعته. ${f.benefit3}.`),
        shot: g("لقطة واحدة متصلة تُظهر النتيجة عن قرب", "لقطة وحدة متصلة للنتيجة من قريب"),
        caption: g("استخدام حقيقي بلقطة واحدة", "استخدام حقيقي، لقطة وحدة"),
      },
      {
        label: "cta",
        seconds: 5,
        voiceover: g(
          `اطلبه الآن${offer ? ` ووفّر ${f.bestDiscount}٪ عند شراء ${f.bestQty}` : ""}${f.cod ? "، والدفع عند الاستلام" : ""}. اضغط الرابط.`,
          `اطلبه الحين${offer ? ` ووفّر ${f.bestDiscount}٪ على ${f.bestQty}` : ""}${f.cod ? "، وادفع لين يوصلك" : ""}. اضغط الرابط.`,
        ),
        shot: g("المنتج على الطاولة وإصبع يضغط الشاشة", "المنتج على الطاولة وإصبع يضغط الشاشة"),
        caption: f.cod ? g("الدفع عند الاستلام · اضغط الرابط", "ادفع عند الاستلام · اضغط الرابط") : g("اضغط الرابط", "اضغط الرابط"),
      },
    ],
    listing: {
      headline: f.name,
      subheadline: f.summary,
      bullets: [f.benefit1, f.benefit2, f.benefit3, ...(f.cod ? [g("الدفع نقدًا عند الاستلام", "ادفع كاش عند الاستلام")] : []), ...(offer ? [g(`وفّر ${f.bestDiscount}٪ عند شراء ${f.bestQty}`, `وفّر ${f.bestDiscount}٪ على ${f.bestQty}`)] : [])],
      description: g(
        `${f.summary} صُمم ${f.name} حول ثلاثة أمور: ${f.benefit1}، و${f.benefit2}، و${f.benefit3}.${f.cod ? " اطلبه الآن وادفع عند الاستلام." : ""}`,
        `${f.summary} ${f.name} يتميز بثلاث أشياء: ${f.benefit1}، و${f.benefit2}، و${f.benefit3}.${f.cod ? " اطلبه الحين وادفع لين يوصلك." : ""}`,
      ),
    },
    faqs: [
      { q: g(`كيف أستخدم ${f.name}؟`, `كيف أستخدم ${f.name}؟`), a: g(`جاهز للاستخدام مباشرة. ${f.benefit1}.`, `جاهز على طول. ${f.benefit1}.`) },
      { q: g("هل يتوفر الدفع عند الاستلام؟", "أقدر أدفع عند الاستلام؟"), a: f.cod ? g("نعم، تدفع نقدًا عند وصول الطلب.", "إيه، تدفع كاش لين يوصلك الطلب.") : g("تظهر طرق الدفع عند إتمام الطلب.", "طرق الدفع تطلع لك وقت الطلب.") },
      { q: g("كم يستغرق التوصيل؟", "كم ياخذ التوصيل؟"), a: g("يختلف حسب المدينة، ونؤكد الموعد عند التواصل معك.", "يختلف حسب مدينتك، ونأكد لك الموعد لما نتواصل معك.") },
      ...(offer ? [{ q: g("هل يوجد خصم على الكمية؟", "فيه خصم إذا أخذت أكثر؟"), a: g(`نعم، وفّر ${f.bestDiscount}٪ عند شراء ${f.bestQty}.`, `إيه، وفّر ${f.bestDiscount}٪ إذا أخذت ${f.bestQty}.`) }] : []),
      { q: g("ماذا لو واجهت مشكلة في الطلب؟", "لو صار فيه مشكلة بالطلب؟"), a: g("تواصل معنا وسنساعدك.", "كلمنا ونحلها لك.") },
    ],
  };
}

export function mockStudio(bp: StoreBlueprint, tone: StudioTone): AiStudio {
  const f = facts(bp, tone);
  const p = pack(f, tone);
  const angles = Object.keys(p.hooks) as HookAngle[];
  const scriptAngles: HookAngle[] = ["pain_point", "comparison", "objection"];
  return {
    hooks: angles.map((angle) => ({ angle, text: p.hooks[angle].text, onScreenText: p.hooks[angle].onScreen })),
    scripts: scriptAngles.map((angle) => ({ title: p.scriptTitle[angle], angle, beats: p.script(angle, p.hooks[angle].text) })),
    listing: p.listing,
    faqs: p.faqs,
  };
}
