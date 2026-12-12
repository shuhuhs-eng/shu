-- 0142 給与オファー・実績資料の廃止：事前確認（読み取りのみ。データ・定義は一切変更しない）
--
-- 使い方：Supabase の SQL Editor に全文を貼って実行し、結果（1つの表）を
--         「Export → CSV」等でそのまま共有してください。
-- 目的  ：本番にだけ存在する定義（0062〜0137 の多くはリポジトリに無い）を正確に把握し、
--         本番の最新の関数本文を元に削除SQL（0142_apply.sql）を書くため。
--
-- 出力列：section（確認の分類） / item（対象） / detail（件数・定義など）

begin read only;

with kw(pattern) as (
  values ('%salary_offer%'), ('%offer_message%'), ('%stylist_evidence%'),
         ('%evidence_document%'), ('%wants_performance_offer%'), ('%verification_status%'),
         ('%match_verification%'), ('%consistency_issues%'), ('%performance_offer%'),
         ('%offer_update%'), ('%evidence_update%'), ('%ops_offer%')
),
-- 名前が offer / evidence / verification を含むテーブル・ビュー（本番だけの補足文テーブル等も拾う）
rel as (
  select c.oid, c.relname, c.relkind
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind in ('r','v','m','p')
    and (c.relname ilike '%offer%' or c.relname ilike '%evidence%' or c.relname ilike '%verification%')
),
-- 名前か本文に上のキーワードを含む関数（書き換え／削除の対象候補）
fn as (
  select distinct p.oid, p.proname, pg_get_function_identity_arguments(p.oid) as args
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  join kw on p.prosrc ilike kw.pattern or p.proname ilike kw.pattern
  where n.nspname = 'public'
)
select * from (
  -- 1. 対象テーブルと行数（ビューは定義）
  select '01_table' as section,
         format('%s (%s)', relname, relkind) as item,
         case when relkind in ('r','p','m') then
           (xpath('/row/c/text()', query_to_xml(format('select count(*) as c from public.%I', relname), false, true, '')))[1]::text || ' rows'
         else pg_get_viewdef(oid, true) end as detail
  from rel

  union all
  -- 2. 対象テーブルを参照する／対象テーブルが参照する外部キー（消す順番・残す行の判断に使う）
  select '02_fk', format('%s.%s', con.conrelid::regclass, con.conname),
         format('%s -> %s  %s', con.conrelid::regclass, con.confrelid::regclass, pg_get_constraintdef(con.oid))
  from pg_constraint con
  where con.contype = 'f' and (con.confrelid in (select oid from rel) or con.conrelid in (select oid from rel))

  union all
  -- 3. 対象テーブル上のトリガー、対象関数を呼ぶトリガー
  select '03_trigger', format('%s.%s', t.tgrelid::regclass, t.tgname), pg_get_triggerdef(t.oid)
  from pg_trigger t
  where not t.tgisinternal and (t.tgrelid in (select oid from rel) or t.tgfoid in (select oid from fn))

  union all
  -- 4. RLSポリシー（対象テーブル上、または式にキーワードを含むもの）
  select '04_policy', format('%s.%s.%s', pol.schemaname, pol.tablename, pol.policyname),
         format('cmd=%s using=%s check=%s', pol.cmd, pol.qual, pol.with_check)
  from pg_policies pol
  where (pol.schemaname = 'public' and pol.tablename in (select relname from rel))
     or exists (select 1 from kw where coalesce(pol.qual,'') ilike kw.pattern or coalesce(pol.with_check,'') ilike kw.pattern)

  union all
  -- 5. 関係する関数と、本番の最新の本文（書き換えはこの本文を元にする）
  select '05_function', format('%s(%s)', fn.proname, fn.args), pg_get_functiondef(fn.oid)
  from fn

  union all
  -- 6. キーワードを含むビュー（対象テーブル以外）
  select distinct '06_view', v.viewname::text, v.definition
  from pg_views v join kw on v.definition ilike kw.pattern
  where v.schemaname = 'public' and v.viewname not in (select relname from rel)

  union all
  -- 7. キーワードを含む列（stylist_match_profiles 等）と CHECK制約（通知の種類を含む）
  select distinct '07_column', format('%s.%s', c.table_name, c.column_name),
         format('%s nullable=%s default=%s', c.data_type, c.is_nullable, c.column_default)
  from information_schema.columns c join kw on c.column_name ilike kw.pattern
  where c.table_schema = 'public' and c.table_name not in (select relname from rel)

  union all
  select '07_check', format('%s.%s', con.conrelid::regclass, con.conname), pg_get_constraintdef(con.oid)
  from pg_constraint con
  where con.contype = 'c' and con.connamespace = 'public'::regnamespace
    and (con.conname = 'notifications_type_check'
         or exists (select 1 from kw where pg_get_constraintdef(con.oid) ilike kw.pattern))

  union all
  -- 8. 通知の件数（種類・関連先ごと）
  select '08_notifications', format('type=%s related=%s', type, related_entity_type), count(*)::text
  from public.notifications
  where type ilike '%offer%' or type ilike '%evidence%' or type ilike '%verification%'
     or related_entity_type ilike '%offer%' or related_entity_type ilike '%evidence%'
  group by type, related_entity_type

  union all
  -- 9. 採用進捗の経路ごとの件数（給与オファー経由の行は、請求とつながるため削除せず付け替える予定）
  select '09_hiring', format('source=%s', h.source), format('%s processes', count(*))
  from public.store_hiring_processes h
  group by h.source

  union all
  -- 10. 実績オファー希望の設定件数
  select '10_match_profile', 'wants_performance_offer=true',
         (xpath('/row/c/text()', query_to_xml(
           'select count(*) as c from public.stylist_match_profiles where wants_performance_offer', false, true, '')))[1]::text
  where exists (select 1 from information_schema.columns
                where table_schema = 'public' and table_name = 'stylist_match_profiles' and column_name = 'wants_performance_offer')

  union all
  -- 11. 機能の一時停止の設定
  select '11_feature_pause', fp.feature, row_to_json(fp)::text
  from public.feature_pauses fp
  where fp.feature ilike '%offer%' or fp.feature ilike '%evidence%'

  union all
  -- 12. 保存ファイル（実績資料。給与明細等の個人情報を含むため、DB変更の前に削除が必要）
  select '12_storage', format('bucket=%s', b.id),
         format('public=%s objects=%s', b.public, (select count(*) from storage.objects o where o.bucket_id = b.id))
  from storage.buckets b
  where b.id ilike '%evidence%' or b.id ilike '%offer%'

  union all
  select '12_storage_policy', format('%s.%s', pol.tablename, pol.policyname),
         format('cmd=%s using=%s check=%s', pol.cmd, pol.qual, pol.with_check)
  from pg_policies pol
  where pol.schemaname = 'storage' and (coalesce(pol.qual,'') ilike '%evidence%' or coalesce(pol.with_check,'') ilike '%evidence%')
) result
order by section, item;

rollback;
