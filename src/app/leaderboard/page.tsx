import { redirect } from "next/navigation";

export const instant = false;

export default async function LeaderboardPage({
  searchParams,
}: {
  searchParams: Promise<{ lang?: string }>;
}) {
  const { lang } = await searchParams;
  redirect(lang === "ar" ? "/?lang=ar#leaderboard" : "/#leaderboard");
}
