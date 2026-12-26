# ロヒンギャプロジェクト会計局 — 開発ガイド（AIエージェント向け）

このリポジトリは、慶應義塾大学の学生ボランティア団体「ロヒンギャプロジェクト」の会計管理Webアプリ「ロヒンギャプロジェクト会計局」です。会員約50名と複数名の会計担当者が実際に使う本番システムとして作ります。デモやモックではありません。

Next.js固有の規約は `AGENTS.md`（create-next-app が生成したもの）を参照してください。

## 1. 読むドキュメントと優先順位

作業を始める前に、必ず次を読んでください。

| ファイル | 内容 |
| --- | --- |
| `docs/requirements.md` | 確定した要件定義。**最優先** |
| `docs/spec.md` | 団体から渡された開発指示書の原文 |
| `docs/db-design.md` | DB設計の初版（実装前にレビューして確定する） |
| `docs/implementation-plan.md` | 実装の順番とチェックリスト |
| `docs/setup.md` | 環境構築とdev/prodの設定手順 |
| `docs/infrastructure.md` | インフラ構成の検証（クラウドの比較）、アーキテクチャ図、監視・障害対応・引き継ぎ |

- `requirements.md` と `spec.md` が食い違う場合は、`requirements.md` の「決定事項」に従う。
- どちらにも書かれていない仕様、判断が分かれる仕様は、**勝手に決めずにユーザーに質問する**。
- 決定が増えたら `requirements.md` の「決定事項」に追記する。

## 2. 技術スタック

| 項目 | 技術 |
| --- | --- |
| フレームワーク | Next.js（App Router）、TypeScript（strict） |
| UI | Tailwind CSS、shadcn/ui、Recharts |
| DB・認証・ファイル | Supabase（PostgreSQL、Auth、Storage）、`@supabase/supabase-js`、`@supabase/ssr` |
| 入力検証 | zod（サーバー側で必ず検証） |
| メール | nodemailer + サークル専用Gmail（SMTP、ポート465） |
| テスト | Vitest（単体）、Playwright（E2E）、pgTAP / `supabase test db`（RLSとDB関数） |
| 公開先 | Vercel（Hobby）。develop → dev、main → prod |

### スタイルの書き方

- `tsx` と `css` は**同じフォルダに、別々のファイル**で置く（例：`button.tsx` と `button.module.css`）。`tsx` の中に Tailwind のクラス名や `style` を直接書かない。
- CSS は CSS Modules（`*.module.css`）で書く。先頭に `@reference` で `app/globals.css` を指定すると、`@apply` で Tailwind のクラスを使える。
- 色は `app/globals.css` の変数を使う。`components/ui/` の shadcn/ui の部品も同じ形に直してある。`npx shadcn add` で追加したときは、クラス名を CSS に移す。

新しいライブラリを追加するときは、理由をコミットメッセージかPRに書く。

## 3. 絶対に守るルール

### セキュリティ

- 権限は画面の表示制御だけで守らない。**RLSとサーバー側の認可を必ず両方**実装する。
- ブラウザから送られた `role`・`status`・`user_id` などの値を信用しない。ログイン中のユーザーはサーバー側で `supabase.auth.getUser()` から取得する。
- Supabase の Service Role Key（secret key）は `import 'server-only'` のモジュールでだけ使い、クライアントのコードに絶対に入れない。
- 口座情報は Next.js のサーバー側で AES-256-GCM で暗号化してから保存する。鍵は環境変数で管理し、鍵バージョンをデータに保存する。復号は本人と、aal2（MFA済み）の会計担当者だけ。
- 口座番号・暗号化鍵・トークンをログ、エラーメッセージ、操作履歴に出さない。
- 領収書は非公開バケット。署名付きURLは、本人または会計担当者であることをサーバー側で確認してから短い有効期限で発行する。
- 会計担当者・管理者の重要操作では、サーバー側とRLSの両方で `aal2` を確認する。
- 入力値はすべて zod でサーバー側検証する。

### 会計データ

- 金額は**整数の円**（`integer`／`bigint`）で扱う。小数・浮動小数点を使わない。
- 日付は Asia/Tokyo 基準。DBは `date`（業務日付）と `timestamptz`（操作日時）を使い分ける。
- 実際のお金の動きは**すべて `accounting_transactions` に記録**し、画面ごとに別の集計ロジックを作らない。集計はDB関数1か所に集約する。
- 台帳は追記型。確定した取引は削除せず、取消・訂正の取引を追加する。訂正は元の取引の日付（元の月）で計上する。
- 状態の変更と台帳への記録は、**1つのDB関数（`security definer`）の中でトランザクションとして**実行する。
- 二重計上は一意制約と冪等性キー（`idempotency_key`）でDBレベルでも防ぐ。
- 承認額と振込額を混同しない。支出（現金ベース）は振込額だけ。

### 実装の姿勢

- 実際に動く機能だけを作る。ダミーのボタンや未実装の画面を残さない。
- 会計データをブラウザのローカルストレージだけで管理しない。
- 実装していない機能、通っていないテストを「完了」と報告しない。
- エラー処理（読み込み中・エラー・空の状態・成功通知）を省略しない。
- 本番データをテストに使わない。テストは架空のデータで行う。

## 4. ディレクトリ構成（目安）

```
app/
  (auth)/login/            ログイン画面
  (member)/                一般会員画面（ホーム・お知らせ・経費申請・500円徴収・マイページ）
  (treasury)/treasury/     会計管理画面（概要・お知らせ・経費申請・500円徴収・会員・会計報告・収支・設定）
  auth/callback/           OAuthコールバック（Route Handler）
components/ui/             shadcn/ui
components/                画面共通コンポーネント
lib/supabase/              client.ts / server.ts / admin.ts（admin は server-only）
lib/crypto/                口座情報の暗号化（server-only）
lib/mail/                  メール送信とテンプレート（server-only）
lib/validation/            zod スキーマ
lib/reports/               集計の呼び出し（DB関数のラッパー）
supabase/migrations/       SQLマイグレーション
supabase/tests/            pgTAP テスト
supabase/seed.sql          dev用の架空データ
tests/e2e/                 Playwright
docs/                      要件・設計ドキュメント
```

Next.js 16 以降では、セッション更新は `proxy.ts`（旧 middleware）で行う。Supabase公式の「Server-Side Auth for Next.js」の手順に従う。

## 5. dev / prod

| | dev | prod |
| --- | --- | --- |
| ブランチ | `develop` | `main` |
| Vercel | Preview（develop専用URL） | Production |
| Supabase | 開発用プロジェクト | 本番用プロジェクト |
| メール | `DEV_MAIL_ALLOWLIST` のアドレスにだけ送る | 会員に送る |

- 作業は `develop` から `feature/<内容>` ブランチを切り、PRで `develop` にマージする。`main` へは `develop` からのPRでだけマージする。
- `main` と `develop` に直接pushしない。
- マイグレーションは先にdevへ適用して確認し、そのあとprodに適用する。
- `APP_ENV=development` のときは画面上部に「開発環境」と常に表示する。

## 6. よく使うコマンド

```bash
npm run dev                      # ローカル開発（.env.local は手元の Supabase の値。docs/setup.md 7章）
npm run lint && npm run build    # PR前に必ず通す
npx vitest run                   # 単体テスト
npx playwright test              # E2Eテスト
npx supabase migration new <名前> # マイグレーション作成
npx supabase db push --remote --dry-run # 適用先（Target:）と適用されるファイルを確かめる
npx supabase db push --remote    # リンク中のプロジェクトへ適用（dev → 確認後 prod）。--remote がないと手元に適用する
npx supabase test db             # pgTAP（RLS・DB関数のテスト）
npx supabase gen types typescript --remote > lib/supabase/database.types.ts
```

## 7. 作業の進め方

1. `docs/implementation-plan.md` のフェーズを上から順に進める。1回の作業では1フェーズ（大きければその一部）だけを扱う。
2. 各フェーズは「マイグレーション → RLS → DB関数 → サーバー処理 → 画面 → テスト」の順で作る。
3. DBを変える前に、変更内容を `docs/db-design.md` に反映し、ユーザーに確認を取る。
4. フェーズが終わったら、チェックリストに印を付け、テスト結果を報告する。
5. コミットは小さく、日本語か英語で内容が分かるメッセージにする。
6. 不明点・判断が必要な点は、実装を止めて質問する。
