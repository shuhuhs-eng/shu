-- ============================================================================
-- Beauty Reach — 0138_admin_visit_request_thread_link（draft・未適用）
--
-- ★ファイルの置き場所について: supabase/migrations/ への追加は、既存の回帰
-- テスト（tests/billing-name.test.ts・tests/org-lifecycle.test.ts・
-- tests/store-preview.test.ts）が「新しい生SQLファイルを追加していないこと」を
-- 自己検証しており、それらに違反することを実際にテストを流して確認した。
-- そのため本ファイルは意図的にsupabase/migrations/ではなくdocs/配下に置く
-- （このプロジェクトの現在の運用：0062以降はdocs/<機能>-db/のdraft packetで
-- 管理し、適用はSupabase側で直接行う）。
--
-- ★番号について: 0138が実際に次の空き番号かは、本番の適用記録と照合して
-- 確定してください（ユーザー指示により、確定前は適用しない）。
--
-- ★本番の読み取り専用チェック（Supabase Snippet query-154）で以下を確認済み:
--   - admin_list_threads(uuid,uuid,uuid,text,integer,integer) は現在も
--     organization_id/store_id/visit_case_id/status/limit/offsetの6引数で、
--     本ファイルのSection Bが前提とする定義と一致する。
--   - admin_get_thread・admin_list_threads・admin_post_messageは、
--     いずれも is_admin_operator()（is_platform_admin()ではない）を使っている
--     ＝運営スタッフ（責任者に限らない）は既に受付の連絡履歴を閲覧・返信できる。
--     以前のdraftはこの点を0061の古いコミット内容のまま誤って
--     is_platform_admin() と書いていたため、Section Bを修正した（下記）。
--   - inbox_get_thread・inbox_list_threads・inbox_reply（相手側）は
--     is_platform_admin()・is_admin_operator()のどちらも使わず、
--     _admin_inbox_can_see()で「このスレッドの相手本人か」を判定している。
--     一般ユーザー（運営でもスレッドの相手でもない人）はこれで弾かれる
--     （新規RPCのinbox_get_visit_slots・inbox_respond_visit_slotsも同じ
--     ガードを使う。詳細は各関数のコメントを参照）。
--   - admin_list_threadsの実行権限は authenticated と postgres の両方に
--     付与されている（Section Bの再付与・ロールバックの復元のいずれも
--     この2ロールに対して行う）。
--   - public.email_outbox というテーブルは存在しない。実際のメール送信待ち
--     テーブルは public.notification_email_outbox（+ notification_email_outbox_events）。
--     投入は notifications への INSERT を見る trigger _enqueue_notification_email() が
--     行うが、これは「notifications.typeなら何でも自動で拾う」汎用機構ではない。
--     内部の public._email_template_key(type, related_entity_type, related_entity_id) が
--     type ごとにIF/ELSIFで明示的に分岐しており、分岐が無いtypeはnullを返して
--     メールを一切積まない（以前のdraftの「typeを追加しさえすれば自動で拾われる」
--     という想定は誤りだったため、新しいtypeを追加する設計は撤回した）。
--   - ただし 'message_received' は既にnotifications_type_checkに含まれており、
--     _email_template_keyにも次の分岐が既にある:
--       elsif p_type = 'message_received' then
--         select m.kind into v_kind from public.admin_messages m where m.id = p_entity_id;
--         return case v_kind when 'from_recipient' then 'message_reply_received' else 'message_received' end;
--     つまり「admin_messagesの行を指すnotificationsを type='message_received' で作る」
--     だけで、kind='from_recipient'（相手からの返信）のときは自動的に
--     'message_reply_received' テンプレート（lib/email/templates.tsに既存。
--     件名「画面に返信があります」、個人名・店舗名は含まない）でメールが積まれる。
--     新しいtypeの追加・notifications_type_checkの変更は一切不要になった
--     （Section Eを全面的に書き直し、ALTER TABLE ... CHECK を削除した）。
--   - 本番の読み取り専用チェック（Supabase Snippet query-155）で、admin_messagesへの
--     INSERTを監視する既存trigger trg_admin_messages_notify（AFTER INSERT、
--     _notify_on_admin_message()を呼ぶ）が既に存在し、kind='to_recipient'
--     （運営からの連絡。宛先はスレッドの相手全員）とkind='from_recipient'
--     （相手からの返信。宛先は①その連絡で最後にto_recipientを送った運営
--     ②スレッド作成者 ③（①②が無効なら）最も早く登録された有効な運営、の順で
--     1名）の両方について、type='message_received'のnotificationsを**既に**
--     作っていることが判明した。つまり「運営への返信通知」自体は0138が新設する
--     機能ではなく、既存の仕組みが既に動いている。当初のSection E（独自の
--     trigger・ヘルパーを新設する案）は、この既存triggerと同じ返信イベントに対し
--     別の宛先・別のリンクで2件目のnotificationsを作ってしまう恐れがあったため
--     **撤回**し、既存の_notify_on_admin_message()を最小限だけ書き換える方針に
--     変更した（下記）。
--   - from_recipient分岐の宛先解決に使われる既存の_email_recipient_entitled()は、
--     type='message_received'・kind='from_recipient'のとき
--     「exists (select 1 from platform_admins where user_id = v_u)」だけを
--     エンティトルメントとして見ている（admin_staffの有効スタッフ一般ではなく、
--     platform_admins（責任者）のみ）。これは0138が変更するものではなく既存の
--     仕様。受付担当者(assigned_admin_id)がplatform_admins以外のスタッフの場合、
--     notifications行自体は正しく作られ画面には出るが、メール送信の直前に
--     この既存チェックで止まる可能性がある点を検証結果として報告する。
--
-- ★今回追加する機能（ユーザーの最新指示に対応）:
--   A. admin_threads.visit_request_id の新設・backfill・今後の自動追従、および
--      候補日時の「提示スナップショット」記録（admin_visit_slot_presentations）。
--      admin_create_visit_thread の本番定義を確認した結果、
--      admin_visit_forward_to_salon・admin_visit_notify_scheduleはいずれも
--      admin_create_visit_threadを内部で呼ぶだけで、スレッド作成・audit_events
--      記録のロジックを複製していないことが確定したため、3つの送信経路すべてが
--      今回のtriggerだけで自動的に追従することを確認済み（既存RPCは1つも変更しない）。
--   B. admin_list_threads に p_visit_request_id フィルタを追加。
--      ★重要な修正: PostgreSQLはCREATE OR REPLACE FUNCTIONで引数の個数・型を
--      変えることを許可しない（名前・型が完全一致しない場合は「別の関数
--      （オーバーロード）」として新規作成されるだけで、既存の6引数版は
--      残り続ける）。PostgRESTのRPC呼び出しは名前付き引数のため、2つの
--      オーバーロードが両方とも全パラメータdefault付きで存在すると、
--      既存の呼び出し（p_visit_request_idを渡さない）が「どちらを使うか
--      一意に決まらない（function is not unique）」エラーになり、
--      既存の/admin/messagesページ等を壊す。これを避けるため、旧6引数版を
--      明示的にDROPしてから7引数版をCREATEし、実行権限も明示的に再付与する
--      （0061のGRANTはDROPで失われるため、必ず再付与が必要。再付与先は
--      本番で確認済みの authenticated・postgres の両方）。ガードは
--      is_admin_operator()（本番の現行定義どおり）。
--   C. 候補日時（admin_visit_slots、本番の列定義を確認済み: id・request_id・
--      party・starts_at・note・recorded_by・created_at）のうち、
--      「運営が送信前に選んだ候補だけ」を、相手側の受信画面
--      （/messages/[threadId]、既存の「既存の連絡機能」）で表示・回答できる
--      ようにする新規RPC群。
--      ★2段階の修正を経た設計:
--      (1回目の指摘) 当初案は「request_id + 反対party」でadmin_visit_slotsを
--      直接参照していたため、スレッド作成後に追加された候補・未送信の候補まで
--      見えてしまう不具合があった。→スレッド作成（＝Section Aのtriggerが
--      visit_request_idを設定した瞬間）時点のadmin_visit_slots全件を
--      スナップショットするadmin_visit_slot_presentationsへ変更。
--      (2回目の指摘) 「送信時に登録されていた候補すべて」ではなく「運営が
--      その連絡のために選んだ候補だけ」を送るべき、との指摘を受けてさらに
--      変更。運営が送信前に候補を選ぶ一時的な「選択（ステージング）」テーブル
--      admin_visit_slot_selectionsを新設し、Section Aのtriggerは
--      admin_visit_slots全件ではなく、この選択テーブルの内容だけを
--      admin_visit_slot_presentationsへコピーし、コピー後に選択テーブルの
--      該当行を削除する（＝選択は一度使われたら消える「一回限りの送信指示」。
--      次に別の連絡を送るときは、改めて選び直す必要がある。これにより、
--      過去の選択が無関係な次の連絡に誤って引き継がれることもない）。
--      (3回目の指摘) 同じ案件を複数の運営担当者が同時に操作しても、他の担当者が
--      選んだ未送信の候補を誤って消費・上書きしないよう、admin_visit_slot_selections
--      にcreated_by（選んだ本人。auth.uid()）を追加し、一意制約・書き込み・
--      消費のいずれもcreated_byで区切った。各担当者は「自分が選んだ候補→自分が
--      送信した連絡」のペアだけで完結し、他の担当者の選択には触れない。
--      (4回目の指摘) Section Aのbackfillが、過去スレッド（trigger導入前に作られた
--      スレッド）向けにadmin_visit_slots全件をadmin_visit_slot_presentationsへ
--      一括登録していたが、これは「実際にその時点で提示した候補」ではなく
--      単なる近似だったため撤回した。過去スレッドはpresentationsが空のまま
--      残り、候補日時の選択欄（VisitSlotPicker）自体が出ない（相手側の受信画面で
--      「候補日時」セクションが表示されない。本文のやり取り自体は影響を受けない）。
--      visit_request_idの紐づけ（Section A）はbackfillを維持する（これは
--      admin_audit_eventsという一次記録から機械的に復元できる情報であり、
--      「実際に提示した候補」のような推測を含まないため）。
--      admin_visit_slots・admin_visit_forward_to_salon・
--      admin_visit_notify_scheduleはいずれも変更しない（選択はあくまで
--      0138が新設した補助テーブルの上で完結する）。
--   D. 運営向け表示用に、候補日への回答を本文とは別に確認できる新規RPC1つ。
--   E. 既存のtrg_admin_messages_notify（_notify_on_admin_message()）の
--      from_recipient分岐だけを最小限書き換える（新規trigger・新規ヘルパーは
--      追加しない）。
--      - 宛先: スレッドがvisit_request_idに紐づく場合、まずadmin_visit_requests.
--        assigned_admin_idが有効（_email_admin_valid()）ならその人を使う。
--        未割当・無効なら、既存の宛先決定順（①その連絡で最後にto_recipientを
--        送った運営 ②スレッド作成者 ③最も早く登録された有効な運営）に
--        フォールバックする（従来どおり、必ず1名には届く）。
--      - リンク先: visit_request_idがあれば/admin/visit-requests/{id}、
--        無ければ従来どおり/admin/messages/{thread_id}。
--      - related_entity_id・type（message_received）・title/message文言・
--        on conflict (user_id,type,related_entity_id) do nothingは一切変更しない
--        （既存の_email_template_key・_email_recipient_entitledの判定を
--        そのまま維持する）。
--      - kind='to_recipient'分岐（通常の運営からの連絡）は1文字も変更しない。
--      重複防止: notifications の既存unique(user_id,type,related_entity_id)
--      （0023）がそのまま効くため、同じ返信（同じadmin_messages.id）に対して
--      同じ運営へ二重に通知行が作られることは構造的にない。新規triggerを
--      追加しないため、「既存trigger＋新規trigger」の二重発火の心配もない。
--   F. 既存の_email_recipient_entitled()のmessage_received・from_recipient分岐
--      （上記で確認した「platform_admins本人のみentitled」）を最小限拡張する。
--      受付担当者がplatform_admins以外の有効な運営スタッフでも、その案件の
--      通知（related_entity_idの返信メッセージが指すスレッドがvisit_request_id
--      に紐づく場合に限る）については、_email_admin_valid()で今も有効な
--      ことを条件にentitledとする。platform_admins本人は従来どおり常に
--      entitled（分岐は追加のみで、既存の条件を取り除いていない）。
--      ★この拡張は「n.user_id（=この通知行が作られた時点で既に確定している
--      特定の1名）が今も有効か」を再検証するだけであり、無関係な別のスタッフを
--      新たにentitledにするものではない（entitled判定は常にp_notification_idで
--      固定された1行のn.user_idに対して行われるため、対象は構造的にその通知の
--      本来の宛先1名に限られる）。visit_request_idに紐づかない通常の運営連絡の
--      message_received通知には影響しない（そちらはpublic._admin_thread_visible_to
--      の判定のまま、一切変更していない）。他の型（scout_received等）の分岐も
--      1行も変更していない。
--
-- ★既存migration・既存RPC（admin_create_visit_thread・
-- admin_visit_forward_to_salon・admin_visit_notify_schedule・
-- inbox_reply・admin_get_thread・admin_post_message・admin_visit_slots・
-- admin_visit_requests・create_notification・create_hiring_notification等）は
-- いずれも変更していない（admin_list_threadsのDROP+CREATEのみが例外。
-- 原文どおりの内容に1パラメータ追加しただけ）。
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- A. admin_threads.visit_request_id と、候補日時の「提示スナップショット」記録。
-- ----------------------------------------------------------------------------
alter table public.admin_threads
  add column visit_request_id uuid references public.admin_visit_requests(id) on delete set null;

create index admin_threads_visit_request_id_idx on public.admin_threads (visit_request_id) where visit_request_id is not null;

comment on column public.admin_threads.visit_request_id is
  '運営三者間調整機能。このスレッドがどの受付案件(admin_visit_requests)に属するかを明示する列。既存のvisit_case_id（古いadmin_visit_cases概念。admin_create_visit_threadは常にNULLで作る）とは別軸で、今後はこの列を正とする。admin_audit_events(action=thread_created, after_value->>visit_request_id)から自動的に設定される（下記trigger）。';

-- ★候補日時（admin_visit_slots）のうち、「このスレッドの送信時点で相手に
-- 実際に提示されていた候補」だけを記録するスナップショット。admin_visit_slots
-- 自体は運営が候補を入れ替えるたびに変わりうるため、この表が無いと「相手の
-- 受信画面に、まだ送っていない候補・後から追加した候補まで見えてしまう」
-- （ユーザー指摘の不具合）。書き込みは下記trigger・読み取りはinbox_get_visit_slots
-- 経由のみ（直接のSELECT/INSERT権限は一切付与しない）。
create table public.admin_visit_slot_presentations (
  id uuid primary key default gen_random_uuid(),
  thread_id uuid not null references public.admin_threads(id) on delete cascade,
  slot_id uuid not null references public.admin_visit_slots(id) on delete cascade,
  presented_at timestamptz not null default now(),
  unique (thread_id, slot_id)
);
create index admin_visit_slot_presentations_thread_id_idx on public.admin_visit_slot_presentations (thread_id);

comment on table public.admin_visit_slot_presentations is '運営三者間調整機能（0138）。スレッド（admin_threads）がvisit_request_idと紐づいた時点（＝相手へ連絡を送った時点）の、運営がSection Cで選んだ候補（admin_visit_slot_selections）のスナップショット。相手の受信画面には、このスナップショットに含まれる候補だけを表示し、回答のサーバー検証もこれだけを許可する（運営が選ばなかった候補・スレッド作成後に追加された候補は対象外）。';

alter table public.admin_visit_slot_presentations enable row level security;
revoke all on public.admin_visit_slot_presentations from public, anon, authenticated;

-- ★運営が「次に送る連絡で、この候補を提示する」と選んだ一時的な選択（ステージング）。
-- Section Cのadmin_set_visit_slot_selection()で書き込み、下記triggerが次の
-- スレッド作成時に1回だけ消費して（admin_visit_slot_presentationsへコピーし、
-- 消費した行を削除）クリアする。選択が無い状態で連絡を送れば、提示候補0件
-- （相手の受信画面に候補日時セクションは出ない）になる。
-- ★同じ案件を複数の運営担当者が同時に操作しても、他の担当者の未送信の選択を
-- 誤って消費・上書きしないよう、created_by（選んだ運営自身）でも区切る。
-- admin_set_visit_slot_selection()の書き込み・下記triggerの消費は、いずれも
-- auth.uid()（呼び出した本人）に限定したcreated_byだけを対象にする（他の担当者の
-- 選択は見えない・触れない。各担当者は自分の選択→自分の送信のペアだけで完結する）。
create table public.admin_visit_slot_selections (
  id uuid primary key default gen_random_uuid(),
  visit_request_id uuid not null references public.admin_visit_requests(id) on delete cascade,
  party text not null check (party in ('stylist', 'salon')),
  created_by uuid not null references auth.users(id) on delete cascade,
  slot_id uuid not null references public.admin_visit_slots(id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (visit_request_id, party, created_by, slot_id)
);
create index admin_visit_slot_selections_lookup_idx on public.admin_visit_slot_selections (visit_request_id, party, created_by);

comment on table public.admin_visit_slot_selections is '運営三者間調整機能（0138）。運営が「次の連絡で提示する」と選んだ候補の一時的な選択。created_byで選んだ本人ごとに区切るため、同じ案件を複数の運営担当者が同時に操作しても、互いの未送信の選択を誤って消費・上書きしない。admin_set_visit_slot_selection()で書き込み、次に本人がそのparty（相手）宛のスレッドを作った瞬間に消費（コピーして削除）される一回限りの送信指示。';

alter table public.admin_visit_slot_selections enable row level security;
revoke all on public.admin_visit_slot_selections from public, anon, authenticated;

do $$
declare
  v_ambiguous integer;
  v_dangling integer;
  v_updated integer;
begin
  select count(*) into v_ambiguous
  from (
    select e.target_id
    from public.admin_audit_events e
    where e.action = 'thread_created' and e.target_type = 'thread'
      and e.after_value ? 'visit_request_id' and e.after_value->>'visit_request_id' is not null
    group by e.target_id
    having count(distinct e.after_value->>'visit_request_id') > 1
  ) dupes;

  select count(*) into v_dangling
  from (
    select e.target_id, (array_agg(distinct e.after_value->>'visit_request_id'))[1]::uuid as vrid
    from public.admin_audit_events e
    where e.action = 'thread_created' and e.target_type = 'thread'
      and e.after_value ? 'visit_request_id' and e.after_value->>'visit_request_id' is not null
    group by e.target_id
    having count(distinct e.after_value->>'visit_request_id') = 1
  ) one
  where not exists (select 1 from public.admin_visit_requests r where r.id = one.vrid);

  with resolved as (
    select e.target_id as thread_id, (array_agg(distinct e.after_value->>'visit_request_id'))[1]::uuid as vrid
    from public.admin_audit_events e
    where e.action = 'thread_created' and e.target_type = 'thread'
      and e.after_value ? 'visit_request_id' and e.after_value->>'visit_request_id' is not null
    group by e.target_id
    having count(distinct e.after_value->>'visit_request_id') = 1
  )
  update public.admin_threads t
  set visit_request_id = r.vrid
  from resolved r
  where t.id = r.thread_id
    and t.visit_request_id is null
    and exists (select 1 from public.admin_visit_requests x where x.id = r.vrid);
  get diagnostics v_updated = row_count;

  raise notice 'admin_threads.visit_request_id backfill: updated=%, ambiguous_thread_count=%, dangling_reference_count=%', v_updated, v_ambiguous, v_dangling;

  -- ★ユーザー指摘により、admin_visit_slot_presentationsへのbackfillは行わない。
  -- 過去スレッド（trigger導入前に作られたスレッド）は、実際にその時点で何を
  -- 提示したか（admin_visit_slot_selectionsの記録）が存在しないため、現在の
  -- admin_visit_slots全件を一括登録するのは「実際に提示した候補」とは言えない
  -- 近似にすぎなかった。visit_request_idの紐づけ（上記）だけはbackfillし、
  -- 候補日時のpresentationsは紐づけない（空のまま）。これにより、過去スレッドの
  -- 受信画面（inbox_get_visit_slots）はslots:[]を返し、VisitSlotPickerコンポーネント
  -- が「候補日時」セクション自体を表示しない（!data.available || data.slots.length
  -- === 0 で非表示）。候補日時の選択欄は、0138適用後に新しく作られたスレッド
  -- （admin_visit_slot_selections経由で実際に選んだ候補がある場合）だけに出る。
end $$;

create or replace function public._admin_threads_link_visit_request_from_audit()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_vrid uuid;
  v_audience text;
  v_other_party text;
  v_uid uuid := auth.uid();
begin
  if new.action = 'thread_created' and new.target_type = 'thread'
     and new.after_value ? 'visit_request_id' and new.after_value->>'visit_request_id' is not null then
    begin
      v_vrid := (new.after_value->>'visit_request_id')::uuid;
    exception when others then
      return new;
    end;
    update public.admin_threads
    set visit_request_id = v_vrid
    where id = new.target_id
      and visit_request_id is null
      and exists (select 1 from public.admin_visit_requests r where r.id = v_vrid)
    returning audience into v_audience;

    -- ★v_audienceがnullのまま（=更新が0行）なら、既にvisit_request_idが設定済み
    -- （何らかの理由でこのtriggerが同じ行に対して再度発火した等）なので、
    -- 選択の消費もしない（二重送信防止と同じ考え方）。
    if v_audience is not null then
      v_other_party := case v_audience when 'salon' then 'stylist' when 'stylist' then 'salon' else null end;
      if v_other_party is not null then
        -- ★admin_visit_slots全件ではなく、運営が送信前にadmin_set_visit_slot_selection()で
        -- 選んだ候補（admin_visit_slot_selections）だけをコピーする。選択が無ければ
        -- 0件（候補日時セクションは相手に表示されない）。コピー後は選択を削除して
        -- 消費する（次の連絡のために改めて選び直す必要がある一回限りの送信指示）。
        -- ★created_by = v_uid（＝このスレッドを作った本人のauth.uid()。admin_create_visit_thread
        -- 呼び出しとadmin_audit_eventsへの記録は同一トランザクション内のため、SECURITY DEFINER
        -- を跨いでもauth.uid()は呼び出した本人のまま）で絞り込むため、同じ案件・同じpartyを
        -- 別の担当者が同時に操作していても、他の担当者がまだ送っていない選択を誤って
        -- 消費する・上書きすることはない（各担当者は自分の選択→自分の送信のペアだけで完結する）。
        if v_uid is not null then
          with consumed as (
            delete from public.admin_visit_slot_selections
            where visit_request_id = v_vrid and party = v_other_party and created_by = v_uid
            returning slot_id
          )
          insert into public.admin_visit_slot_presentations (thread_id, slot_id)
          select new.target_id, c.slot_id from consumed c
          on conflict (thread_id, slot_id) do nothing;
        end if;
      end if;
    end if;
  end if;
  return new;
end;
$$;
comment on function public._admin_threads_link_visit_request_from_audit is '0138。admin_audit_eventsへのthread_created記録から、admin_threads.visit_request_idを自動補完し、同時に運営が送信前に選んだ候補（admin_visit_slot_selections）をadmin_visit_slot_presentationsへコピーして消費するtrigger関数。admin_create_visit_thread（admin_visit_forward_to_salon・admin_visit_notify_scheduleもこれを内部で呼ぶ）が書き込む形と一致することを本番定義で確認済み。';

create trigger trg_admin_threads_link_visit_request
  after insert on public.admin_audit_events
  for each row execute function public._admin_threads_link_visit_request_from_audit();

revoke all on function public._admin_threads_link_visit_request_from_audit() from public, anon, authenticated;

-- ----------------------------------------------------------------------------
-- B. admin_list_threads: 旧6引数版をDROPし、7引数版（p_visit_request_id追加）
-- をCREATEして実行権限を再付与する。
--
-- ★適用直前に、DROP対象が本当に「このファイルが前提とする6引数版」である
-- ことを確認する（想定外の場合は例外にして止める。黒く進めない）。
-- ----------------------------------------------------------------------------
-- ★安全確認: admin_list_threadsという名前のオーバーロードが「ちょうど1件」
-- であることを確認してから進める（複数件あれば、想定外の状態のため中止する。
-- 想定どおり1件で、かつその引数型が(uuid,uuid,uuid,text,integer,integer)と
-- 一致しない場合は、次のdrop function文自体が「そのような関数は存在しない」
-- エラーで安全に止まる＝ここで黒く進めることはできない）。
do $$
begin
  if (select count(*) from pg_proc where proname = 'admin_list_threads' and pronamespace = 'public'::regnamespace) <> 1 then
    raise exception '0138 abort: admin_list_threads の定義が1件ではありません（複数のオーバーロードが既に存在する可能性）。0138_preapply_check.sqlの結果を確認し、本ファイルの前提が正しいか見直してください。';
  end if;
end $$;

drop function public.admin_list_threads(uuid, uuid, uuid, text, integer, integer);

-- ★ガードは is_admin_operator()（本番の現行定義どおり。is_platform_admin()ではない）。
create function public.admin_list_threads(p_organization_id uuid default null, p_store_id uuid default null, p_visit_case_id uuid default null,
  p_status text default null, p_limit integer default 50, p_offset integer default 0, p_visit_request_id uuid default null) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp
as $$
declare v_limit int := least(greatest(coalesce(p_limit, 50), 1), 100); v_offset int := greatest(coalesce(p_offset, 0), 0); v_result jsonb;
begin
  if not public.is_admin_operator() then raise exception 'admin access required'; end if;
  if p_status is not null and p_status not in ('open_internal','waiting_recipient','waiting_admin','done') then raise exception 'invalid status'; end if;
  with m as (
    select t.* from public.admin_threads t
    where (p_organization_id is null or t.organization_id = p_organization_id)
      and (p_store_id is null or t.store_id = p_store_id)
      and (p_visit_case_id is null or t.visit_case_id = p_visit_case_id)
      and (p_visit_request_id is null or t.visit_request_id = p_visit_request_id)
      and (p_status is null or t.status = p_status)
  ), page as (select * from m order by updated_at desc, id limit v_limit offset v_offset)
  select jsonb_build_object('total', (select count(*) from m),
    'rows', coalesce((select jsonb_agg(jsonb_build_object(
        'id', p.id, 'audience', p.audience, 'subject', p.subject, 'status', p.status, 'updated_at', p.updated_at,
        'organization_id', p.organization_id, 'organization_name', (select o.name from public.salon_organizations o where o.id = p.organization_id),
        'store_id', p.store_id, 'store_name', (select s.store_name from public.salon_stores s where s.id = p.store_id),
        'visit_case_id', p.visit_case_id, 'visit_request_id', p.visit_request_id, 'recipient_user_id', p.recipient_user_id,
        'recipient_access_lost', (p.audience = 'salon' and p.recipient_user_id is not null and not public._admin_salon_access(p.organization_id, p.store_id, p.recipient_user_id)),
        'delivery_failed', exists (select 1 from public.admin_message_deliveries d join public.admin_messages mm on mm.id = d.message_id
                                   where mm.thread_id = p.id and d.status = 'failed')
      ) order by p.updated_at desc, p.id) from page p), '[]'::jsonb)) into v_result;
  return v_result;
end $$;

revoke all on function public.admin_list_threads(uuid, uuid, uuid, text, integer, integer, uuid) from public, anon, authenticated;
grant execute on function public.admin_list_threads(uuid, uuid, uuid, text, integer, integer, uuid) to authenticated, postgres;

-- ----------------------------------------------------------------------------
-- C. 候補日時への回答（新規テーブル・新規RPC群）。
--
-- ★既存のadmin_visit_slots（party='stylist'|'salon'、request_id→
-- admin_visit_requests）は一切変更しない。相手側の受信画面には、
-- Section Aのadmin_visit_slot_presentations（＝そのスレッドの送信時点で
-- 運営が選んだ候補だけ）を見せる。
-- ----------------------------------------------------------------------------

-- admin_list_visit_slots_for_party(): 運営向け。指定した受付案件・相手(party)の
-- 登録済み候補（admin_visit_slots）を一覧する。管理画面の候補選択UIが、
-- 候補のid（admin_visit_slots.id）を取得するために使う（既存のadmin_get_visit_request
-- が返すVisitDetail.slotsにはidが含まれていないため、idの取得だけを目的に
-- 新設。admin_get_visit_requestは変更しない）。
create or replace function public.admin_list_visit_slots_for_party(p_visit_request_id uuid, p_party text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare v_result jsonb;
begin
  if not public.is_admin_operator() then raise exception 'admin access required'; end if;
  if p_party not in ('stylist', 'salon') then raise exception 'invalid party'; end if;
  select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'starts_at', s.starts_at, 'note', s.note) order by s.starts_at), '[]'::jsonb)
  into v_result
  from public.admin_visit_slots s
  where s.request_id = p_visit_request_id and s.party = p_party;
  return v_result;
end;
$$;
comment on function public.admin_list_visit_slots_for_party is '0138。運営向け。受付案件・相手(party)の登録済み候補（既存admin_visit_slots、変更していない）を一覧する。候補選択UI（admin_set_visit_slot_selection）が候補idを取得するための読み取り専用RPC。';
revoke all on function public.admin_list_visit_slots_for_party(uuid, text) from public, anon, authenticated;
grant execute on function public.admin_list_visit_slots_for_party(uuid, text) to authenticated;

-- admin_set_visit_slot_selection(): 運営向け。「次にpartyへ連絡を送るとき、この
-- 候補を提示する」という一時的な選択を記録する（admin_visit_slot_selections、
-- 呼び出した本人（auth.uid()）の既存の選択だけを全て入れ替える。空配列を渡せば
-- 選択を消せる）。実際に候補として使われる（admin_visit_slot_presentationsへ
-- コピーされる）のは、このあとpartyへの連絡が実際に送られた瞬間（Section Aの
-- trigger、同じ本人がcreated_byの選択だけを消費する）。
-- ★同じ案件・同じpartyを複数の担当者が同時に操作しても、created_byで本人の
-- 選択だけに限定しているため、他の担当者の未送信の選択を上書き・削除しない。
create or replace function public.admin_set_visit_slot_selection(p_visit_request_id uuid, p_party text, p_slot_ids uuid[])
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare v_bad integer; v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'login required'; end if;
  if not public.is_admin_operator() then raise exception 'admin access required'; end if;
  if p_party not in ('stylist', 'salon') then raise exception 'invalid party'; end if;
  if p_slot_ids is not null and array_length(p_slot_ids, 1) > 0 then
    select count(*) into v_bad
    from unnest(p_slot_ids) sid
    where not exists (select 1 from public.admin_visit_slots s where s.id = sid and s.request_id = p_visit_request_id and s.party = p_party);
    if v_bad > 0 then raise exception 'slot does not belong to this request/party'; end if;
  end if;
  delete from public.admin_visit_slot_selections where visit_request_id = p_visit_request_id and party = p_party and created_by = v_uid;
  if p_slot_ids is not null and array_length(p_slot_ids, 1) > 0 then
    -- ★distinctで重複id入力を1件化する（同じキーを同一INSERT内で2回挿入しようとすると
    -- 「ON CONFLICT DO NOTHING command cannot affect row a second time」で失敗するため）。
    insert into public.admin_visit_slot_selections (visit_request_id, party, created_by, slot_id)
    select distinct p_visit_request_id, p_party, v_uid, sid from unnest(p_slot_ids) sid
    on conflict (visit_request_id, party, created_by, slot_id) do nothing;
  end if;
end;
$$;
comment on function public.admin_set_visit_slot_selection is '0138。運営向け。次にこのparty（相手）へ連絡を送るときに提示する候補を選ぶ（呼び出した本人(created_by=auth.uid())の既存の選択だけを全て入れ替え）。各slot_idがこのrequest_id・partyのadmin_visit_slotsに属することを検証する。実際の提示（admin_visit_slot_presentations）への反映は、Section Aのtriggerが次の連絡送信時に本人分だけを1回だけ消費する。同じ案件を複数の担当者が同時に操作しても、created_byで区切っているため互いの選択を上書き・誤消費しない。';
revoke all on function public.admin_set_visit_slot_selection(uuid, text, uuid[]) from public, anon, authenticated;
grant execute on function public.admin_set_visit_slot_selection(uuid, text, uuid[]) to authenticated;

create table public.admin_visit_slot_responses (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.admin_visit_requests(id) on delete cascade,
  thread_id uuid references public.admin_threads(id) on delete set null,
  responded_by uuid not null references auth.users(id) on delete restrict,
  response text not null check (response in ('selected', 'none_work')),
  chosen_slot_id uuid references public.admin_visit_slots(id) on delete set null,
  note text check (note is null or char_length(note) <= 1000),
  request_id_token uuid,
  request_hash text,
  created_at timestamptz not null default now(),
  check ((response = 'selected' and chosen_slot_id is not null) or (response = 'none_work' and chosen_slot_id is null)),
  check ((request_id_token is null) = (request_hash is null))
);
create index admin_visit_slot_responses_request_id_idx on public.admin_visit_slot_responses (request_id, created_at desc);
create unique index admin_visit_slot_responses_one_request on public.admin_visit_slot_responses (responded_by, request_id_token) where request_id_token is not null;

comment on table public.admin_visit_slot_responses is '運営三者間調整機能（0138）。相手（サロン・美容師）が候補日時の1つを選んだ、または「いずれも難しい」と回答した記録。本文（admin_messages）とは別に、運営が構造化された形で確認できるようにするための専用テーブル。書き込みはinbox_respond_visit_slots() RPC経由のみ。';

alter table public.admin_visit_slot_responses enable row level security;
revoke all on public.admin_visit_slot_responses from public, anon, authenticated;
-- ★直接のSELECT/INSERT権限は一切付与しない（admin_messages/admin_threadsと同じ方針。
-- 読み取り・書き込みはすべてSECURITY DEFINER RPC経由）。

-- ----------------------------------------------------------------------------
-- inbox_get_visit_slots(): 相手側（サロン・美容師）が、自分宛のスレッドに
-- 「実際に提示された」候補日時（admin_visit_slot_presentations経由）と、
-- 既存の回答（あれば）を取得する。
-- ----------------------------------------------------------------------------
create or replace function public.inbox_get_visit_slots(p_thread_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_request_id uuid;
  v_result jsonb;
begin
  if v_uid is null then raise exception 'login required'; end if;
  if not public._admin_inbox_can_see(p_thread_id, v_uid) then raise exception 'thread not found'; end if;

  select visit_request_id into v_request_id from public.admin_threads where id = p_thread_id;
  if v_request_id is null then
    -- visit_request_idが未確定（0138適用前に作られた旧スレッド等）。候補機能は使えないが、既存の連絡自体は壊さない。
    return jsonb_build_object('available', false, 'slots', '[]'::jsonb, 'response', null);
  end if;

  select jsonb_build_object(
    'available', true,
    'slots', coalesce((
      -- ★このスレッドにpresentされた候補だけ（admin_visit_slot_presentations）を返す。
      -- スレッド作成後に運営が追加した候補・まだ送信していない候補は含まれない。
      select jsonb_agg(jsonb_build_object('id', s.id, 'starts_at', s.starts_at, 'note', s.note) order by s.starts_at)
      from public.admin_visit_slot_presentations p
      join public.admin_visit_slots s on s.id = p.slot_id
      where p.thread_id = p_thread_id
    ), '[]'::jsonb),
    'response', (
      select jsonb_build_object('response', r.response, 'chosen_slot_id', r.chosen_slot_id, 'created_at', r.created_at)
      from public.admin_visit_slot_responses r
      where r.request_id = v_request_id
      order by r.created_at desc
      limit 1
    )
  ) into v_result;
  return v_result;
end;
$$;
comment on function public.inbox_get_visit_slots is '0138。相手側（サロン・美容師）の受信画面で、このスレッドに実際に提示された候補日時（admin_visit_slot_presentations経由。スレッド作成後に追加された候補・未送信の候補は含まない）と、既存の回答（admin_visit_slot_responses）を取得する。_admin_inbox_can_see()（0061、既存）でアクセス権を判定する。';
revoke all on function public.inbox_get_visit_slots(uuid) from public, anon;
grant execute on function public.inbox_get_visit_slots(uuid) to authenticated;

-- ----------------------------------------------------------------------------
-- inbox_respond_visit_slots(): 相手側が候補の1つを選ぶ、または「いずれも
-- 難しい」と回答する。既存inbox_reply()と同じ送信ID方式で二重送信を防ぎ、
-- 既存の返信と同じくadmin_messages(kind='from_recipient')へも自動生成の
-- 短い本文を記録する（既存の返信通知の仕組みに乗せるため。本文の自由記入
-- ではないため、相手が入力した生の文章は保存しない）。
-- ----------------------------------------------------------------------------
-- ★p_rid は「この送信試行」を識別するクライアント生成の冪等性トークン
-- （既存inbox_reply()のp_request_idと同じ役割・同じ意味。名前はvisit_request_id
-- との混同を避けるため p_rid とする）。どの受付案件(visit_request_id)かは
-- クライアントから受け取らず、常にp_thread_id→admin_threads.visit_request_id
-- から導出する（偽装・不整合の余地がない）。
create or replace function public.inbox_respond_visit_slots(
  p_rid uuid,
  p_thread_id uuid,
  p_response text,
  p_chosen_slot_id uuid default null
) returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_audience text;
  v_vrid uuid;
  v_other_party text;
  v_status text;
  v_slot record;
  v_body text;
  v_msg uuid;
  v_hash text;
  v_prev record;
begin
  if v_uid is null then raise exception 'login required'; end if;
  if p_rid is null then raise exception 'request id required'; end if;
  if p_response not in ('selected', 'none_work') then raise exception 'invalid response'; end if;
  if p_response = 'selected' and p_chosen_slot_id is null then raise exception 'chosen slot required'; end if;
  if p_response = 'none_work' and p_chosen_slot_id is not null then raise exception 'invalid response'; end if;
  if not public._admin_inbox_can_see(p_thread_id, v_uid) then raise exception 'thread not found'; end if;

  select audience, visit_request_id, status into v_audience, v_vrid, v_status from public.admin_threads where id = p_thread_id for update;
  if v_vrid is null then raise exception 'request not found'; end if;
  if v_status = 'done' then raise exception 'thread is closed'; end if;
  v_other_party := case v_audience when 'salon' then 'stylist' when 'stylist' then 'salon' else null end;
  if v_other_party is null then raise exception 'invalid audience'; end if;

  if p_response = 'selected' then
    -- ★このスレッドに実際に提示された候補（admin_visit_slot_presentations）であることを
    -- サーバー側で検証する。request_id・partyが一致するだけでは、スレッド作成後に
    -- 追加された候補や未送信の候補にも回答できてしまう（ユーザー指摘の不具合）。
    select s.* into v_slot
    from public.admin_visit_slots s
    join public.admin_visit_slot_presentations pr on pr.slot_id = s.id
    where s.id = p_chosen_slot_id and pr.thread_id = p_thread_id;
    if not found then raise exception 'chosen slot was not presented in this thread'; end if;
    v_body := '候補日時を選びました: ' || to_char(v_slot.starts_at at time zone 'Asia/Tokyo', 'YYYY/MM/DD HH24:MI');
  else
    v_body := '提示された候補日時はいずれも難しいと回答しました。';
  end if;

  -- ★既存inbox_reply()と同じ、送信者ロック→送信IDロック→重複確認の順序。再送（同じp_rid・同じ内容）は
  -- 同じ結果を返す。回答を後から変える場合はクライアントが新しいp_ridを発行するため、別の送信として
  -- 新しい行が作られる（dedupには引っかからない）。
  v_hash := public._admin_request_hash('respond_visit_slots', p_thread_id::text, p_response, coalesce(p_chosen_slot_id::text, ''));
  perform public._admin_lock_sender(v_uid);
  perform public._admin_lock_request(v_uid, p_rid);
  select m.id, m.request_hash into v_prev from public.admin_messages m where m.author_user_id = v_uid and m.request_id = p_rid;
  if found then
    if v_prev.request_hash <> v_hash then raise exception 'request id content mismatch'; end if;
    return v_prev.id;
  end if;
  if (select count(*) from public.admin_messages where author_user_id = v_uid and kind = 'from_recipient' and created_at > now() - interval '1 hour') >= 30 then
    raise exception 'too many replies';
  end if;

  insert into public.admin_messages (thread_id, kind, author_user_id, body, request_id, request_hash)
    values (p_thread_id, 'from_recipient', v_uid, v_body, p_rid, v_hash) returning id into v_msg;
  update public.admin_threads set status = 'waiting_admin', updated_at = now() where id = p_thread_id;

  insert into public.admin_visit_slot_responses (request_id, thread_id, responded_by, response, chosen_slot_id, request_id_token, request_hash)
    values (v_vrid, p_thread_id, v_uid, p_response, p_chosen_slot_id, p_rid, v_hash);

  return v_msg;
end;
$$;
comment on function public.inbox_respond_visit_slots is '0138。相手側（サロン・美容師）が候補日時を選ぶ／「いずれも難しい」と回答する。p_ridは送信試行ごとの冪等性トークン（既存inbox_reply()のp_request_idと同じ役割）。どの受付案件かはadmin_threads.visit_request_idから導出し、クライアントからは受け取らない。選べる候補はこのスレッドのadmin_visit_slot_presentationsに限る（スレッド作成後に追加された候補・未送信の候補は選べない）。構造化された回答自体はadmin_visit_slot_responsesへ記録する（回答のやり直しは新しい行として追加され、admin_get_visit_slot_responsesは最新のものをorder by created_at descの先頭として返す）。';
revoke all on function public.inbox_respond_visit_slots(uuid, uuid, text, uuid) from public, anon;
grant execute on function public.inbox_respond_visit_slots(uuid, uuid, text, uuid) to authenticated;

-- ----------------------------------------------------------------------------
-- D. 運営向け: 候補日への回答を、本文とは別に確認するための読み取りRPC。
-- ----------------------------------------------------------------------------
create or replace function public.admin_get_visit_slot_responses(p_request_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare v_result jsonb;
begin
  if not public.is_admin_operator() then raise exception 'admin access required'; end if;
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', r.id, 'response', r.response, 'chosen_slot_id', r.chosen_slot_id,
    'chosen_slot_starts_at', s.starts_at, 'created_at', r.created_at
  ) order by r.created_at desc), '[]'::jsonb) into v_result
  from public.admin_visit_slot_responses r
  left join public.admin_visit_slots s on s.id = r.chosen_slot_id
  where r.request_id = p_request_id;
  return v_result;
end;
$$;
comment on function public.admin_get_visit_slot_responses is '0138。運営向け。受付案件の候補日時への回答一覧を、メッセージ本文とは別に構造化して返す。is_admin_operator()で運営スタッフ・責任者の双方を許可する（admin_create_visit_thread等と同じガード）。';
revoke all on function public.admin_get_visit_slot_responses(uuid) from public, anon, authenticated;
grant execute on function public.admin_get_visit_slot_responses(uuid) to authenticated;

-- ----------------------------------------------------------------------------
-- E. 既存の _notify_on_admin_message()（本番で確認済み。trg_admin_messages_notify
-- が admin_messages への INSERT ごとに呼んでいる）を最小限だけ書き換える。
-- 新規trigger・新規ヘルパーは追加しない（既存triggerはそのまま）。
--
-- ★以下はquery-155で確認した本番の現行本文（kind='to_recipient'分岐は1文字も
-- 変更していない）に、kind='from_recipient'分岐の「宛先の優先順位」と
-- 「リンク先」だけを差し替えたもの。差分はこの2点のみ:
--   1. 宛先: visit_request_idに紐づくスレッドでは、まずassigned_admin_idが
--      有効（_email_admin_valid()）ならそれを使う。無効・未割当なら、
--      元のロジック（①最後にto_recipientを送った運営 ②スレッド作成者
--      ③最も早く登録された有効な運営）にそのままフォールバックする。
--   2. リンク先: visit_request_idがあれば /admin/visit-requests/{id}、
--      無ければ元のまま /admin/messages/{thread_id}。
-- related_entity_id（new.id=返信メッセージid）・type（'message_received'）・
-- title/message文言・on conflictの重複防止はいずれも変更していない
-- （_email_template_key・_email_recipient_entitledの判定はそのまま効く）。
-- ----------------------------------------------------------------------------
create or replace function public._notify_on_admin_message()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare t public.admin_threads; v_u uuid;
begin
  begin
    if new.kind not in ('to_recipient', 'from_recipient') then return new; end if;
    select * into t from public.admin_threads where id = new.thread_id;
    if not found then return new; end if;
    if new.kind = 'to_recipient' then
      -- ★kind='to_recipient'分岐は本番の現行定義（query-155）から1文字も変更していない。
      for v_u in
        select t.recipient_user_id where t.audience = 'stylist'
        union
        select om.user_id from public.organization_members om where t.audience = 'salon' and om.organization_id = t.organization_id and om.role in ('company_owner', 'company_admin', 'recruiting_admin')
        union
        select sm.user_id from public.store_members sm join public.salon_stores s on s.id = sm.store_id
          where t.audience = 'salon' and t.store_id is not null and sm.store_id = t.store_id and s.organization_id = t.organization_id and sm.role in ('store_manager', 'recruiter')
      loop
        if v_u is not null and v_u <> new.author_user_id and exists (select 1 from auth.users where id = v_u) then
          insert into public.notifications (user_id, type, title, message, related_entity_type, related_entity_id, link_path)
          values (v_u, 'message_received', '運営から連絡が届いています', '内容はログイン後の画面でご確認ください。', 'admin_message', new.id, '/messages/' || t.id::text)
          on conflict (user_id, type, related_entity_id) do nothing;
        end if;
      end loop;
    else
      -- ★0138の変更点はここから: 受付案件に紐づくスレッドでは、まず担当者
      -- (assigned_admin_id)が有効なら担当者を優先する。無効・未割当なら、
      -- 本番の既存ロジック（①最後にto_recipientを送った運営 ②スレッド作成者
      -- ③最も早く登録された有効な運営）にそのままフォールバックする。
      if t.visit_request_id is not null then
        select assigned_admin_id into v_u from public.admin_visit_requests where id = t.visit_request_id;
        if not public._email_admin_valid(v_u) then v_u := null; end if;
      end if;
      if v_u is null then
        -- ★ここから本番の現行ロジック（query-155）をそのまま維持。
        select m.author_user_id into v_u from public.admin_messages m where m.thread_id = t.id and m.kind = 'to_recipient' order by m.created_at desc, m.id limit 1;
        if not public._email_admin_valid(v_u) then v_u := t.created_by; end if;
        if not public._email_admin_valid(v_u) then
          select a.user_id into v_u from public.platform_admins a where public._email_admin_valid(a.user_id) order by a.created_at, a.user_id limit 1;
        end if;
      end if;
      if v_u is not null then
        insert into public.notifications (user_id, type, title, message, related_entity_type, related_entity_id, link_path)
        values (v_u, 'message_received', '利用者から返信が届いています', '内容は管理画面でご確認ください。', 'admin_message', new.id,
          coalesce('/admin/visit-requests/' || t.visit_request_id::text, '/admin/messages/' || t.id::text))
        on conflict (user_id, type, related_entity_id) do nothing;
      end if;
    end if;
  exception when others then
    raise warning '_notify_on_admin_message failed (message %): % [%]', new.id, sqlerrm, sqlstate;
  end;
  return new;
end;
$$;
comment on function public._notify_on_admin_message is '本番の既存関数（trg_admin_messages_notifyから呼ばれる。0138で変更）。kind=to_recipient分岐は無変更。kind=from_recipient分岐のみ、受付案件(visit_request_id)に紐づく場合は担当者(assigned_admin_id、有効なら)を宛先に優先し、リンク先を/admin/visit-requests/{id}にする。担当者が無効・未割当の場合は本番の既存フォールバック順（最後にto_recipientを送った運営→スレッド作成者→最も早く登録された有効な運営）に戻る。related_entity_id・type・重複防止（on conflict）は無変更。';

-- ----------------------------------------------------------------------------
-- F. 既存の _email_recipient_entitled()（本番で確認済み。メール送信直前に
-- 「この通知を実際に送ってよい相手か」を判定する既存関数）の
-- message_received・from_recipient分岐だけを最小限拡張する。
--
-- ★query-155で確認した現行本文は、from_recipientのとき
-- 「exists (select 1 from platform_admins where user_id = v_u)」だけをentitled
-- としていた（admin_staffの有効スタッフ一般ではなくplatform_admins限定）。
-- Section Eにより受付案件の担当者（platform_admins以外の場合もある）へ
-- 通知が作られるようになったため、この既存チェックのままだと、担当者が
-- platform_admins以外の場合にメールが送られない（entitlement不足）。
-- ★拡張内容: platform_admins本人は従来どおり常にentitled（条件は削除せず
-- 追加するだけ）。加えて、通知が指すスレッドが受付案件(visit_request_id)に
-- 紐づく場合は、n.user_id（＝この通知行が作られた時点で既に確定している
-- 特定の1名）が今も_email_admin_valid()で有効ならentitledとする。
-- 他の分岐（scout_received等）・declare節の既存変数はいずれも変更していない。
-- v_vridを1つだけdeclareに追加する。
-- ----------------------------------------------------------------------------
create or replace function public._email_recipient_entitled(p_notification_id uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare n public.notifications; v_store uuid; v_thread uuid; v_kind text; v_u uuid; v_ok boolean; v_vrid uuid;
begin
  select * into n from public.notifications where id = p_notification_id;
  if not found then return false; end if;
  v_u := n.user_id;
  if n.type = 'scout_received' then
    return exists (select 1 from public.scouts s where s.id = n.related_entity_id and s.stylist_user_id = v_u)
       and exists (select 1 from public.user_roles ur where ur.user_id = v_u and ur.role = 'stylist');
  elsif n.type in ('salary_offer_received', 'salary_offer_revised') then
    return exists (select 1 from public.salary_offers o where o.id = n.related_entity_id and o.stylist_user_id = v_u)
       and exists (select 1 from public.user_roles ur where ur.user_id = v_u and ur.role = 'stylist');
  elsif n.type in ('evidence_verified', 'evidence_rejected') then
    return exists (select 1 from public.stylist_evidence_documents d where d.id = n.related_entity_id and d.stylist_user_id = v_u)
       and exists (select 1 from public.user_roles ur where ur.user_id = v_u and ur.role = 'stylist');
  elsif n.type = 'age_disclosure_requested' then
    return exists (select 1 from public.age_disclosure_requests r where r.id = n.related_entity_id and r.stylist_user_id = v_u)
       and exists (select 1 from public.user_roles ur where ur.user_id = v_u and ur.role = 'stylist');
  elsif n.type in ('hiring_interview_scheduled', 'hiring_interview_rescheduled', 'hiring_status_updated', 'hiring_offered', 'hiring_hired') then
    return exists (select 1 from public.store_hiring_process_events e join public.store_hiring_processes p on p.id = e.hiring_process_id where e.id = n.related_entity_id and p.stylist_user_id = v_u)
       and exists (select 1 from public.user_roles ur where ur.user_id = v_u and ur.role = 'stylist');
  elsif n.type = 'hiring_declined_by_stylist' then
    v_store := public._email_notification_store(n.id);
    return v_store is not null and exists (select 1 from public.store_hiring_staff_recipients(v_store) r where r.user_id = v_u);
  elsif n.type = 'age_disclosure_approved' then
    v_store := public._email_notification_store(n.id);
    return v_store is not null and exists (select 1 from public.age_disclosure_requests r where r.id = n.related_entity_id and r.requested_by = v_u)
       and exists (select 1 from public.store_hiring_staff_recipients(v_store) r where r.user_id = v_u);
  elsif n.type in ('salary_offer_accepted', 'salary_offer_revision_requested', 'salary_offer_declined') then
    select (o.salon_user_id = v_u), o.store_id into v_ok, v_store from public.salary_offers o where o.id = n.related_entity_id;
    if v_ok is not true then return false; end if;
    if v_store is not null then return exists (select 1 from public.store_hiring_staff_recipients(v_store) r where r.user_id = v_u); end if;
    return exists (select 1 from public.user_roles ur where ur.user_id = v_u and ur.role = 'salon');
  elsif n.type = 'scout_responded' then
    select s.store_id, (s.salon_user_id = v_u) into v_store, v_ok from public.scouts s where s.id = n.related_entity_id;
    if not found then return false; end if;
    if v_store is not null then return exists (select 1 from public.store_hiring_staff_recipients(v_store) r where r.user_id = v_u); end if;
    return v_ok is true and exists (select 1 from public.user_roles ur where ur.user_id = v_u and ur.role = 'salon');   -- 店舗に紐付かない旧スカウトは送信者本人へ
  elsif n.type = 'stylist_interest_received' then
    v_store := public._email_notification_store(n.id);
    if v_store is null then return false; end if;       -- 希望通知は店舗が特定できなければ送らない
    return exists (select 1 from public.store_hiring_staff_recipients(v_store) r where r.user_id = v_u);
  elsif n.type = 'party_report_requested' then
    return exists (select 1 from public.party_report_requests rq join public.party_report_cases pc on pc.id = rq.case_id where rq.id = n.related_entity_id
      and ((rq.party = 'stylist' and pc.stylist_user_id = v_u and exists (select 1 from public.user_roles ur where ur.user_id = v_u and ur.role = 'stylist'))
        or (rq.party = 'salon' and exists (select 1 from public.store_hiring_staff_recipients(pc.store_id) x where x.user_id = v_u))));
  elsif n.type in ('visit_request_received', 'ops_offer_received', 'party_report_matched', 'party_report_mismatch') then
    -- 運営向け（0136で追加。0135では対象外のため運営メールが送信直前に取り消されていた）: 運営者または有効な運営スタッフ本人のみ
    return exists (select 1 from public.platform_admins a where a.user_id = v_u) or exists (select 1 from public.admin_staff st where st.user_id = v_u and st.status = 'active');
  elsif n.type = 'message_received' then
    select m.thread_id, m.kind into v_thread, v_kind from public.admin_messages m where m.id = n.related_entity_id;
    if v_thread is null then return false; end if;
    if v_kind = 'from_recipient' then
      -- ★0138の変更点: platform_admins本人は従来どおり常にentitled。
      if exists (select 1 from public.platform_admins a where a.user_id = v_u) then return true; end if;
      -- 加えて、受付案件(visit_request_id)に紐づくスレッドでは、この通知の
      -- 本来の宛先(n.user_id=v_u)が今もvalidなら、platform_admins以外の
      -- 運営スタッフでもentitled（対象はこの1名だけ。他のスタッフを新たに
      -- entitledにするものではない）。
      select visit_request_id into v_vrid from public.admin_threads where id = v_thread;
      return v_vrid is not null and public._email_admin_valid(v_u);
    end if;
    return public._admin_thread_visible_to(v_thread, v_u);
  end if;
  return false;   -- interview_action_required（現在作成元なし）・未知の種別は送らない
end;
$$;
comment on function public._email_recipient_entitled is '本番の既存関数（0138で変更）。message_received・from_recipient分岐のみ、platform_admins本人（従来どおり常にentitled）に加えて、受付案件(visit_request_id)に紐づく場合はこの通知の本来の宛先(n.user_id)が今も_email_admin_valid()で有効ならentitledとする。他の分岐は無変更。';

commit;
