# 0142 給与オファー・実績資料の廃止（DB側）

## 背景

条件の連絡は運営が仲介するので、サロンが美容師に給与条件を直接示す「給与オファー」は仕組みとして合いません。
そのため、次の機能をアプリから削除しました。

- 給与オファー（提示・回答・補足文の運営確認）
- 実績オファーの希望
- 実績の入力
- 実績資料の提出・確認

DB側の削除は、ユーザーの指示（「データごと削除」）に従って、この手順で行います。

## 順番（この順で行う）

1. **アプリを先にデプロイする。**
   新しいアプリは、以下のテーブルや関数を一切使いません。
   - テーブル：salary_offers、stylist_evidence_documents など
   - 関数：create_salary_offer_v2 など

   ただし、save_stylist_match_profile_v2 にはまだ「実績オファーを希望しない・未入力」の値を渡しています。DB適用後に引数を整理します。
2. **実績資料のファイルを削除する。**
   Supabase ダッシュボード → Storage → `stylist-evidence` で、中のファイルをすべて削除します。給与明細などの個人情報が含まれています。
   SQLで `storage.objects` を消してもファイル本体は残るため、必ずダッシュボードか Storage API で消してください。
3. **`0142_precheck.sql` を実行し、結果を共有する。**
   読み取りだけで、何も変更しません。
4. **結果を元に `0142_apply.sql`（削除）、`0142_postcheck.sql`、`0142_rollback.sql` を作り、適用する。**
   0062〜0137 の多くは本番にしか無いため、本番の最新の関数本文を元に書きます。リポジトリの古い版から書くと、後の本番の変更を上書きしてしまうおそれがあるためです。
5. 適用後、アプリ側に残している次のものを消します。どれもDBの値と一致させる必要があるため、DB適用までは残しています。
   - 採用経路 `salary_offer` の表示名（lib/hiring）
   - メール種別 offer_update / evidence_update / ops_offer（lib/email/templates.ts、送信記録の表示名）
   - types/database.ts の型

## 削除SQLの方針（予定）

- **削除するテーブル**
  - salary_offers
  - stylist_evidence_documents
  - stylist_match_verification_snapshots
  - 本番の補足文確認のテーブル
- **削除する列**（stylist_match_profiles）：wants_performance_offer、実績の数値、verification_status、consistency_issues
- **削除する関数・トリガー**：給与オファー、補足文の確認、実績資料、整合性チェックのもの
- **書き換える関数**：残る機能（興味表示、採用進捗、分析、運営の美容師詳細、メールの宛先判定、会社の契約状態）からオファー関連の分岐だけを除きます。
- **採用進捗（store_hiring_processes）の `source='salary_offer'` の行は削除しません。**
  - 成功報酬・採用合意・請求が RESTRICT でつながっているため、`source='interest'` に付け替えます。
  - あわせて `source_salary_offer_id` を消します。
- **通知**：オファー・実績資料の通知行を削除し、`notifications_type_check` を本番の定義から作り直します。
- **一時停止の設定**：`feature_pauses` の 'salary_offer_presentation' を削除します。
- **メール種別**：offer_update / evidence_update / ops_offer を削除します。送信記録が残っている場合の扱いは、事前確認の結果を見て決めます。
- **公開済みの規約・ポリシー**：アプリの文面は 1.1 に更新済みです。運営の管理画面（規約の編集・公開）から 1.1 を公開してください。
