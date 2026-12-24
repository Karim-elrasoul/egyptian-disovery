import Link from "next/link";
import { notFound } from "next/navigation";
import { SiteFooter, SiteHeader } from "@/components/site-shell";
import { createClient } from "@/lib/supabase/server";

export const instant = false;

const defaultPolicies: Record<
  string,
  {
    version: string;
    title_en: string;
    title_ar: string;
    body_en: string;
    body_ar: string;
  }
> = {
  "privacy-policy": {
    version: "1.0",
    title_en: "Privacy Policy",
    title_ar: "سياسة الخصوصية",
    body_en:
      "Egyptian Discovery respects your privacy. We collect only the contact, emergency, and participant details required to coordinate your expeditions, process store orders, and communicate trip updates.\n\nYour personal information is never sold or shared with unrelated third parties. You may request updates or deletion of your account data at any time by contacting our team.",
    body_ar:
      "تحترم Egyptian Discovery خصوصيتك. نجمع فقط بيانات التواصل والطوارئ والمشاركين اللازمة لتنظيم الرحلات، ومعالجة طلبات المتجر، وإرسال تحديثات الرحلات.\n\nلا يتم بيع بياناتك الشخصية أو مشاركتها مع أطراف خارجية غير ذات صلة. يمكنك طلب تحديث أو حذف بيانات حسابك في أي وقت عبر التواصل مع فريقنا.",
  },
  "terms-and-conditions": {
    version: "1.0",
    title_en: "Terms & Conditions",
    title_ar: "الشروط والأحكام",
    body_en:
      "Bookings are confirmed once payment verification is completed. Because our expeditions operate in small groups with local guides and desert/mountain permits, itinerary timing may adapt to weather or safety conditions.\n\nParticipants are expected to follow guide instructions and respect local communities and natural environments.",
    body_ar:
      "يتم تأكيد الحجز بعد التحقق من الدفع. ونظراً لأن رحلاتنا تُقام في مجموعات صغيرة مع مرشدين محليين وتصاريح صحراوية وجبلية، قد يتكيف توقيت البرنامج وفقاً للظروف الجوية أو متطلبات السلامة.\n\nيُتوقع من المشاركين اتباع تعليمات المرشدين واحترام المجتمعات المحلية والبيئة الطبيعية.",
  },
  "store-returns": {
    version: "1.0",
    title_en: "Store Returns & Exchanges",
    title_ar: "سياسة الاسترجاع والاستبدال",
    body_en:
      "Unused outdoor gear in its original packaging may be returned or exchanged within 14 days of delivery or pickup.\n\nTo initiate a return or exchange, visit your Account page or reach out to our concierge team on Messenger with your order reference.",
    body_ar:
      "يمكن استرجاع أو استبدال المعدات غير المستخدمة بحالتها الأصلية خلال ١٤ يوماً من الاستلام.\n\nلبدء طلب استرجاع أو استبدال، يرجى زيارة صفحة حسابك أو التواصل معنا عبر ماسنجر مع رقم الطلب.",
  },
  "trip-booking": {
    version: "1.0",
    title_en: "Trip Booking & Cancellation Policy",
    title_ar: "سياسة الحجز والإلغاء",
    body_en:
      "Reservation requests hold seats pending payment confirmation within the stated booking window. Cancellation eligibility and refund terms depend on how many days remain before departure and any non-refundable permits already issued.",
    body_ar:
      "تحجز طلبات التسجيل المقاعد مؤقتاً لحين تأكيد الدفع خلال المهلة المحددة. تعتمد أهلية الإلغاء وشروط الاسترداد على المدة المتبقية قبل موعد الانطلاق والتصاريح الصادرة.",
  },
};

export default async function PolicyPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ lang?: string }>;
}) {
  const [{ slug }, { lang }] = await Promise.all([params, searchParams]);
  const ar = lang === "ar";
  const locale = ar ? "ar" : "en";
  const arrow = ar ? "↖" : "↗";

  let policy: {
    slug: string;
    title_en: string;
    title_ar: string;
    body_en: string;
    body_ar: string;
    version: string;
  } | null = null;

  try {
    const s = await createClient();
    const { data, error } = await s
      .from("legal_policies")
      .select("slug,title_en,title_ar,body_en,body_ar,version,updated_at")
      .eq("slug", slug)
      .eq("is_published", true)
      .maybeSingle();
    if (!error && data) {
      policy = data;
    }
  } catch {
    // Fall back to default policy if available
  }

  if (!policy && defaultPolicies[slug]) {
    policy = { slug, ...defaultPolicies[slug] };
  }

  if (!policy) {
    notFound();
  }

  const title = ar
    ? policy.title_ar ?? policy.title_en
    : policy.title_en ?? policy.title_ar;
  const body = ar
    ? policy.body_ar ?? policy.body_en
    : policy.body_en ?? policy.body_ar;

  return (
    <main className="trip-detail-page" dir={ar ? "rtl" : "ltr"} lang={locale}>
      <SiteHeader language={locale} showCart />
      <article className="trip-detail">
        <div className="section-mark">
          {ar ? "سياسة الوكالة" : "AGENCY POLICY"} · {policy.version}
        </div>
        <h1>{title}</h1>
        <div className="legal-body">{body}</div>
        <Link className="text-link" href={`/policies?lang=${locale}`}>
          {ar ? "كل السياسات" : "All policies"} {arrow}
        </Link>
      </article>
      <SiteFooter language={locale} />
    </main>
  );
}
