-- 0142 適用後の確認（読み取りのみ）。すべての行の ok が true なら完了。
-- false の行があれば、その item と detail を共有してください。

begin read only;

select * from (
  select 'table removed' as item,
         to_regclass('public.salary_offers') is null and to_regclass('public.stylist_evidence_documents') is null
           and to_regclass('public.stylist_match_verification_snapshots') is null as ok,
         '' as detail
  union all
  select 'offer/evidence functions removed',
         not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = any (array[
           '_notify_on_salary_offer_created', '_salary_offer_hold_message', 'admin_list_offer_messages', 'admin_review_offer_message',
           'backfill_legacy_salary_offer_store_context', 'block_salary_offer_insert_when_paused', 'create_salary_offer',
           'create_salary_offer_v2', 'delete_stylist_evidence_document', 'get_admin_evidence_queue', 'get_store_salary_offers',
           'refresh_stylist_match_verification', 'register_stylist_evidence_document', 'require_performance_offer_opt_in',
           'respond_salary_offer', 'review_stylist_evidence_document', 'save_stylist_match_profile', 'calculate_stylist_match_consistency'])),
         ''
  union all
  select 'no function refers to removed objects',
         not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                     where n.nspname = 'public' and p.prosrc ~* '(salary_offer|stylist_evidence|match_verification|performance_offer|ops_offer|offer_update|evidence_update|evidence_verified|evidence_rejected)'),
         coalesce((select string_agg(p.proname, ', ') from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                   where n.nspname = 'public' and p.prosrc ~* '(salary_offer|stylist_evidence|match_verification|performance_offer|ops_offer|offer_update|evidence_update|evidence_verified|evidence_rejected)'), '')
  union all
  select 'match profile columns removed',
         not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'stylist_match_profiles'
                     and column_name in ('wants_performance_offer', 'verification_status', 'consistency_issues', 'evidence_period_months',
                       'avg_monthly_technical_sales', 'avg_monthly_retail_sales', 'avg_monthly_clients', 'avg_monthly_named_clients',
                       'average_ticket', 'repeat_rate', 'monthly_working_days', 'average_daily_hours', 'self_acquired_clients',
                       'expected_transfer_clients', 'assistant_usage')),
         ''
  union all
  select 'save_stylist_match_profile_v3 exists and is callable by authenticated',
         to_regprocedure('public.save_stylist_match_profile_v3(text,text[],text)') is not null
           and has_function_privilege('authenticated', 'public.save_stylist_match_profile_v3(text,text[],text)', 'execute')
           and not has_function_privilege('anon', 'public.save_stylist_match_profile_v3(text,text[],text)', 'execute'),
         ''
  union all
  select 'save_stylist_match_profile_v3 is not callable by PUBLIC',
         not exists (select 1 from pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
                     where p.oid = to_regprocedure('public.save_stylist_match_profile_v3(text,text[],text)')
                       and a.grantee = 0 and a.privilege_type = 'EXECUTE'),
         ''
  union all
  select 'save_stylist_match_profile_v2 delegates to v3 (旧版アプリの互換)',
         coalesce((select prosrc ~ 'save_stylist_match_profile_v3' from pg_proc
                   where oid = to_regprocedure('public.save_stylist_match_profile_v2(text,text[],text,boolean,integer,integer,integer,integer,integer,integer,integer,integer,numeric,integer,integer,text)')), true),
         case when to_regprocedure('public.save_stylist_match_profile_v2(text,text[],text,boolean,integer,integer,integer,integer,integer,integer,integer,integer,numeric,integer,integer,text)') is null
              then 'v2 は削除済み' else '' end
  union all
  select 'no verification trigger on stylist_match_profiles',
         not exists (select 1 from pg_trigger where tgrelid = 'public.stylist_match_profiles'::regclass and tgname = 'trg_stylist_match_verification'),
         ''
  union all
  select 'hiring source has no salary_offer',
         not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'store_hiring_processes' and column_name = 'source_salary_offer_id')
           and (select pg_get_constraintdef(oid) from pg_constraint where conname = 'store_hiring_processes_source_check' and conrelid = 'public.store_hiring_processes'::regclass) !~ 'salary_offer'
           and (select pg_get_constraintdef(oid) from pg_constraint where conname = 'store_hiring_processes_source_consistency' and conrelid = 'public.store_hiring_processes'::regclass) !~ 'salary_offer',
         coalesce((select string_agg(source || '=' || n, ', ') from (select source, count(*) n from public.store_hiring_processes group by source) s), '')
  union all
  select 'notification types have no offer/evidence',
         (select pg_get_constraintdef(oid) from pg_constraint where conname = 'notifications_type_check' and conrelid = 'public.notifications'::regclass) !~ '(salary_offer|evidence_|ops_offer)',
         ''
  union all
  select 'email template keys have no offer/evidence',
         not (public.email_template_keys() && array['offer_update', 'evidence_update', 'ops_offer']),
         array_to_string(public.email_template_keys(), ',')
  union all
  select 'feature pause row removed',
         not exists (select 1 from public.feature_pauses where feature = 'salary_offer_presentation'),
         ''
  union all
  select 'storage bucket and policies removed (ダッシュボードで消した場合も含む)',
         not exists (select 1 from storage.buckets where id = 'stylist-evidence')
           and not exists (select 1 from pg_policies where schemaname = 'storage' and policyname like 'stylist_evidence_storage_%'),
         coalesce((select string_agg(policyname, ', ') from pg_policies where schemaname = 'storage' and policyname like 'stylist_evidence_storage_%'), '')
) result;

rollback;
