// Supabase Database 型（手書き）。将来は `supabase gen types typescript` で自動生成に置換可。
export type Json =
  | string | number | boolean | null
  | { [key: string]: Json | undefined }
  | Json[];

export type UserRole = "stylist" | "salon" | "admin";
export type GenderType = "male" | "female" | "other" | "prefer_not_to_say";
export type AgeBand =
  | "under_20" | "20_24" | "25_29" | "30_34" | "35_39" | "40_44" | "45_plus" | "prefer_not_to_say";
export type EmploymentType = "full_time" | "part_time" | "contract" | "freelance" | "owner" | "other";
export type JobChangeIntent = "active" | "passive" | "not_looking";
/** サロンへの年齢の表示方法（0070・確定方針）。exact=実年齢（45歳）/ decade=年代（40代）。 */
export type AgeDisplayMode = "exact" | "decade";
/** サロンから見た、実年齢の開示依頼の状態。unavailable=公開されない人 / not_needed=実年齢表示 / none=未依頼 / pending / approved / declined */
export type AgeRequestStatus = "unavailable" | "not_needed" | "none" | "pending" | "approved" | "declined";
export type AgeRequestDecision = "pending" | "approved" | "declined";
export type SalaryBand = "lt_350" | "350_450" | "450_600" | "600_800" | "gt_800" | "flexible";
export type DiagnosisModeDb = "stylist" | "salon";
export type ProfileVisibility = "PRIVATE" | "LIMITED" | "PUBLIC";
export type AiOutputType = "essence" | "explanation" | "advice" | "growth";
/** stylist_profiles.sns_links の要素。将来platformの種類を増やしてもマイグレーション不要。 */
export type SnsLink = { platform: string; handle: string };
export type PendingDiagnosisClaimStatus = "PENDING" | "PROCESSING" | "COMPLETED";
export type AiGenerationStatus = "PENDING" | "GENERATING" | "READY" | "FAILED";
export type AccountRecoveryAccountType = "stylist" | "salon";
export type AccountRecoveryStatus = "PENDING" | "RESOLVED";
export type StylistCoreType =
  | "shimei_jishaku"
  | "aisare_ace"
  | "niaiwase_master"
  | "trend_maker"
  | "iyashi_charisma"
  | "repeat_king"
  | "mirai_no_ace"
  | "brand_builder";

export type SalonCultureRespondentRole =
  | "owner_representative"
  | "store_manager"
  | "recruiter_hr"
  | "other";
export type SalonCultureStatus = "draft" | "completed";

export type StylistPreferenceStatus = "draft" | "completed";
/** 0014で追加。salon_photos.category のCHECK制約と一致。 */
export type SalonPhotoCategory = "interior" | "atmosphere";
/** 0015で追加。salon_links.link_type のCHECK制約と一致。 */
export type SalonLinkType = "website" | "recruit" | "instagram" | "hotpepper" | "other";
/** 美容師「働きたいサロン環境」Preference(8軸)。既存30問診断とは別物。
 *  値は0/25/50/75/100（1〜5の回答を(値-1)*25で変換）。未回答の軸はキー自体が
 *  存在しない場合がある。 */
export type StylistPreferenceAxes = Partial<{
  education_preference: number;
  challenge_preference: number;
  personal_brand_preference: number;
  collaboration_preference: number;
  autonomy_preference: number;
  work_flexibility_preference: number;
  relationship_distance_preference: number;
  hierarchy_preference: number;
}>;

/** Sprint1では team_collaboration_style は未算出のため、キー自体が存在しない場合がある。
 *  0009で新12軸（education_support / challenge_openness / personal_brand_support は
 *  軸名を維持しつつ新方式へ統合、残り9軸を新規追加）を導入した。旧の
 *  management_style / customer_relationship_style / team_collaboration_style は、
 *  既存データ（新12問へ回答し直していないサロン）を型として引き続き表現できるよう
 *  削除していない。新規保存分にはこの3キーは含まれない（0009のRPC参照）。 */
export type SalonCultureAxes = Partial<{
  education_support: number;
  challenge_openness: number;
  personal_brand_support: number;
  management_style: number;
  customer_relationship_style: number;
  team_collaboration_style: number;
  // ★0009で追加した新9軸。
  team_collaboration: number;
  individual_autonomy: number;
  work_flexibility: number;
  technical_specialization: number;
  premium_value: number;
  trend_orientation: number;
  creative_output: number;
  relationship_distance: number;
  hierarchy_flatness: number;
}>;

type Timestamps = { created_at: string; updated_at: string };

// ----- 0048 Stripe決済基盤のRPC戻り値 -----
export type StripeBeginResult = {
  record_id: string; stripe_customer_id: string; livemode: boolean; expires_at: string;
  expected_amount: number | null; reuse_stripe_session_id: string | null; reused: boolean;
  // 決済時のDB確定税snapshot（setupではnull）。Stripeへ渡すのはtotal_amount。
  amount_excl_tax: number | null; tax_rate: number | null; tax_amount: number | null; total_amount: number | null;
};
export type StripeApplyResult = { result: string; organization_id?: string };
export type CompanyPaymentOverview = {
  organization_id: string; has_payment_account: boolean; payment_method_available: boolean;
  contract_status: string | null; monthly_fee: number | null; monthly_fee_state: "unset" | "none" | "set";
  // monthly_fee は税抜。税額・税込はDBが計算して返す。
  monthly_tax_rate: number; monthly_tax_amount: number | null; monthly_total_amount: number | null;
  subscription_startable: boolean;
  subscription: null | {
    payment_state: "pending" | "active" | "past_due" | "payment_failed" | "cancelled";
    subscription_status: string; current_period_start: string | null; current_period_end: string | null;
    cancel_at_period_end: boolean;
    amount_excl_tax: number | null; tax_rate: number | null; tax_amount: number | null; total_amount: number | null;
    stripe_total_amount: number | null;
    last_payment_status: "succeeded" | "failed" | null; last_payment_at: string | null; last_payment_failed_at: string | null;
  };
  scout_credit_packages: Array<{
    package_id: string; label: string; credits: number;
    price_excl_tax: number; tax_rate: number; tax_amount: number; total_amount: number;
  }>;
  scout_credit_purchasable: boolean;
};
export type AdminStripeOverviewRow = {
  organization_id: string; organization_name: string | null; contract_status: string | null;
  contract_monthly_fee: number | null; customer_created: boolean; payment_method_available: boolean;
  subscription_payment_state: string | null; subscription_status: string | null; current_period_end: string | null;
  cancel_at_period_end: boolean | null;
  subscription_amount_excl_tax: number | null; subscription_total_amount: number | null; subscription_stripe_total_amount: number | null;
  last_payment_status: string | null; last_payment_at: string | null; last_payment_failed_at: string | null;
  open_issue_count: number; sync_flags: string[];
};
export type AdminStripeOrganizationDetail = {
  organization_id: string; stripe_customer_id: string | null; livemode: boolean | null;
  payment_method_available: boolean; payment_method_checked_at: string | null;
  stripe_subscription_id: string | null; subscription_status: string | null; payment_state: string | null; synced_at: string | null;
  recent_checkouts: Array<{
    record_id: string; purpose: string; status: string; expected_amount: number | null;
    amount_excl_tax: number | null; tax_rate: number | null; tax_amount: number | null; success_fee_id: string | null;
    credits: number | null; stripe_checkout_session_id: string | null; stripe_payment_intent_id: string | null;
    created_at: string; completed_at: string | null;
  }>;
};
export type AdminSuccessFeePaymentRow = {
  fee_id: string; organization_id: string; organization_name: string | null; invoice_number: string | null;
  fee_status: string; total_amount: number | null; paid_at: string | null;
  payment_method: "card" | "bank_transfer" | null; card_checkout_status: string | null; card_checkout_at: string | null;
  open_issue_count: number;
};
export type AdminStripeIssue = {
  issue_id: string; issue_type: string; severity: string; organization_id: string | null; organization_name: string | null;
  success_fee_id: string | null; detail: string | null; stripe_event_id: string | null; stripe_object_id: string | null;
  created_at: string; resolved_at: string | null; resolution_note: string | null;
};
export type AdminScoutCreditPackage = {
  package_id: string; label: string; credits_count: number;
  price_excl_tax: number; tax_rate: number; tax_amount: number; total_amount: number;
  active: boolean; updated_at: string;
};

// ----- 0049 月額カード決済の支払履歴・適格請求書 -----
export type SubscriptionInvoicePaymentResult = {
  result: "recorded" | "already_recorded" | "subscription_not_synced" | "ignored_zero_amount" | "integrity_issue";
  payment_id?: string; invoice_number?: string; organization_id?: string;
};
export type CompanySubscriptionInvoice = {
  payment_id: string; invoice_number: string; period_start: string; period_end: string;
  amount_excl_tax: number; tax_rate: number; tax_amount: number; total_amount: number;
  paid_at: string; payment_method: "credit_card"; document_id: string | null;
};
export type AdminSubscriptionInvoice = {
  payment_id: string; organization_id: string; invoice_number: string; stripe_invoice_id: string;
  period_start: string; period_end: string; amount_excl_tax: number; tax_rate: number; tax_amount: number;
  total_amount: number; paid_at: string; document_id: string | null; document_generated_at: string | null;
};
export type AdminUnissuedSubscriptionInvoice = {
  payment_id: string; organization_id: string; invoice_number: string; paid_at: string; missing: string[];
};

export type Database = {
  // 【重要】このマーカーは @supabase/supabase-js 2.112.2 では49件の型エラーの
  // 解消には至らなかった（実機npm run typecheckで確認済み）。原因は
  // @supabase/ssr@0.5.2（0.x系＝pre-1.0）と@supabase/supabase-js 2.112.2の
  // 組み合わせ自体の非互換の可能性が高いと判断し、package.jsonでは
  // @supabase/supabase-js を 2.45.4 に固定する方針とした（package.json参照）。
  // 2.45.4を前提とする場合、このマーカーはおそらく参照されず無害な未使用
  // プロパティになる。将来 @supabase/ssr と @supabase/supabase-js を両方
  // 意図的にアップグレードする場合は、`npm list @supabase/postgrest-js`で
  // 実際のバージョンを確認しこの値を見直すこと（推測で値を変更しない）。
  __InternalSupabase: {
    PostgrestVersion: "12.2.3";
  };
  public: {
    Tables: {
      profiles: {
        // display_name は持たない（表示名は stylist_profiles.public_name）。
        // onboarded(boolean) は廃止し onboarding_step(int) で進捗を管理する。
        // avatar_path は avatarsバケット(非公開)内のパスのみを保持し、URLは持たない。
        // 書き込みは save_stylist_profile() RPC経由のみ（直接INSERT/UPDATE権限は無い）。
        Row: { id: string; role: UserRole; avatar_path: string | null; onboarding_step: number; profile_version: number } & Timestamps;
        Insert: Record<string, never>; // 直接INSERT不可（handle_new_userトリガーがsecurity definerで作成）
        Update: Record<string, never>; // 直接UPDATE不可（save_stylist_profile() RPC経由のみ）
        Relationships: [];
      };
      stylist_private: {
        // 書き込みは save_stylist_profile() RPC経由のみ（直接INSERT/UPDATE権限は無い）。
        // handle_new_user()では作成しない（upsertのため事前作成不要）。
        // birth_date: 0070（草案・未適用）で追加予定。未適用のDBには存在しないため任意扱い（本人のみ閲覧。サロンへは満年齢のみ）。
        Row: { user_id: string; full_name: string | null; age_band: AgeBand | null; gender: GenderType | null; birth_date?: string | null; age_display_mode?: AgeDisplayMode | null } & Timestamps;
        Insert: Record<string, never>;
        Update: Record<string, never>;
        Relationships: [];
      };
      stylist_profiles: {
        // 書き込みは save_stylist_profile() RPC経由のみ（直接INSERT/UPDATE権限は無い）。
        // handle_new_user()では作成しない（upsertのため事前作成不要）。
        Row: {
          user_id: string; public_name: string | null; visibility: ProfileVisibility;
          shampoo_style?: string | null;
          prefecture: string | null; desired_work_location: string | null;
          experience_years: number | null; current_position: string | null; specialties: string[];
          employment_type: EmploymentType | null; job_change_intent: JobChangeIntent;
          desired_salary_range: SalaryBand | null;
          /** @deprecated sns_linksへ統合済み。save_stylist_profile()は以後書き込まない。 */
          instagram_handle: string | null;
          bio: string | null;
          sns_links: SnsLink[];
          value_priorities: string[] | null;
        } & Timestamps;
        Insert: Record<string, never>;
        Update: Record<string, never>;
        Relationships: [];
      };
      salon_profiles: {
        // save_stylist_profileと対称構造。書き込みは save_salon_profile() RPC経由のみ。
        // handle_new_user()では作成しない（upsertのため事前作成不要）。
        // hotpepper_url: 0014で追加。null許容、https://beauty.hotpepper.jp/ 配下のみ
        // （CHECK制約）。
        Row: {
          user_id: string; salon_name: string | null; visibility: ProfileVisibility;
          prefecture: string | null; city: string | null; street_address: string | null;
          culture_description: string | null; employee_size_code: string | null;
          target_specialties: string[]; instagram_handle: string | null; bio: string | null;
          hotpepper_url: string | null;
        } & Timestamps;
        Insert: Record<string, never>;
        Update: Record<string, never>;
        Relationships: [];
      };
      salon_photos: {
        // 0014で追加。サロンの内装(interior)・雰囲気(atmosphere)画像、各カテゴリ
        // 最大3枚。書き込みは add_salon_photo() / update_salon_photo_sort_order() /
        // delete_salon_photo() RPC経由のみ。RLSはSELECTも本人のみ（美容師からの
        // 直接SELECTは不可。PUBLICサロンの閲覧は0015のget_public_salon_photos()経由）。
        Row: {
          id: string; salon_user_id: string; category: SalonPhotoCategory;
          storage_path: string; sort_order: number; created_at: string;
        };
        Insert: Record<string, never>;
        Update: Record<string, never>;
        Relationships: [];
      };
      salon_links: {
        // 0015で追加。サロンの外部リンク（最大5件）。salon_photosとは異なり、
        // RLSでサロン本人が直接INSERT/UPDATE/DELETE可能（RPC経由に限定しない）。
        // 美容師からの直接SELECTはRLSで許可せず、get_public_salon_links()経由のみ。
        Row: {
          id: string; salon_user_id: string; link_type: SalonLinkType;
          label: string | null; url: string; sort_order: number; created_at: string;
        };
        Insert: {
          id?: string; salon_user_id: string; link_type: SalonLinkType;
          label?: string | null; url: string; sort_order: number; created_at?: string;
        };
        Update: {
          id?: string; salon_user_id?: string; link_type?: SalonLinkType;
          label?: string | null; url?: string; sort_order?: number; created_at?: string;
        };
        Relationships: [];
      };
      employee_size_master: {
        // 従業員数区分マスタ。SELECTのみ(is_active行のみ)。authenticatedに閲覧を許可。
        Row: { code: string; label: string; sort_order: number; is_active: boolean };
        Insert: Record<string, never>;
        Update: Record<string, never>;
        Relationships: [];
      };
      user_settings: {
        // 書き込みは save_stylist_profile() RPC経由のみ（直接INSERT/UPDATE権限は無い）。
        Row: { user_id: string; scout_enabled: boolean; scout_prefs: Json; notify_email: boolean; line_linked: boolean } & Timestamps;
        Insert: Record<string, never>;
        Update: Record<string, never>;
        Relationships: [];
      };
      pending_diagnoses: {
        // RLSポリシー・authenticated/anonへのGRANTは一切無い（service role専用テーブル）。
        // INSERT: app/api/diagnosis/guest（service roleクライアント）が行う。
        // UPDATE: start/complete_pending_diagnosis_claim() RPC(SECURITY DEFINER)経由のみ。
        // TypeScript上のInsert/Update型は「service roleクライアントが実際に送る形」を表す
        // ものであり、authenticated/anonのクライアントでは実行時にDB側のGRANTが無いため
        // 拒否される（型だけでは呼び出し元の権限までは表現できない点に注意）。
        Row: {
          id: string; claim_token: string; mode: DiagnosisModeDb; answers: Json;
          diagnosis_version: string; created_at: string; expires_at: string;
          claim_status: PendingDiagnosisClaimStatus;
          claimed_by: string | null; claimed_at: string | null;
        };
        Insert: {
          id?: string; claim_token?: string; mode?: DiagnosisModeDb; answers: Json;
          diagnosis_version: string; created_at?: string; expires_at?: string;
          claim_status?: PendingDiagnosisClaimStatus;
          claimed_by?: string | null; claimed_at?: string | null;
        };
        Update: Record<string, never>; // start/complete_pending_diagnosis_claim() RPC経由のみ
        Relationships: [];
      };
      account_recovery_requests: {
        // RLSポリシー・authenticated/anonへのGRANTは一切無い（service role専用テーブル）。
        // 「登録メールアドレスが分からない方」向け問い合わせの保存先。既存アカウントとの
        // 自動照合・存在確認は一切行わない。書き込みは app/api/account-recovery
        // （service roleクライアント）のみ。読み出しは誰も（送信者本人含め）できない。
        Row: {
          id: string; display_name: string; account_type: AccountRecoveryAccountType;
          salon_name: string; prefecture: string; instagram_handle: string | null;
          approximate_period: string; contact_email: string; notes: string | null;
          status: AccountRecoveryStatus; created_at: string;
        };
        Insert: {
          id?: string; display_name: string; account_type: AccountRecoveryAccountType;
          salon_name: string; prefecture: string; instagram_handle?: string | null;
          approximate_period: string; contact_email: string; notes?: string | null;
          status?: AccountRecoveryStatus; created_at?: string;
        };
        Update: Record<string, never>; // アプリからは更新しない(管理者が手動対応)
        Relationships: [];
      };
      stylist_core_type_history: {
        // RLS: SELECTのみ(本人)。INSERT/UPDATEのGRANTは無い。書き込みは
        // save_core_type_result() RPC専用(クライアントからの直接書き込み不可)。
        Row: {
          id: string; user_id: string; diagnosis_result_id: string;
          top_type_code: StylistCoreType; second_type_code: StylistCoreType;
          score_gap: number; match_scores: Json; created_at: string;
        };
        Insert: Record<string, never>;
        Update: Record<string, never>;
        Relationships: [];
      };
      stylist_core_type_assignments: {
        // RLS: SELECTのみ(本人)。INSERT/UPDATEのGRANTは無い。書き込みは
        // save_core_type_result() RPC専用。初回のみ作成され、以後上書きされない
        // （将来のstability_algorithm用UPDATE経路は別途専用RPCで追加する想定）。
        Row: {
          user_id: string; core_type_code: StylistCoreType;
          source_diagnosis_result_id: string; assignment_method: string;
          assigned_at: string; updated_at: string;
        };
        Insert: Record<string, never>;
        Update: Record<string, never>;
        Relationships: [];
      };
      user_roles: {
        // RLS: SELECTのみ(本人)。INSERT/UPDATE/DELETEのGRANTは無い。書き込みは
        // save_stylist_profile()/save_salon_profile() RPCのオンボーディング
        // 完了時のみ(複数role対応)。
        Row: {
          user_id: string; role: UserRole; created_at: string;
        };
        Insert: Record<string, never>;
        Update: Record<string, never>;
        Relationships: [];
      };
      salon_culture_profiles: {
        // RLS: SELECTのみ(本人)。INSERT/UPDATEのGRANTは無い。書き込みは
        // save_salon_culture_profile() RPC専用(クライアントからの直接書き込み不可)。
        // Sprint1: current_cultureのみ。aspired_cultureは無い。
        Row: {
          id: string; salon_user_id: string; status: SalonCultureStatus;
          respondent_role: SalonCultureRespondentRole | null; respondent_user_id: string | null;
          current_step: number; answers: Json; culture_axes: SalonCultureAxes | null;
          value_priorities: string[] | null; comment: string | null; ai_summary: string | null;
        } & Timestamps;
        Insert: Record<string, never>;
        Update: Record<string, never>;
        Relationships: [];
      };
      stylist_preference_profiles: {
        // RLS: SELECTのみ(本人)。INSERT/UPDATEのGRANTは無い。書き込みは
        // save_stylist_preference_profile() RPC専用(クライアントからの直接書き込み不可)。
        // 美容師「働きたいサロン環境」Preference(8軸)。既存30問診断とは別物。
        Row: {
          id: string; stylist_user_id: string; status: StylistPreferenceStatus;
          current_step: number; answers: Json; preference_axes: StylistPreferenceAxes | null;
        } & Timestamps;
        Insert: Record<string, never>;
        Update: Record<string, never>;
        Relationships: [];
      };
      stylist_favorite_salons: {
        // 0017で追加。SELECTは美容師本人のみ、書き込みはset_favorite_salon() RPC専用。
        Row: { stylist_user_id: string; salon_user_id: string; created_at: string };
        Insert: Record<string, never>;
        Update: Record<string, never>;
        Relationships: [];
      };
      stylist_salon_interests: {
        // 0018で追加。美容師本人は送信状態のみSELECT可。書き込みは専用RPC。
        // 0032でstore_id、0035でid(surrogate PK)を追加し、salon_user_idをnullable化。
        // store単位Interest(set_store_interest)ではsalon_user_idはNULLのまま保存される。
        Row: {
          id: string; stylist_user_id: string; salon_user_id: string | null;
          store_id: string | null; created_at: string;
          /** 0095で追加。visit=見学／trial=体験入店（適用前のDBには無い。無ければ見学扱い）。 */
          kind?: "visit" | "trial" | "interview";
        };
        Insert: Record<string, never>;
        Update: Record<string, never>;
        Relationships: [];
      };
      stylist_match_profiles: {
        Row: {
          stylist_user_id: string; primary_goal: string; secondary_goals: string[];
          career_stage: string; evidence_period_months: number | null;
          avg_monthly_technical_sales: number | null; avg_monthly_retail_sales: number | null;
          avg_monthly_clients: number | null; avg_monthly_named_clients: number | null;
          average_ticket: number | null; repeat_rate: number | null;
          monthly_working_days: number | null; average_daily_hours: number | null;
          self_acquired_clients: number | null; expected_transfer_clients: number | null;
          assistant_usage: string | null; wants_performance_offer: boolean; status: string;
          verification_status: string; consistency_issues: string[];
          created_at: string; updated_at: string;
        };
        Insert: Record<string, never>;
        Update: Record<string, never>;
        Relationships: [];
      };
      stylist_evidence_documents: {
        Row: {
          id: string; stylist_user_id: string; document_type: string;
          storage_path: string; original_file_name: string;
          review_status: string; review_reason: string | null; review_note: string | null;
          reviewed_by: string | null; created_at: string; reviewed_at: string | null;
        };
        Insert: Record<string, never>;
        Update: Record<string, never>;
        Relationships: [];
      };
      platform_admins: {
        Row: { user_id: string; created_at: string };
        Insert: Record<string, never>;
        Update: Record<string, never>;
        Relationships: [];
      };
      stylist_match_verification_snapshots: {
        // 承認時点の主要4項目のみを保持する変更検知用の記録。
        // 「4項目すべてを資料が証明した」という意味は持たない
        // （0022_performance_salary_offers.sqlのコメント参照）。
        Row: {
          id: string; stylist_user_id: string; evidence_document_id: string | null;
          avg_monthly_technical_sales: number | null; avg_monthly_clients: number | null;
          avg_monthly_named_clients: number | null; average_ticket: number | null;
          verified_by: string | null; verified_at: string; created_at: string;
        };
        Insert: Record<string, never>;
        Update: Record<string, never>;
        Relationships: [];
      };
      notifications: {
        // typeはDB側CHECK制約で許容値を列挙している(0023_notifications.sql参照)。
        // 書き込みはcreate_notification/mark_notification_read/
        // mark_all_notifications_read(いずれもSECURITY DEFINER)経由のみ。
        Row: {
          id: string; user_id: string; type: string; title: string; message: string;
          related_entity_type: string | null; related_entity_id: string | null;
          is_read: boolean; created_at: string; read_at: string | null;
          // 0038で追加。通知の遷移先（アプリ内の相対パス）。nullなら従来どおりtypeごとの固定遷移先。
          link_path: string | null;
        };
        Insert: Record<string, never>;
        Update: Record<string, never>;
        Relationships: [];
      };
      salary_offers: {
        Row: {
          id: string; salon_user_id: string; stylist_user_id: string;
          monthly_guarantee: number; performance_addition: number;
          performance_condition: string | null; guarantee_months: number;
          salon_message: string | null; status: string; response_reason: string | null;
          response_note: string | null; responded_at: string | null;
          created_at: string; updated_at: string;
          // 0032で追加。旧create_salary_offer経由の行ではstore_idがnullのことがある。
          store_id: string | null; created_by_user_id: string | null;
        };
        Insert: Record<string, never>;
        Update: Record<string, never>;
        Relationships: [];
      };
      scouts: {
        // 0025で追加。SELECTはsalon_user_id/stylist_user_id本人のみ。
        // 書き込みはsend_scout/mark_scout_read/respond_scout経由のみ。
        // store_id/created_by_user_idは0032で追加済みの列（Phase 5で型定義を追従）。
        Row: {
          id: string; salon_user_id: string; stylist_user_id: string;
          message: string; template_type: string | null; matching_score: number | null;
          read_status: string; response_status: string; response_message: string | null;
          sent_at: string; read_at: string | null; responded_at: string | null;
          created_at: string; store_id: string | null; created_by_user_id: string | null;
        };
        Insert: Record<string, never>;
        Update: Record<string, never>;
        Relationships: [];
      };
      salon_scout_quotas: {
        // 0025で追加。SELECTはsalon_user_id本人のみ。書き込みRPCはVer.1では
        // 用意しない（行が無いサロンはsend_scout側でデフォルト値として扱う）。
        Row: {
          salon_user_id: string; monthly_free_limit: number; additional_credits: number;
          updated_at: string;
        };
        Insert: Record<string, never>;
        Update: Record<string, never>;
        Relationships: [];
      };
      salon_organizations: {
        // 0026で追加。SELECTはis_organization_member()経由でアクセス可能な
        // 会社のみ（0026 RLS）。legacy_salon_user_idは0027で追加（旧
        // salon_profilesバックフィル専用のprovenance、新規登録ではNULL）。
        // 書き込みはsave_salon_profile() RPC経由のみ。
        Row: {
          id: string; name: string; status: string;
          legacy_salon_user_id: string | null;
          // 0043で追加。年度の開始月(1〜12、既定4)。会社のメンバーなら読める。変更は運営者のみ。
          fiscal_year_start_month: number;
          created_at: string; updated_at: string;
        };
        Insert: Record<string, never>;
        Update: Record<string, never>;
        Relationships: [];
      };
      salon_stores: {
        // 0026で追加。SELECTはis_store_accessible()経由でアクセス可能な
        // 店舗のみ（0026 RLS）。legacy_salon_user_idは0027で追加（旧
        // salon_profilesバックフィル専用のprovenance、新規登録ではNULL）。
        // 書き込みはsave_salon_profile() RPC経由のみ。
        Row: {
          id: string; organization_id: string; store_name: string; status: string;
          usage_status: string; prefecture: string | null; city: string | null;
          legacy_salon_user_id: string | null;
          created_at: string; updated_at: string;
        };
        Insert: Record<string, never>;
        Update: Record<string, never>;
        Relationships: [];
      };
      organization_members: {
        // 0026で追加。SELECTは自分の行のみ（RLS: organization_members_select_own）。
        // UIで書き込みボタンの出し分け（表示上のヒント）にだけ使う。権限の本体はDB(RPC)側。
        Row: { organization_id: string; user_id: string; role: string; created_at: string };
        Insert: Record<string, never>;
        Update: Record<string, never>;
        Relationships: [];
      };
      store_members: {
        // 0026で追加。SELECTは自分の行のみ（RLS: store_members_select_own）。
        Row: { store_id: string; user_id: string; role: string; created_at: string };
        Insert: Record<string, never>;
        Update: Record<string, never>;
        Relationships: [];
      };
      diagnosis_results: {
        // AI生成物(ai_essence等)は持たない。diagnosis_ai_outputs を参照。
        Row: {
          id: string; user_id: string; diagnosis_version: string; mode: DiagnosisModeDb; answers: Json;
          craft_score: number; sense_score: number; hospitality_score: number;
          brand_score: number; drive_score: number; mentor_score: number;
          type_id: string; type_name: string; market_value_score: number | null; salary_band: string | null;
          source_pending_id: string | null; ai_status: AiGenerationStatus; created_at: string;
        };
        Insert: {
          id?: string; user_id: string; diagnosis_version: string; mode?: DiagnosisModeDb; answers: Json;
          craft_score: number; sense_score: number; hospitality_score: number;
          brand_score: number; drive_score: number; mentor_score: number;
          type_id: string; type_name: string; market_value_score?: number | null; salary_band?: string | null;
          source_pending_id?: string | null; ai_status?: AiGenerationStatus; created_at?: string;
        };
        // ai_status以外は不変。ai_statusもset_diagnosis_ai_status() RPC経由でのみ変更可能
        // （直接UPDATE権限は無い）。
        Update: Record<string, never>;
        Relationships: [];
      };
      diagnosis_ai_outputs: {
        // 書き込み(INSERT/UPDATEとも)は create_ai_output() / activate_ai_output() RPC経由のみ。
        Row: {
          id: string; diagnosis_result_id: string; output_type: AiOutputType;
          provider: string; model: string; prompt_version: string;
          response: Json; is_current: boolean; created_at: string;
        };
        Insert: Record<string, never>;
        Update: Record<string, never>;
        Relationships: [];
      };
      salon_culture_ai_outputs: {
        // 書き込み(INSERT/UPDATEとも)は create_salon_culture_ai_output() /
        // activate_salon_culture_ai_output() RPC経由のみ。diagnosis_results/
        // 旧14問診断には一切依存しない（salon_culture_profiles(id)に直接紐づく）。
        Row: {
          id: string; salon_culture_profile_id: string; output_type: AiOutputType;
          provider: string; model: string; prompt_version: string;
          response: Json; is_current: boolean; created_at: string;
        };
        Insert: Record<string, never>;
        Update: Record<string, never>;
        Relationships: [];
      };
      salon_store_profiles: {
        // 0029で追加。店舗単位プロフィール。store_idが主軸（auth userはPKに
        // しない）。SELECTはis_store_accessible()経由でアクセス可能な店舗のみ
        // （0029 RLS）。書き込みはsave_salon_store_profile() RPC経由のみ(0030)。
        Row: {
          store_id: string; salon_name: string | null; visibility: ProfileVisibility;
          shampoo_style?: string | null;
          prefecture: string | null; city: string | null; street_address: string | null;
          culture_description: string | null; employee_size_code: string | null;
          target_specialties: string[]; bio: string | null; hotpepper_url: string | null;
          // 0088（レビュー中・未適用）。intro_unified_at は表示制御の印（文章は削除しない）。intro_revision は保存時の競合検出。
          intro_revision: number; intro_unified_at: string | null; text_guard_since: string | null;
        } & Timestamps;
        Insert: Record<string, never>;
        Update: Record<string, never>;
        Relationships: [];
      };
      salon_store_culture_profiles: {
        // 0029で追加。店舗単位の「サロンらしさ」12軸診断。store_idが主軸
        // （salon_user_idは持たない）。SELECTはis_store_accessible()経由で
        // アクセス可能な店舗のみ（0029 RLS）。書き込みは
        // save_salon_store_culture_profile() RPC経由のみ(0030)。
        Row: {
          id: string; store_id: string; status: SalonCultureStatus;
          respondent_role: SalonCultureRespondentRole | null; respondent_user_id: string | null;
          current_step: number; answers: Json; culture_axes: SalonCultureAxes | null;
          value_priorities: string[] | null; comment: string | null; ai_summary: string | null;
        } & Timestamps;
        Insert: Record<string, never>;
        Update: Record<string, never>;
        Relationships: [];
      };
      salon_culture_analysis_answers: {
        // 0056（未適用・レビュー中）で追加。サロンらしさ追加分析（salon-analysis-v1）の追加5問の回答。
        // 本人（salon_user_id）か店舗（store_id）のどちらか一方の行。SELECTのみ。
        // 書き込みは save_salon_culture_analysis_answers / save_salon_store_culture_analysis_answers のみ。
        Row: {
          id: string; analysis_version: string; salon_user_id: string | null; store_id: string | null;
          answers: Json; base_snapshot: Json; respondent_user_id: string | null;
        } & Timestamps;
        Insert: Record<string, never>;
        Update: Record<string, never>;
        Relationships: [];
      };
    };
    Views: {
      [_ in never]: never;
    };
    Functions: {
      save_stylist_profile_with_shampoo: { Args: { p_profile: Json; p_shampoo_style: string }; Returns: Json };
      save_new_salon_with_shampoo: { Args: { p_profile: Json; p_shampoo_style: string }; Returns: Json };
      get_public_store_shampoo: { Args: { p_id: string }; Returns: string | null };
      get_public_stylist_shampoo: { Args: { p_ids: string[] }; Returns: { stylist_id: string; shampoo_style: string | null }[] };
      admin_today_visit_agenda: { Args: Record<string, never>; Returns: { request_id: string; kind: string; scheduled_time: string | null; salon_name: string; stylist_name: string; link_path: string }[] };
      service_visit_day_reminders: { Args: Record<string, never>; Returns: undefined };
      save_stylist_profile: {
        Args: {
          p_public_name: string;
          p_full_name: string;
          p_age_band: AgeBand;
          p_gender: GenderType;
          p_prefecture: string;
          p_desired_work_location: string | null;
          p_experience_years: number | null;
          p_current_position: string | null;
          p_specialties: string[];
          p_employment_type: EmploymentType;
          p_job_change_intent: JobChangeIntent;
          p_desired_salary_range: SalaryBand | null;
          p_sns_links: SnsLink[];
          p_bio: string | null;
          p_visibility: ProfileVisibility;
          p_scout_enabled: boolean;
          p_avatar_path: string | null;
          p_value_priorities: string[];
        };
        Returns: Database["public"]["Tables"]["profiles"]["Row"];
      };
      save_stylist_profile_v2: {
        Args: {
          p_public_name: string;
          p_full_name: string;
          p_age_band: AgeBand;
          p_gender: GenderType;
          p_prefecture: string;
          p_desired_work_location: string | null;
          p_experience_years: number | null;
          p_current_position: string | null;
          p_specialties: string[];
          p_employment_type: EmploymentType;
          p_job_change_intent: JobChangeIntent;
          p_desired_salary_range: SalaryBand | null;
          p_sns_links: SnsLink[];
          p_bio: string | null;
          p_visibility: ProfileVisibility;
          p_scout_enabled: boolean;
          p_avatar_path: string | null;
          p_value_priorities: string[];
          p_birth_date: string;
          p_age_display_mode: AgeDisplayMode;
        };
        Returns: Database["public"]["Tables"]["profiles"]["Row"];
      };
      save_salon_profile: {
        Args: {
          p_salon_name: string;
          p_prefecture: string;
          p_city: string | null;
          p_street_address: string | null;
          p_culture_description: string | null;
          p_employee_size_code: string | null;
          p_target_specialties: string[];
          p_instagram_handle: string | null;
          p_bio: string | null;
          p_visibility: ProfileVisibility;
          p_avatar_path: string | null;
          // 0014で追加。SQL側は default null のため、既存呼び出し元は
          // このプロパティを渡さなくても引き続き動作する。
          p_hotpepper_url?: string | null;
        };
        Returns: Database["public"]["Tables"]["profiles"]["Row"];
      };
      update_salon_logo: {
        // 0057で追加（ドラフト）。ロゴ(profiles.avatar_path)だけを更新する。salon_profilesには触れない。
        Args: {
          p_avatar_path: string | null;
        };
        Returns: Database["public"]["Tables"]["profiles"]["Row"];
      };
      add_salon_photo: {
        // 0014で追加。caller=salon role・storage_pathの本人所有権・categoryの
        // 整合性はRPC内部（SQL側）で検証する。クライアントはstorage_pathの
        // 文字列を渡すのみ。
        Args: {
          p_category: SalonPhotoCategory;
          p_storage_path: string;
          p_sort_order: number;
        };
        Returns: Database["public"]["Tables"]["salon_photos"]["Row"];
      };
      update_salon_photo_sort_order: {
        // 0014で追加。並び順のみ更新可能（category/storage_pathは変更不可）。
        Args: {
          p_photo_id: string;
          p_sort_order: number;
        };
        Returns: Database["public"]["Tables"]["salon_photos"]["Row"];
      };
      delete_salon_photo: {
        // 0014で追加。DB行の削除のみ（Storageオブジェクト自体の削除は含まない）。
        Args: {
          p_photo_id: string;
        };
        Returns: undefined;
      };
      save_core_type_result: {
        // p_diagnosis_result_id のみ受け取る。matchScore等はRPCがSQL側で
        // 診断結果の生スコアから独自に再計算するため、クライアントから
        // 計算結果を渡すパラメータは存在しない。
        Args: {
          p_diagnosis_result_id: string;
        };
        Returns: Database["public"]["Tables"]["stylist_core_type_history"]["Row"];
      };
      save_salon_culture_profile: {
        // p_answersは選択肢コード・スライダー生値のみ。CultureAxisの数値化・
        // AI要約の生成はRPCがSQL側で行うため、計算結果を渡すパラメータは無い。
        Args: {
          p_status: SalonCultureStatus;
          p_respondent_role: SalonCultureRespondentRole | null;
          p_current_step: number;
          p_answers: Json;
          p_value_priorities: string[] | null;
          p_comment: string | null;
        };
        Returns: Database["public"]["Tables"]["salon_culture_profiles"]["Row"];
      };
      save_stylist_preference_profile: {
        // p_answersはq1〜q8の生の回答値(1〜5)のみ。0/25/50/75/100への変換は
        // RPCがSQL側で行うため、計算結果を渡すパラメータは無い。
        Args: {
          p_status: StylistPreferenceStatus;
          p_current_step: number;
          p_answers: Json;
        };
        Returns: Database["public"]["Tables"]["stylist_preference_profiles"]["Row"];
      };
      calculate_stylist_salon_match: {
        // 引数は対象サロンのuser_idのみ。呼び出し美容師自身はRPC内部で
        // auth.uid()から取得する（stylist_user_idは引数に取らない）。
        // 生のpreference_axes/culture_axesは返らず、計算済みスコアのみ。
        Args: {
          p_salon_user_id: string;
        };
        // 0011_stylist_salon_matching.sqlのjsonb_build_object()が実際に
        // 返すキー名と完全一致させている（available=false時はreasonのみ、
        // available=true時はoverall_score/axis_scoresのみを含むjsonbだが、
        // JSで存在しないキーへアクセスするとundefinedになるため、TS側では
        // 「常に4フィールドが存在し、該当しない場合はnull」という形で
        // 表現する）。
        Returns: {
          available: boolean;
          reason: string | null;
          overall_score: number | null;
          axis_scores: {
            education: number | null;
            challenge: number | null;
            personal_brand: number | null;
            collaboration: number | null;
            autonomy: number | null;
            work_flexibility: number | null;
            relationship_distance: number | null;
            hierarchy: number | null;
          } | null;
        };
      };
      calculate_salon_stylist_match: {
        // 0025で追加。引数は対象美容師のuser_idのみ。呼び出しサロン自身は
        // RPC内部でauth.uid()から取得する。0025で新設した内部専用関数
        // calculate_match_axes()に計算を委譲しており、同じペアであれば
        // calculate_stylist_salon_matchと完全に同じ戻り値になる
        // （数式・キー名は完全に共通のため、ここも同一のReturns shape）。
        Args: {
          p_stylist_user_id: string;
        };
        Returns: {
          available: boolean;
          reason: string | null;
          overall_score: number | null;
          axis_scores: {
            education: number | null;
            challenge: number | null;
            personal_brand: number | null;
            collaboration: number | null;
            autonomy: number | null;
            work_flexibility: number | null;
            relationship_distance: number | null;
            hierarchy: number | null;
          } | null;
        };
      };
      calculate_store_stylist_match: {
        // 0031で追加。calculate_salon_stylist_matchのstore版。アクセス権は
        // auth.uid()所有ではなくis_store_accessible(p_store_id)で判定する。
        // 計算元はsalon_store_culture_profiles（store単位）。Returns shapeは
        // calculate_salon_stylist_matchと完全に同一。
        Args: {
          p_store_id: string;
          p_stylist_user_id: string;
        };
        Returns: {
          available: boolean;
          reason: string | null;
          overall_score: number | null;
          axis_scores: {
            education: number | null;
            challenge: number | null;
            personal_brand: number | null;
            collaboration: number | null;
            autonomy: number | null;
            work_flexibility: number | null;
            relationship_distance: number | null;
            hierarchy: number | null;
          } | null;
        };
      };
      set_favorite_salon: {
        Args: { p_salon_user_id: string; p_favorite: boolean };
        Returns: boolean;
      };
      set_salon_interest: {
        Args: { p_salon_user_id: string; p_interested: boolean };
        Returns: boolean;
      };
      get_received_salon_interests: {
        Args: Record<string, never>;
        Returns: Array<{
          stylist_user_id: string;
          created_at: string;
          public_name: string | null;
          prefecture: string | null;
          desired_work_location: string | null;
          experience_years: number | null;
          current_position: string | null;
          specialties: string[];
          job_change_intent: JobChangeIntent;
          bio: string | null;
          match_profile: {
            primary_goal: string; secondary_goals: string[]; career_stage: string;
            wants_performance_offer: boolean;
            evidence_period_months: number | null; avg_monthly_technical_sales: number | null;
            avg_monthly_retail_sales: number | null; avg_monthly_clients: number | null;
            avg_monthly_named_clients: number | null; average_ticket: number | null;
            repeat_rate: number | null; monthly_working_days: number | null;
            average_daily_hours: number | null; self_acquired_clients: number | null;
            expected_transfer_clients: number | null; assistant_usage: string | null;
            verification_status: string; consistency_issues: string[];
            evidence_document_count: number;
          } | null;
        }>;
      };
      register_stylist_evidence_document: {
        Args: { p_document_type: string; p_storage_path: string; p_original_file_name: string };
        Returns: Database["public"]["Tables"]["stylist_evidence_documents"]["Row"];
      };
      delete_stylist_evidence_document: {
        Args: { p_document_id: string };
        Returns: string;
      };
      is_platform_admin: { Args: Record<string, never>; Returns: boolean };
      get_admin_evidence_queue: {
        Args: Record<string, never>;
        Returns: Array<{
          id: string; stylist_user_id: string; public_name: string | null;
          document_type: string; storage_path: string; original_file_name: string;
          review_status: string; review_reason: string | null; review_note: string | null;
          created_at: string; reviewed_at: string | null;
          declared_metrics: {
            evidence_period_months: number | null; avg_monthly_technical_sales: number | null;
            avg_monthly_clients: number | null; avg_monthly_named_clients: number | null;
            average_ticket: number | null; expected_transfer_clients: number | null;
          };
        }>;
      };
      review_stylist_evidence_document: {
        Args: { p_document_id: string; p_decision: string; p_reason: string; p_note: string | null };
        Returns: boolean;
      };
      save_stylist_match_profile: {
        Args: {
          p_primary_goal: string; p_secondary_goals: string[]; p_career_stage: string;
          p_evidence_period_months: number | null; p_avg_monthly_technical_sales: number | null;
          p_avg_monthly_retail_sales: number | null; p_avg_monthly_clients: number | null;
          p_avg_monthly_named_clients: number | null; p_average_ticket: number | null;
          p_repeat_rate: number | null; p_monthly_working_days: number | null;
          p_average_daily_hours: number | null; p_self_acquired_clients: number | null;
          p_expected_transfer_clients: number | null; p_assistant_usage: string | null;
        };
        Returns: Database["public"]["Tables"]["stylist_match_profiles"]["Row"];
      };
      save_stylist_match_profile_v2: {
        Args: {
          p_primary_goal: string; p_secondary_goals: string[]; p_career_stage: string;
          p_wants_performance_offer: boolean;
          p_evidence_period_months: number | null; p_avg_monthly_technical_sales: number | null;
          p_avg_monthly_retail_sales: number | null; p_avg_monthly_clients: number | null;
          p_avg_monthly_named_clients: number | null; p_average_ticket: number | null;
          p_repeat_rate: number | null; p_monthly_working_days: number | null;
          p_average_daily_hours: number | null; p_self_acquired_clients: number | null;
          p_expected_transfer_clients: number | null; p_assistant_usage: string | null;
        };
        Returns: Database["public"]["Tables"]["stylist_match_profiles"]["Row"];
      };
      create_salary_offer: {
        Args: {
          p_stylist_user_id: string; p_monthly_guarantee: number; p_performance_addition: number;
          p_guarantee_months: number; p_performance_condition: string | null; p_salon_message: string | null;
        };
        Returns: Database["public"]["Tables"]["salary_offers"]["Row"];
      };
      get_stylist_public_extended_enabled: {
        // 0070（草案・未適用）。サロン向け公開プロフィールの追加表示が有効かを返す（本人プレビュー用）。
        Args: Record<string, never>;
        Returns: boolean;
      };
      set_stylist_birth_date: {
        // 0070（草案・未適用）。本人の生年月日だけを保存する（必須登録。NULLは受け付けない）。
        Args: { p_birth_date: string };
        Returns: undefined;
      };
      set_stylist_age_display_mode: {
        // 0070（確定方針・草案）。サロンへの年齢の表示方法（exact=実年齢 / decade=年代）。本人のみ。
        Args: { p_mode: AgeDisplayMode };
        Returns: undefined;
      };
      request_stylist_age_disclosure: {
        // 0070（確定方針・草案）。店舗（can_manage_store_hiring）から、年代表示の美容師へ実年齢の開示を依頼する。重複は同じ依頼を返す。
        Args: { p_store_id: string; p_stylist_user_id: string };
        Returns: { status: AgeRequestDecision; created: boolean };
      };
      respond_age_disclosure_request: {
        // 0070（確定方針・草案）。美容師本人のみ。二重処理は同じ結果、逆の決定は 'age_disclosure_already_decided'。
        Args: { p_request_id: string; p_approve: boolean };
        Returns: { status: AgeRequestDecision };
      };
      get_my_age_disclosure_requests: {
        Args: Record<string, never>;
        Returns: Array<{
          request_id: string; store_id: string; store_name: string; prefecture: string | null; city: string | null;
          status: AgeRequestDecision; requested_at: string; decided_at: string | null;
        }>;
      };
      set_stylist_value_priorities: {
        // 0072（適用済み）。本人の value_priorities だけを更新する専用関数（ちょうど3件・重複なし・許可12項目）。
        Args: { p_value_priorities: string[] };
        Returns: undefined;
      };
      get_store_stylist_age_infos: {
        // 0070（確定方針・草案）。店舗にアクセスできるサロンへ、興味あり済み／候補の美容師の年齢情報（一覧と同じ規則）を返す。
        Args: { p_store_id: string; p_stylist_user_ids: string[] };
        Returns: Array<{
          stylist_user_id: string;
          age_display_mode: AgeDisplayMode | null;
          age_decade?: number;
          age?: number;
          age_request_status: AgeRequestStatus;
        }>;
      };
      create_salary_offer_v2: {
        // 0035で追加。store単位給与オファー作成。アクセス権はis_store_accessible(p_store_id)、
        // Interest確認はstore_id単位。evidence/verification条件は旧create_salary_offerと同一。
        Args: {
          p_store_id: string; p_stylist_user_id: string; p_monthly_guarantee: number;
          p_performance_addition: number; p_guarantee_months: number;
          p_performance_condition: string | null; p_salon_message: string | null;
        };
        Returns: Database["public"]["Tables"]["salary_offers"]["Row"];
      };
      set_store_interest: {
        // 0035で追加。store単位「話を聞いてみたい」の送信・取消。salon_user_idは渡さない。
        Args: { p_store_id: string; p_interested: boolean };
        Returns: boolean;
      };
      set_store_interest_v2: {
        // 0095で追加。種別（visit/trial）ごとの送信・取消。取消は店舗の公開・停止状態に関係なく可能。
        Args: { p_store_id: string; p_kind: "visit" | "trial" | "interview"; p_interested: boolean };
        Returns: boolean;
      };
      calculate_stylist_store_match: {
        // 0031で追加。美容師→店舗のmatching。Returns shapeは
        // calculate_stylist_salon_matchと完全に同一。
        Args: { p_store_id: string };
        Returns: Database["public"]["Functions"]["calculate_store_stylist_match"]["Returns"];
      };
      get_public_salon_stores: {
        // 0036で追加。美容師向けPUBLIC店舗一覧（visibility=PUBLICのみ）。
        Args: Record<string, never>;
        Returns: Array<{
          store_id: string; organization_id: string; store_name: string;
          prefecture: string | null; city: string | null;
          employee_size_code: string | null; target_specialties: string[];
          bio: string | null;
        }>;
      };
      get_public_salon_store_detail: {
        // 0036で追加。美容師向けPUBLIC店舗詳細。PUBLICでない場合はRPCが例外を返す。
        // cultureはstatus=completedの場合のみ非null。
        Args: { p_store_id: string };
        Returns: {
          available: boolean; store_id: string; organization_id: string; store_name: string;
          prefecture: string | null; city: string | null; street_address: string | null;
          culture_description: string | null; employee_size_code: string | null;
          target_specialties: string[]; bio: string | null; hotpepper_url: string | null;
          culture: {
            culture_profile_id: string;
            culture_axes: SalonCultureAxes | null;
            value_priorities: string[] | null;
            comment: string | null;
            ai_summary: string | null;
          } | null;
        };
      };
      get_store_received_interests: {
        // 0036で追加。store単位Interest受信一覧。match は calculate_match_axes_by_store の結果
        // （calculate_store_stylist_matchと同一shape）。
        Args: { p_store_id: string };
        Returns: Array<{
          interest_id: string; stylist_user_id: string; store_id: string; created_at: string;
          public_name: string | null; prefecture: string | null;
          desired_work_location: string | null; experience_years: number | null;
          current_position: string | null; specialties: string[];
          job_change_intent: JobChangeIntent; bio: string | null;
          match: Database["public"]["Functions"]["calculate_store_stylist_match"]["Returns"];
          match_profile: {
            primary_goal: string; secondary_goals: string[]; career_stage: string;
            wants_performance_offer: boolean;
            evidence_period_months: number | null; avg_monthly_technical_sales: number | null;
            avg_monthly_retail_sales: number | null; avg_monthly_clients: number | null;
            avg_monthly_named_clients: number | null; average_ticket: number | null;
            repeat_rate: number | null; monthly_working_days: number | null;
            average_daily_hours: number | null; self_acquired_clients: number | null;
            expected_transfer_clients: number | null; assistant_usage: string | null;
            verification_status: string; consistency_issues: string[];
            evidence_document_count: number;
          } | null;
        }>;
      };
      get_store_scouts: {
        // 0036で追加。store単位Scout履歴（同一storeにアクセスできる全staff分）。
        Args: { p_store_id: string };
        Returns: Array<{
          id: string; store_id: string | null; created_by_user_id: string | null;
          stylist_user_id: string; message: string; template_type: string | null;
          matching_score: number | null; read_status: string; response_status: string;
          response_message: string | null; sent_at: string; read_at: string | null;
          responded_at: string | null; created_at: string;
        }>;
      };
      get_store_salary_offers: {
        // 0036で追加。store単位Salary Offer履歴（同一storeにアクセスできる全staff分）。
        Args: { p_store_id: string };
        Returns: Array<{
          id: string; store_id: string | null; created_by_user_id: string | null;
          stylist_user_id: string; monthly_guarantee: number; performance_addition: number;
          guarantee_months: number; performance_condition: string | null;
          salon_message: string | null; status: string; response_reason: string | null;
          response_note: string | null; responded_at: string | null;
          created_at: string; updated_at: string;
          /** 0135: サロンの自由記入文の運営確認（none/pending/approved/rejected）。0135適用前のRPCには無い。 */
          message_review_status?: string;
        }>;
      };
      add_hiring_candidate: {
        // 0037で追加。「採用進捗に追加」（書き込み権限=can_manage_store_hiring）。
        Args: { p_store_id: string; p_stylist_user_id: string; p_internal_note?: string | null };
        Returns: { id: string; status: string; source: string };
      };
      schedule_hiring_interview: {
        // 0037で追加。面談の登録・日時変更。
        Args: {
          p_process_id: string; p_interview_at: string; p_interview_type: string;
          p_location?: string | null; p_candidate_message?: string | null; p_internal_note?: string | null;
        };
        Returns: { id: string; status: string; interview_at: string };
      };
      update_hiring_status: {
        // 0037で追加。面談予定以外のステータス変更。
        Args: {
          p_process_id: string; p_to_status: string; p_public_note?: string | null;
          p_internal_note?: string | null; p_reason_code?: string | null; p_reason_note?: string | null;
        };
        Returns: { id: string; status: string };
      };
      update_hiring_internal_note: {
        // 0037で追加。社内メモの更新（店舗側のみ）。
        Args: { p_process_id: string; p_internal_note: string | null };
        Returns: { id: string };
      };
      get_company_hiring_period_analytics: {
        // 0042で追加。活動ベース：期間内に初めて各段階へ到達した人数。p_from <= created_at < p_to。
        Args: { p_from: string; p_to: string; p_organization_id?: string | null };
        Returns: {
          period_from: string; period_to: string;
          activity: {
            added_count: number; interview_reached_count: number; interview_completed_count: number;
            selection_count: number; offered_count: number; hired_count: number;
            declined_count: number; rejected_count: number;
          };
          by_source: Array<{
            source: string; added_count: number; interview_reached_count: number;
            interview_completed_count: number; offered_count: number; hired_count: number;
          }>;
          by_store: Array<{
            store_id: string; store_name: string; organization_id: string; organization_name: string;
            added_count: number; interview_reached_count: number; interview_completed_count: number;
            selection_count: number; offered_count: number; hired_count: number;
            declined_count: number; rejected_count: number;
          }>;
          unknown_dates: { no_candidate_added_count: number; no_events_count: number };
        };
      };
      get_company_hiring_cohort_analytics: {
        // 0042で追加。候補者獲得コホート：期間内に候補追加された人の、現在までの到達結果。
        Args: { p_from: string; p_to: string; p_organization_id?: string | null };
        Returns: {
          period_from: string; period_to: string;
          cohort: {
            candidate_count: number; interview_reached_count: number; interview_completed_count: number;
            selection_count: number; offered_count: number; hired_count: number;
            declined_count: number; rejected_count: number;
          };
          by_source: Array<{
            source: string; candidate_count: number; interview_reached_count: number;
            interview_completed_count: number; offered_count: number; hired_count: number;
          }>;
          by_store: Array<{
            store_id: string; store_name: string; organization_id: string; organization_name: string;
            candidate_count: number; interview_reached_count: number; interview_completed_count: number;
            selection_count: number; offered_count: number; hired_count: number;
            declined_count: number; rejected_count: number;
          }>;
          unknown_dates: { cohort_date_unknown_count: number };
        };
      };
      get_admin_organization_stores: {
        // 0042で追加。運営者のみ。店舗の基本情報と採用の件数だけ（内部メモ等は返らない）。
        Args: { p_organization_id: string };
        Returns: Array<{
          store_id: string; store_name: string; usage_status: string; created_at: string;
          candidate_count: number; active_candidate_count: number; hired_count: number;
          latest_activity_at: string | null;
        }>;
      };
      get_admin_organization_overview: {
        // 0041で追加。運営者のみ・読み取り専用。全社サマリー（採用は現在の所属会社、請求は成立時に固定した会社で集計）。
        Args: Record<string, never>;
        Returns: Array<{
          organization_id: string; organization_name: string;
          store_count: number; active_store_count: number;
          candidate_count: number; interview_count: number; offered_count: number; hired_count: number;
          latest_hired_at: string | null; latest_activity_at: string | null;
          success_fee_count: number; pending_confirmation_count: number; confirmed_count: number;
          invoiced_count: number; paid_count: number; waived_count: number; cancelled_count: number;
          confirmed_total_amount: number; invoiced_total_amount: number; paid_total_amount: number;
        }>;
      };
      get_company_hiring_analytics: {
        // 0041で追加。会社の履歴ベース採用分析（到達ステージ）。company_owner/admin/recruiting_adminは全店舗、area_managerは担当店舗。
        Args: { p_organization_id?: string | null };
        Returns: {
          total: {
            candidate_count: number; interview_reached_count: number; interview_completed_count: number;
            selection_count: number; offered_count: number; hired_count: number;
            declined_count: number; rejected_count: number;
          };
          by_source: Array<{
            source: string; candidate_count: number; interview_reached_count: number;
            interview_completed_count: number; offered_count: number; hired_count: number;
          }>;
          by_store: Array<{
            store_id: string; store_name: string; organization_id: string; organization_name: string;
            candidate_count: number; interview_reached_count: number; interview_completed_count: number;
            selection_count: number; offered_count: number; hired_count: number;
            declined_count: number; rejected_count: number;
          }>;
          attention: Array<{
            process_id: string; store_id: string; store_name: string; stylist_name: string | null;
            status: string; updated_at: string; interview_at: string | null;
          }>;
        };
      };
      get_admin_billing_integrity_issues: {
        // 0040で追加。運営者のみ・読み取り専用。採用成立と成功報酬の不整合を返す（空配列=問題なし）。
        Args: Record<string, never>;
        Returns: Array<{
          issue_type: string; severity: string;
          hiring_process_id: string; success_fee_id: string | null;
          organization_id: string; store_id: string; store_name: string | null;
          stylist_name: string | null; hired_at: string | null; message: string;
        }>;
      };
      get_admin_success_fees: {
        // 0039で追加。運営者(platform admin)のみ。成功報酬の一覧（運営者メモを含む）。
        Args: { p_status?: string | null };
        Returns: Array<{
          fee_id: string; hiring_process_id: string;
          organization_id: string; organization_name: string | null;
          store_id: string; store_name: string;
          stylist_user_id: string; stylist_name: string | null;
          hired_at: string; fee_status: string; currency: string;
          fee_amount: number | null; tax_amount: number | null; total_amount: number | null;
          confirmed_at: string | null; invoiced_at: string | null; paid_at: string | null;
          waived_at: string | null; cancelled_at: string | null;
          note: string | null; created_at: string; updated_at: string;
          // 0043で追加。採用成立時点の契約snapshot。0043より前のレコードはすべてnull（未記録）。
          contract_success_fee_amount: number | null; contract_success_fee_mode: string | null;
          contract_status_snapshot: string | null; contract_snapshot_at: string | null;
          contract_snapshot_event_id: string | null;
          // 0045で追加。請求確定時の請求書番号・支払期限・税率(%)。0045より前の請求済み/入金済みはnull（旧請求データ）。
          invoice_number: string | null; due_date: string | null; tax_rate: number | null;
        }>;
      };
      admin_update_success_fee: {
        // 0039で追加、0045で引数追加。運営者のみ。p_action: confirm / invoice / paid / waive / cancel。
        // p_tax_amount は後方互換のためだけに残る（0045以降は無視され、税額はDBが計算する。UIは渡さない）。
        // p_due_date / p_tax_rate は invoice のときだけ指定可（省略=請求日の翌月末 / 標準税率）。
        Args: {
          p_fee_id: string; p_action: string;
          p_fee_amount?: number | null; p_tax_amount?: number | null; p_note?: string | null;
          p_due_date?: string | null; p_tax_rate?: number | null;
        };
        Returns: {
          fee_id: string; fee_status: string;
          fee_amount: number | null; tax_amount: number | null; total_amount: number | null;
          invoice_number: string | null; due_date: string | null; tax_rate: number | null;
        };
      };
      get_company_success_fees: {
        // 0039で追加。自社のcompany_owner/company_adminのみ。運営者メモ・user idは返らない。
        Args: { p_organization_id?: string | null };
        Returns: Array<{
          fee_id: string; hiring_process_id: string; organization_id: string;
          store_id: string; store_name: string; stylist_name: string | null;
          hired_at: string; fee_status: string; currency: string;
          fee_amount: number | null; tax_amount: number | null; total_amount: number | null;
          confirmed_at: string | null; invoiced_at: string | null; paid_at: string | null;
          waived_at: string | null; cancelled_at: string | null;
          created_at: string; updated_at: string;
          // 0043で追加。契約snapshot（event idは会社側には返らない）。
          contract_success_fee_amount: number | null; contract_success_fee_mode: string | null;
          contract_status_snapshot: string | null; contract_snapshot_at: string | null;
          invoice_number: string | null; due_date: string | null; tax_rate: number | null;
        }>;
      };
      get_admin_organization_contracts: {
        // 0043で追加。運営者のみ。全社の契約条件（内部メモ・操作者idは返らない）。契約未設定の会社は contract が null。
        Args: Record<string, never>;
        Returns: Array<{
          organization_id: string; organization_name: string; fiscal_year_start_month: number;
          contract: {
            contract_status: string; success_fee_mode: string; success_fee_amount: number | null;
            currency: string; monthly_fee: number | null;
            contract_started_at: string | null; contract_ended_at: string | null; updated_at: string;
          } | null;
        }>;
      };
      get_admin_organization_contract: {
        // 0043で追加。運営者のみ。1社の契約条件（内部メモ含む）と変更履歴（最大100件、新しい順）。
        Args: { p_organization_id: string };
        Returns: {
          organization_id: string; organization_name: string; fiscal_year_start_month: number;
          contract: {
            contract_status: string; success_fee_mode: string; success_fee_amount: number | null;
            currency: string; monthly_fee: number | null;
            contract_started_at: string | null; contract_ended_at: string | null;
            note: string | null; created_at: string; updated_at: string;
          } | null;
          events: Array<{
            event_type: string;
            before_values: Record<string, string | number | boolean | null>;
            after_values: Record<string, string | number | boolean | null>;
            actor_user_id: string | null; note: string | null; created_at: string;
          }>;
        };
      };
      admin_update_organization_contract: {
        // 0043で追加。運営者のみ。p_changes は変更する項目だけ（キーがある項目だけ変更、nullは空にする）。
        Args: {
          p_organization_id: string;
          p_changes: Record<string, string | number | null>;
          p_reason?: string | null;
        };
        Returns: {
          changed: boolean; organization_id: string; fiscal_year_start_month: number;
          contract_status: string | null; success_fee_amount: number | null; monthly_fee: number | null;
        };
      };
      // ---- 0046（請求書PDFの基盤）。戻り値はjsonbのため Json で受け、アプリ側でzod検証する。 ----
      get_admin_billing_issuer_settings: { Args: Record<string, never>; Returns: Json };
      admin_update_billing_issuer_settings: { Args: { p_changes: Json; p_reason?: string | null }; Returns: Json };
      get_organization_billing_profile: { Args: { p_organization_id: string }; Returns: Json };
      update_organization_billing_profile: { Args: { p_organization_id: string; p_changes: Json }; Returns: Json };
      get_invoice_issue_readiness: { Args: { p_success_fee_id: string }; Returns: Json };
      prepare_invoice_document: { Args: { p_success_fee_id: string }; Returns: Json };
      register_invoice_document: { Args: { p_success_fee_id: string; p_snapshot_digest: string; p_file_sha256: string }; Returns: Json };
      get_admin_invoice_documents: { Args: { p_organization_id?: string | null }; Returns: Json };
      get_admin_invoice_document: { Args: { p_document_id: string }; Returns: Json };
      get_company_invoice_documents: { Args: { p_organization_id?: string | null }; Returns: Json };
      authorize_invoice_document_download: { Args: { p_document_id: string }; Returns: Json };
      // ---- 0047（規約・プライバシーの同意記録）。jsonbはJsonで受け、アプリ側でzod検証する。 ----
      get_current_legal_documents: { Args: Record<string, never>; Returns: Json };
      get_my_legal_acceptance_status: { Args: Record<string, never>; Returns: Json };
      accept_legal_documents: { Args: { p_documents: Json }; Returns: Json };
      admin_publish_legal_document: {
        Args: { p_document_type: string; p_version: string; p_title: string; p_content_snapshot: string; p_effective_at: string };
        Returns: Json;
      };
      get_admin_legal_documents: { Args: Record<string, never>; Returns: Json };
      get_admin_user_legal_acceptances: { Args: { p_user_id: string }; Returns: Json };
      get_store_recruiting_access: {
        // 0044で追加。店舗スタッフのみ。契約status・金額は返さない。
        Args: { p_store_id: string };
        Returns: { new_recruiting_allowed: boolean; reason_code: "recruiting_paused" | null };
      };
      get_company_contract_settings: {
        // 0043で追加。自社のcompany_owner/company_adminのみ。内部メモ・履歴・操作者idは返らない。
        Args: { p_organization_id?: string | null };
        Returns: Array<{
          organization_id: string; organization_name: string; fiscal_year_start_month: number;
          has_contract: boolean; contract_status: string | null; success_fee_mode: string | null;
          success_fee_amount: number | null; currency: string | null; monthly_fee: number | null;
          contract_started_at: string | null; contract_ended_at: string | null; updated_at: string | null;
        }>;
      };
      get_store_hiring_processes: {
        // 0037で追加。店舗の採用進捗一覧（閲覧: is_store_accessible）。internal_note/reason_*を含む（店舗側専用）。
        Args: { p_store_id: string };
        Returns: Array<{
          process_id: string; store_id: string; stylist_user_id: string;
          public_name: string | null; prefecture: string | null;
          current_position: string | null; experience_years: number | null;
          match: Database["public"]["Functions"]["calculate_store_stylist_match"]["Returns"];
          status: string; source: string;
          interview_at: string | null; interview_type: string | null; interview_location: string | null;
          candidate_message: string | null; internal_note: string | null;
          declined_by: string | null; reason_code: string | null; reason_note: string | null;
          hired_at: string | null; closed_at: string | null; created_at: string; updated_at: string;
        }>;
      };
      get_hiring_process_events: {
        // 0037で追加。履歴（店舗側。社内メモ・理由を含む）。
        Args: { p_process_id: string };
        Returns: Array<{
          id: string; event_type: string; from_status: string | null; to_status: string | null;
          actor_kind: string; is_me: boolean; interview_at: string | null;
          public_note: string | null; internal_note: string | null; reason_code: string | null;
          created_at: string;
        }>;
      };
      get_my_hiring_processes: {
        // 0037で追加。美容師本人の進捗。internal_note/reason_*/スタッフIDは含まれない。
        Args: Record<string, never>;
        Returns: Array<{
          process_id: string; store_id: string; store_name: string;
          prefecture: string | null; city: string | null; store_is_public: boolean;
          status: string; interview_at: string | null; interview_type: string | null;
          interview_location: string | null; candidate_message: string | null;
          declined_by: string | null; hired_at: string | null; closed_at: string | null;
          created_at: string; updated_at: string;
          events: Array<{
            event_type: string; to_status: string | null; actor_kind: string;
            interview_at: string | null; public_note: string | null; created_at: string;
          }>;
        }>;
      };
      decline_hiring_process: {
        // 0037で追加。美容師が自分の進捗を辞退する。
        Args: { p_process_id: string; p_public_note?: string | null };
        Returns: { id: string; status: string };
      };
      get_store_scout_quota: {
        // 0036で追加。store→organizationのScout残数（読み取り専用）。
        Args: { p_store_id: string };
        Returns: {
          monthly_free_limit: number; additional_credits: number;
          used_this_month: number; remaining: number;
        };
      };
      respond_salary_offer: {
        Args: { p_offer_id: string; p_response: string; p_reason: string | null; p_note: string | null };
        Returns: Database["public"]["Tables"]["salary_offers"]["Row"];
      };
      get_public_stylists_for_scout: {
        // 0025で追加。引数なし（呼び出しサロン自身はRPC内部でauth.uid()から
        // 取得する）。対象条件（role=stylist・visibility=PUBLIC・
        // scout_enabled）を満たす美容師を、matchの相性が高い順に返す。
        // matchはcalculate_stylist_salon_match/calculate_salon_stylist_matchと
        // 同じReturns shape（内部で共通のcalculate_match_axes()を使うため）。
        // 0070（確定方針・草案）で p_store_id（任意）を追加。店舗の画面から呼ぶと、その店舗に承認された実年齢だけが含まれる。
        Args: { p_store_id?: string | null };
        Returns: Array<{
          stylist_user_id: string;
          public_name: string | null;
          prefecture: string | null;
          desired_work_location: string | null;
          experience_years: number | null;
          current_position: string | null;
          specialties: string[];
          job_change_intent: JobChangeIntent;
          bio: string | null;
          // 以下5項目は0070（草案・未適用）で追加予定。未適用のDBでは含まれない（キー自体が無い）。
          employment_type?: EmploymentType | null;
          value_priorities?: string[] | null;
          avatar_path?: string | null;
          instagram_handle?: string | null;
          // 年齢情報（0070・確定方針）。age は「本人が実年齢表示を選んだ」または「この店舗に開示を承認した」ときだけキーが存在する。
          //   年代表示で未承認の場合は age のキー自体が無い（生年月日は常に含まれない）。
          age_display_mode?: AgeDisplayMode | null;
          age_decade?: number | null;
          age?: number;
          age_request_status?: AgeRequestStatus;
          match: {
            available: boolean;
            reason: string | null;
            overall_score: number | null;
            axis_scores: {
              education: number | null;
              challenge: number | null;
              personal_brand: number | null;
              collaboration: number | null;
              autonomy: number | null;
              work_flexibility: number | null;
              relationship_distance: number | null;
              hierarchy: number | null;
            } | null;
          };
          previous_interest_at: string | null;
          previous_scout_count: number;
          previous_scout_last_sent_at: string | null;
        }>;
      };
      send_scout: {
        // 0025で追加。role guard・対象確認・scout_enabled確認・月間枠チェック・
        // matching_score算出はすべてRPC内部（SQL側）で行う。再スカウトも
        // 常に新しい行としてinsertされる（unique制約なし）。
        Args: {
          p_stylist_user_id: string;
          p_message: string;
          p_template_type: string | null;
        };
        Returns: Database["public"]["Tables"]["scouts"]["Row"];
      };
      send_scout_v2: {
        // 0034で追加。store単位Scout送信。quotaはorganization_scout_quotas
        // （会社単位）。アクセス権はis_store_accessible(p_store_id)で判定。
        Args: {
          p_store_id: string;
          p_stylist_user_id: string;
          p_message: string;
          p_template_type: string | null;
        };
        Returns: Database["public"]["Tables"]["scouts"]["Row"];
      };
      mark_scout_read: {
        Args: { p_scout_id: string };
        Returns: Database["public"]["Tables"]["scouts"]["Row"];
      };
      respond_scout: {
        Args: { p_scout_id: string; p_response: string; p_response_message: string | null };
        Returns: Database["public"]["Tables"]["scouts"]["Row"];
      };
      // 0139: 見学・体験勤務の希望日時（1〜5件・将来・重複なし。p_slotsはtimestamptz[]）。返信／希望と日時を1トランザクションで保存する。
      respond_scout_with_visit_preferences: {
        Args: { p_scout_id: string; p_response: "visit_requested" | "trial_requested" | "interview_requested"; p_slots: string[] };
        Returns: undefined;
      };
      send_store_interest_with_visit_preferences: {
        Args: { p_store_id: string; p_kind: "visit" | "trial" | "interview"; p_slots: string[] };
        Returns: undefined;
      };
      // 0139: 運営のみ。受付（admin_visit_requests）に紐づく本人の希望日時。無ければ空配列。
      admin_get_visit_preferences: {
        Args: { p_visit_request_id: string };
        Returns: string[];
      };
      // 0139: 運営が取り次いだ見学連絡（audience=salon）の受信者だけが、その案件の美容師の公開プロフィールを取得できる。該当なしはnull。
      inbox_get_visit_stylist_profile: {
        Args: { p_thread_id: string };
        Returns: Record<string, unknown> | null;
      };
      mark_notification_read: {
        Args: { p_notification_id: string };
        Returns: Database["public"]["Tables"]["notifications"]["Row"];
      };
      mark_all_notifications_read: {
        Args: Record<string, never>;
        Returns: number;
      };
      mark_notifications_read_by_entities: {
        // p_entitiesは [{type: string, id: string}, ...] のJSON配列。
        Args: { p_entities: { type: string; id: string }[] };
        Returns: number;
      };
      get_public_salon_culture_detail: {
        // 引数は対象サロンのuser_idのみ。呼び出し美容師自身はRPC内部で
        // auth.uid()から取得する（stylist_user_idは引数に取らない）。
        // 0013_get_public_salon_culture_detail.sqlのjsonb_build_object()と
        // 完全一致させている。available=false時はreasonのみ、available=true
        // 時はculture_profile_id/culture_axes/value_priorities/comment/aiを
        // 含む。JSで存在しないキーへアクセスするとundefinedになるため、
        // TS側では「常に全フィールドが存在し、該当しない場合はnull」という
        // 形で表現する。
        Args: {
          p_salon_user_id: string;
        };
        Returns: {
          available: boolean;
          reason: string | null;
          culture_profile_id: string | null;
          culture_axes: SalonCultureAxes | null;
          value_priorities: string[] | null;
          comment: string | null;
          ai: {
            essence: string | null;
            explanation: string | null;
            advice: string[] | null;
            growth: string | null;
          } | null;
        };
      };
      get_public_salon_links: {
        // 0015で追加。引数は対象サロンのuser_idのみ。呼び出し美容師自身は
        // RPC内部でauth.uid()から取得する。jsonb_agg()の結果（0件なら空配列）
        // をそのまま返す。
        Args: {
          p_salon_user_id: string;
        };
        Returns: Array<{
          id: string;
          link_type: SalonLinkType;
          label: string | null;
          url: string;
          sort_order: number;
        }>;
      };
      get_public_salon_photos: {
        // 0015で追加。引数は対象サロンのuser_idのみ。id/category/storage_path/
        // sort_orderのみを返す（回答内容等の生データは含まない）。
        // signed URL発行はNext.js側（呼び出し元）が行う。
        Args: {
          p_salon_user_id: string;
        };
        Returns: Array<{
          id: string;
          category: SalonPhotoCategory;
          storage_path: string;
          sort_order: number;
        }>;
      };
      create_ai_output: {
        Args: {
          p_diagnosis_result_id: string;
          p_output_type: AiOutputType;
          p_provider: string;
          p_model: string;
          p_prompt_version: string;
          p_response: Json;
        };
        Returns: Database["public"]["Tables"]["diagnosis_ai_outputs"]["Row"];
      };
      activate_ai_output: {
        Args: {
          p_ai_output_id: string;
        };
        Returns: Database["public"]["Tables"]["diagnosis_ai_outputs"]["Row"];
      };
      create_salon_culture_ai_output: {
        Args: {
          p_salon_culture_profile_id: string;
          p_output_type: AiOutputType;
          p_provider: string;
          p_model: string;
          p_prompt_version: string;
          p_response: Json;
        };
        Returns: Database["public"]["Tables"]["salon_culture_ai_outputs"]["Row"];
      };
      activate_salon_culture_ai_output: {
        Args: {
          p_ai_output_id: string;
        };
        Returns: Database["public"]["Tables"]["salon_culture_ai_outputs"]["Row"];
      };
      start_pending_diagnosis_claim: {
        Args: {
          p_claim_token: string;
        };
        Returns: Database["public"]["Tables"]["pending_diagnoses"]["Row"];
      };
      complete_pending_diagnosis_claim: {
        Args: {
          p_pending_id: string;
        };
        Returns: Database["public"]["Tables"]["pending_diagnoses"]["Row"];
      };
      set_diagnosis_ai_status: {
        Args: {
          p_diagnosis_result_id: string;
          p_status: AiGenerationStatus;
        };
        Returns: Database["public"]["Tables"]["diagnosis_results"]["Row"];
      };
      cleanup_expired_pending_diagnoses: {
        Args: Record<string, never>;
        Returns: number;
      };
      // 0053で追加。service_role専用（共有レート制限。キーはSHA-256済み）。
      check_rate_limit: {
        Args: { p_key_hash: string; p_limit: number; p_window_seconds: number };
        Returns: { allowed: boolean; retry_after_seconds: number }[];
      };
      cleanup_rate_limit_counters: {
        Args: { p_older_than?: string };
        Returns: number;
      };
      save_salon_store_profile: {
        // 0030で追加。法人・複数店舗対応Phase 3B。店舗単位プロフィール保存の
        // 唯一の経路。認可はis_store_accessible(p_store_id)のみで判定する。
        Args: {
          p_store_id: string;
          p_salon_name: string;
          p_visibility: ProfileVisibility;
          p_prefecture: string;
          p_city: string | null;
          p_street_address: string | null;
          p_culture_description: string | null;
          p_employee_size_code: string | null;
          p_target_specialties: string[];
          p_bio: string | null;
          p_hotpepper_url?: string | null;
        };
        Returns: Database["public"]["Tables"]["salon_store_profiles"]["Row"];
      };
      // 0088（レビュー中・未適用）: culture を書かない新RPC。リビジョン照合・表示の印の変更を行ロック下で行う。
      save_salon_store_profile_v2: {
        Args: {
          p_store_id: string; p_salon_name: string; p_visibility: ProfileVisibility; p_prefecture: string;
          p_city: string | null; p_street_address: string | null; p_employee_size_code: string | null;
          p_target_specialties: string[]; p_bio: string | null; p_hotpepper_url: string | null;
          p_expected_revision: number | null; p_intro_display: "keep" | "unified" | "restore";
        };
        Returns: Database["public"]["Tables"]["salon_store_profiles"]["Row"];
      };
      // ----- 0056（未適用・レビュー中）サロンらしさ追加分析 -----
      can_edit_store_culture_analysis: {
        Args: { p_store_id: string };
        Returns: boolean;
      };
      save_salon_culture_analysis_answers: {
        Args: { p_version: string; p_answers: Json; p_expected_base: Json };
        Returns: Database["public"]["Tables"]["salon_culture_analysis_answers"]["Row"];
      };
      save_salon_store_culture_analysis_answers: {
        Args: { p_store_id: string; p_version: string; p_answers: Json; p_expected_base: Json };
        Returns: Database["public"]["Tables"]["salon_culture_analysis_answers"]["Row"];
      };
      save_salon_store_culture_profile: {
        // 0030で追加。法人・複数店舗対応Phase 3B。店舗単位「サロンらしさ」
        // 12軸診断保存の唯一の経路。p_answersは選択肢コード(1〜5)のみ。
        // culture_axesの数値化・ai_summary生成はRPCがSQL側で行う。
        Args: {
          p_store_id: string;
          p_status: SalonCultureStatus;
          p_respondent_role: SalonCultureRespondentRole | null;
          p_current_step: number;
          p_answers: Json;
          p_value_priorities: string[] | null;
          p_comment: string | null;
        };
        Returns: Database["public"]["Tables"]["salon_store_culture_profiles"]["Row"];
      };
      // ----- 0048 Stripe決済基盤 -----
      // 会社向け（company_owner / company_admin のみ）。
      get_organization_stripe_customer: {
        Args: { p_organization_id: string };
        Returns: { organization_id: string; organization_name: string | null; stripe_customer_id: string | null; livemode: boolean | null };
      };
      register_stripe_customer: {
        Args: { p_organization_id: string; p_stripe_customer_id: string; p_livemode: boolean };
        Returns: { stripe_customer_id: string; livemode: boolean; created: boolean };
      };
      begin_payment_method_setup: { Args: { p_organization_id: string }; Returns: StripeBeginResult };
      begin_monthly_subscription_checkout: { Args: { p_organization_id: string }; Returns: StripeBeginResult & { monthly_fee_excl_tax: number; tax_amount: number; total_amount: number } };
      begin_success_fee_card_checkout: {
        Args: { p_fee_id: string };
        Returns: StripeBeginResult & { success_fee_id: string; organization_id: string; invoice_number: string; total_amount: number };
      };
      begin_scout_credit_checkout: {
        Args: { p_organization_id: string; p_package_id: string };
        Returns: StripeBeginResult & { label: string; credits: number; total_amount: number };
      };
      attach_stripe_checkout_session: {
        Args: { p_record_id: string; p_stripe_session_id: string };
        Returns: { record_id: string; status: string };
      };
      get_company_payment_overview: { Args: { p_organization_id: string }; Returns: CompanyPaymentOverview };
      get_company_success_fee_payment_info: {
        Args: { p_organization_id: string };
        Returns: Array<{ fee_id: string; fee_status: string; can_pay_by_card: boolean; card_checkout_in_progress: boolean; payment_method: "card" | "bank_transfer" | null }>;
      };
      // webhook適用（service_roleのみ）。
      service_hire_fee_apply_notification: { Args: { p_attempt_id: string; p_result: string; p_payment_intent_id: string; p_event_id: string; p_amount: number; p_currency: string; p_customer_id: string | null; p_livemode: boolean; p_schedule_id: string; p_source: string }; Returns: string };
      claim_stripe_webhook_event: { Args: { p_event_id: string; p_event_type: string; p_livemode: boolean }; Returns: string };
      complete_stripe_webhook_event: { Args: { p_event_id: string; p_result: string; p_error_code?: string | null }; Returns: undefined };
      apply_payment_method_setup: {
        Args: { p_checkout_record_id: string; p_session_id: string; p_customer_id: string; p_payment_method_id: string | null; p_session_status: string; p_event_id?: string | null };
        Returns: StripeApplyResult;
      };
      set_payment_method_state: {
        Args: { p_customer_id: string; p_available: boolean; p_payment_method_id: string | null; p_event_id?: string | null };
        Returns: StripeApplyResult;
      };
      apply_subscription_checkout_completed: {
        Args: { p_checkout_record_id: string; p_session_id: string; p_customer_id: string; p_session_status: string; p_event_id?: string | null };
        Returns: StripeApplyResult;
      };
      apply_stripe_subscription_snapshot: {
        Args: {
          p_customer_id: string; p_subscription_id: string; p_status: string;
          p_period_start: string | null; p_period_end: string | null; p_cancel_at_period_end: boolean;
          p_amount: number | null; p_currency: string; p_retrieved_at: string; p_event_id?: string | null;
        };
        Returns: StripeApplyResult & { payment_state?: string };
      };
      apply_stripe_invoice_result: {
        Args: { p_customer_id: string; p_subscription_id: string; p_result: "succeeded" | "failed"; p_event_at: string; p_event_id?: string | null };
        Returns: StripeApplyResult;
      };
      mark_stripe_checkout_expired: { Args: { p_checkout_record_id: string; p_session_id: string }; Returns: StripeApplyResult };
      apply_success_fee_card_payment: {
        Args: {
          p_checkout_record_id: string; p_session_id: string; p_customer_id: string; p_payment_intent_id: string | null;
          p_amount_total: number | null; p_currency: string; p_payment_status: string; p_event_id?: string | null;
        };
        Returns: StripeApplyResult;
      };
      apply_scout_credit_payment: {
        Args: {
          p_checkout_record_id: string; p_session_id: string; p_customer_id: string; p_payment_intent_id: string | null;
          p_amount_total: number | null; p_currency: string; p_payment_status: string; p_event_id?: string | null;
        };
        Returns: StripeApplyResult;
      };
      record_stripe_refund_or_dispute: { Args: { p_payment_intent_id: string; p_event_id: string; p_kind: string }; Returns: StripeApplyResult };
      // platform admin。
      get_admin_stripe_overview: { Args: Record<string, never>; Returns: AdminStripeOverviewRow[] };
      get_admin_stripe_organization_detail: { Args: { p_organization_id: string }; Returns: AdminStripeOrganizationDetail };
      get_admin_success_fee_payments: { Args: Record<string, never>; Returns: AdminSuccessFeePaymentRow[] };
      get_admin_stripe_integrity_issues: { Args: { p_include_resolved?: boolean }; Returns: AdminStripeIssue[] };
      admin_resolve_stripe_integrity_issue: { Args: { p_issue_id: string; p_note: string }; Returns: { issue_id: string; resolved: boolean } };
      get_admin_scout_credit_packages: { Args: Record<string, never>; Returns: AdminScoutCreditPackage[] };
      record_subscription_invoice_payment: {
        Args: {
          p_customer_id: string; p_subscription_id: string; p_stripe_invoice_id: string; p_payment_intent_id: string | null;
          p_amount_paid: number; p_currency: string; p_period_start: string; p_period_end: string;
          p_paid_at: string; p_livemode: boolean; p_event_id?: string | null;
        };
        Returns: SubscriptionInvoicePaymentResult;
      };
      get_company_subscription_invoices: { Args: { p_organization_id: string }; Returns: CompanySubscriptionInvoice[] };
      get_admin_subscription_invoices: { Args: { p_organization_id?: string | null }; Returns: AdminSubscriptionInvoice[] };
      get_admin_unissued_subscription_invoices: { Args: Record<string, never>; Returns: AdminUnissuedSubscriptionInvoice[] };
      get_subscription_invoice_issue_readiness: { Args: { p_payment_id: string }; Returns: { already_issued: boolean; missing: string[]; warnings: string[] } };
      prepare_subscription_invoice_document: { Args: { p_payment_id: string }; Returns: unknown };
      register_subscription_invoice_document: { Args: { p_payment_id: string; p_snapshot_digest: string; p_file_sha256: string }; Returns: unknown };
      service_prepare_subscription_invoice: { Args: { p_payment_id: string }; Returns: unknown };
      service_register_subscription_invoice: { Args: { p_payment_id: string; p_snapshot_digest: string; p_file_sha256: string }; Returns: unknown };
      authorize_subscription_invoice_download: { Args: { p_document_id: string }; Returns: unknown };
      admin_upsert_scout_credit_package: {
        Args: { p_package_id: string | null; p_label: string; p_credits_count: number; p_price_excl_tax: number; p_tax_rate: number | null; p_active: boolean };
        Returns: { package_id: string };
      };
    };
    Enums: {
      user_role: UserRole; gender_type: GenderType; age_band: AgeBand;
      employment_type: EmploymentType; job_change_intent: JobChangeIntent;
      salary_band: SalaryBand; diagnosis_mode: DiagnosisModeDb;
      profile_visibility: ProfileVisibility; ai_output_type: AiOutputType;
      pending_diagnosis_claim_status: PendingDiagnosisClaimStatus;
      ai_generation_status: AiGenerationStatus;
      account_recovery_account_type: AccountRecoveryAccountType;
      account_recovery_status: AccountRecoveryStatus;
      stylist_core_type: StylistCoreType;
      salon_culture_respondent_role: SalonCultureRespondentRole;
      salon_culture_status: SalonCultureStatus;
      stylist_preference_status: StylistPreferenceStatus;
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
};
