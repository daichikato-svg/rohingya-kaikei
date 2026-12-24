# DB設計

> 実装（`supabase/migrations/`）と食い違う場合は、マイグレーションが正です。変更するときは、このファイルを更新してからマイグレーションを書きます。

## 実装時に初版から変えた点（2026-12-19 確定）

以下は実装時の判断で、2026-12-19 にすべてそのまま確定した。下の表の列の説明より、この節を優先します。

### 構造

| 対象 | 変更 | 理由 |
| --- | --- | --- |
| 会計年度 | `app_settings` の2列をやめ、`fiscal_year_rules`（適用する年度、開始月）を追加 | 開始月を変えても、過去の年度の区切りが動かないようにするため |
| 台帳 | `signed_amount` を追加。取消は元と同じ `direction` で、集計ではマイナスとして数える | 取消が「支出」に見えないようにするため |
| 台帳 | `generation` を追加し、徴収の一意制約を `(collection_member_id, generation)` に変更 | 入金確認を取り消したあと、確認し直せるようにするため。取り消さずに2回計上することはできない |
| 台帳 | 訂正にも一意制約。`update`／`delete`／`truncate` をトリガーで拒否（`audit_logs` も同じ） | 管理用の鍵を使っても書き換えられないようにするため |
| 振込済み額 | `expense_payments` の合計ではなく、台帳から計算 | 振込の取消・訂正を反映するため |
| 画像 | `expense_receipts.removed_at`、徴収・手動支出に `*_purged_at` を追加 | 再提出で外した画像も過去の版から確認するため。整理した日時を残すため |
| 経費申請 | 下書きの間だけ利用日・金額の未入力を許す | 途中で保存できるようにするため |
| お知らせ | `author_name` を追加 | 一般会員は他人のプロフィールを読めないため |
| メール | 状態 `sending` と `claimed_at` を追加。5回目の送信中に止まったものは `failed` にする | 同じメールを同時に2回送らないため。「送信中」のまま残り続けないため |
| `private` スキーマ | 内部用の関数、`rate_limit_events`、`login_email_approvals` | API から直接呼べないようにするため |

### 権限

- 会計担当者の操作は**すべて** aal2 が必要（初版は重要操作だけ）。全会員分の読み取りも aal2 が必要。
- テーブルへの直接の書き込みは、区分・設定・お知らせも含めて一切許可しない。すべて関数を通す。
- 口座の暗号文は直接 `select` できず、`reveal_bank_account()` だけが返す（操作履歴に残る）。
- Storage へのアップロードは、サーバーが権限を確認して発行した署名付きURLでだけできる。中身の形式を確認してから登録する。表示用のURLの期限は60秒。
- ログイン用アドレスを変えると、古い Google アカウントの紐付けを外す。
- 通知先メールの変更の登録（`request_notify_email_change`）はサーバーだけが呼べる。会員が自分で決めたトークンを登録して、メールを受け取らずに確認できないようにするため。アドレスの形式もDBで確認する。
- 会計担当者が Storage から読める領収書は、提出された申請のものだけ（表の RLS と同じく、下書きは見せない）。
- 承認は申請者の行を押さえてから行い、退会した会員の申請は承認しない（退会処理と同時に走ったときのため）。
- 金額の列には上限の制約を付ける（期首残高は 999,999,999 円、それ以外は 99,999,999 円。画面の入力チェックと同じ）。API を直接呼んでも超えられないようにするため。
- 手動の収入・支出は、同じ冪等性キーで内容が違う登録を失敗にする（振込と同じ。別の登録を黙って捨てないため）。
- 経費の振込を取消・訂正したら、申請者に通知とメールで知らせる（徴収の入金確認の取消と同じ）。
- 承認額の変更で振込済みになったときも「振込完了」を通知とメールで知らせる。それ以外の承認額の変更はサイト内で知らせる。
- `expense_requests.last_submitted_at` を追加（差し戻し後に出し直した日時。会計担当者の一覧の並び順に使う。期限超過の判定は最初の提出日の `submitted_at` のまま）。
- ログイン用アドレスの変更は、Auth のアドレスが実際に変わったときに操作履歴へ書く（`login_email_approvals.approved_by` を追加し、承認した管理者を記録者にする）。
- 利用停止の連絡メールには、アプリへのリンクを載せない（停止中は開いても使えないため）。
- 保存されたが登録されなかったファイルは、1日たつと管理者が設定 →「画像の整理」の画面から消せる（`list_unregistered_files`、`log_unregistered_files_purged`。管理者・aal2 のみ）。
- 回数の上限（`private.enforce_rate_limit`）を次にも入れる。Supabase Auth の回数制限は IP ごとで、本番ではすべて Vercel のサーバーから届くため、会員ごとの上限にならないから。
  - 認証コードの確認は、会員ごとに15分で10回まで（`note_mfa_attempt()`。ログイン中の本人が、確認の前に呼ぶ）。総当たりで aal2 にされないため。
  - アップロード用URLの発行は、会員ごとに1時間で30回まで（`note_upload_request(actor)`。サーバーだけが、権限を確かめたあとに呼ぶ）。登録しないファイルで Storage の容量を埋められないため。
- 会計担当者が会員の通知先メールを直すとき（`set_member_notify_email`）も、アドレスの形式をDBで確認する（本人の変更と同じ規則。`private.assert_email`）。API を直接呼んで、カンマ区切りの複数の宛先などを保存できないようにするため。
- 2026-12-19 の決定事項（`docs/requirements.md`）で、次を変えた。
  - 退会した会員には、通知もメールも送らない（`private.notify`・`private.enqueue_mail`）。
  - 会計担当者が直せる通知先は一般会員だけ。会計担当者と管理者の通知先は管理者が直す（`set_member_notify_email`）。
  - 退会で権限が一般会員に戻るときは、ほかの管理者に「権限の変更」を知らせる（`set_member_status`）。
  - 新規登録はトリガーでも Google 以外を拒否する。手元の開発とテストだけ、`supabase/seed.sql` が入れる `private.dev_flags` の `allow_password_signup` で Email を許す（`private.handle_new_user`）。
- 2026-12-19 の決定事項（#82・#71）で、次を変えた。
  - サイト内通知（`notifications`）は、未読も含めて作成から1年で消す（`purge_old_notifications()`）。メールの記録の整理（`purge_old_emails()`）と同じく、サーバーが送信待ちのメールを送り終えたときに呼ぶ。
  - 退会の処理（`set_member_status` で `withdrawn`）で、その会員の通知を消す（口座情報と同じ扱い。退会するとログインできず、本人は読めないため）。会計の記録と操作履歴は残す。
  - `email_outbox.user_id` を追加し、`private.enqueue_mail` で宛先の会員を記録する。既存の行は、宛先のアドレスが1人の会員にだけ一致するときに埋める。
  - `list_failed_emails()` が会員の id（`user_id`）も返す（「送れなかったメール」から会員の画面へ移るため）。宛先のアドレスは引き続き返さない。

### 動作（仕様の確認が必要なもの）

| 項目 | 今の動作 |
| --- | --- |
| 承認額 | 申請額を超えられない |
| 下書き | 会計担当者には見えない |
| 期限超過の判定 | 最初に提出した日で判定する（差し戻しで時間がかかっても超過にしない） |
| 申請の削除 | 会計担当者が承認前に行う。理由が必須 |
| 退会 | 元に戻せない |
| 期首残高 | 会計担当者が登録できる。登録していない年度は前年度の期末残高を引き継ぐ |
| 会計年度の開始月の変更 | 切り替わりの年度は12か月より長く、または短くなる |
| 残高 | 活動・経費ベースの表示でも、実際のお金の動きで計算する。期間の期末残高は、期間の途中で期首残高を登録した年度に入っても、最後の月の残高と同じ値にする |
| 訂正 | 金額だけ。日付や区分の誤りは、取り消してから登録し直す |

## 基本ルール

- 金額は `integer`（円）。すべて `check (amount > 0)` などで範囲を制限する。
- 業務日付は `date`、操作日時は `timestamptz`。表示と「今日」の判定は Asia/Tokyo。
- 主キーは `uuid`（`gen_random_uuid()`）。ただし `audit_logs` は `bigint generated always as identity`。
- 全テーブルに RLS を有効化する。書き込みは原則として `security definer` のDB関数経由にし、テーブルへの直接の `insert/update/delete` は必要なものだけ許可する。
- `security definer` 関数は `set search_path = ''` を付け、関数の中で権限・状態・aal を必ず確認する。
- 削除は原則しない。必要なものは `deleted_at` による論理削除。会計台帳は追記のみ。

## 列挙型

| 型 | 値 |
| --- | --- |
| `member_status` | `active`（利用中）, `suspended`（利用停止）, `withdrawn`（退会） |
| `app_role` | `member`（一般会員）, `treasurer`（会計担当者）, `admin`（管理者） |
| `expense_status` | `draft`, `submitted`（申請済み）, `reviewing`（確認中）, `approved`（承認済み・振込待ち）, `paid`（振込済み）, `returned`（差し戻し）, `withdrawn`（取り下げ） |
| `collection_member_status` | `unpaid`, `reported`（送金報告済み）, `confirmed`（確認済み） |
| `payment_method` | `bank`（銀行振込）, `cash`（現金）, `app`（送金アプリ） |
| `category_kind` | `expense_type`（経費の申請区分）, `income`（収入区分）, `manual_expense`（手動支出区分）, `collection_purpose`（徴収目的） |
| `txn_direction` | `income`, `expense` |
| `txn_source` | `manual_income`, `collection`, `expense_payment`, `manual_expense`, `reversal`, `correction` |
| `notice_importance` | `normal`, `important` |

## テーブル

### 会員と権限

**profiles**（会員情報。`auth.users` と1対1）

| 列 | 型 | 説明 |
| --- | --- | --- |
| id | uuid PK, FK → auth.users.id | |
| full_name | text not null | 氏名 |
| login_email | text not null unique | ログイン用 @keio.jp |
| notify_email | text null | 通知先（null なら login_email に送る） |
| grade | text null | 学年（任意） |
| cohort | text null | 期（任意） |
| status | member_status not null default 'active' | |
| created_at / updated_at | timestamptz | |

- 一般会員が更新できるのは `full_name`, `grade`, `cohort` だけ（列単位の権限または更新用関数で制限）。`status` と `login_email` は関数経由のみ。

**user_roles**（権限。一般会員は書き換え不可）

| 列 | 型 | 説明 |
| --- | --- | --- |
| user_id | uuid PK, FK → profiles.id | |
| role | app_role not null default 'member' | admin は treasurer の権限も持つ |
| granted_by | uuid null | |
| granted_at | timestamptz | |

- 変更は `set_member_role()` 関数のみ（管理者・aal2 必須）。管理者が1人だけのときの降格は拒否する。

**notify_email_changes**（通知先メール変更の確認）

| 列 | 型 |
| --- | --- |
| id | uuid PK |
| user_id | uuid FK |
| new_email | text |
| token_hash | text（トークンはハッシュで保存） |
| expires_at | timestamptz |
| confirmed_at | timestamptz null |

### 設定と区分

**app_settings**（1行だけのテーブル。id = 1）

| 列 | 型 | 初期値 |
| --- | --- | --- |
| allow_self_approval | boolean | true |
| expense_deadline_months | smallint | 3 |
| receipt_retention_years | smallint | 3 |
| updated_by / updated_at | | |

**categories**（区分。管理者が追加・名前変更できる）

| 列 | 型 | 説明 |
| --- | --- | --- |
| id | uuid PK | |
| kind | category_kind | |
| name | text | |
| requires_project | boolean default false | 経費区分で「プロジェクト名・内容」を必須にするか（その他の経費 = true） |
| sort_order | int | |
| is_active | boolean default true | 削除ではなく無効化 |

初期データ：
- expense_type：館林訪問の交通費（requires_project=false）、その他の経費（true）
- income：三田祭、七夕祭、渉外、SAL、その他
- manual_expense：会場費、振込手数料、備品、その他
- collection_purpose：館林訪問、その他

### 口座情報

**bank_accounts**（本人1件）

| 列 | 型 | 説明 |
| --- | --- | --- |
| user_id | uuid PK, FK | |
| ciphertext | text | 金融機関名・支店名・預金種別・口座番号・口座名義のJSONを AES-256-GCM で暗号化（base64。IV と認証タグを含める） |
| key_version | smallint | 使った鍵のバージョン |
| account_last4 | text | 表示用の末尾4桁 |
| updated_at | timestamptz | |

- 暗号化・復号は Next.js サーバー側だけ。DBに平文は入れない。
- 退会時に行ごと削除する。

### 経費申請

**expense_requests**

| 列 | 型 | 説明 |
| --- | --- | --- |
| id | uuid PK | |
| applicant_id | uuid FK → profiles | |
| expense_type_id | uuid FK → categories | |
| used_on | date not null | 利用日 |
| project_name | text null | 区分により必須 |
| content | text null | 区分により必須 |
| requested_amount | integer not null > 0 | 申請額 |
| approved_amount | integer null > 0 | 承認額 |
| note | text null | 備考 |
| status | expense_status | |
| is_overdue | boolean | 提出時に「利用日から3か月超」かを記録 |
| submitted_at / approved_at | timestamptz null | |
| approved_by | uuid null | |
| is_self_approved | boolean default false | |
| deleted_at | timestamptz null | 承認前の削除だけ |
| created_at / updated_at | timestamptz | |

- 振込済み額は台帳から計算する。`approved_amount` を超える振込は関数で拒否。

**expense_request_revisions**（提出・再提出ごとの内容のスナップショット）

| 列 | 型 |
| --- | --- |
| id | uuid PK |
| request_id | uuid FK |
| revision_no | int（request_id と一意） |
| snapshot | jsonb |
| created_by / created_at | |

**expense_status_events**（状態変更の履歴。差し戻し理由・金額変更理由もここ）

| 列 | 型 |
| --- | --- |
| id | uuid PK |
| request_id | uuid FK |
| from_status / to_status | expense_status |
| reason | text null（差し戻し・減額・承認後の金額変更では必須） |
| amount_before / amount_after | integer null |
| actor_id | uuid |
| created_at | timestamptz |

**expense_receipts**

| 列 | 型 | 説明 |
| --- | --- | --- |
| id | uuid PK | |
| request_id | uuid FK | 1申請5枚まで（関数で確認） |
| storage_path | text unique | `receipts/{applicant_id}/{request_id}/{uuid}.{ext}` |
| mime_type | text | image/jpeg, image/png, image/webp, application/pdf |
| size_bytes | integer ≤ 5MB | |
| original_name | text | 安全な形に変換した名前（表示用） |
| uploaded_by / created_at | | |
| purged_at | timestamptz null | 保管期間後に画像を削除した日時 |

**expense_payments**（実際の振込。複数回可）

| 列 | 型 | 説明 |
| --- | --- | --- |
| id | uuid PK | |
| request_id | uuid FK | |
| paid_on | date | 振込日 |
| amount | integer > 0 | 振込額 |
| recorded_by | uuid | |
| idempotency_key | text unique | 二重登録防止 |
| created_at | timestamptz | |

### 500円徴収

**collection_requests**

| 列 | 型 | 説明 |
| --- | --- | --- |
| id | uuid PK | |
| purpose_id | uuid FK → categories | |
| activity_date | date | 徴収日（活動日） |
| amount_per_person | integer > 0 | |
| remit_to | text | 送金先（口座・送金アプリのID・現金の渡し方） |
| note | text null | |
| created_by / created_at / updated_at | | |
| deleted_at | timestamptz null | 確認済みの会員がいない間だけ |

**collection_members**

| 列 | 型 | 説明 |
| --- | --- | --- |
| id | uuid PK | |
| collection_request_id | uuid FK | |
| user_id | uuid FK | |
| status | collection_member_status | |
| reported_at | timestamptz null | |
| reported_paid_on | date null | 送金日 |
| payment_method | payment_method null | |
| report_note | text null | |
| report_attachment_path | text null | スクリーンショット（任意） |
| confirmed_at / confirmed_by | null | |
| returned_reason | text null | 未払いに戻した理由 |
| unique (collection_request_id, user_id) | | |

### 収入・支出・台帳

**income_records**（手動の収入）：id, category_id, title（詳細名）, received_on, amount, note, created_by, created_at

**manual_expenses**（手動の支出）：id, category_id, title, paid_on, amount, note, receipt_path null, created_by, created_at

**opening_balances**（期首残高 = 繰越金）

| 列 | 型 |
| --- | --- |
| fiscal_year | int PK（年度の開始年。例：2026年4月始まり → 2026） |
| amount | integer（0以上。マイナスもあり得るなら制約を外す） |
| note | text |
| set_by / set_at | |

**accounting_transactions**（統一会計台帳。追記のみ）

| 列 | 型 | 説明 |
| --- | --- | --- |
| id | uuid PK | |
| direction | txn_direction | |
| amount | integer > 0 | |
| txn_date | date | 現金ベースの日付（入金確認日・振込日・支払日。訂正は元の取引の日付） |
| activity_date | date | 活動・経費ベースの日付（徴収の活動日・経費の利用日。手動は txn_date と同じ） |
| source | txn_source | |
| category_id | uuid null | |
| income_record_id | uuid null | |
| manual_expense_id | uuid null | |
| expense_request_id | uuid null | |
| expense_payment_id | uuid null | |
| collection_request_id | uuid null | |
| collection_member_id | uuid null | |
| reverses_id | uuid null FK → accounting_transactions | 取消・訂正で打ち消す元の取引 |
| reason | text null | 取消・訂正では必須 |
| idempotency_key | text unique | |
| created_by / created_at | | |

一意制約（二重計上の防止）：
- `unique (collection_member_id, generation) where source = 'collection'`
- `unique (expense_payment_id) where source = 'expense_payment'`
- `unique (income_record_id) where source = 'manual_income'`
- `unique (manual_expense_id) where source = 'manual_expense'`
- `unique (reverses_id) where source = 'reversal'`（同じ取引を2回打ち消さない）

### お知らせ・通知・メール

**notices**：id, title, body, importance, author_id, created_at, updated_at, deleted_at

**notifications**（サイト内通知）：id, user_id, type, title, body, link, read_at null, created_at。作成から1年で消す。退会したら消す（#82）

**email_outbox**（送信待ちメール。再送とdevでの宛先制限に使う）：id, user_id null（宛先の会員。#71）, to_address, template, payload jsonb, status（pending/sending/sent/failed/skipped）, attempts, last_error, claimed_at, created_at, sent_at

### 操作履歴

**audit_logs**（追加のみ）

| 列 | 型 |
| --- | --- |
| id | bigint identity PK |
| actor_id | uuid null |
| action | text（例：`expense.approve`, `expense.self_approve`, `bank.reveal`, `member.suspend`） |
| target_table | text |
| target_id | text |
| before / after | jsonb null（機密情報は入れない） |
| created_at | timestamptz |

- `update` と `delete` の権限は誰にも与えない。書き込みは `write_audit_log()` 関数だけ。

## 主なDB関数（security definer）

| 関数 | 誰が | 内容 |
| --- | --- | --- |
| `hook_before_user_created(event)` | Supabase Auth | @keio.jp 以外のメールと未確認メールを拒否 |
| `handle_new_user()`（auth.users の after insert トリガー） | 自動 | profiles と user_roles(member) を作成し、監査ログを残す |
| `is_active_member()` / `is_treasurer()` / `is_admin()` / `has_aal2()` | RLSから | 現在のユーザーの状態・権限・aal を返す |
| `submit_expense(...)` | 本人 | 下書き→申請済み。リビジョンを保存、期限超過を判定 |
| `review_expense(id)` | 会計担当者 | 申請済み→確認中 |
| `approve_expense(id, approved_amount, reason)` | 会計担当者・aal2 | 口座登録を確認。減額なら理由必須。自己承認の可否を設定で判定し、記録と通知 |
| `return_expense(id, reason)` | 会計担当者 | 差し戻し（理由必須） |
| `change_approved_amount(id, amount, reason)` | 会計担当者・aal2 | 承認後の金額変更。履歴を残す |
| `record_expense_payment(id, paid_on, amount, key)` | 会計担当者・aal2 | 振込を記録し、同じトランザクションで台帳に支出を追加。合計が承認額に達したら paid |
| `create_collection(...)` | 会計担当者 | 依頼と対象会員を作成（利用停止中は除外） |
| `report_collection_payment(...)` | 本人 | 未払い→送金報告済み |
| `confirm_collection_payment(member_id, key)` | 会計担当者・aal2 | 確認済みにし、台帳に収入を追加 |
| `return_collection_payment(member_id, reason)` | 会計担当者 | 未払いに戻す |
| `create_manual_income(...)` / `create_manual_expense(...)` | 会計担当者・aal2 | 記録と台帳追加を同時に |
| `reverse_transaction(id, reason)` / `correct_transaction(id, new_amount, reason)` | 会計担当者・aal2 | 打ち消し取引（＋正しい取引）を元の日付で追加 |
| `set_member_role(user_id, role)` | 管理者・aal2 | 最後の管理者は降格不可 |
| `set_member_status(user_id, status)` | 会計担当者（一般会員のみ）／管理者 | 退会は振込待ちがあれば拒否し、口座情報とサイト内通知を削除（#82） |
| `report_summary(from_month, to_month, basis)` | 会計担当者 | 期間集計。すべての画面がこれを使う |
| `note_mfa_attempt()` | 本人 | 認証コードの確認の前に呼び、15分で10回を超えたら止める |
| `note_upload_request(actor)` | サーバー | アップロード用URLの発行の前に呼び、1時間で30回を超えたら止める |
| `return_expense(id, reason)` / `delete_expense(id, reason)` | 会計担当者・aal2 | 承認前に加え、承認済みで振込額が0円の申請も差し戻し・削除（取消）できる。承認の記録は外す。削除したときは申請者に理由をサイト内で知らせる（#13） |
| `update_collection(...)` | 会計担当者・aal2 | 送金報告（または入金確認）のあとは1人あたりの金額を変えられない。内容を変えたら、すでに対象の会員全員に知らせる（#14） |
| `purge_old_emails()` | サーバー | 送信済み・失敗・送らなかったメールの記録を90日で消す（#15） |
| `purge_old_notifications()` | サーバー | サイト内通知を、未読も含めて作成から1年で消す（#82） |
| `list_failed_emails()` | 会計担当者・aal2 | 送れなかったメールの一覧。宛先は返さず、エラー文の中のアドレスも伏せる（#31）。会員の id を返す（#71） |
| `log_mfa_change(actor, user, kind)` | サーバー | 認証アプリの登録・削除・管理者による解除を操作履歴に残し、削除と解除は本人に知らせる（#28・#12） |
| `assert_can_reset_mfa(user)` | 管理者・aal2 | ほかの会員の認証アプリの登録を解除してよいかを確かめる。解除はこのあとサーバーが Auth の管理 API で行う（#12） |

## 集計の考え方

- **現金収支ベース**：`accounting_transactions` を `txn_date` で集計する。
- **活動・経費ベース**：収入は台帳の `activity_date`、経費は「承認済み以上の経費申請の `approved_amount` を `used_on` で」＋「手動支出（台帳）」で集計する。
- 期首残高：`opening_balances` の年度期首残高 ＋ 期間開始月より前の同年度の現金収支。
- 年度の判定には `fiscal_year_rules` を使う（変更は次年度から適用）。
- 概要・収支・会計報告・グラフはすべて `report_summary`（と内訳用の関数）を呼ぶ。
- 残高の計算（`private.balance_through`・`balance_before`）は `plan_cache_mode = force_custom_plan` で毎回その引数の計画を使う（汎用の計画だと日付の索引を使えず、5年分の台帳で年度の報告に約1秒かかったため。2026-12-21、`docs/performance.md`）。
- `report_summary` の月ごとの収入・支出は明細を月で1回だけ集計し、月ごとの残高は `private.month_end_balances(from, to)` で出す（台帳を月ごとに1回だけ合計し、各月の「期首残高を登録した年度の始まり〜その月」を足す。年度の始まりは必ず月の1日なので月単位で足りる）。返す値は `balance_through(月末)` と同じで、`supabase/tests/13_report_rewrite.test.sql` で書き換える前の関数と比べて確かめる。振込済み額は申請ごとに台帳を1回だけ合計する（#106、2026-12-22）。

## RLS の方針（概要）

| テーブル | 一般会員 | 会計担当者 | 管理者 |
| --- | --- | --- | --- |
| profiles | 自分を読む（更新は関数） | 全員を読む | 全員を読む |
| user_roles | 自分を読む | 全員を読む | 全員を読む（変更は関数） |
| bank_accounts | 末尾4桁だけ読む（全桁と変更は関数） | 同じ（全員分、aal2） | 同左 |
| expense_requests ほか経費系 | 自分の分 | 全件 | 全件 |
| collection_requests / members | 自分が対象のもの | 全件 | 全件 |
| income_records / manual_expenses / accounting_transactions / opening_balances | 不可 | 読む（書き込みは関数） | 同左 |
| notices | 読む | 読む（書き込みは関数） | 同左 |
| notifications | 自分の分（既読は関数） | 自分の分 | 自分の分 |
| app_settings / categories | 読む | 読む | 読む（書き込みは関数） |
| audit_logs | 不可 | 不可 | 読む |

- すべてのポリシーに `is_active_member()` を含め、利用停止・退会の会員は何も読めないようにする。

## Storage

| バケット | 公開 | パス | 備考 |
| --- | --- | --- | --- |
| receipts | 非公開 | `{applicant_id}/{request_id}/{uuid}.{ext}` | 経費の領収書。5MB、画像とPDF |
| payment-proofs | 非公開 | `{user_id}/{collection_member_id}/{uuid}.{ext}` | 送金報告のスクリーンショット |
| manual-receipts | 非公開 | `{manual_expense_id}/{uuid}.{ext}` | 手動支出の領収書 |

- 署名付きURLはサーバー側で権限を確認してから発行（有効期限60秒）。

## 古い画像を保存先から外す（#100、2026-12-20 確定）

2026-12-19 の決定です。画像は Supabase Storage の無料枠（1GB）に収めるため、保存先には**直近2年度分だけ**を置きます。それより古い画像は、バックアップ先の Backblaze B2（暗号化済み）と、年1回写す共有 Google ドライブにだけ残します。保管期間（年度終了後3年）は変えません。

### 対象と時期

- 判定の基準日は、保管期間の判定（`private.expired_images()`）と同じにする。経費は利用日、送金報告は活動日、手動支出は支払日。利用日を入れていない下書きの領収書は、下書きを作った日時の**日本時間の日付**（`(created_at at time zone 'Asia/Tokyo')::date`）。以前は UTC の日付で、日本時間の0時〜9時に作ったものが前日扱いになっていた（#105、2026-12-22）。
- 画像ごとに年度の関数を呼ばず、「この日より前なら対象」という境目の日付を1回だけ計算して比べる。保管期間は「年度の終わり＋保管年数＜今日」となる最後の年度の終わりまで、外せる画像は前年度の始まりより前。年度の規則（`fiscal_year_rules`）が始まる前の日付は対象にしない（以前と同じ）（#106、2026-12-22）。
- **今年度と前年度は残す。** 基準日の年度が「前年度より前」の画像が対象（例：2028年度の今は、2026年度以前の画像）。
- **B2 に送ったことを確かめた画像だけを外す。** 送ったかどうかは、バックアップの処理が DB に記録する（下の `backed_up_at`）。外すときに B2 を見に行かない。アプリに B2 の鍵を持たせないため。
- 外すのは、管理者が設定 →「画像の整理」（`/treasury/settings/images`。旧「保管期間を過ぎた画像」）で実行したときだけ。「保管期間を過ぎた画像を削除」と同じ画面・同じ作りにする。

### テーブルの変更

3つの表に、同じ意味の列を2つずつ足す。

| 表 | 足す列 | 意味 |
| --- | --- | --- |
| `expense_receipts` | `backed_up_at timestamptz`、`archived_at timestamptz` | B2 に送ったことを確かめた日時、保存先から外した日時 |
| `collection_members` | `attachment_backed_up_at`、`attachment_archived_at` | 送金報告の画像について同上 |
| `manual_expenses` | `receipt_backed_up_at`、`receipt_archived_at` | 手動支出の領収書について同上 |

- 画像を差し替えたとき（送金報告の再提出など）は、`backed_up_at` を null に戻す。新しい画像はまだ送っていないため。同時に `archived_at` も null に戻す（新しい画像は保存先にあるため）。差し替えがあるのは `register_proof` だけ（経費の領収書は1枚ごとに行を足し、手動支出の領収書は差し替えられない）。
- `archived_at` が入った画像は、保存先にはないが、行と記録（金額・日付・ファイル名）はそのまま残る。
- 3つの表に、`archived_at` が入るのは `backed_up_at` が入っているときだけ、という検査制約を付ける（関数の外から誤って外した印を付けないため）。

### DB関数（security definer）

| 関数 | 呼べる人 | 内容 |
| --- | --- | --- |
| `mark_images_backed_up(p_paths text[])` | service_role だけ（週1回のバックアップ） | B2 に置いたことを確かめた画像に `backed_up_at` を入れる。パスは B2 のオブジェクト名と同じ「バケット/パス」（例：`receipts/<会員>/<申請>/<uuid>.webp`）で、バケットとパスの両方が合う画像だけに印を付ける。知らないパスと、すでに印があるものは無視する（最初の日時を残す）。戻り値は新しく印を付けた件数 |
| `private.archivable_images()` | 内部 | 外せる画像の一覧。条件：前年度より前、`backed_up_at` あり、`archived_at` と `purged_at` なし |
| `list_archivable_images()` | 管理者（aal2） | 上の一覧（最大500件）。画面の件数表示と、実行時の対象の判定に使う |
| `mark_images_archived(p_paths text[])` | 管理者（aal2） | Storage から消したあとに呼ぶ。外せる画像だけに `archived_at` を入れ、操作履歴（`images.archive`、件数）に残す |

- 保管期間を過ぎた画像の削除（`mark_images_purged`）は、外した画像にも `purged_at` を入れる。Storage にはもうないので、消す処理は何もしない（Storage はないパスの削除を失敗にしない）。B2 からは、ライフサイクルの規則で自動で消える。
- `list_expired_images` と画面の件数は、外した画像も含めて数える（記録の上で「削除済み」にするため）。
- `private.expired_images()` と `mark_images_purged` は `purged_at` だけを見ているので、関数は作り直していない（外した画像も、そのまま対象に入る）。

### アプリの変更

- 設定 →「画像の整理」に「古い画像を保存先から外す」を足す（画面には対象の一覧も出す）。表示は「外せる画像 N 枚（前年度より前、バックアップ済み）」。実行は確認ダイアログを経て `purgeImages` と同じ流れで行う：対象を DB で判定し直す → Storage から消す → `mark_images_archived`。
- 外した画像を開いたとき（`/files/...`）は、「この画像は保存先から外し、バックアップに保管しています。必要なときは管理者に依頼してください」という画面（`/files/archived`）に移す（404 にしない）。行を読める人（本人・aal2 の会計担当者）だけを移し、読めない人には今までどおり 404 を返す。
- 申請や取引の詳細（経費の領収書、徴収の送金報告の画像、手動支出の領収書）では、画像の欄に「控えに保管中」と表示し、リンクにしない。

### バックアップ処理の変更（`scripts/backup-files.sh`）

- B2 に送ったあと、B2 の一覧を取り直し、Storage にも B2 にもある画像のパスを `mark_images_backed_up` で記録する（`scripts/storage_files.py mark-backed-up`。500件ずつ呼ぶ）。前回までに送った画像のうち、まだ記録されていないものも、ここで記録する。

### 取り出しと年1回の写し（`docs/setup.md` に書く）

- **取り出し**：管理者が手元で `scripts/restore-files.sh --to <フォルダー> <秘密鍵> <パス>` を使い、B2 から1枚取り出して、手元のフォルダーに復号する。アプリからは取り出さない。`--to` を付けないと Storage に戻るが、DB の印は「外した」のままなのでアプリでは開けない（Storage に戻すのは、障害からの復元のときだけ）。
- **年1回の写し**：年度末に担当者が、前年度より前の画像の暗号化ファイル（`.age`）を B2 から取り出し、共有 Gmail の Google ドライブのフォルダに置く。復号の鍵はドライブに置かない。保管期間を過ぎたものは、ドライブからも消す。

### テスト

- pgTAP：
  - 前年度・前々年度の境目
  - バックアップ前は外せないこと
  - 管理者・aal2 以外は呼べないこと
  - 外した画像を削除（purge）したときの扱い
  - 差し替えで `backed_up_at` が null に戻ること
  - `mark_images_backed_up` は service_role だけ
- E2E：
  - 古い画像を外すと件数が減ること
  - 外した画像を開くと案内が出ること
- バックアップのテスト（`npm run test:backup`）：送ったあとに `backed_up_at` が入ること、`restore-files.sh --to` で手元に取り出せること
- マイグレーション：`supabase/migrations/20261220130848_archive_old_images.sql`。pgTAP：`supabase/tests/09_archive_images.test.sql`

## 想定外のエラーの記録（2026-12-21 確定）

Vercel の無料プランのログは1時間しか残らないので、想定外のエラーを DB に残し、管理者が設定 →「エラーの記録」（`/treasury/settings/errors`）で見る。外部のサービス（Sentry など）は使わない。

### 残すもの・残さないもの

- 残す：処理名、エラーの種類（`Error.name`）、コード（`code` か `status`。英数字と `_.-` の40文字まで）、画面のパス（ルートの形。クエリと `#` 以降は除く）、エラー番号（digest）、件数、最初と最後の発生日時。
- 残さない：メッセージ本文、スタックトレース、利用者の入力、口座番号、トークン、メールアドレス、リクエストのヘッダー。`lib/log.ts` の `logUnexpected` と同じ方針。値の形はサーバー（`lib/error-log.ts`）と DB 関数・検査制約の両方で確かめ、合わない値は捨てる。

### テーブル

**app_errors**（RLS 有効。ポリシーなし、`anon`・`authenticated` の権限なし。読み書きは下の DB 関数だけ）

| 列 | 型 | 内容 |
| --- | --- | --- |
| id | uuid PK | |
| source | text | 処理名（`logUnexpected` の `where`、`rpc.<関数名>`、`request.render` / `request.action` / `request.route` / `request.proxy`） |
| error_name | text | エラーの種類 |
| code | text（既定 `''`） | コード |
| path | text（既定 `''`） | 画面のパス。`onRequestError` の `routePath`（`/treasury/members/[id]` のような形。ID は入らない） |
| digests | text[]（5つまで） | エラー番号。新しいものから5つ |
| count | integer | 合計の件数 |
| new_count | integer | 最後に確認済みにしてからの件数 |
| first_seen_at / last_seen_at | timestamptz | 最初と最後の発生日時 |
| acknowledged_at / acknowledged_by | timestamptz / uuid null | 最後に確認済みにした日時と管理者 |

- 一意制約 `(source, error_name, code, path)`。同じものは1行にまとめて件数を増やす（upsert）。指示では「処理名＋種類＋コード」だが、画面の表示で起きたエラーは処理名がすべて `request.render` になるため、画面のパスも含める。
- 種類が1000行を超えたら、新しい種類は足さない（既存の行の件数は増やす）。行が増え続けないため。
- **private.app_error_alerts**（day date PK）：管理者に知らせた日（日本時間）。同じ日に2回知らせないため。

### DB関数（security definer）

| 関数 | 呼べる人 | 内容 |
| --- | --- | --- |
| `record_app_error(p_source, p_name, p_code, p_path, p_digest)` | service_role だけ（サーバー） | 1件記録する（upsert）。形の合わない値は例外を出さずに無視する。記録のあと、確認していないエラー（最後の発生が24時間以内の行の `new_count` の合計）が10件以上なら、その日に1回だけ、利用中の管理者全員にサイト内通知（`app_errors`、メールなし）を出す |
| `list_app_errors()` | 管理者（aal2） | 最後の発生の新しい順に200件 |
| `ack_app_errors(p_ids uuid[] default null)` | 管理者（aal2） | 指定した行（null なら確認していないものすべて）の `new_count` を0にし、`acknowledged_at` を入れる。操作履歴（`app_errors.ack`、件数）に残す。同じエラーがまた起きると `new_count` が増え、「確認していない」に戻る |
| `purge_old_app_errors()` | service_role だけ | 最後の発生から90日たった行と、90日より前の通知の記録を消す。`purge_old_emails` と同じく、送信待ちのメールを送り終えたときに呼ぶ |

### アプリ

- `lib/error-log.ts`：`recordAppError`（service_role で `record_app_error` を呼ぶ。失敗しても例外を出さず、`console.error` にコードだけ書く。`logUnexpected` は呼ばないので、記録の失敗が記録を呼んで繰り返すことはない）、`scheduleAppError`（`after` で応答のあとに記録する。リクエストの外ではその場で始める）。
- `logUnexpected` と `logRpcFailure`（DB 関数の想定外の失敗。`toUserError` も使う）から記録する。権限がない（42501）のは、ログインが切れたときなどにも起きるので記録しない。
- `instrumentation.ts` の `onRequestError`：Server Component（error.tsx に来るもの）・Route Handler・Server Action・proxy で捕まえられなかったエラーを、digest と一緒に記録する（Node.js のときだけ）。
- 画面：設定 →「管理」→「エラーの記録」（管理者・aal2）。一覧（最後の発生、件数、処理名、種類、コード、画面、エラー番号、最初の発生）と、行ごと・まとめての「確認済みにする」。

### テスト

- 単体（`tests/unit/error-log.test.ts`）：本文やメールアドレスを送らないこと、記録の失敗で元の処理が止まらないこと、記録が再帰しないこと、`onRequestError` が digest とルートの形だけを送ること。
- pgTAP（`supabase/tests/10_app_errors.test.sql`）：権限、upsert、90日での削除、通知が1日1回だけであること、確認済みと操作履歴。
- E2E：エラーの記録の画面が開けること、確認済みにできること。
- マイグレーション：`supabase/migrations/20261221090000_app_errors.sql`
