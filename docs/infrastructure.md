# インフラ構成の検証と運用

この文書は、このアプリをどこで動かすか（クラウドを使うか、どれを使うか）を比べた結果と、推奨する構成・運用をまとめたものです。

- 確認日：**2026-12-19**。料金・規約・無料枠は変わるので、決める前と年度の引き継ぎのときに、末尾の「出典」を開いて確かめ直してください。
- 公式ページで確かめられなかった数字や事柄は「未確認」と書いています。
- ドルの金額を円にしている箇所は、**1ドル＝150円と仮定**した目安です。

## 1. 結論

**今の構成（Vercel Hobby ＋ Supabase Free ＋ Gmail SMTP ＋ GitHub Actions）を続けるのを推奨します。** AWS や Google Cloud のような IaaS／PaaS を直接使う構成や、自前の VPS には移しません。

理由：

1. **費用が0円のまま**で、会員50名・年数千件の記録には無料枠で十分に足りる（`docs/requirements.md` の「無料枠の検証結果」）。
2. **毎年入れ替わる学生が引き継げる。** サーバーの OS・DB の更新・TLS 証明書・障害の切り替えを事業者が持つので、運用者に必要なのはダッシュボードの操作と、この文書・`docs/setup.md` の手順だけ。
3. **アプリが Supabase に深く依存している。** 認可は RLS と `auth.uid()`、MFA（aal2）、Storage の非公開バケットと署名付き URL で作っている。DB を RDS や Cloud SQL に移すと、認証・RLS・ファイル保管を作り直すことになり、移行の手間と事故の危険が大きい。
4. **データを東京に置ける。** Supabase は東京リージョンを選べる。Vercel の関数も東京（`hnd1`）にできる（下の「やること」）。

ただし、次の2点は条件によって変わります（5章の「分かれ目」）。

- **Vercel が Hobby での団体利用を認めない場合**（#18）：Vercel Pro（月20ドル）にするか、ホスティングだけを無料で使える別の事業者に移す。DB（Supabase）はそのまま。
- **Supabase Free の制限（休止・自動バックアップなし・ファイル1GB）が困る場合**：Supabase Pro（月25ドル〜）にする。

### 今すぐやること（費用はかからない）

| やること | 理由 |
| --- | --- |
| Vercel の関数のリージョンを東京（`hnd1`）にする（Settings → Functions → Function Regions、または `vercel.json` の `regions`） | 新しいプロジェクトの既定は米国ワシントン（`iad1`）。そのままだと、会員の個人情報がサーバー処理のたびに米国を経由し、東京の Supabase との往復も遅くなる。Hobby でも1リージョンは選べる |
| 外形監視（UptimeRobot など）を1つ設定する | 本番が止まっても、今は誰も気づけない（7.2） |
| 領収書の画像のバックアップ | 2026-12-19 に「画像もバックアップし、Backblaze B2 に置く」と決定（#59）。B2 のバケットとキーを作り、シークレットを入れる（`docs/setup.md` 9章） |

## 2. 前提

| 項目 | 内容 |
| --- | --- |
| 利用者 | 会員約50名、会計担当者・管理者が数名。全員 keio.jp の Google アカウントでログイン |
| データ量 | 記録は年約5MBの試算。最も増えるのは領収書の画像（1ファイル5MBまで、保管は年度終了後3年） |
| 予算 | ほぼ0円 |
| 運用者 | 毎年入れ替わる学生。インフラの専門知識は前提にできない |
| 扱う情報 | 会員の氏名・メールアドレス、口座情報（AES-256-GCM で暗号化して保存）、領収書の画像、会計の記録 |
| アプリの作り | Next.js 16（App Router、`proxy.ts`、Server Actions）、Supabase（Postgres・Auth・Storage・RLS・`security definer` 関数）、nodemailer で Gmail SMTP |

## 3. 案の比較

### 3.1 一覧

| 観点 | A. 今のまま（Vercel ＋ Supabase） | B. ホスティングだけ乗り換え（Supabase はそのまま） | C. AWS | D. Google Cloud | E. 自前の VPS |
| --- | --- | --- | --- | --- | --- |
| 月額 | **0円**（Hobby・Free の範囲） | Cloudflare：0円（ただし下の CPU 制限）／有料は月5ドル〜。Netlify：0円（月300クレジット）。Vercel Pro：月20ドル〜。AWS Amplify：Basic は0円 | Amplify ＋ Supabase なら0円の可能性。RDS を使うと有料（6か月の無料プランのあとは課金） | Cloud Run は無料枠あり。Cloud SQL は常時無料枠なし（最小構成で月約7.7ドル＝計算値）。外向き通信の無料枠は北米だけ | さくら（東京）512MB で月698円、ConoHa 512MB で月326円（36か月前払い）〜751円 |
| 学生団体が規約上使えるか | Vercel Hobby は「個人または非商用」に限る。団体利用が当てはまるかは**未確認**（#18）。Supabase Free に非商用の制限は料金ページに見当たらない | Vercel Pro：問題なし。Cloudflare・Netlify・Amplify：非商用の制限は料金ページに見当たらない（規約本文は未確認）。UptimeRobot は無料で商用も可と明記 | 制限なし（クレジットカードが必要） | 制限なし（請求先アカウントにクレジットカードが必要）。keio.jp のアカウントで Google Cloud の請求を作れるかは**未確認** | 制限なし |
| 引き継ぎと必要なスキル | ダッシュボードの操作と手順書で足りる | A とほぼ同じ。乗り換え先ごとにビルドの設定を覚える | IAM・請求アラート・リージョンなど覚えることが多い | Docker・IAM・請求の知識が必要 | Linux の管理、更新、ファイアウォール、TLS、DB の運用が必要。学生の入れ替わりに向かない |
| セキュリティの責任範囲 | OS・DB の更新・ネットワークは事業者。団体は RLS・鍵・アカウントの二段階認証 | A と同じ | Amplify は A と同じ。RDS・EC2 を使うと、ネットワーク設定や更新の一部が団体の責任になる | Cloud Run は A に近い。Cloud SQL はネットワーク・認証の設定が団体の責任 | **すべて団体の責任**（OS の脆弱性対応も含む） |
| バックアップと可用性 | Supabase Free は自動バックアップなし → GitHub Actions で週1回（6章）。休止の危険あり | A と同じ | RDS は自動バックアップあり（有料） | Cloud SQL は自動バックアップあり（有料） | すべて自前。ConoHa の 512MB は自動バックアップのオプションに対応していない |
| データの所在地 | Supabase は東京を選べる。Vercel の関数は東京にできる（既定は米国） | Amplify・Cloud Run は東京あり。Cloudflare はリクエストを受けた場所の近くで動く | 東京あり | 東京あり（Cloud Run の東京は Tier 1、無料枠の対象） | 国内 |
| 移行の手間 | なし | 中。`proxy.ts`・Server Actions・環境変数・リダイレクト URL を確かめ直す | 大（RDS に移すなら認証・RLS・Storage の作り直し） | 大（Cloud SQL に移すなら同上）。Cloud Run だけなら中 | 大 |

### 3.2 各案の補足

**A. 今のまま**

- Vercel Hobby の主な無料枠（月）：関数の呼び出し100万回、Active CPU 4時間、転送量100GB、ログは1時間分。超えると機能が最大30日止まり、止まったチームは自動では再開しない。会員50名の利用では超えない見込み。
- Hobby はチームのメンバー機能がない。共有アカウント1つで管理する（今の `docs/setup.md` どおり）。
- Supabase Free：DB 500MB、ファイル1GB、転送量5GB（＋キャッシュ5GB）、月間ユーザー5万人、プロジェクト2つ、ログ1日分、自動バックアップなし、1週間使われないと休止（休止から1年以内ならダッシュボードで再開できる）。
- プロジェクトが2つまでなので、dev と prod で枠を使い切る。**復元の練習用に3つ目のプロジェクトは作れない**。復元の練習は手元（Docker）か、dev を一時的に使う。

**B. ホスティングだけ乗り換え**

- **Vercel Pro**：月20ドル（開発者1人分）。開発者を足すと1人月20ドル、閲覧者は無料。規約の心配がなくなり、移行作業もない。ログが1日分になり、関数を3リージョンまで置ける。
- **AWS Amplify Hosting（Basic）**：月0円。月の上限（計算 5 vCPU 時間、メモリ 400GB 時間、CDN リクエスト100万、転送量100GB）を超えると翌月まで止まり、Basic では超過料金がかからない。Next.js 15.5.15 以降に対応し、`proxy.ts` は 16.2 以降で動く（このアプリは 16.5）。AWS アカウントとクレジットカードが必要。AWS の新規アカウントの「無料プラン」は6か月で閉じるため、その後に Basic を続けて使うには有料プランへの切り替えが要るかどうかは**未確認**。
- **Cloudflare Workers（OpenNext）**：無料プランは1日10万リクエスト、**1リクエストあたり CPU 10ミリ秒**。Next.js のサーバー描画は10ミリ秒を超えることが多く、無料プランで安定して動くかは**未確認**（有料は月5ドル〜）。`proxy.ts`（Node の middleware）は OpenNext 1.20.3 以降で「実験的」な対応。
- **Netlify**：無料プランは月300クレジットで上限を超えると止まる。本番デプロイ1回で15クレジットを使うので、本番デプロイは月20回程度が上限の目安（計算値）。

**C. AWS / D. Google Cloud**

- ホスティングだけ（Amplify、Cloud Run）を使うなら B と同じ扱いになる。DB まで RDS・Cloud SQL に移す理由は、今の規模では見当たらない。
- AWS の新規アカウントは最大200ドル分のクレジットと6か月の無料プラン。Cloud SQL は常時無料枠がなく、新規向けの300ドルのクレジットと試用期間だけ。
- どちらも従量課金で、使いすぎたときに**自動で止まらない**サービスが多い（請求アラートを自分で設定する）。学生が引き継ぐ団体では、思わぬ請求の危険が大きい。

**E. 自前の VPS**

- 月数百円で国内に置けるが、OS の更新・ファイアウォール・TLS・DB のバックアップ・監視をすべて団体が行う。512MB のメモリでは Supabase を自前で動かすのも難しい。口座情報を扱うシステムを、毎年入れ替わる学生が管理するのは危険なので推奨しない。

## 4. 推奨構成のアーキテクチャ

### 4.1 全体図

```mermaid
flowchart LR
  subgraph Users["利用者"]
    M["会員（ブラウザ・スマホ）"]
    T["会計担当者・管理者<br/>（認証アプリで aal2）"]
  end

  subgraph Google["Google"]
    OAuth["Google OAuth<br/>（keio.jp でログイン）<br/>Google Cloud：dev / prod の2プロジェクト"]
    Gmail["サークル共有 Gmail<br/>SMTP 465（1日500通まで）"]
  end

  subgraph Vercel["Vercel（Hobby・関数は東京 hnd1）"]
    VP["Production<br/>main ブランチ → prod"]
    VD["Preview<br/>develop・機能ブランチ → dev"]
  end

  subgraph SupaProd["Supabase prod（東京）"]
    PA["Auth（Google・TOTP）"]
    PD[("Postgres<br/>RLS・DB関数・台帳")]
    PS[("Storage<br/>領収書（非公開）")]
  end

  subgraph SupaDev["Supabase dev（東京）"]
    DA["Auth"]
    DD[("Postgres")]
    DS[("Storage")]
  end

  subgraph GitHub["GitHub（サークルの Organization）"]
    Pub["公開リポジトリ<br/>コード・CI（ci.yml）"]
    Priv["非公開リポジトリ<br/>backup.yml・keepalive.yml<br/>Artifacts に暗号化ダンプ（90日）"]
  end

  Vault["鍵の保管場所（GitHub の外）<br/>age の秘密鍵・BANK_ENCRYPTION_KEYS<br/>2人で管理"]

  M --> VP
  T --> VP
  M -. ログイン .-> OAuth
  OAuth --> PA
  OAuth --> DA
  VP --> PA & PD & PS
  VD --> DA & DD & DS
  VP -- 通知メール --> Gmail
  VD -- 許可リストの宛先だけ --> Gmail
  Pub -- push・PR --> Vercel
  Pub -. CI は実行環境の中の Supabase で動く .-> Pub
  Priv -- 週1回 pg_dump → age で暗号化 --> PD
  Priv -- 毎日アクセス（休止対策） --> PD & DD
  Vault -. 復元のときだけ使う .-> Priv
```

### 4.2 dev と prod の分け方

| | dev | prod |
| --- | --- | --- |
| ブランチ | `develop`（と `feature/*`） | `main` |
| Vercel | Preview の環境変数 | Production の環境変数 |
| Supabase | dev プロジェクト（東京） | prod プロジェクト（東京） |
| Google Cloud（OAuth） | dev プロジェクト | prod プロジェクト |
| 口座の暗号化鍵 | dev 専用の鍵 | prod 専用の鍵（失うと復号できない） |
| メール | `DEV_MAIL_ALLOWLIST` の宛先だけ | 会員に送る |
| データ | 架空のデータだけ | 本番データ（テストに使わない） |
| バックアップ | なし | 週1回、暗号化して非公開リポジトリへ |

CI（`ci.yml`）は dev にも prod にもつながず、GitHub の実行環境の中に立てた Supabase でテストする。

### 4.3 データの所在地

| データ | 置き場所 |
| --- | --- |
| DB（会員・台帳・暗号化した口座情報） | Supabase prod（東京） |
| 領収書の画像 | Supabase Storage prod（東京） |
| サーバー処理の途中のデータ | Vercel の関数リージョン（**東京に設定する**。既定は米国） |
| バックアップ（暗号化済み） | GitHub（所在地は日本に限られない。age で暗号化しているので、秘密鍵がなければ読めない） |
| メール | Gmail（本文には口座番号や画像を載せない） |

## 5. 条件による分かれ目

| 条件 | どうするか |
| --- | --- |
| Vercel が Hobby での団体利用を認める（または問い合わせに問題ないと答える） | A のまま |
| Vercel が認めない、または回答が得られないまま本番公開の時期になる | 費用を出せるなら **Vercel Pro**（月20ドル）。作業はプランの変更だけ。費用を出せないなら **AWS Amplify Hosting（Basic）** を dev で試し、ログイン（`proxy.ts` のセッション更新）・Server Actions・ファイルのアップロード・メール送信が動くことを確かめてから移す。それも難しければ Google Cloud Run（東京）。Cloudflare Workers の無料プランは CPU 10ミリ秒の制限があるので最後の候補 |
| Supabase の休止対策（毎日のアクセス）が効かず、休止が起きた | まずダッシュボードで再開する。繰り返すなら Supabase Pro（月25ドル〜。休止しない、毎日のバックアップを7日分） |
| ファイル保存が1GBに近づいた | 先に保管期間を過ぎた画像を削除する（設定画面の一括削除）。それでも足りなければ Supabase Pro（ディスク8GB） |
| 会員が大きく増える、アプリで決済を扱う | 規約・費用を見直す（この文書の前提が変わる） |

Supabase Pro は組織ごとに月25ドルで、1つ目のプロジェクトの計算資源（Micro）分のクレジット月10ドルを含む。dev も同じ組織に置くと、そのぶんの計算資源が追加でかかる。dev だけを別の無料の組織に置けるかは**未確認**。

## 6. バックアップと可用性

| 対象 | 今の方法 | 足りない点 |
| --- | --- | --- |
| DB（prod） | 毎週日曜3時に `pg_dump` → age で暗号化 → 非公開リポジトリの Artifacts（90日） | 最大1週間分の記録を失う可能性がある。復元後、認証アプリの再登録とログインのし直しが要る（設計どおり） |
| Storage（領収書の画像） | 毎週日曜3時に、まだ置いていない画像だけを1枚ずつ age で暗号化 → Backblaze B2 のバケット（#59）。Supabase のバックアップは Storage のファイルを含まない（Pro でも同じ）ため | 最大1週間分の画像を失う可能性がある。保管期間で消した画像は B2 に残るので、年に1回 B2 の画面で消す |
| 口座の暗号化鍵 | Vercel の環境変数と、GitHub の外の保管場所 | 保管場所を2人で持つ（#17） |
| age の秘密鍵 | GitHub の外の保管場所 | 失うとバックアップを開けない |

- GitHub Free の Organization では、非公開リポジトリの Artifacts の保存容量は 500MB（Packages と共通）。DB は今のデータ量なら13週分でも収まる見込み。画像はここには置かない。
- Backblaze B2 は10GBまで無料（超えた分は従量課金）。差分だけを送るので、Supabase の転送量（月5GB）も新しい画像の分しか使わない。
- 非公開リポジトリの Actions は月12ドル分の無料枠（Linux の標準ランナーで約2,000分の計算値）。週1回のバックアップと毎日の休止対策なら十分に収まる。
- 公開リポジトリの定期実行は、60日間リポジトリに動きがないと自動で止まる。`keepalive.yml` と `backup.yml` は非公開リポジトリに置く（`docs/setup.md` 10章）。
- 可用性は各事業者に任せる。Vercel・Supabase が止まっているときは、団体側でできることはない（7.4）。

## 7. 運用

### 7.1 費用の見込み

| 構成 | 月額の目安 |
| --- | --- |
| 推奨（Vercel Hobby ＋ Supabase Free ＋ Gmail ＋ GitHub Free ＋ UptimeRobot Free） | **0円** |
| Vercel を Pro にした場合 | ＋20ドル（約3,000円） |
| Supabase を Pro にした場合 | ＋25ドル〜（約3,750円〜）。dev も同じ組織に置くなら計算資源がさらに加わる |
| 独自ドメインを使う場合 | ドメイン代（年額。事業者による。未確認） |

有料にする場合は、支払いに使うカードと名義、領収書の扱いを団体で決める。

### 7.2 監視（無料で使えるもの）

| 何を見るか | 方法 | 通知先 |
| --- | --- | --- |
| 本番が開けるか | UptimeRobot の無料プラン（50個まで、5分ごと。商用も可と明記）で本番のログイン画面の URL を監視 | 共有 Gmail |
| DB が動いているか | `keepalive.yml`（毎日、prod と dev に問い合わせる）。失敗すると Actions の失敗通知が届く | 定期実行の通知は、その workflow を作った（cron を最後に変更した、または再び有効にした）GitHub アカウントに届く。共有アカウントで作成・変更する |
| バックアップが取れたか | `backup.yml` の失敗通知。半年に1回、復元を試す（`docs/requirements.md`） | 同上 |
| 使用量 | Supabase の Usage 画面、Vercel の Usage 画面を月に1回見る。上限に近づくと事業者からメールが届く | 共有 Gmail |
| Supabase の休止の警告 | Supabase からのメール | 共有 Gmail |
| メールが送れなかった | アプリの設定画面の「送れなかったメール」一覧（#31） | 会計担当者・管理者 |
| エラーの記録 | Vercel のランタイムログ（Hobby は1時間分だけ）、Supabase のログ（Free は1日分） | 障害が起きたらすぐに見る |

### 7.3 秘密情報の置き場

| 秘密情報 | 置き場所 | 写しの保管 |
| --- | --- | --- |
| Supabase の secret key、publishable key、URL | Vercel の環境変数（Production・Preview） | 不要（Supabase のダッシュボードで再表示・再発行できる） |
| `BANK_ENCRYPTION_KEYS` | Vercel の環境変数 | **必須**。GitHub の外の保管場所に2人で（失うと口座情報を復号できない） |
| `GMAIL_APP_PASSWORD` | Vercel の環境変数 | 不要（発行し直せる） |
| Google OAuth のクライアントシークレット | Supabase の Google プロバイダ設定 | 不要（Google Cloud で発行し直せる） |
| Supabase の DB パスワード、`SUPABASE_DB_URL_PROD` | 非公開リポジトリの Actions シークレット | 保管場所に |
| age の公開鍵 | 非公開リポジトリの Actions Variables | 秘密ではない |
| age の秘密鍵 | **GitHub に置かない**。保管場所に2人で | 失うとバックアップを開けない |
| 共有アカウント（Gmail・GitHub・Supabase・Vercel・Google Cloud）のパスワードと二段階認証の予備コード | 保管場所に2人で | — |

保管場所の候補：パスワード管理アプリの共有保管庫、または共有 Gmail の Google ドライブの、2人だけが見られるフォルダ。どれにするかは団体で決める（#17）。**公開リポジトリには、置き場所の具体的な名前も書かない。**

### 7.4 障害時の手順（概要）

| 起きたこと | まずやること |
| --- | --- |
| アプリが開けない | Vercel と Supabase のステータスページを見る。事業者の障害なら復旧を待ち、会員に連絡する。直前のデプロイが原因なら、Vercel のダッシュボードで以前のデプロイに戻す（Instant Rollback。Hobby で戻せる範囲は未確認） |
| Supabase が休止した | ダッシュボードでプロジェクトを開き、Resume を押す（休止から1年以内）。`keepalive.yml` が動いているか確かめる |
| Vercel が使用量の超過で止まった | Usage 画面で原因を見る。Hobby は自動では再開しないので、Vercel の案内（DEPLOYMENT_PAUSED）に従う。続くなら Pro か乗り換え（5章） |
| 間違った記録を入れた | DB の復元はしない。台帳の取消・訂正で直す（追記型の台帳のため） |
| DB が壊れた・消えた | 最新のバックアップを、空の DB で試してから復元する（`docs/setup.md` 10章）。最後のバックアップ以降の記録は、手元の控えから入れ直す。全員がログインし直し、会計担当者は認証アプリを登録し直す |
| 秘密情報が漏れた | 漏れたものをすぐ無効にする。Supabase の secret key・DB パスワード・Gmail のアプリパスワードは再発行して環境変数を更新。口座の暗号化鍵は `docs/setup.md` の「口座の暗号化鍵を替える」。age の秘密鍵なら新しい鍵の組を作り、それまでのバックアップは漏れたものとして扱う |
| メールが届かない | 設定画面の「送れなかったメール」を見る。Gmail の1日500通の上限か、パスワード変更でアプリパスワードが無効になっていないか確かめる |
| 共有アカウントに入れない | もう1人の管理者が予備コードで入る。だから2人で持つ |

障害のあとは、何が起きて何をしたかを記録し、手順に足りない点があればこの文書と `docs/setup.md` を直す。

### 7.5 年度の引き継ぎで渡すもの

卒業する管理者・会計担当者は、3月31日より前に後任へ渡す（`docs/requirements.md`）。

- [ ] 共有アカウント（Gmail・GitHub・Supabase・Vercel・Google Cloud・UptimeRobot）のログイン方法と二段階認証。二段階認証の端末やパスワードは、後任に移してから前任者のものを外す
- [ ] 鍵の保管場所への権限（`BANK_ENCRYPTION_KEYS`、age の秘密鍵、DB パスワード）
- [ ] アプリの権限（管理者2人以上、会計担当者）。手順は `docs/setup.md` 10章「会計担当の引き継ぎ」
- [ ] 非公開のバックアップ用リポジトリの場所と、復元の手順。引き継ぎのときに一度、後任が復元を試す
- [ ] 有料プランにしている場合は、支払い方法と名義の変更
- [ ] この文書の「出典」を開き、料金・規約・無料枠が変わっていないか確かめる
- [ ] Gmail のアプリパスワードを発行し直す（前任者が知っているため）

## 8. 決めてほしいこと

1. **Vercel Hobby を使い続けるか**（#18）。Vercel のコミュニティなどで団体利用を確かめるか、最初から Pro にするか。断られた場合に、月20ドルを払えるか（払えない場合は AWS Amplify Basic などへの乗り換えを dev で試す）。
2. **有料にする場合の費用負担**：誰のカードで払い、団体の会計でどう扱うか。
3. **領収書の画像のバックアップ**：今は DB だけをバックアップしている。画像も残すか（例：年に1回、画像を手元に取り出して暗号化して保管する）、DB の記録だけで足りるとするか。
4. **鍵とパスワードの保管場所と、管理する2人**（#17）。
5. **Supabase Pro にする基準**：休止が起きたら、ファイルが何割に達したら、などの目安。
6. **外形監視の通知先**：共有 Gmail だけでよいか、管理者個人にも転送するか。

## 9. 確認できなかった点

- Vercel の利用規約での「商用」の定義と、学生団体・非営利団体の扱い（規約は「個人または非商用」とだけある）。
- Cloudflare・Netlify・AWS Amplify の利用規約本文での、非商用の制限の有無（料金ページには見当たらない）。
- AWS の新規アカウントの「無料プラン」（6か月）が終わったあとも、Amplify Hosting の Basic を追加料金なしで使い続けられるか。
- Cloudflare Workers の無料プラン（CPU 10ミリ秒）で、このアプリのサーバー描画が動くか。
- Cloud SQL の東京リージョンの最小構成の料金（一覧の価格がどのリージョンのものか確認できなかった）。
- keio.jp のアカウントで Google Cloud の請求先アカウントを作れるか。
- Supabase の Free の組織を dev 用に別に持てるか（有料の組織と無料の組織の組み合わせ）。
- Vercel Hobby の Instant Rollback で戻せる範囲。
- 独自ドメインの費用。

## 10. 出典（確認日：2026-12-19）

- Vercel 利用規約（Hobby は個人または非商用）：https://vercel.com/legal/terms
- Vercel Hobby プラン（無料枠、Pro との比較、開発者席の料金）：https://vercel.com/docs/plans/hobby
- Vercel 料金：https://vercel.com/pricing
- Vercel Fair Use Guidelines（超過時の一時停止）：https://vercel.com/docs/limits/fair-use-guidelines
- Vercel 関数のリージョン（既定は iad1、Hobby は1リージョン）：https://vercel.com/docs/functions/configuring-functions/region
- Vercel のリージョン一覧（hnd1 = 東京）：https://vercel.com/docs/regions
- Supabase 料金：https://supabase.com/pricing
- Supabase のリージョン（東京 ap-northeast-1）：https://supabase.com/docs/guides/platform/regions
- Supabase の休止：https://supabase.com/docs/guides/platform/free-project-pausing
- Supabase のバックアップ（Storage のファイルは含まない）：https://supabase.com/docs/guides/platform/backups
- Cloudflare Workers 料金：https://developers.cloudflare.com/workers/platform/pricing/
- Cloudflare Workers の制限：https://developers.cloudflare.com/workers/platform/limits/
- OpenNext（Cloudflare）：https://opennext.js.org/cloudflare
- Netlify 料金：https://www.netlify.com/pricing/
- Netlify のクレジット：https://docs.netlify.com/manage/accounts-and-billing/billing/billing-for-credit-based-plans/credit-based-pricing-plans/
- AWS Amplify 料金：https://aws.amazon.com/amplify/pricing/
- AWS Amplify の Next.js 対応：https://docs.aws.amazon.com/amplify/latest/userguide/ssr-amplify-support.html
- AWS 無料利用枠：https://aws.amazon.com/free/
- Google Cloud Run 料金：https://cloud.google.com/run/pricing
- Google Cloud SQL 料金：https://cloud.google.com/sql/pricing
- さくらの VPS：https://vps.sakura.ad.jp/
- ConoHa VPS 料金：https://vps.conoha.jp/pricing/
- GitHub Actions の課金（無料枠、Artifacts の容量）：https://docs.github.com/en/billing/concepts/product-billing/github-actions
- GitHub Actions の定期実行の自動停止（60日）：https://docs.github.com/en/actions/how-tos/manage-workflow-runs/disable-and-enable-workflows
- GitHub Actions の定期実行の通知先：https://docs.github.com/en/actions/concepts/workflows-and-actions/notifications-for-workflow-runs
- Gmail の送信上限（1日500通）：https://support.google.com/mail/answer/22839
- UptimeRobot 料金：https://uptimerobot.com/pricing/
