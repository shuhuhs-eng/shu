"use server";

import { isShampooStyle } from "@/lib/profile/shampoo";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { profileFormSchema, profileFormSchemaSpecialtiesOptional } from "@/lib/validation/profile";
import { isSpecialtiesOptional, specialtiesError } from "@/lib/profile/specialties-rule";
import { readOwnAgeDisplayMode } from "@/lib/profile/birth-date";
import { parseCareerPhaseInput, readOwnCareerPhase, ymToDate } from "@/lib/student-diagnosis/career-phase";
import { SNS_PLATFORMS } from "@/lib/validation/profile-options";
import type { AuthActionState } from "@/lib/auth/types";
import type { SnsLink } from "@/types/database";

/**
 * プロフィール保存。onboarding画面（初回）・編集画面（以降）の両方から呼ばれる共通アクション。
 *
 * 4テーブル（stylist_private / stylist_profiles / user_settings / profiles）への
 * 書き込みと onboarding_step・profile_version の更新は、すべて save_stylist_profile()
 * RPC 1回の呼び出しにまとめている。RPC はサーバー側で単一トランザクションとして
 * 実行され、途中で失敗した場合は全ての変更がロールバックされる（Server Action側で
 * 個別にテーブルを更新する処理は行わない）。
 *
 * avatar_path の扱い（固定パス方式）:
 *   ・保存パスはユーザーごとに "{userId}/avatar.webp" 固定で、アップロードは
 *     常に upsert:true で同じオブジェクトを置き換える（AvatarUploader側）。
 *     そのため通常時、送信される avatarPath は既存の値と常に同じ文字列になる。
 *   ・RPC自体はStorageの削除を一切行わない（RPC内では検証のみ）。
 *   ・旧画像の削除は、RPCの成功を確認した「後」にのみ、このServer Action側で行う
 *     （現在の avatar_path と今回の送信値が異なる場合のみ削除対象。固定パス方式では
 *     基本的に「以前アバターが無かった状態から新規に設定した」場合以外は
 *     パスが変わらないため削除対象にならないが、将来アバター削除機能を追加した際
 *     （送信値が null になるケース）にも正しく動作するよう、この判定にしている）。
 *   ・RPCが失敗した場合は何も削除しない。アップロード自体は固定パスへの upsert
 *     であり、失敗時に削除すると「保存に失敗しただけなのに、既存の正常な
 *     アバターまで消えてしまう」ことになるため、失敗時の削除は行わない。
 *
 * ★開発ルール: save_salon_profile / saveSalonProfileAction（lib/salon/actions.ts）
 *   を変更した場合は、save_stylist_profile / saveProfileAction にも同じ変更が
 *   必要かを必ず確認すること（逆方向も同様）。両者は保存先テーブル以外は対称構造を
 *   維持する方針（supabase/migrations/0001_init.sql のRPC直前のコメントも参照）。
 */
export async function saveProfileAction(
  _prevState: AuthActionState,
  formData: FormData,
): Promise<AuthActionState> {
  // SNSはプラットフォームごとに個別のフィールド(sns_instagram等)として送られてくるため、
  // 空でないものだけをsnsLinks配列へ組み立てる（SNS_PLATFORMSを増やしてもこの処理は
  // そのまま対応できる＝拡張可能設計）。
  const snsLinks: SnsLink[] = SNS_PLATFORMS.map((p) => ({
    platform: p.code,
    handle: String(formData.get(`sns_${p.code}`) ?? "").trim(),
  })).filter((link) => link.handle !== "");

  const raw = {
    publicName: formData.get("publicName"),
    prefecture: formData.get("prefecture"),
    desiredWorkLocation: formData.get("desiredWorkLocation"),
    experienceYears: formData.get("experienceYears"),
    currentPosition: formData.get("currentPosition"),
    specialties: formData.getAll("specialties"),
    employmentType: formData.get("employmentType"),
    jobChangeIntent: formData.get("jobChangeIntent"),
    snsLinks,
    bio: formData.get("bio"),
    avatarPath: formData.get("avatarPath"),
    fullName: formData.get("fullName"),
    ageBand: formData.get("ageBand"),
    gender: formData.get("gender"),
    birthDate: formData.get("birthDate") ?? undefined,
    ageDisplayMode: formData.get("ageDisplayMode") ?? undefined,
    valuePriorities: formData.getAll("valuePriorities"),
    visibility: formData.get("visibility"),
  };

  // 得意技術は「いまの立場＝新卒」のときだけ任意。それ以外は従来どおり1つ以上が必須（下の保存直前の確認でも再確認する）。
  const schema = isSpecialtiesOptional(formData.get("careerPhase")) ? profileFormSchemaSpecialtiesOptional : profileFormSchema;
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    return {
      error: "入力内容をご確認ください。",
      fieldErrors: parsed.error.flatten().fieldErrors as Record<string, string[]>,
    };
  }

  const v = parsed.data;
  const shampooStyle = formData.get("shampooStyle");
  const fieldErrors: Record<string, string[]> = {};
  if (v.experienceYears === null) fieldErrors.experienceYears = ["美容師経験年数を入力してください（未経験は0年）"];
  if (!isShampooStyle(shampooStyle)) fieldErrors.shampooStyle = ["対応できるシャンプー台を選択してください"];
  if (!isShampooStyle(shampooStyle) || Object.keys(fieldErrors).length) return { error: "入力内容をご確認ください。", fieldErrors };
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { error: "セッションが切れています。再度ログインしてください。" };
  }

  const newAvatarPath = v.avatarPath || null;

  // 旧画像削除の判定に使うため、RPC呼び出し前の現在の avatar_path を取得しておく。
  const { data: beforeProfile } = await supabase
    .from("profiles")
    .select("*")
    .eq("id", user.id)
    .single();
  const previousAvatarPath = beforeProfile?.avatar_path ?? null;

  // 画面から外した項目は、保存済みの値をそのまま引き継ぐ（保存でデータを消さない）。
  //   ・希望年収帯: 入力欄とサロン向け表示から外したが、保存済みの値は削除しない
  //   ・スカウト受信設定: 選択欄をなくした。新規は「受け取る」、既存の設定は変更しない（既存の受信拒否の扱いは別途決定）
  //   ・SNS: Instagram以外のリンクが保存済みなら、そのまま残す
  const [{ data: existingPublic }, { data: existingSettings }] = await Promise.all([
    supabase.from("stylist_profiles").select("desired_salary_range, sns_links").eq("user_id", user.id).maybeSingle(),
    supabase.from("user_settings").select("scout_enabled").eq("user_id", user.id).maybeSingle(),
  ]);
  const submittedPlatforms = new Set(SNS_PLATFORMS.map((p) => p.code));
  const keptSnsLinks = ((existingPublic?.sns_links ?? []) as SnsLink[]).filter((l) => !submittedPlatforms.has(l.platform));

  // 旧DBへ切り替えると、年齢・立場・シャンプー台の必須項目を保存できない。
  const [ageSupport, careerSupport] = await Promise.all([
    readOwnAgeDisplayMode(supabase, user.id),
    readOwnCareerPhase(supabase, user.id),
  ]);
  if (ageSupport.status !== "ok" || careerSupport.status !== "ok") {
    return { error: "プロフィールを保存できません。しばらくしてから再度お試しください。" };
  }
  const cp = parseCareerPhaseInput({
    phase: formData.get("careerPhase"),
    graduationYear: formData.get("graduationYear"),
    graduationMonth: formData.get("graduationMonth"),
    blankPeriodValue: formData.get("blankPeriodValue"),
    blankPeriodUnit: formData.get("blankPeriodUnit"),
  });
  if (!cp.ok) {
    const phaseErrors: Record<string, string[]> = {};
    if (cp.errors.phase) phaseErrors.careerPhase = [cp.errors.phase];
    if (cp.errors.graduationYm) phaseErrors.graduationYm = [cp.errors.graduationYm];
    if (cp.errors.blankPeriod) phaseErrors.blankPeriod = [cp.errors.blankPeriod];
    return { error: "入力内容をご確認ください。", fieldErrors: phaseErrors };
  }
  const careerArgs = {
    p_career_phase: cp.value.phase,
    p_graduation_ym: ymToDate(cp.value.graduationYm),
    p_blank_period_value: cp.value.blankPeriod?.value ?? null,
    p_blank_period_unit: cp.value.blankPeriod?.unit ?? null,
  };

  // 新卒のみ、得意技術の未選択を許可する。
  const specialtiesMsg = specialtiesError(careerArgs.p_career_phase, v.specialties.length);
  if (specialtiesMsg) {
    return { error: "入力内容をご確認ください。", fieldErrors: { specialties: [specialtiesMsg] } };
  }

  const common = {
    p_public_name: v.publicName,
    p_full_name: v.fullName,
    p_age_band: v.ageBand,
    p_gender: v.gender,
    p_prefecture: v.prefecture,
    p_desired_work_location: v.desiredWorkLocation || null,
    p_experience_years: v.experienceYears,
    p_current_position: v.currentPosition || null,
    p_specialties: v.specialties,
    p_employment_type: v.employmentType,
    p_job_change_intent: v.jobChangeIntent,
    p_desired_salary_range: existingPublic?.desired_salary_range ?? null,
    p_sns_links: [...v.snsLinks, ...keptSnsLinks],
    p_bio: v.bio || null,
    p_visibility: v.visibility,
    p_scout_enabled: existingSettings?.scout_enabled ?? true,
    p_avatar_path: newAvatarPath,
    p_value_priorities: v.valuePriorities,
  };

  const requiredAgeFields: Record<string, string[]> = {};
  if (v.birthDate === undefined) requiredAgeFields.birthDate = ["生年月日を入力してください"];
  if (v.ageDisplayMode === undefined) requiredAgeFields.ageDisplayMode = ["年齢の表示方法を選択してください"];
  if (Object.keys(requiredAgeFields).length) {
    return { error: "入力内容をご確認ください。", fieldErrors: requiredAgeFields };
  }

  const { error } = await supabase.rpc("save_stylist_profile_with_shampoo", {
    p_shampoo_style: shampooStyle,
    p_profile: { ...common, p_birth_date: v.birthDate ?? null, p_age_display_mode: v.ageDisplayMode ?? null, ...careerArgs },
  });

  if (error) {
    // 固定パス方式のため、失敗時にStorage側を削除する補償処理は行わない
    // （削除すると既存の正常なアバターを消してしまう可能性があるため）。
    return { error: "保存に失敗しました。しばらくしてから再度お試しください。" };
  }

  // 保存成功後にのみ、不要になった旧画像を削除する。
  if (previousAvatarPath && previousAvatarPath !== newAvatarPath) {
    await supabase.storage.from("avatars").remove([previousAvatarPath]);
  }

  revalidatePath("/onboarding");
  revalidatePath("/profile/edit");
  revalidatePath("/stylist/profile");
  revalidatePath("/stylist/profile/preview");
  revalidatePath("/stylist/mypage");
  revalidatePath("/");

  return { success: "プロフィールを保存しました。" };
}
