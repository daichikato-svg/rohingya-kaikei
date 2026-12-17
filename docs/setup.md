# 環境構築手順（dev / prod）

アカウントはすべて**サークル共有のGmail**で作ります。個人のアカウントでは作りません。

## 1. 用意するアカウント

| サービス | 用途 | dev / prod |
| --- | --- | --- |
| Gmail（サークル共有） | 各サービスの登録、メール送信 | 共通 |
| GitHub（Organization） | コード管理、Actions | 共通（ブランチで分ける） |
| Supabase | DB・認証・ファイル | プロジェクトを2つ（dev / prod） |
| Vercel | 公開 | 1プロジェクト（Preview = dev、Production = prod） |
| Google Cloud | Googleログイン | プロジェクトを2つ（dev / prod） |

## 2. PCに入れるもの（Linux）

- Git、Node.js（LTS版）、VS Code
- Docker（任意。Supabase を手元で動かす場合だけ。なければ dev のクラウドプロジェクトを使う）

確認：`git --version`、`node -v`

## 3. GitHub リポジトリ

作成画面の設定：

| 項目 | 設定 |
| --- | --- |
| Owner | サークルの Organization |
| Repository name | `rohingya-kaikei` |
| Visibility | Private |
| Template / README / .gitignore / License | すべてなし（空のリポジトリにする） |
| Hash algorithm | 既定の SHA-1 |

```bash
git clone https://github.com/<団体名>/rohingya-kaikei.git
cd rohingya-kaikei
npx create-next-app@latest . --yes
npx shadcn@latest init
npm i @supabase/supabase-js @supabase/ssr zod nodemailer recharts
npm i -D supabase vitest @playwright/test @types/nodemailer
npx supabase init
# docs/ と CLAUDE.md をこのリポジトリに置く（create-next-app が作った CLAUDE.md は置き換え、AGENTS.md は残す）
git add -A && git commit -m "初期セットアップ" && git push -u origin main
git switch -c develop && git push -u origin develop
```

GitHub の Settings → Branches で、`main` と `develop` に「PR を必須にする」保護ルールを付けます。

## 4. Supabase（dev と prod の2つ）

それぞれのプロジェクトで次を設定します。

1. プロジェクトを作成（リージョンは東京）。DB パスワードは共有の安全な場所に保管。
2. Project Settings → API から URL・publishable key・secret key を控える。
3. Authentication → Providers → Google を有効にし、Google Cloud で作ったクライアントID・シークレットを入れる。
4. Authentication → URL Configuration
   - dev：Site URL は develop ブランチの Vercel URL。Redirect URLs に `http://localhost:3000/**` と develop ブランチの URL を追加
   - prod：Site URL は本番 URL。Redirect URLs に本番 URL を追加
5. Authentication → Hooks → Before User Created に `hook_before_user_created` を登録（フェーズ2のマイグレーション後）。
6. Storage のバケットはマイグレーションで作成する（`docs/db-design.md`）。

手元との接続：

```bash
npx supabase login
npx supabase link --project-ref <devのproject ref>   # 普段は dev にリンク
npx supabase db push                                 # dev に適用
# prod に適用するときだけ prod にリンクし直して db push → 終わったら dev に戻す
```

## 5. Google Cloud（dev と prod の2つ）

1. プロジェクトを作成し、「Google Auth Platform（OAuth 同意画面）」を設定。ユーザーの種類は「外部」。スコープは openid・email・profile だけ。
2. 「OAuth クライアント ID」（ウェブアプリケーション）を作成。
   - 承認済みのリダイレクト URI：`https://<Supabaseのproject ref>.supabase.co/auth/v1/callback`
3. クライアント ID とシークレットを、対応する Supabase プロジェクトの Google プロバイダに入れる。
4. **最初に keio.jp のアカウントでログインできるか試す**（実装計画フェーズ1）。

## 6. Gmail（メール送信）

1. サークル共有の Gmail で2段階認証を有効にする。
2. 「アプリ パスワード」を発行し、`GMAIL_APP_PASSWORD` に入れる。
3. Gmail のパスワードを変えるとアプリパスワードは無効になるので、そのときは発行し直す。

## 7. 環境変数

| 変数名 | 内容 | dev（Preview・.env.local） | prod（Production） |
| --- | --- | --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase の URL | dev の値 | prod の値 |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | publishable key（旧 anon key） | dev の値 | prod の値 |
| `SUPABASE_SECRET_KEY` | secret key（旧 service_role）。server-only | dev の値 | prod の値 |
| `BANK_ENCRYPTION_KEYS` | 口座暗号化鍵（例：`{"1":"<base64 32byte>"}`） | dev 専用 | prod 専用 |
| `BANK_ENCRYPTION_ACTIVE_VERSION` | 新規暗号化に使う鍵のバージョン | `1` | `1` |
| `GMAIL_USER` | 送信元 Gmail アドレス | 共通 | 共通 |
| `GMAIL_APP_PASSWORD` | アプリパスワード | 共通 | 共通 |
| `APP_ENV` | `development` / `production` | `development` | `production` |
| `APP_BASE_URL` | メールに載せるアプリの URL | develop の URL | 本番 URL |
| `DEV_MAIL_ALLOWLIST` | dev でメールを送ってよいアドレス（カンマ区切り） | 開発者のアドレス | 空 |

- 鍵の作り方：`openssl rand -base64 32`。dev と prod で別の鍵にし、prod の鍵は共有の安全な場所に保管する（失うと口座情報を復号できない）。
- `.env.local` は絶対にコミットしない。キー名だけ書いた `.env.example` をコミットする。

## 8. Vercel

1. GitHub のリポジトリをインポート（フレームワークは Next.js を自動検出）。
2. Settings → Environments → Production のブランチが `main` になっていることを確認。
3. Settings → Environment Variables
   - **Production**：prod の値
   - **Preview**：dev の値（全ブランチ共通。必要なら develop 専用の値も設定できる）
4. develop ブランチの URL を dev として使い、Supabase（dev）と Google（dev）の許可 URL に登録する。

## 9. GitHub Actions のシークレット（フェーズ13）

| 名前 | 用途 |
| --- | --- |
| `SUPABASE_DB_URL_PROD` | 週次バックアップ用の接続文字列 |
| `BACKUP_ENCRYPTION_PASSPHRASE` | バックアップの暗号化 |
| `SUPABASE_URL_DEV` / `SUPABASE_URL_PROD` と各 publishable key | 毎日の休止対策アクセス |
