import Link from "next/link";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database";

export async function TodayVisitAgenda({ supabase }: { supabase: SupabaseClient<Database> }) {
  const { data, error } = await supabase.rpc("admin_today_visit_agenda");
  return (
    <section className="mt-5 rounded-2xl border border-line bg-surface p-4" aria-labelledby="today-visit-heading">
      <h2 id="today-visit-heading" className="font-semibold text-ink">今日のサロン見学・面接</h2>
      {error ? (
        <p className="mt-2 text-sm text-sub">今日の予定を取得できませんでした。</p>
      ) : !data?.length ? (
        <p className="mt-2 text-sm text-sub">今日の予定はありません。</p>
      ) : (
        <ul className="mt-2 divide-y divide-line">
          {data.map((visit) => (
            <li key={visit.request_id}>
              <Link href={visit.link_path} className="block py-3 text-sm text-ink hover:underline">
                <strong>{visit.scheduled_time?.slice(0, 5) ?? "時刻未設定"}　{visit.kind === "visit" ? "サロン見学" : "面接"}</strong>
                <span className="block">{visit.stylist_name}さん ／ {visit.salon_name}</span>
                <span className="block text-xs text-sub">予定と実施結果を確認</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
