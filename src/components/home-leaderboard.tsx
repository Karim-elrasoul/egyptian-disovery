"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import type { Locale } from "@/components/site-shell";

type Leader = { rank_number: number; display_name: string; points: number | string };

export function HomeLeaderboard({ language }: { language: Locale }) {
  const [leaders, setLeaders] = useState<Leader[]>([]);
  const [unavailable, setUnavailable] = useState(false);
  const ar = language === "ar";

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const { data, error } = await createClient().rpc("get_public_loyalty_leaderboard");
        if (!active) return;
        if (error) setUnavailable(true);
        else setLeaders((data ?? []) as Leader[]);
      } catch {
        if (active) setUnavailable(true);
      }
    })();
    return () => { active = false; };
  }, []);

  return (
    <section className="ed-section home-leaderboard" id="leaderboard" dir={ar ? "rtl" : "ltr"}>
      <div className="home-leaderboard-inner">
        <div className="home-leaderboard-heading">
          <span className="expedition-kicker">{ar ? "نادي المستكشفين" : "THE EXPLORERS’ CLUB"}</span>
          <h2>{ar ? "أفضل عشرة مستكشفين." : "The top ten explorers."}</h2>
          <p>{ar ? "ترتيب حسب نقاط الولاء. يظهر هنا الأعضاء الذين اختاروا المشاركة فقط." : "A live ranking by loyalty points. Only members who choose to appear are listed."}</p>
        </div>
        {unavailable ? (
          <p className="leaderboard-privacy">{ar ? "لوحة الصدارة غير متاحة حالياً." : "The leaderboard is unavailable right now."}</p>
        ) : leaders.length === 0 ? (
          <div className="leaderboard-empty home-leaderboard-empty">
            <h3>{ar ? "المراكز الأولى ما زالت مفتوحة" : "The top spots are open."}</h3>
            <p>{ar ? "اكسب نقاط الولاء واختر اسماً عاماً وفعّل الظهور من إعدادات حسابك." : "Earn loyalty points, then choose a public name and opt in from your account settings."}</p>
            <Link className="text-link" href={`/account/login?next=${encodeURIComponent("/account")}`}>
              {ar ? "افتح حسابك" : "Open your account"} <span aria-hidden="true">↗</span>
            </Link>
          </div>
        ) : (
          <div className="leaderboard-list" aria-label={ar ? "أفضل عشرة أعضاء" : "Top ten members"}>
            {leaders.map((leader) => (
              <article className="leaderboard-row" key={leader.rank_number}>
                <span className="leaderboard-rank">{String(leader.rank_number).padStart(2, "0")}</span>
                <h3>{leader.display_name}</h3>
                <b>{new Intl.NumberFormat(ar ? "ar-EG-u-nu-latn" : "en-EG").format(Number(leader.points))} {ar ? "نقطة" : "points"}</b>
              </article>
            ))}
          </div>
        )}
        <p className="leaderboard-privacy">{ar ? "الاسم الظاهر يختاره العضو بنفسه. لا تظهر بيانات الحساب أو تفاصيل الطلبات." : "Members choose their public name. Account details and order history are never shown."}</p>
      </div>
    </section>
  );
}
