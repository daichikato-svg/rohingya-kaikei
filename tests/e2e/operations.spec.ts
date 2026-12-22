import { expect, test, type Page } from "@playwright/test";
import { daysAgo, enrollMfa, openAs, resetDb, sql, thisFiscalYear, todayJst } from "./helpers";

// flow.spec.ts で通らない操作（修正・取り下げ・取消・削除・権限・設定など）を、すべて画面から行う
test.describe.configure({ mode: "serial" });

const ID = { member1: "00000000-0000-4000-8000-000000000001", member2: "00000000-0000-4000-8000-000000000002", treasurer: "00000000-0000-4000-8000-000000000003" };
const DETAIL = /\/[0-9a-f-]{36}$/;
let member: Page, other: Page, treasurer: Page, admin: Page;
const confirmDialog = (p: Page, name: string) => p.getByRole("alertdialog").getByRole("button", { name, exact: true }).click();
const toast = (p: Page, text: string) => expect(p.getByText(text, { exact: true }).first()).toBeVisible();
/** ボタンを押し、確認に答え、成功の通知を待つ */
async function act(p: Page, button: string, message: string, answer = button) {
  await p.getByRole("button", { name: button, exact: true }).click();
  await confirmDialog(p, answer);
  await toast(p, message);
}
async function registerBank(p: Page) {
  await p.goto("/mypage/bank");
  for (const [label, value] of [["金融機関名", "架空銀行"], ["支店名", "三田支店"], ["口座番号", "1234567"], ["口座名義", "カクウ"]]) await p.getByLabel(label).fill(value);
  await p.getByRole("button", { name: "保存する" }).click();
  await p.waitForURL("**/mypage");
}
async function applyExpense(p: Page, amount: string, usedOn = todayJst()) {
  await p.goto("/expenses/new");
  await p.getByLabel("利用日").fill(usedOn);
  await p.getByLabel("申請金額").fill(amount);
  await p.getByRole("button", { name: "申請する" }).click();
  await p.waitForURL(DETAIL);
  // URL が変わっただけでは画面の移動が終わっていないことがあり、続けて別の画面を開くと移動がぶつかる（WebKit）。詳細の画面が出るまで待つ
  await expect(p.getByRole("heading", { name: "申請の詳細" })).toBeVisible();
  return p.url().split("/").pop()!;
}

test.beforeAll(async ({ browser }) => {
  test.setTimeout(120_000);
  await resetDb();
  [member, other, treasurer, admin] = await Promise.all((["member1", "member2", "treasurer", "admin"] as const).map((w) => openAs(browser, w)));
  await enrollMfa(treasurer);
  await enrollMfa(admin);
  await registerBank(member);
});

test("ログイン画面：理由ごとの案内と、アプリ内ブラウザの案内", async ({ browser, page }) => {
  for (const [error, title] of [["domain", "keio.jp のアカウントが必要です"], ["blocked", "このアカウントは利用できません"], ["cancelled", "ログインを中止しました"], ["<script>", "ログインできませんでした"]]) {
    await page.goto(`/login?error=${encodeURIComponent(error)}`);
    await expect(page.getByText(title)).toBeVisible();
  }
  for (const [query, expected] of [["error=access_denied", "cancelled"], ["error=server_error&error_description=keio.jp+only", "domain"], ["code=wrong", "failed"], ["", "failed"]]) {
    await page.goto(`/auth/callback?${query}`);
    await expect(page).toHaveURL(new RegExp(`/login\\?error=${expected}$`));
  }
  // ログインを中止しても、やり直したときに元の画面へ戻れるよう、戻り先を引き継ぐ。戻り先の Cookie は消す
  await page.context().addCookies([{ name: "kaikei_return", value: "/expenses", domain: "localhost", path: "/auth/callback" }]);
  await page.goto("/auth/callback?error=access_denied");
  await expect(page).toHaveURL(/\/login\?error=cancelled&next=%2Fexpenses$/);
  expect((await page.context().cookies("http://localhost:3100/auth/callback")).some((c) => c.name === "kaikei_return")).toBe(false);
  // サイトの外は戻り先にしない
  await page.goto(`/login?next=${encodeURIComponent("//evil.example.com")}`);
  await expect(page.getByText("ログインのあと、開いていた画面に戻ります。")).toHaveCount(0);
  await page.goto("/login");
  // 手元では Google が未設定。英語のエラー画面に飛ばず、その場で知らせる
  await page.getByRole("button", { name: "Googleでログイン" }).click();
  await expect(page.getByText(/Google ログインがまだ設定されていません/)).toBeVisible();

  const line = await (await browser.newContext({ userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Mobile/15E148 Safari Line/15.0.0" })).newPage();
  await line.goto("/login");
  await expect(line.getByRole("link", { name: "Safari・Chrome で開く" })).toHaveAttribute("href", "/login?openExternalBrowser=1");
  await expect(line.getByRole("button", { name: "Googleでログイン" })).toHaveCount(0);
});

test("プロフィールを編集する", async () => {
  await member.goto("/mypage");
  await member.getByLabel("学年").fill("2年");
  await member.getByRole("button", { name: "保存する" }).click();
  await toast(member, "プロフィールを保存しました");
  await treasurer.goto(`/treasury/members/${ID.member1}`);
  await expect(treasurer.getByText("2年", { exact: true })).toBeVisible();
});

test("iPhone の HEIC 写真は JPEG に変換して保存する", async () => {
  await member.goto("/expenses/new");
  await member.getByLabel("利用日").fill(todayJst());
  await member.getByLabel("申請金額").fill("700");
  await member.getByLabel("写真・ファイルから選ぶ").setInputFiles("tests/fixtures/receipt.heic");
  await member.getByRole("button", { name: "申請する" }).click();
  await member.waitForURL(DETAIL, { timeout: 30_000 });
  const image = member.locator('img[src^="/files/receipt/"]');
  await expect.poll(() => image.evaluate((i: HTMLImageElement) => [i.naturalWidth, i.naturalHeight].join("x"))).toBe("1200x800");
  // WebP を書き出せるブラウザは WebP、書き出せないブラウザ（Safari）は JPEG にする
  expect(sql("select mime_type from public.expense_receipts")).toMatch(/^image\/(webp|jpeg)$/);
});

test("下書き → 続きを入力 → 提出 → 修正 → 取り下げ", async () => {
  await member.goto("/expenses/new");
  await member.getByLabel("備考").fill("あとで書く");
  await member.getByRole("button", { name: "下書き保存" }).click();
  await member.waitForURL(DETAIL);
  const id = member.url().split("/").pop()!;
  await treasurer.goto(`/treasury/expenses/${id}`);
  await expect(treasurer.getByText("ページが見つかりません"), "下書きは会計担当者に見えない").toBeVisible();
  await member.getByRole("link", { name: "続きを入力する" }).click();
  await expect(member.getByLabel("備考")).toHaveValue("あとで書く");
  await member.getByLabel("利用日").fill(daysAgo(130)); // 3か月より前
  await member.getByLabel("申請金額").fill("900");
  await member.getByRole("button", { name: "申請する" }).click();
  await toast(member, "申請しました");
  await member.getByRole("link", { name: "内容を修正する" }).click();
  await member.getByLabel("申請金額").fill("950");
  await member.getByRole("button", { name: "修正を保存する" }).click();
  await toast(member, "申請内容を修正しました");
  // 利用日から3か月を過ぎているので、期限超過と表示される
  await treasurer.goto("/treasury/expenses");
  await expect(treasurer.getByText("期限超過")).toBeVisible();
  await act(member, "取り下げる", "取り下げました");
  expect(sql(`select status, requested_amount from public.expense_requests where id = '${id}'`)).toBe("withdrawn|950");
});

test("一覧を絞り込み、申請を削除する", async () => {
  const usedOn = daysAgo(60);
  const id = await applyExpense(other, "333", usedOn);
  await treasurer.goto(`/treasury/expenses?month=${usedOn.slice(0, 7)}&name=太郎`);
  await expect(treasurer.getByText("架空 太郎")).toBeVisible();
  await expect(treasurer.getByText("架空 花子")).toHaveCount(0);
  await treasurer.goto(`/treasury/expenses/${id}`);
  // 口座が未登録の人の申請は承認できない
  await expect(treasurer.getByRole("button", { name: "承認する" })).toBeDisabled();
  await treasurer.getByLabel("削除の理由").fill("重複した申請");
  await treasurer.getByRole("button", { name: "削除する" }).click();
  await confirmDialog(treasurer, "削除する");
  await toast(treasurer, "申請を削除しました");
  await other.goto(`/expenses/${id}`);
  await expect(other.getByText("ページが見つかりません")).toBeVisible();
});

test("古い申請が差し戻されても、ホームに案内が出る", async () => {
  const id = await applyExpense(member, "111");
  await treasurer.goto(`/treasury/expenses/${id}`);
  await treasurer.getByLabel("差し戻しの理由").fill("確認したい");
  await act(treasurer, "差し戻す", "差し戻しました");
  for (const amount of ["201", "202", "203"]) await applyExpense(member, amount);
  await member.goto("/");
  await member.getByRole("link", { name: /差し戻された申請が1件あります/ }).click();
  await member.waitForURL(`**/expenses/${id}`);
  await expect(member.getByText("確認したい").first()).toBeVisible();
});

test("承認額の変更 → 振込 → 振込の取消で振込待ちに戻る", async () => {
  const id = await applyExpense(member, "5000");
  await treasurer.goto(`/treasury/expenses/${id}`);
  await act(treasurer, "承認する", "承認しました");
  await treasurer.getByLabel("新しい承認額").fill("4000");
  await treasurer.getByLabel(/^理由/).fill("計算し直した");
  await act(treasurer, "変更する", "承認額を変更しました");
  await expect(treasurer.getByLabel("振込額"), "変更後の残額に入れ替わる").toHaveValue("4000");
  await act(treasurer, "振込を記録する", "振込を記録しました");
  await expect(treasurer.getByText("振込済み", { exact: true }).first()).toBeVisible();
  await treasurer.goto(`/treasury/ledger/${sql(`select id from public.accounting_transactions where expense_request_id = '${id}'`)}`);
  await treasurer.getByLabel("理由").last().fill("別の人に振り込んだ");
  await act(treasurer, "取り消す", "取引を取り消しました", "取引を取り消す");
  expect(sql(`select status, approved_amount from public.expense_requests where id = '${id}'`)).toBe("approved|4000");
  expect(sql(`select count(*), sum(signed_amount) from public.accounting_transactions where expense_request_id = '${id}'`)).toBe("2|0");
});

test("承認したが振り込んでいない申請は、差し戻しと取消（削除）ができる", async () => {
  const back = await applyExpense(member, "3000");
  await treasurer.goto(`/treasury/expenses/${back}`);
  await act(treasurer, "承認する", "承認しました");
  await treasurer.getByLabel("差し戻しの理由").fill("領収書の日付を確認してください");
  await act(treasurer, "差し戻す", "差し戻しました");
  expect(sql(`select status, approved_amount is null from public.expense_requests where id = '${back}'`)).toBe("returned|t");

  const dup = await applyExpense(member, "3100");
  await treasurer.goto(`/treasury/expenses/${dup}`);
  await act(treasurer, "承認する", "承認しました");
  await treasurer.getByLabel("削除の理由").fill("二重の申請でした");
  await act(treasurer, "削除する", "申請を削除しました");
  await member.goto("/notifications");
  await expect(member.getByText("承認済みの経費申請が取り消されました。理由：二重の申請でした")).toBeVisible();
  await member.goto(`/expenses/${dup}`);
  await expect(member.getByText("3,100")).toHaveCount(0);
});

test("自己承認：記録と通知が残り、設定で禁止できる", async () => {
  await registerBank(treasurer);
  const first = await applyExpense(treasurer, "600");
  const second = await applyExpense(treasurer, "610");
  await treasurer.goto(`/treasury/expenses/${first}`);
  await act(treasurer, "承認する", "承認しました");
  await expect(treasurer.getByText("自己承認", { exact: true }).first()).toBeVisible();
  await admin.goto("/notifications");
  await expect(admin.getByText("自己承認がありました")).toBeVisible();
  await admin.goto("/treasury/settings");
  await admin.getByLabel(/自分の申請を承認することを認める/).uncheck();
  await act(admin, "保存する", "設定を保存しました");
  await treasurer.goto(`/treasury/expenses/${second}`);
  await expect(treasurer.getByText("自分の申請は承認できない設定です。")).toBeVisible();
  await expect(treasurer.getByRole("button", { name: "承認する" })).toBeDisabled();
});

test("徴収：編集 → 未払いに戻す → 確認の取消 → 別の依頼を削除", async () => {
  for (const remit of ["現金で渡す", "まちがい"]) {
    await treasurer.goto("/treasury/collections/new");
    await treasurer.getByLabel("送金先").fill(remit);
    await treasurer.getByLabel("架空 花子").check();
    await act(treasurer, "作成して通知する", "徴収依頼を作成しました");
    await treasurer.waitForURL(DETAIL);
  }
  await act(treasurer, "削除", "徴収依頼を削除しました", "削除する");
  // 削除後の一覧への移動を待つ（待たずに次の画面を開くと、WebKit ではその移動に割り込まれる）
  await treasurer.waitForURL("**/treasury/collections");
  const request = sql("select id from public.collection_requests where deleted_at is null");
  await treasurer.goto(`/treasury/collections/${request}/edit`);
  await treasurer.getByLabel("1人あたりの金額").fill("800");
  await act(treasurer, "更新する", "徴収依頼を更新しました");

  const target = sql(`select id from public.collection_members where collection_request_id = '${request}'`);
  const report = async () => {
    await member.goto(`/collections/${target}`);
    await member.getByLabel("支払い方法").selectOption("cash");
    await act(member, "送金を報告する", "送金を報告しました", "報告する");
  };
  await report();
  await treasurer.goto(`/treasury/collections/${request}`);
  await treasurer.locator("summary", { hasText: "未払いに戻す" }).click();
  await treasurer.getByLabel("理由").fill("受け取っていません");
  await act(treasurer, "未払いに戻す", "未払いに戻しました", "戻す");
  await member.reload();
  await expect(member.getByText("受け取っていません")).toBeVisible();
  await report();
  await treasurer.reload();
  await act(treasurer, "入金を確認した", "入金を確認しました", "記録する");
  // 取り消すと未払いに戻り、もう一度確認できる
  await treasurer.goto(`/treasury/ledger/${sql("select id from public.accounting_transactions where source = 'collection'")}`);
  await treasurer.getByLabel("理由").last().fill("人ちがい");
  await act(treasurer, "取り消す", "取引を取り消しました", "取引を取り消す");
  await treasurer.goto(`/treasury/collections/${request}`);
  await act(treasurer, "入金を確認した", "入金を確認しました", "記録する");
  expect(sql("select count(*), sum(signed_amount) from public.accounting_transactions where collection_member_id is not null")).toBe("3|800");
});

test("手動の支出を登録し、領収書を付ける", async () => {
  await treasurer.goto("/treasury/ledger/new?type=expense");
  await treasurer.getByLabel("詳細名").fill("会場の使用料");
  await treasurer.getByLabel("金額（円）").fill("3000");
  await treasurer.getByRole("button", { name: "登録する" }).click();
  await treasurer.getByRole("alertdialog").getByRole("button", { name: "記録する", exact: true }).click();
  // 登録するとその支出の詳細画面が開き、そのまま領収書を添付できる
  await treasurer.waitForURL(/\/treasury\/ledger\/[0-9a-f-]{36}$/);
  await expect(treasurer.getByText("会場の使用料").first()).toBeVisible();
  await treasurer.getByLabel("写真・ファイルから選ぶ").setInputFiles({ name: "r.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4\n%%EOF\n") });
  await toast(treasurer, "添付しました");
  const href = await treasurer.getByRole("link", { name: "添付した領収書を表示する" }).getAttribute("href");
  expect((await treasurer.request.get(href!)).headers()["content-type"]).toContain("application/pdf");
  expect((await member.request.get(href!)).status()).toBe(404);
});

test("登録のあと「戻る」で入力画面に戻り、同じ内容で登録しても2件目が記録される", async () => {
  const register = async () => {
    await treasurer.getByLabel("詳細名").fill("戻るボタンの確認");
    await treasurer.getByLabel("金額（円）").fill("4321");
    await treasurer.getByRole("button", { name: "登録する" }).click();
    await confirmDialog(treasurer, "記録する");
    await treasurer.waitForURL((u) => !u.pathname.endsWith("/new"));
  };
  await treasurer.goto("/treasury/ledger/new?type=income");
  await register();
  await treasurer.goBack();
  await treasurer.waitForURL("**/treasury/ledger/new?type=income");
  await register();
  // 戻った画面では冪等性キーが作り直され、同じ内容の2件目を二重送信として捨てない
  await expect.poll(() => sql("select count(*) from accounting_transactions where amount = 4321 and direction = 'income'")).toBe("2");
});

test("お知らせを投稿・編集・削除する", async () => {
  await treasurer.goto("/treasury/notices/new");
  await treasurer.getByLabel("タイトル").fill("合宿の連絡");
  await treasurer.getByLabel("本文").fill("<b>本文</b>です");
  await act(treasurer, "投稿する", "お知らせを投稿しました");
  await treasurer.getByRole("link", { name: /合宿の連絡/ }).click();
  await treasurer.getByLabel("タイトル").fill("合宿の連絡（訂正）");
  await act(treasurer, "更新する", "お知らせを更新しました");
  await member.goto("/notices");
  await member.getByRole("link", { name: /合宿の連絡（訂正）/ }).click();
  await expect(member.getByText("<b>本文</b>です"), "HTML として解釈されない").toBeVisible();
  await treasurer.getByRole("link", { name: /合宿の連絡（訂正）/ }).click();
  await act(treasurer, "削除", "お知らせを削除しました", "削除する");
  await member.goto("/notices");
  await expect(member.getByText("合宿の連絡（訂正）")).toHaveCount(0);
});

test("区分の名前を変えて無効にし、会計年度の開始月を変える", async () => {
  await admin.goto("/treasury/settings");
  await admin.locator("summary", { hasText: "SAL" }).click();
  const open = admin.locator("details[open]");
  await open.getByLabel("名前").fill("SAL（旧）");
  await open.getByLabel(/^有効/).uncheck();
  await open.getByRole("button", { name: "更新する" }).click();
  await toast(admin, "区分を更新しました");
  await admin.getByLabel("会計年度の開始月").selectOption("10");
  await act(admin, "保存する", "設定を保存しました");
  // 開始月の変更は、今の年度の次の年度から適用される
  const fy = thisFiscalYear();
  expect(sql(`select public.fiscal_year_start(${fy}), public.fiscal_year_start(${fy + 1})`)).toBe(`${fy}-04-01|${fy + 1}-10-01`);
  await admin.goto("/treasury/ledger/new?type=income");
  await expect(admin.getByLabel("区分").locator("option", { hasText: "SAL" })).toHaveCount(0);
});

test("会員：通知先の修正、権限の変更、停止と再開、退会", async () => {
  await treasurer.goto(`/treasury/members/${ID.member1}`);
  await treasurer.getByLabel("新しい通知先").fill("new-address@example.com");
  await act(treasurer, "通知先を変更する", "通知先を変更しました");
  await member.goto("/mypage");
  await act(member, "ログイン用アドレスに戻す", "通知先をログイン用アドレスに戻しました", "戻す");

  // 振込待ちの経費がある会員は退会にできない
  await treasurer.getByRole("button", { name: "退会処理をする" }).click();
  await confirmDialog(treasurer, "退会処理をする");
  await expect(treasurer.getByText(/振込待ち/).first()).toBeVisible();

  await admin.goto(`/treasury/members/${ID.member2}`);
  await admin.getByLabel("権限").selectOption("treasurer");
  await act(admin, "権限を変更する", "権限を変更しました");
  await other.goto("/treasury");
  await expect(other, "任命されたら、まず認証アプリの登録を求める").toHaveURL(/\/mypage\/mfa$/);
  await admin.getByLabel("権限").selectOption("member");
  await act(admin, "権限を変更する", "権限を変更しました");

  await registerBank(other);
  await treasurer.goto(`/treasury/members/${ID.member2}`);
  await act(treasurer, "利用を停止する", "利用を停止しました");
  await act(treasurer, "利用を再開する", "利用を再開しました");
  expect(Number(sql(`select count(*) from public.notifications where user_id = '${ID.member2}'`)), "退会の前には通知がある").toBeGreaterThan(0);
  await act(treasurer, "退会処理をする", "退会処理をしました");
  expect(sql(`select status, (select count(*) from public.bank_accounts b where b.user_id = p.id) from public.profiles p where id = '${ID.member2}'`)).toBe("withdrawn|0");
  expect(sql(`select count(*) from public.notifications where user_id = '${ID.member2}'`), "退会したら通知を消す").toBe("0");
});

test("会計担当者は管理者の通知先を直せず、送れなかったメールを確かめられる", async () => {
  await treasurer.goto("/treasury/members/00000000-0000-4000-8000-000000000004");
  await expect(treasurer.getByText("会計担当者と管理者の通知先を直せるのは管理者だけです。")).toBeVisible();
  await expect(treasurer.getByLabel("新しい通知先")).toHaveCount(0);

  sql(`insert into public.email_outbox (user_id, to_address, template, payload, status, attempts, last_error)
       values ('${ID.member1}', 'typo-addr@example.com', 'x', '{"name": "架空 花子", "title": "経費申請が差し戻されました"}', 'failed', 5, '550 <typo-addr@example.com> rejected')`);
  await treasurer.goto("/treasury/settings");
  await treasurer.getByRole("link", { name: "送れなかったメールを見る" }).click();
  await expect(treasurer.getByRole("cell", { name: "架空 花子" })).toBeVisible();
  await expect(treasurer.getByText("550 <（アドレス）> rejected")).toBeVisible();
  expect(await treasurer.content()).not.toContain("typo-addr");
  // 会員名から、通知先を直す会員の画面へ移れる
  await treasurer.getByRole("link", { name: "架空 花子" }).click();
  await treasurer.waitForURL(`**/treasury/members/${ID.member1}`);
  await expect(treasurer.getByLabel("新しい通知先")).toBeVisible();
});

test("管理者は、想定外のエラーの記録を見て、確認済みにできる", async () => {
  // サーバーが記録したのと同じ形の行を、DB 関数で用意する（service_role の代わりに postgres で呼ぶ）
  sql(`select public.record_app_error('e2e.save', 'TypeError', 'ECONNRESET');
       select public.record_app_error('e2e.save', 'TypeError', 'ECONNRESET');
       select public.record_app_error('request.render', 'Error', null, '/treasury/e2e/[id]?q=x', '2468013579');`);
  // 会計担当者は、設定から開けず、直接開いても見られない
  await treasurer.goto("/treasury/settings");
  await expect(treasurer.getByRole("link", { name: "エラーの記録" })).toHaveCount(0);
  await treasurer.goto("/treasury/settings/errors");
  await expect(treasurer.getByText("e2e.save")).toHaveCount(0);

  await admin.goto("/treasury/settings");
  await admin.getByRole("link", { name: "エラーの記録" }).click();
  await admin.waitForURL("**/treasury/settings/errors");
  const saved = admin.getByRole("row").filter({ hasText: "e2e.save" });
  await expect(saved).toContainText("ECONNRESET");
  const rendered = admin.getByRole("row").filter({ hasText: "request.render" });
  await expect(rendered).toContainText("/treasury/e2e/[id]");
  await expect(rendered).toContainText("2468013579");
  expect(await admin.content()).not.toContain("q=x");

  // 1行ずつ確認済みにできる
  await saved.getByRole("button", { name: "確認済みにする", exact: true }).click();
  await toast(admin, "1種類のエラーを確認済みにしました");
  await expect(saved.getByText("確認済み", { exact: true })).toBeVisible();
  // まとめて確認済みにできる
  // ほかのテストの途中で記録されたエラーも含めて、まとめて確認済みにする
  await admin.getByRole("button", { name: "すべて確認済みにする", exact: true }).click();
  await confirmDialog(admin, "確認済みにする");
  await expect(admin.getByText("確認していないエラーはありません。")).toBeVisible();
  await expect(admin.getByRole("button", { name: "確認済みにする", exact: true })).toHaveCount(0);

  await admin.goto("/treasury/settings/audit");
  await expect(admin.getByRole("cell", { name: "エラーの記録を確認済みにする" }).first()).toBeVisible();
});

test("管理者が1人のときは注意を出し、最後の管理者は外せず、会員の画面から管理者を増やせる", async () => {
  const shortage = (p: Page) => p.getByText("管理者が1人です", { exact: true });
  await treasurer.goto("/treasury");
  await expect(shortage(treasurer)).toBeVisible();
  await expect(treasurer.getByText("管理者に、もう1人指定するよう頼んでください。", { exact: false })).toBeVisible();
  await admin.goto("/treasury/members");
  await expect(shortage(admin)).toBeVisible();

  // 最後の管理者は、権限を下げる・停止・退会の操作を出さない（DB でも止める。pgTAP で確認）
  await admin.goto("/treasury/members/00000000-0000-4000-8000-000000000004");
  await expect(admin.getByText("最後の管理者なので、権限を変えられません。先に別の会員を管理者に指定してください。")).toBeVisible();
  await expect(admin.getByLabel("権限")).toHaveCount(0);
  await expect(admin.getByRole("button", { name: "利用を停止する" })).toHaveCount(0);
  await expect(admin.getByRole("button", { name: "退会処理をする" })).toHaveCount(0);

  // 会員の画面から1回で管理者に指定できる。2人になれば注意は消える
  await admin.goto(`/treasury/members/${ID.treasurer}`);
  await act(admin, "管理者に指定する", "権限を変更しました");
  expect(sql(`select role from public.user_roles where user_id = '${ID.treasurer}'`)).toBe("admin");
  await admin.goto("/treasury");
  await expect(shortage(admin)).toHaveCount(0);
  await admin.goto(`/treasury/members/${ID.treasurer}`);
  await expect(admin.getByRole("button", { name: "管理者に指定する" })).toHaveCount(0);

  // 次のテストのために会計担当者に戻す
  await admin.getByLabel("権限").selectOption("treasurer");
  await act(admin, "権限を変更する", "権限を変更しました");
  expect(sql(`select role from public.user_roles where user_id = '${ID.treasurer}'`)).toBe("treasurer");
});

test("ログアウトすると、戻っても見られない", async () => {
  await member.goto("/mypage");
  await member.getByRole("button", { name: "ログアウト" }).click();
  await member.waitForURL("**/login");
  await member.goto("/expenses");
  await expect(member).toHaveURL(/\/login\?next=%2Fexpenses$/);
});

// 会計担当者の認証アプリを外すので、最後に行う
test("管理者が、スマホをなくした会員の認証アプリの登録を解除する", async () => {
  await admin.goto(`/treasury/members/${ID.treasurer}`);
  await act(admin, "登録を解除する", "認証アプリの登録を解除しました。本人に知らせました");
  expect(sql(`select count(*) from auth.mfa_factors where user_id = '${ID.treasurer}'`)).toBe("0");
  expect(sql(`select count(*) from public.audit_logs where action = 'mfa.reset' and target_id = '${ID.treasurer}'`)).toBe("1");
  await expect.poll(() => sql("select count(*) from public.email_outbox where template = 'mfa_removed'")).toBe("1");
  await admin.goto(`/treasury/members/${ID.treasurer}`);
  await expect(admin.getByRole("button", { name: "登録を解除する" })).toHaveCount(0);
});
