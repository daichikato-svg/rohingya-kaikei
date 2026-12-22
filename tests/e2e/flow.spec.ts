import { expect, test, type Page } from "@playwright/test";
import sharp from "sharp";
import { enrollMfa, expectNoHorizontalScroll, openAs, resetDb, sql, thisFiscalYear, thisMonth, todayJst } from "./helpers";

// 1つの流れとして順に実行する（前のテストのデータを使う）
test.describe.configure({ mode: "serial" });

let png: Buffer;
let member: Page, other: Page, treasurer: Page, admin: Page;
const confirmDialog = (p: Page, name: string) => p.getByRole("alertdialog").getByRole("button", { name, exact: true }).click();
const toast = (p: Page, text: string) => expect(p.getByText(text, { exact: true }).first()).toBeVisible();

test.beforeAll(async ({ browser }) => {
  test.setTimeout(120_000);
  await resetDb();
  png = await sharp({ create: { width: 2400, height: 1200, channels: 3, background: "#c33" } }).png().toBuffer();
  [member, other, treasurer, admin] = await Promise.all((["member1", "member2", "treasurer", "admin"] as const).map((w) => openAs(browser, w)));
  for (const p of [member, other, treasurer, admin]) p.on("console", (m) => {
    if (m.type() === "error" && /Content Security Policy|hydrat/i.test(m.text())) consoleErrors.push(`${p.url()} ${m.text()}`);
  });
});

// CSP の設定漏れや、サーバーと画面の表示の食い違いは、画面が動いていても失敗にする
const consoleErrors: string[] = [];
test.afterEach(() => {
  const found = consoleErrors.splice(0);
  expect(found, "ブラウザのコンソールに CSP・表示のエラーが出ていない").toEqual([]);
});

test("未ログインはログイン画面、一般会員は会計管理画面に入れない", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveURL(/\/login$/);
  // ホーム以外は、ログインのあとに開こうとした画面へ戻れるよう、戻り先を付ける
  for (const path of ["/expenses", "/treasury", "/treasury/reports?mode=year"]) {
    await page.goto(path);
    await expect(page).toHaveURL(`http://localhost:3100/login?next=${encodeURIComponent(path)}`);
    await expect(page.getByText("ログインのあと、開いていた画面に戻ります。")).toBeVisible();
  }
  await expect(page.getByRole("button", { name: "Googleでログイン" })).toBeVisible();
  await member.goto("/treasury/members");
  await expect(member).toHaveURL("http://localhost:3100/");
});

test("MFA を登録すると会計管理画面に入れる", async () => {
  await enrollMfa(treasurer);
  await enrollMfa(admin);
  await expect(treasurer.getByRole("heading", { name: "概要" })).toBeVisible();
});

test("口座を登録する（末尾4桁だけ表示）", async () => {
  await member.goto("/mypage/bank");
  await member.getByLabel("金融機関名").fill("架空銀行");
  await member.getByLabel("支店名").fill("三田支店");
  await member.getByLabel("口座番号").fill("7654321");
  await member.getByLabel("口座名義").fill("カクウ ハナコ");
  await member.getByRole("button", { name: "保存する" }).click();
  await member.waitForURL("**/mypage");
  await expect(member.getByText("••••4321")).toBeVisible();
  await expect(member.getByText("7654321")).toHaveCount(0);
  await member.getByRole("button", { name: "登録内容をすべて表示する" }).click();
  await expect(member.getByText("7654321")).toBeVisible();
  // 変更するときは、口座番号以外の今の内容が入っている。口座番号は画面に出さない
  await member.goto("/mypage/bank");
  await expect(member.getByLabel("金融機関名")).toHaveValue("架空銀行");
  await expect(member.getByLabel("口座名義（カタカナ）")).toHaveValue("カクウ ハナコ");
  await expect(member.getByLabel("口座番号")).toHaveValue("");
  await expect(member.getByText("末尾 4321")).toBeVisible();
  expect(await member.content()).not.toContain("7654321");
  // 7桁未満は受け付けない（平文で残す末尾4桁が全桁になるため）
  await member.getByLabel("口座番号").fill("4321");
  await member.getByRole("button", { name: "保存する" }).click();
  await expect(member.getByText("口座番号を7桁（ゆうちょ銀行は8桁）の数字で入力してください")).toBeVisible();
});

test("経費を申請する（領収書つき）", async () => {
  await member.goto("/expenses/new");
  await member.getByLabel("申請区分").selectOption({ label: "その他の経費" });
  await member.getByRole("button", { name: "申請する" }).click();
  await expect(member.getByText("プロジェクト名を入力してください")).toBeVisible();
  await member.getByLabel("利用日").fill(todayJst());
  await member.getByLabel("プロジェクト名").fill("三田祭");
  await member.getByLabel("内容").fill("材料費");
  await member.getByLabel("申請金額").fill("8,680");
  await member.getByLabel("写真・ファイルから選ぶ").setInputFiles({ name: "領収書.png", mimeType: "image/png", buffer: png });
  await member.getByRole("button", { name: "申請する" }).click();
  await member.waitForURL(/\/expenses\/[0-9a-f-]{36}$/);
  await expect(member.getByText("申請済み").first()).toBeVisible();
  const image = member.locator('img[src^="/files/receipt/"]');
  await expect(image).toBeVisible();
  await expect.poll(() => image.evaluate((i: HTMLImageElement) => i.naturalWidth)).toBeGreaterThan(0);
});

test("他人は申請と領収書を見られない", async () => {
  const src = await member.locator('img[src^="/files/receipt/"]').getAttribute("src");
  await other.goto(new URL(member.url()).pathname);
  await expect(other.getByText("ページが見つかりません")).toBeVisible();
  expect((await other.request.get(src!)).status()).toBe(404);
  expect((await other.request.get("/files/receipt/not-a-uuid")).status()).toBe(404);
});

test("差し戻し → 再提出", async () => {
  await treasurer.goto("/treasury/expenses?status=open");
  await treasurer.getByRole("link", { name: "架空 花子" }).click();
  await treasurer.getByRole("button", { name: "確認中にする" }).click();
  await toast(treasurer, "確認中にしました");
  await treasurer.getByLabel("差し戻しの理由").fill("内訳を書いてください");
  await treasurer.getByRole("button", { name: "差し戻す" }).click();
  await confirmDialog(treasurer, "差し戻す");
  await toast(treasurer, "差し戻しました");

  await member.reload();
  await expect(member.getByText("内訳を書いてください").first()).toBeVisible();
  await member.getByRole("link", { name: "修正して再提出する" }).click();
  await member.getByLabel("内容").fill("材料費（木材・塗料）");
  await member.getByRole("button", { name: "再提出する" }).click();
  await member.waitForURL(/\/expenses\/[0-9a-f-]{36}$/);
  await expect(member.getByText("過去の申請内容（2版）")).toBeVisible();
});

test("承認 → 分割して振込", async () => {
  await treasurer.reload();
  await treasurer.getByRole("button", { name: "すべて表示する" }).click();
  await expect(treasurer.getByText("7654321")).toBeVisible();
  await treasurer.getByLabel("承認額").fill("8000");
  await treasurer.getByRole("button", { name: "承認する" }).click();
  await confirmDialog(treasurer, "承認する");
  await expect(treasurer.getByText("減額する理由を入力してください")).toBeVisible();
  await expect(treasurer.getByLabel("承認額")).toHaveValue("8000");
  await treasurer.getByLabel("減額の理由").fill("対象外を除く");
  await treasurer.getByRole("button", { name: "承認する" }).click();
  await confirmDialog(treasurer, "承認する");
  await toast(treasurer, "承認しました");
  for (const [amount, status] of [["2", "承認済み・振込待ち"], ["7998", "振込済み"]]) {
    await treasurer.getByLabel("振込額").fill(amount);
    await treasurer.getByRole("button", { name: "振込を記録する" }).click();
    await confirmDialog(treasurer, "振込を記録する");
    await expect(treasurer.getByRole("cell", { name: `${Number(amount).toLocaleString()}円` })).toBeVisible();
    await expect(treasurer.getByText(status, { exact: true }).first()).toBeVisible();
  }
  // 会員の一覧では、振込後は振込額を出し、減額前の申請額を小さく添える
  for (const path of ["/expenses", "/"]) {
    await member.goto(path);
    await expect(member.getByText("8,000円", { exact: true }).first()).toBeVisible();
    await expect(member.getByText("申請 8,680円", { exact: true }).first()).toBeVisible();
  }
  await member.goto("/notifications");
  await expect(member.getByText("経費の振込が完了しました", { exact: true })).toBeVisible();
  // 通知を押すと対象の申請が開き、既読になる
  await member.getByText("経費の振込が完了しました", { exact: true }).click();
  await member.waitForURL(/\/expenses\/[0-9a-f-]{36}$/);
  expect(sql("select count(*) from public.notifications where title = '経費の振込が完了しました' and read_at is null")).toBe("0");
});

test("徴収：作成 → 送金報告 → 入金確認", async () => {
  await treasurer.goto("/treasury/collections/new");
  await treasurer.getByLabel("徴収日（活動日）").fill("2026-11-15");
  await treasurer.getByLabel("送金先").fill("PayPay ID: kaikei-test");
  await treasurer.getByRole("button", { name: "全員選択" }).click();
  await treasurer.getByRole("button", { name: "全員解除" }).click();
  await treasurer.getByLabel("架空 花子").check();
  await treasurer.getByLabel("架空 太郎").check();
  await treasurer.getByRole("button", { name: "作成して通知する" }).click();
  await confirmDialog(treasurer, "作成して通知する");
  await treasurer.waitForURL(/collections\/[0-9a-f-]{36}$/);

  await member.goto("/");
  await expect(member.getByText("未払いの徴収が1件あります")).toBeVisible();
  await member.getByText("未払いの徴収が1件あります").click();
  await member.getByRole("link", { name: /館林訪問/ }).click();
  await expect(member.getByText("PayPay ID: kaikei-test")).toBeVisible();
  await member.getByLabel("写真・ファイルから選ぶ").setInputFiles({ name: "shot.png", mimeType: "image/png", buffer: png });
  await toast(member, "添付しました");
  await member.getByLabel("支払い方法").selectOption("app");
  await member.getByRole("button", { name: "送金を報告する" }).click();
  await confirmDialog(member, "報告する");
  await expect(member.getByText("送金報告済み（未確認）")).toBeVisible();

  await treasurer.reload();
  await treasurer.getByRole("button", { name: "入金を確認した" }).first().click();
  await confirmDialog(treasurer, "記録する");
  await toast(treasurer, "入金を確認しました");
  await expect(treasurer.getByText("編集と削除はできません", { exact: false })).toBeVisible();
});

test("収入登録・期首残高・訂正が、概要・収支・報告に同じ数字で出る", async () => {
  await treasurer.goto("/treasury/settings");
  await treasurer.getByLabel("金額（円）").fill("100000");
  await treasurer.getByRole("button", { name: "期首残高を登録する" }).click();
  await confirmDialog(treasurer, "期首残高を登録する");
  const fy = thisFiscalYear();
  await toast(treasurer, `${fy}年度の期首残高を登録しました`);

  await treasurer.goto("/treasury/ledger/new?type=income");
  await treasurer.getByLabel("詳細名").fill("模擬店の売上");
  await treasurer.getByLabel("金額（円）").fill("30000");
  await treasurer.getByRole("button", { name: "登録する" }).click();
  await treasurer.getByRole("alertdialog").getByRole("button", { name: "記録する", exact: true }).click();
  await treasurer.waitForURL("**/treasury/ledger");
  await treasurer.getByRole("link", { name: "模擬店の売上" }).click();
  await treasurer.getByLabel("正しい金額（円）").fill("20000");
  await treasurer.getByLabel("理由").first().fill("桁の間違い");
  await treasurer.getByRole("button", { name: "訂正する" }).click();
  await confirmDialog(treasurer, "訂正する");
  await treasurer.waitForURL("**/treasury/ledger");
  await expect(treasurer.getByText("取消・訂正済み")).toBeVisible();

  // 収入 20,000 + 500、支出 8,000、残高 100,000 + 12,500
  for (const path of ["/treasury", "/treasury/ledger", `/treasury/reports?mode=month&month=${thisMonth()}`, `/treasury/reports?mode=range&from=${fy}-04&to=${fy + 1}-03`, `/treasury/reports?mode=year&year=${fy}`]) {
    await treasurer.goto(path);
    for (const value of ["20,500円", "8,000円", "112,500円"]) await expect(treasurer.getByText(value, { exact: true }).first(), `${path} ${value}`).toBeVisible();
  }
  await treasurer.goto("/treasury/reports?mode=month&month=2026-11&basis=activity");
  await expect(treasurer.getByText("活動・経費ベースで表示しています")).toBeVisible();
  await expect(treasurer.getByText("500円", { exact: true }).first()).toBeVisible();
});

test("30分操作がないと、重要な操作の前に認証コードを求める", async () => {
  const context = treasurer.context();
  await treasurer.goto("/treasury/notices/new");
  await context.clearCookies({ name: "kaikei_mfa" });
  await treasurer.getByLabel("タイトル").fill("合宿の精算について");
  await treasurer.getByLabel("本文").fill("今月中に申請してください。");
  await treasurer.getByLabel(/重要なお知らせにする/).check();
  await treasurer.getByRole("button", { name: "投稿する" }).click();
  await confirmDialog(treasurer, "投稿する");
  await expect(treasurer.getByText("認証コードの入力")).toBeVisible();
  await treasurer.getByRole("button", { name: "やめる" }).click();
});

test("会員の停止と権限", async () => {
  await treasurer.goto("/treasury/members");
  await expect(treasurer.getByText("管理 桜")).toBeVisible();
  await treasurer.getByRole("link", { name: "管理 桜" }).click();
  await expect(treasurer.getByText("会計担当者と管理者の状態を変えられるのは管理者だけです。")).toBeVisible();
  await expect(treasurer.getByRole("button", { name: "権限を変更する" })).toHaveCount(0);
  await treasurer.goto("/treasury/settings/audit");
  await expect(treasurer).toHaveURL(/\/treasury$/);

  await admin.goto("/treasury/members");
  await admin.getByRole("link", { name: "架空 太郎" }).click();
  await admin.getByRole("button", { name: "利用を停止する" }).click();
  await confirmDialog(admin, "利用を停止する");
  await toast(admin, "利用を停止しました");
  await other.goto("/");
  await expect(other).toHaveURL(/\/login\?error=blocked$/);
  await admin.goto("/treasury/settings/audit");
  await expect(admin.getByRole("cell", { name: "利用停止" })).toBeVisible();
  await expect(admin.getByText("7654321")).toHaveCount(0);
});

test("区分の追加（管理者）", async () => {
  await admin.goto("/treasury/settings");
  await admin.getByText("＋ 追加する").nth(1).click();
  await admin.getByLabel("名前").last().waitFor({ state: "attached" });
  const open = admin.locator("details[open]");
  await open.getByLabel("名前").fill("矢上祭");
  await open.getByRole("button", { name: "追加する" }).click();
  await toast(admin, "区分を追加しました");
  await admin.goto("/treasury/ledger/new?type=income");
  await expect(admin.getByLabel("区分").locator("option", { hasText: "矢上祭" })).toHaveCount(1);
});

test("ログイン用アドレスを変えると、古い Google アカウントの紐付けが外れる", async () => {
  const id = "00000000-0000-4000-8000-000000000001";
  sql(`insert into auth.identities (provider_id, user_id, provider, identity_data, created_at, updated_at, last_sign_in_at) values ('old-google-id', '${id}', 'google', '{"sub":"old-google-id","email":"test-member1@keio.jp"}', now(), now(), now())`);
  await admin.goto(`/treasury/members/${id}`);
  await admin.getByLabel("新しいアドレス（@keio.jp）").fill("someone@example.com");
  await admin.getByRole("button", { name: "アドレスを変更する" }).click();
  await confirmDialog(admin, "アドレスを変更する");
  await expect(admin.getByText(/@keio\.jp のアドレスを入力/).first()).toBeVisible();
  await admin.getByLabel("新しいアドレス（@keio.jp）").fill("test-renamed@keio.jp");
  await admin.getByRole("button", { name: "アドレスを変更する" }).click();
  await confirmDialog(admin, "アドレスを変更する");
  await toast(admin, "ログイン用アドレスを変更しました");
  await expect(admin.getByText("test-renamed@keio.jp").first()).toBeVisible();
  expect(sql(`select count(*) from auth.identities where user_id = '${id}' and provider = 'google'`)).toBe("0");
  await member.goto("/mypage");
  await expect(member.getByText("test-renamed@keio.jp").first()).toBeVisible();
});

test("保管期間を過ぎた画像だけを削除し、記録は残す", async () => {
  await admin.goto("/treasury/settings/images");
  await expect(admin.getByText("保管期間を過ぎた画像はありません")).toBeVisible();
  // 領収書だけを5年前の申請にする。送金報告の画像は期間内のまま
  sql("update public.expense_requests set used_on = '2021-06-01' where id in (select request_id from public.expense_receipts)");
  const ledger = sql("select count(*), sum(signed_amount) from public.accounting_transactions");
  await admin.reload();
  await admin.getByRole("button", { name: "1枚をまとめて削除する" }).click();
  await confirmDialog(admin, "削除する");
  await expect(admin.getByText("保管期間を過ぎた画像はありません")).toBeVisible();
  expect(sql("select bucket_id, count(*) from storage.objects group by 1")).toBe("payment-proofs|1");
  expect(sql("select count(*) from public.expense_receipts where purged_at is not null")).toBe("1");
  expect(sql("select count(*), sum(signed_amount) from public.accounting_transactions")).toBe(ledger);

  // 保存されたが登録されなかったファイルは、1日たつと消せる（登録済みのものは対象にならない）
  await expect(admin.getByText("登録されなかったファイルはありません")).toBeVisible();
  sql("insert into storage.objects (bucket_id, name, created_at) values ('receipts', '00000000-0000-4000-8000-000000000001/00000000-0000-4000-8000-0000000000ff/orphan.jpg', now() - interval '2 days')");
  await admin.reload();
  await admin.getByRole("button", { name: "1件をまとめて削除する" }).click();
  await confirmDialog(admin, "削除する");
  await expect(admin.getByText("登録されなかったファイルはありません")).toBeVisible();
  expect(sql("select bucket_id, count(*) from storage.objects group by 1")).toBe("payment-proofs|1");
});

test("前年度より前でバックアップ済みの画像を保存先から外すと、件数が減り、開くと案内が出る（#100）", async () => {
  const count = (n: number) => admin.getByText(`外せる画像 ${n}枚（前年度より前、バックアップ済み）`);
  await admin.goto("/treasury/settings/images");
  await expect(count(0)).toBeVisible();
  // 送金報告の画像（前のテストで残したもの）を、前々年度の最終日の徴収にする。バックアップの前は外せない
  const cm = sql("select id from public.collection_members where report_attachment_path is not null");
  sql(`update public.collection_requests set activity_date = public.fiscal_year_end(public.fiscal_year_of(private.today()) - 2)
       where id = (select collection_request_id from public.collection_members where id = '${cm}')`);
  await admin.reload();
  await expect(count(0)).toBeVisible();
  // 週1回のバックアップが、B2 に送ったことを記録する（scripts/backup-files.sh と同じ関数）
  expect(sql(`select public.mark_images_backed_up(array(select 'payment-proofs/' || report_attachment_path from public.collection_members where id = '${cm}'))`)).toBe("1");
  await admin.reload();
  await expect(count(1)).toBeVisible();
  const ledger = sql("select count(*), sum(signed_amount) from public.accounting_transactions");
  await admin.getByRole("button", { name: "1枚を保存先から外す" }).click();
  await confirmDialog(admin, "保存先から外す");
  await toast(admin, "1枚の画像を保存先から外しました");
  await expect(count(0)).toBeVisible();
  await expect(admin.getByText("保存先から外せる画像はありません")).toBeVisible();
  expect(sql("select count(*) from storage.objects")).toBe("0");
  expect(sql(`select attachment_archived_at is not null from public.collection_members where id = '${cm}'`)).toBe("t");
  expect(sql("select count(*), sum(signed_amount) from public.accounting_transactions")).toBe(ledger);

  // 本人の画面では「控えに保管中」と出て、開くと案内の画面になる（404 にしない）
  await member.goto(`/collections/${cm}`);
  await expect(member.getByText("控えに保管中")).toBeVisible();
  await member.goto(`/files/proof/${cm}`);
  await expect(member).toHaveURL(/\/files\/archived$/);
  await expect(member.getByText("この画像は保存先から外し、バックアップに保管しています。必要なときは管理者に依頼してください。")).toBeVisible();
  // 会計担当者の画面でも同じ
  const request = sql(`select collection_request_id from public.collection_members where id = '${cm}'`);
  await treasurer.goto(`/treasury/collections/${request}`);
  await expect(treasurer.getByText("画像（控えに保管中）")).toBeVisible();
  // 見る権限のない人（ここでは前のテストで利用停止にした会員）には、案内の画面も出さない
  const denied = await other.request.get(`/files/proof/${cm}`, { maxRedirects: 0 });
  expect(denied.headers()["location"] ?? "").not.toContain("/files/archived");
  await admin.goto("/treasury/settings/audit");
  await expect(admin.getByRole("cell", { name: "古い画像を保存先から外す" })).toBeVisible();
});

test("iPhone の幅で横スクロールが出ない", async () => {
  for (const path of ["/", "/notices", "/expenses", "/expenses/new", "/collections", "/mypage", "/mypage/bank", "/notifications", "/privacy", "/files/archived"]) {
    await member.goto(path);
    await expectNoHorizontalScroll(member);
  }
  for (const path of ["", "/notices", "/expenses", "/collections", "/collections/new", "/members", "/reports?mode=year", "/ledger", "/settings", "/settings/audit", "/settings/images", "/settings/errors"]) {
    await admin.goto(`/treasury${path}`);
    await expectNoHorizontalScroll(admin);
  }
});
