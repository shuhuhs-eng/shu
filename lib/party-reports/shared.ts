/** 実施確認（0137）。画面・テストで共有。回答に自由記入欄はない（個人情報を入れさせない）。 */
export type PartyMilestone = "implementation" | "offer" | "joined";
export type PartyParty = "salon" | "stylist";
export type MyReportState = "waiting" | "answered" | "confirmed" | "checking" | "done";

export type MyPartyReport = {
  case_id: string; party: PartyParty; milestone: PartyMilestone; label: string; ref: string;
  date: string | null; time: string | null; store_name: string | null;
  my_result: string | null; other_answered: boolean; state: MyReportState; editable: boolean;
};
export type AdminPartyReport = {
  case_id: string; milestone: PartyMilestone; label: string; state: "waiting" | "matched" | "mismatch" | "resolved";
  outcome: "confirmed" | "not_billable" | null; planned_fee: boolean; finalized_at: string | null; resolution_note: string | null;
  stylist_name: string | null; store_name: string | null; request_id: string | null; hiring_process_id: string | null; date: string | null;
  salon_result: string | null; stylist_result: string | null; salon_rounds: number; stylist_rounds: number; last_sent_at: string | null;
};

/** 案件に応じた確認ボタン（回答の選択肢）。 */
export const REPORT_OPTIONS: Record<PartyMilestone, { value: string; label: string }[]> = {
  implementation: [{ value: "held", label: "実施した" }, { value: "not_held", label: "実施しなかった" }, { value: "postponed", label: "延期になった" }, { value: "declined", label: "辞退した" }],
  offer: [{ value: "offered", label: "内定が出た" }, { value: "declined", label: "辞退・見送り" }, { value: "undecided", label: "まだ決まっていない" }],
  joined: [{ value: "joined", label: "入社した" }, { value: "not_joined", label: "入社していない" }, { value: "postponed", label: "入社日が延期になった" }, { value: "declined", label: "辞退した" }],
};
export const RESULT_LABELS: Record<string, string> = {
  held: "実施済み", not_held: "未実施", postponed: "延期", declined: "辞退", offered: "内定あり", undecided: "未定", joined: "入社した", not_joined: "入社していない",
};
export const MILESTONE_QUESTIONS: Record<PartyMilestone, string> = {
  implementation: "予定日時が過ぎました。実施結果を選んでください。",
  offer: "内定に関する状況を選んでください。",
  joined: "入社予定日が過ぎました。入社に関する状況を選んでください。",
};
export const MY_STATE_LABELS: Record<MyReportState, string> = {
  waiting: "回答をお願いします", answered: "回答済み（相手の回答を待っています）", confirmed: "双方の回答が一致しました。運営が確認します", checking: "運営が内容を確認しています", done: "確認が完了しました",
};
export const ADMIN_STATE_LABELS: Record<AdminPartyReport["state"], string> = { waiting: "回答待ち", matched: "一致", mismatch: "要確認", resolved: "解消済み" };

export function isMyPartyReports(d: unknown): d is MyPartyReport[] {
  return Array.isArray(d) && d.every((r) => r && typeof r === "object" && typeof (r as MyPartyReport).case_id === "string" && typeof (r as MyPartyReport).milestone === "string");
}
export function isAdminPartyReports(d: unknown): d is AdminPartyReport[] {
  return Array.isArray(d) && d.every((r) => r && typeof r === "object" && typeof (r as AdminPartyReport).case_id === "string" && typeof (r as AdminPartyReport).state === "string");
}
export function partyReportErrorMessage(m: string): string {
  const table: [RegExp, string][] = [
    [/already closed|already finalized/, "この確認はすでに完了しています。"],
    [/insufficient permission/, "この確認に回答する権限がありません。"],
    [/invalid result/, "選択肢を確認してください。"],
    [/admin access required/, "運営の権限が必要です。"],
    [/both parties must agree/, "双方の回答が一致するまで（または不一致を解消するまで）確認済みにできません。"],
    [/both parties must report held/, "双方が「実施済み」で一致している場合のみ反映できます。"],
    [/post_visit_check/, "先に「実施後の確認」へ進めてください。"],
    [/note required/, "メモを入力してください。"],
    [/only an open mismatch/, "不一致の案件のみ解消できます。"],
    [/party reports are not confirmed/, "美容師とサロンの回答が一致しないため、請求候補は作れません。運営が確認し、不一致を解消してください。"],
    [/join confirmation is not completed/, "入社の確認（双方の回答と運営の最終確認）が済むまで、請求書は発行できません。"],
  ];
  for (const [re, msg] of table) if (re.test(m)) return msg;
  return "処理できませんでした。時間をおいて再度お試しください。";
}
