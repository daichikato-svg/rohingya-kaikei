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

> **リポジトリは公開にした**（`docs/requirements.md` の決定事項）。公開リポジトリなら、Vercel の無料プラン（Hobby）でも公開でき（[Vercel の資料](https://vercel.com/docs/git)）、GitHub の無料プランでもブランチ保護が使える（[GitHub の資料](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/managing-a-branch-protection-rule)）。
>
> 公開リポジトリには、パスワード・鍵・本番のデータ・バックアップを置かない。コミットの作者のメールアドレスも公開されるので、GitHub の noreply アドレス（`<番号>+<ユーザー名>@users.noreply.github.com`）でコミットする。

## 2. PCに入れるもの（Linux）

- Git、Node.js（LTS版）、VS Code
- Docker（テストに必要。手元で Supabase を動かす）

確認：`git --version`、`node -v`

### 手元で動かす

クラウドのアカウントがなくても、開発とテストができる。

```bash
npm ci
npx supabase start             # 初回はダウンロードに時間がかかる
cp .env.example .env.local     # 初回だけ
npx supabase status            # 表示された URL と鍵を .env.local に書く（手元の Supabase の値。クラウドの値は書かない）
npm run dev
```

**画面を見る**：手元には Google ログインがないので、架空の会員として入る。

```bash
npm run preview                # http://localhost:3201 を開き、入りたい会員を選ぶ
```

同じページからログイン画面も見られる（手元では Google につながらない）。会計担当者と管理者で会計管理画面に入るには、スマホの認証アプリ（Google Authenticator など）での登録が必要。最初からやり直すときは `npx supabase db reset`。

テスト：

```bash
npm run lint && npm run typecheck && npm test
npm run test:coverage                      # 単体テストが通っている範囲の一覧
npm run test:db                            # RLS と DB 関数（手元の DB を初期化してから動く）
npx playwright install chromium            # 初回だけ
npm run test:e2e                           # 画面の通し操作、APIの直接呼び出し、同時実行、メール
npm run test:e2e:webkit                    # 同じテストを iPhone Safari と同じエンジンで（ブラウザは Docker の中で動く）
npm run test:backup                        # バックアップを作り、空の DB に復元して件数と残高を比べる。画像の暗号化・差分・復元も確かめる
```

E2E は、実行のたびに**手元の DB を初期化する**。手元以外の Supabase には接続しないようになっている。

メールの中身を見たいときは、`.env.local` に `LOCAL_SMTP_PORT=54325` と、`DEV_MAIL_ALLOWLIST` に宛先を書く。送ったメールは http://127.0.0.1:54324 に届き、外には出ない。

`supabase/seed.sql` の架空会員は、パスワードが公開されている。**クラウドのプロジェクトには入れない**（`db push --include-seed` を使わない）。

## 3. GitHub リポジトリ

作成画面の設定：

| 項目 | 設定 |
| --- | --- |
| Owner | サークルの Organization |
| Repository name | `rohingya-kaikei` |
| Visibility | Public（上の注意を参照） |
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

1. プロジェクトを作成（リージョンは東京）。DB パスワードは共有の安全な場所に保管。作成画面のほかの項目は次のとおり。

   | 項目 | 設定 | 理由 |
   | --- | --- | --- |
   | Enable Data API | オン | アプリが使う |
   | Grant API access to new tables automatically | **オフ** | 権限はマイグレーションで付ける |
   | Enable RLS on new tables automatically | **オフ** | RLS はマイグレーションで有効にする |
   | Connect GitHub | つながない | マイグレーションは下の手順で、手元から適用する |

2. Project Settings → API から URL・publishable key・secret key を控える。
3. Authentication → Providers → Google を有効にし、Google Cloud で作ったクライアントID・シークレットを入れる。
4. Authentication → URL Configuration
   - dev：Site URL は develop ブランチの Vercel URL。Redirect URLs に `http://localhost:3000/**`、develop ブランチの URL、機能ブランチのプレビュー URL（例：`https://rohingya-kaikei-*-<Vercel のチーム名>.vercel.app/**`）を追加。プレビュー URL を入れないと、機能ブランチのプレビューではログインが失敗する
   - prod：Site URL は本番 URL。Redirect URLs に本番 URL を追加
5. Authentication → Hooks → Before User Created に `hook_before_user_created` を登録（マイグレーションを適用した後）。
6. Authentication → Providers → **Email を無効にする**（ログインは Google だけ）。
7. Authentication → Multi-Factor で TOTP を有効にする。
8. Storage のバケットはマイグレーションで作成する（`docs/db-design.md`）。
9. 設定を確かめる。5 と 6 は、どちらかを忘れると keio.jp 以外や、確認していないアドレスでも登録できてしまうことがある（DB のトリガーでもアドレスは確かめるが、ログイン方法までは確かめない）。
   - Authentication → Hooks に `hook_before_user_created` が出ている
   - Email での新規登録が断られる。次を実行して、`Email signups are disabled` などのエラーが返ること（アカウントが作られたら、Authentication → Users ですぐ削除する）

     ```bash
     curl -sS -X POST "<Project URL>/auth/v1/signup" -H "apikey: <publishable key>" -H "Content-Type: application/json" \
       -d '{"email":"signup-check@keio.jp","password":"check-only-0000"}'
     ```

手元との接続：

```bash
npx supabase login
npx supabase link --project-ref <devのproject ref>   # 普段は dev にリンク
npx supabase db push --remote --dry-run              # 適用先（Target:）が dev であることと、適用されるファイルを確かめる
npx supabase db push --remote                        # dev に適用
```

`--remote` を付けないと、手元の Supabase（Docker）に適用しようとする。手元で動いていなければ、`127.0.0.1:54322` に接続できないというエラーになる。

prod には、dev で確認したあとに適用する。終わったら、必ず dev にリンクし直す。

```bash
npx supabase link --project-ref <prodのproject ref>
npx supabase db push --remote --dry-run              # Target: が prod であることを確かめる
npx supabase db push --remote
npx supabase link --project-ref <devのproject ref>   # dev に戻す
```

### 最初の管理者

管理者にする人が一度ログインしたあと、SQL Editor で1回だけ実行する。管理者がいる間は使えないので、2人目からは画面で変更する。

```sql
select private.bootstrap_admin('<その人の @keio.jp アドレス>');
```

続けて、本人が認証アプリを登録する。1人が使えなくなっても困らないよう、管理者は2人以上にする。

## 5. Google Cloud（dev と prod の2つ）

1. プロジェクトを作成し、「Google Auth Platform（OAuth 同意画面）」を設定。ユーザーの種類は「外部」。スコープは openid・email・profile だけ。ロゴは登録しない。
   - dev：公開ステータスは「テスト中」のままにし、ログインする人をテストユーザーに追加する
   - prod：公開ステータスを「本番」にする。「テスト中」のままだと、テストユーザー以外はログインできない
2. 「OAuth クライアント ID」（ウェブアプリケーション）を作成。
   - 承認済みのリダイレクト URI：`https://<Supabaseのproject ref>.supabase.co/auth/v1/callback`
   - **クライアント シークレットの全体は、作成したときしか見られない**。その場で次の手順の画面に入れる。なくしたら「Add secret」で新しく作り、Supabase の値を入れ替えてログインできることを確かめてから、古いものを消す
3. クライアント ID とシークレットを、対応する Supabase プロジェクトの Google プロバイダに入れる。
4. **最初に keio.jp のアカウントでログインできるか試す**（実装計画フェーズ1）。
   - シークレットウィンドウは、すべて閉じるまでログインを共有する。別のアカウントで試すときは、開いているシークレットウィンドウをすべて閉じてから開き直す
   - アプリのログイン画面からは、毎回アカウントの選択画面が出る。Supabase の authorize の URL（`https://<project ref>.supabase.co/auth/v1/authorize?provider=google`）を直接開いて試すときは、末尾に `&prompt=select_account` を付けると選択画面が出る

## 6. Gmail（メール送信）

1. サークル共有の Gmail で2段階認証を有効にする。
2. 「アプリ パスワード」を発行し、`GMAIL_APP_PASSWORD` に入れる。
3. Gmail のパスワードを変えるとアプリパスワードは無効になるので、そのときは発行し直す。
4. 最初のうちは、慶應の受信箱で迷惑メールに入ることがある。届かないときは迷惑メールのフォルダーを見て、「迷惑メールではない」を押し、送り主を連絡先に追加する。本番の公開のときは、会員にも同じことを案内する。

## 7. 環境変数

| 変数名 | 内容 | dev（Vercel の Preview） | prod（Production） |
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
- `.env.local` には**手元の Supabase**（`npx supabase status`）の値を書く。E2E と `npm run preview` は、手元以外の Supabase を指していると止まる。dev のクラウドの値は Vercel の Preview に設定する。

## 8. Vercel

1. GitHub のリポジトリをインポートし、Framework Preset が **Next.js** になっていることを確かめる。`main` にアプリがないまま取り込むと自動で検出されないので、Next.js に直す。
2. Settings → Environments → Production のブランチが `main` になっていることを確認。
3. 環境変数（7章）は、Settings → Environments で環境を開き、その中で入れる。
   - **Production**：prod の値
   - **Preview**：dev の値（全ブランチ共通。必要なら develop 専用の値も設定できる）
   - Type（Secret / Config）は、1回に入力した変数すべてにまとめて付く。秘密の値（`SUPABASE_SECRET_KEY`・`BANK_ENCRYPTION_KEYS`・`GMAIL_APP_PASSWORD`）は Secret、それ以外は Config とし、2回に分けて入れる
4. develop がまだ公開されていなければ、Deployments の「Create Deployment」で `develop` を選んで公開する。
5. develop ブランチの URL（`https://rohingya-kaikei-git-develop-<Vercel のチーム名>.vercel.app`）を dev として使い、Supabase（dev）と Google（dev）の許可 URL に登録する。
6. 関数のリージョンは、リポジトリの `vercel.json` で東京（`hnd1`）にしてある。最初のデプロイのあと、Settings → Functions の Function Regions が Tokyo になっていることを確かめる。既定の米国（`iad1`）のままだと、個人情報が米国を経由し、東京の Supabase との往復も遅くなる（`docs/infrastructure.md`）。

## 9. GitHub Actions のシークレット（フェーズ13）

| 名前 | 用途 |
| --- | --- |
| `SUPABASE_DB_URL_PROD` | 週次バックアップ用の接続文字列 |
| `SUPABASE_SECRET_KEY_PROD` | 週次バックアップで画像を取り出すための prod の secret key（`SUPABASE_URL_PROD` と組で使う） |
| `B2_KEY_ID` / `B2_APPLICATION_KEY` | 画像のバックアップを置く Backblaze B2 のアプリケーションキー（下の手順で作る） |
| `B2_BUCKET` | B2 のバケット名 |
| `B2_ENDPOINT` | B2 の S3 互換のエンドポイント（例：`https://s3.us-west-004.backblazeb2.com`。バケットの画面の Endpoint に `https://` を付ける） |
| `BACKUP_AGE_RECIPIENT`（シークレットではなく **Variables** に入れる） | バックアップの暗号化に使う age の公開鍵（`age1...`） |
| `SUPABASE_URL_DEV` / `SUPABASE_URL_PROD` と各 publishable key | 毎日の休止対策アクセス（`SUPABASE_URL_PROD` は画像のバックアップでも使う） |

- `SUPABASE_DB_URL_PROD` は、Supabase の Connect に出る **Session pooler** の接続文字列を使う。Direct connection は IPv6 専用で、GitHub Actions からつながらない。
- 定期実行は、既定のブランチ（`main`）に入ってから動き始める。
- `SUPABASE_SECRET_KEY_PROD` は DB と Storage を何でも読み書きできるので、`SUPABASE_DB_URL_PROD` と同じく、バックアップ専用の非公開リポジトリのシークレットにだけ置く。
- Backblaze B2 の準備（画像のバックアップ。#59）
  1. 共有 Gmail で Backblaze のアカウントを作る（10GB までは無料。超えた分は従量課金）。
  2. Buckets → Create a Bucket。名前は世界で一意にする。**Private**、Default Encryption は Enable、Object Lock は不要。Lifecycle Settings は「Keep all versions of the file」（上書きされても前の版が残る）。
  3. Application Keys → Add a New Application Key。Allow access to Bucket(s) は**このバケットだけ**、Type of Access は **Read and Write**、「Allow List All Bucket Names」は付けない。削除の権限を付けたくないので、B2 の CLI か API で作るときは `listFiles,readFiles,writeFiles` だけにする（画面の Read and Write には削除も含まれる）。
  4. 表示された keyID と applicationKey（1回しか表示されない）を `B2_KEY_ID`・`B2_APPLICATION_KEY` に、バケット名と Endpoint を `B2_BUCKET`・`B2_ENDPOINT` に入れる。applicationKey はパスワード管理アプリにも保管する。
  5. バケットの Lifecycle Settings で「Use custom lifecycle rules」を選び、次の規則を1つ足す（保管期間を過ぎた画像を B2 からも自動で消すため。2026-12-19 決定）。
     - File Path（接頭辞）：`files/`
     - Days Till Hide（置いてから隠すまでの日数）：`1490`（約4年1か月。年度の初めに置いた画像は、年度終了後3年＝約4年で保管期間が終わるので、その少しあと）
     - Days Till Delete（隠してから消すまでの日数）：`1`
     キーに削除の権限がなくても、B2 が自分で消す。年度末に置いた画像は、保管期間より最大1年ほど長く残る。
  6. Actions の「本番DBと画像の週次バックアップ」を `workflow_dispatch` で動かし、ログに「新しく送った画像 N 件」と出ること、B2 のバケットに `files/` が増えたことを確かめる。
- バックアップの鍵は age の公開鍵と秘密鍵の組にする。GitHub に置くのは公開鍵だけで、暗号化はできても復号はできない。秘密鍵は、復元する人（#17 で決める）が GitHub の外の安全な場所に保管する。秘密鍵を失うとバックアップを開けない。

  ```bash
  # 鍵を作る（age が入っていなければ scripts/age.sh と同じく Docker で動かす）
  docker run --rm alpine:3 sh -c 'apk add -q --no-cache age >/dev/null && age-keygen' > kaikei-backup-key.txt
  grep 'public key' kaikei-backup-key.txt   # age1... を BACKUP_AGE_RECIPIENT に入れる
  ```

## 10. 運用

### バックアップと復元

> **リポジトリを公開する場合**：公開リポジトリの Artifacts は、GitHub にログインした人なら誰でもダウンロードできる。そのため `backup.yml` は公開リポジトリでは失敗するようにしてある。バックアップ専用の**非公開リポジトリ**を作り、`backup.yml` と `scripts/backup-db.sh`・`scripts/backup-files.sh`・`scripts/backup-remote.sh`・`scripts/storage_files.py`・`scripts/age.sh` とシークレットをそちらに置く。また、公開リポジトリの定期実行は、60日間更新がないと自動で止まる（`keepalive.yml` も非公開側に置けば避けられる）。

毎週日曜3時に、次の2つを同じ age の公開鍵で暗号化して保管する。口座情報を読むには、バックアップとは別に `BANK_ENCRYPTION_KEYS` も必要。

| 対象 | 置き場所 | 作るスクリプト |
| --- | --- | --- |
| DB のダンプ（`public`・`private`・`auth`） | バックアップ用リポジトリの Actions の Artifacts（`kaikei-db-backup`、90日） | `scripts/backup-db.sh` |
| 非公開バケット `receipts`・`payment-proofs`・`manual-receipts` の画像 | Backblaze B2 のバケット（`files/<バケット>/<Storage のパス>.age`） | `scripts/backup-files.sh` |

- 画像は1枚ずつ暗号化し、まだ B2 に置いていない画像だけを送る（差分。2026-12-19 決定、#59）。Supabase の自動バックアップは画像を含まず、GitHub の Artifacts（500MB）は画像には足りないため。
- 平文の画像はディスクに書かない（暗号化したものだけを一時ファイルに書いて送る）。
- 送ったあとに B2 の一覧を取り直し、B2 にあることを確かめた画像を DB に記録する（`mark_images_backed_up`。#100）。記録された画像だけを、下の「古い画像を保存先から外す」で外せる。ログには「バックアップ済みとして新しく記録した画像 N 件」と出る。
- Storage の読み書きは `scripts/storage_files.py`、B2 の読み書きは `scripts/backup-remote.sh` にまとめてある。画像の保存先を Supabase から移すときは、`storage_files.py` の3つの関数だけを直す。
- B2 のシークレットが未設定のときは、画像の工程を飛ばしてログ（`::notice::`）に出す。DB のバックアップは止めない。
- 保管期間（会計年度の終了後3年）を過ぎた画像は、B2 のライフサイクルの規則（上の手順5）で、置いてから約4年1か月で自動で消える。キーに削除の権限を付けないため、アプリからは消さない（2026-12-19 決定）。年に1回、B2 の画面で規則が残っていることを確かめる。

認証アプリの秘密・ログイン中のセッション・使い捨てのトークンは**入れない**（漏れたときに、認証コードを作られたりなりすまされたりしないため）。復元したあとは、会計担当者が認証アプリを登録し直し、全員がログインし直す。age は改ざんも検知するので、書き換えられたファイルは復号できない（`npm run test:backup` で確かめている）。

復元は、新しい Supabase プロジェクトなど空の DB で試してから行う。

```bash
# 復号したファイルには個人情報が入っている。作業後に必ず消す
scripts/age.sh -d -i kaikei-backup-key.txt < kaikei-YYYYMMDD.dump.age > kaikei.dump
pg_restore --list kaikei.dump                                    # 中身の確認
pg_restore --no-owner --no-privileges -d "<空のDBの接続文字列>" kaikei.dump
rm kaikei.dump
```

画像は、DB を戻したあとに戻す。バケットは、先にマイグレーションで作っておく（戻す先のプロジェクトにリンクし、4章と同じく `npx supabase db push --remote --dry-run` で適用先を確かめてから `npx supabase db push --remote`。終わったら dev にリンクし直す）。パスを指定せずにすべて戻すと、保存先から外した古い画像（#100）も Storage に戻る（アプリでは「控えに保管中」のまま）。容量が足りなければ、外していない画像だけを指定して戻す。同じパスの画像は上書きするので、途中で止まってもやり直せる。復号できない（鍵が違う・書き換えられている）画像があれば、その画像は戻さずに止まる。B2 のキーは、読み取りの権限があるもの（`readFiles`）を使う。

```bash
# 戻す先の Supabase と、B2 の値を指定する。パスを指定しなければすべて戻す
SUPABASE_URL=https://<project>.supabase.co SUPABASE_SECRET_KEY=<secret key> \
B2_KEY_ID=<keyID> B2_APPLICATION_KEY=<applicationKey> B2_BUCKET=<バケット名> B2_ENDPOINT=https://s3.<リージョン>.backblazeb2.com \
  scripts/restore-files.sh kaikei-backup-key.txt [receipts/<パス> ...]
```

手元の空の PostgreSQL への復元では、件数と残高の一致を確認した。画像は、手元の Supabase と、B2 の代わりの手元のフォルダーで、暗号化されていること、2回目からは新しい画像だけを送ること、消したあとに戻すと同じ中身と種類になることを確認した（`npm run test:backup`）。B2 との通信そのもの（aws cli）は、B2 のバケットを作ったあとに `workflow_dispatch` で一度動かして確かめる。Supabase のプロジェクトには `auth` の表が最初からあるため、そのままでは衝突する。Supabase への復元手順は、公開前に dev で一度試して確定する。

### 古い画像を保存先から外す・取り出す（#100）

Supabase Storage の無料枠（1GB）に収めるため、保存先には今年度と前年度の画像だけを置く。それより古い画像は、B2 のバックアップ（暗号化済み）と、年1回写す共有 Google ドライブにだけ残す（2026-12-19 決定、2026-12-20 確定）。保管期間（年度終了後3年）は変えない。

- **外す**：会計年度の初めに、管理者が設定 →「画像の整理」の「古い画像を保存先から外す」を押す。対象は、基準日（経費は利用日、送金報告は活動日、手動支出は支払日）の年度が前年度より前で、週1回のバックアップが B2 に送ったことを記録した（`mark_images_backed_up`）画像だけ。1回に500枚まで。外した画像は、申請や取引の画面で「控えに保管中」と出て、開くと案内の画面になる。操作履歴には「古い画像を保存先から外す」と件数が残る。
- 外せる画像が0枚のままのときは、Actions の週次バックアップが動いているか（ログの「バックアップ済みとして新しく記録した画像 N 件」）を確かめる。

#### 取り出し（会員や監査で、外した画像が必要になったとき）

アプリからは取り出さない。age の秘密鍵を持つ管理者が、手元で B2 から取り出して復号する。

1. 画像のパスを調べる。Supabase（prod）の SQL Editor で、申請・徴収・手動支出の ID から引く（例：`select 'receipts/' || storage_path from expense_receipts where request_id = '<申請の ID>';`。送金報告は `'payment-proofs/' || report_attachment_path from collection_members`、手動支出は `'manual-receipts/' || receipt_path from manual_expenses`）。
2. 取り出す。`--to` を付けると Storage には戻さず、手元のフォルダーに復号して書く（Supabase の値は要らない）。

   ```bash
   B2_KEY_ID=<keyID> B2_APPLICATION_KEY=<applicationKey> B2_BUCKET=<バケット名> B2_ENDPOINT=https://s3.<リージョン>.backblazeb2.com \
     scripts/restore-files.sh --to ./kaikei-restored kaikei-backup-key.txt receipts/<パス>
   # 復号した画像には個人情報が入っている。渡し終えたら必ず消す
   rm -rf ./kaikei-restored
   ```

   書き換えられた（復号できない）画像は書かずに止まる。`--to` を付けずに Storage に戻しても、DB では「外した」のままなのでアプリでは開けない。Storage に戻すのは、障害からの復元（上の「バックアップと復元」）のときだけにする。

#### 年1回の写し（共有 Google ドライブ）

B2 のアカウントか鍵を失っても古い画像が残るように、年度末に担当者が、外した画像の**暗号化ファイル（`.age`）のまま**を、共有 Gmail の Google ドライブの専用フォルダー（例：`会計局_画像の控え`）に写す（2026-12-19 決定）。

1. Supabase（prod）の SQL Editor で、外した画像（まだ削除していないもの）の「年度 TAB パス」の一覧を作り、`archived.tsv` に保存する。

   ```sql
   select public.fiscal_year_of(coalesce(r.used_on, r.created_at::date)) || E'\t' || 'receipts/' || e.storage_path
   from expense_receipts e join expense_requests r on r.id = e.request_id where e.archived_at is not null and e.purged_at is null
   union all
   select public.fiscal_year_of(c.activity_date) || E'\t' || 'payment-proofs/' || m.report_attachment_path
   from collection_members m join collection_requests c on c.id = m.collection_request_id where m.attachment_archived_at is not null and m.attachment_purged_at is null
   union all
   select public.fiscal_year_of(x.paid_on) || E'\t' || 'manual-receipts/' || x.receipt_path
   from manual_expenses x where x.receipt_archived_at is not null and x.receipt_purged_at is null;
   ```

2. 暗号化されたまま、年度ごとのフォルダーに取り出す（復号しない）。

   ```bash
   export AWS_ACCESS_KEY_ID=<keyID> AWS_SECRET_ACCESS_KEY=<applicationKey>
   while IFS=$'\t' read -r year path; do
     aws s3 cp "s3://<バケット名>/files/$path.age" "kaikei-images/$year/$path.age" --endpoint-url https://s3.<リージョン>.backblazeb2.com --only-show-errors
   done < archived.tsv
   ```

3. `kaikei-images/<年度>` のフォルダーを、ドライブの専用フォルダーにアップロードする（すでにある年度は、足りないファイルだけを足す）。手元の `kaikei-images` と `archived.tsv` は消す。
4. **復号の鍵（age の秘密鍵）はドライブに置かない。** 鍵はパスワード管理アプリで保管する（#17）。ドライブのファイルを開くときも、上の「取り出し」と同じく `scripts/age.sh -d -i <秘密鍵>` で復号する。
5. 保管期間を過ぎた年度（年度終了後3年。例：2026年度の画像は 2030年3月末まで）のフォルダーは、ドライブからも消す（ゴミ箱も空にする）。アプリの「画像の整理」で保管期間を過ぎた画像を削除するのと同じ時期に行う。

### 認証アプリを失くした

本人確認をしてから、管理者が「会員」画面でその会員を開き、「認証アプリの登録を解除する」を押す。本人にメールで知らせ、操作履歴に残る。次に会計管理画面を開くと、登録画面になる。

管理者が自分の認証アプリを失くし、ほかに管理者がいないときだけ、Supabase の Authentication → Users で本人を開き、MFA の登録を削除する（このときは操作履歴に残らない）。管理者を2人以上にしておくと、この手順は要らない。

### 口座の暗号化鍵を替える

1. `BANK_ENCRYPTION_KEYS` に新しい版を足す（例：`{"1":"…","2":"…"}`）。古い鍵は消さない。
2. `BANK_ENCRYPTION_ACTIVE_VERSION` を `2` にして公開し直す。以後の登録・変更は新しい鍵を使う。
3. `select count(*) from bank_accounts where key_version = 1;` が0になるまで、古い鍵を残す。

### 会計担当の引き継ぎ

1. 新しい担当者が一度ログインし、管理者が「会員」画面で権限を変更する。
2. 新しい担当者が認証アプリを登録し、会計管理画面に入れることを確認する。
3. 前任者の権限を一般会員に戻す。
4. 共有 Gmail・Supabase・Vercel・GitHub の保管場所と、口座の暗号化鍵・バックアップの秘密鍵の場所を引き継ぐ。
