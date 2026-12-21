import { expect, test, type Page } from "@playwright/test";
import { anonClient, apiAs, clearMails, enrollMfa, listMails, mailText, openAs, resetDb, sql, todayJst, totp } from "./helpers";

// 画面の流れ（flow.spec.ts）では確かめにくい、登録の拒否・APIの直接呼び出し・同時実行・メールを確かめる
test.describe.configure({ mode: "serial" });

const MEMBER1 = "00000000-0000-4000-8000-000000000001";
const MEMBER2 = "00000000-0000-4000-8000-000000000002";
let member: Page, treasurer: Page, secret: string;
const confirmDialog = (p: Page, name: string) => p.getByRole("alertdialog").getByRole("button", { name, exact: true }).click();

test.beforeAll(async ({ browser }) => {
  test.setTimeout(120_000);
  await resetDb();
  await clearMails();
  [member, treasurer] = await Promise.all([openAs(browser, "member1"), openAs(browser, "treasurer")]);
});

test("keio.jp 以外と、確認されていないメールは登録できない", async () => {
  const cases = [["someone@gmail.com", "keio.jp"], ["someone@keio.jp.example.com", "keio.jp"], ["someone@a.keio.jp", "keio.jp"], ["unverified@keio.jp", "確認済みの Google アカウントが必要です"]];
  for (const [email, message] of cases) {
    const { data, error } = await anonClient().auth.signUp({ email, password: "local-test-only" });
    expect(error?.message, email).toContain(message);
    expect(data.user, email).toBeNull();
  }
  expect(sql("select count(*) from auth.users")).toBe("4");
});

test("画面を通さずに API を呼んでも、権限のない操作はできない", async () => {
  const api = await apiAs(member);
  expect((await api.from("user_roles").update({ role: "admin" }).eq("user_id", MEMBER1)).error?.code).toBe("42501");
  expect((await api.from("accounting_transactions").select("id")).data).toEqual([]);
  expect((await api.from("bank_accounts").select("ciphertext")).error?.code).toBe("42501");
  expect((await api.rpc("set_member_role", { p_user: MEMBER1, p_role: "admin" })).error).not.toBeNull();
  expect((await api.rpc("report_summary", { p_from_month: "2026-04-01", p_to_month: "2026-04-01", p_basis: "cash" })).error).not.toBeNull();
  expect((await api.storage.from("receipts").upload(`${MEMBER1}/x/y.png`, new Blob(["x"], { type: "image/png" }))).error).not.toBeNull();
  expect((await anonClient().from("profiles").select("id")).error?.code).toBe("42501");
  // 自分で決めたトークンで通知先の変更を登録し、メールを受け取らずに確認することはできない
  const forged = await api.rpc("request_notify_email_change", { p_actor: MEMBER1, p_email: "someone-else@example.com", p_token_hash: "a".repeat(64) });
  expect(forged.error).not.toBeNull();
  expect(sql("select count(*) from public.notify_email_changes")).toBe("0");
  // 会計担当者でも、認証アプリで確認する前（aal1）は会計データを読めない
  const aal1 = await apiAs(treasurer);
  expect((await aal1.rpc("report_summary", { p_from_month: "2026-04-01", p_to_month: "2026-04-01", p_basis: "cash" })).error).not.toBeNull();
  expect((await aal1.from("profiles").select("id")).data).toHaveLength(1);
});

test("外部のページからログアウト用の URL を開かせても、ログアウトされない", async () => {
  await member.goto("/auth/signout?reason=blocked");
  await expect(member).toHaveURL("http://localhost:3100/");
  await member.goto("/mypage");
  await expect(member).toHaveURL("http://localhost:3100/mypage");
});

test("PDF に見せかけたファイルは拒否する", async () => {
  await member.goto("/expenses/new");
  await member.getByLabel("利用日").fill(todayJst());
  await member.getByLabel("申請金額").fill("1200");
  await member.getByLabel("写真・ファイルから選ぶ").setInputFiles({ name: "x.pdf", mimeType: "application/pdf", buffer: Buffer.from("<script>alert(1)</script>") });
  await member.getByRole("button", { name: "申請する" }).click();
  await expect(member.getByText("画像（JPEG・PNG・WebP）か PDF を選んでください")).toBeVisible();
  expect(sql("select (select count(*) from public.expense_receipts), (select count(*) from storage.objects)")).toBe("0|0");
  await member.getByRole("button", { name: "x.pdfを外す" }).click();
  await member.getByRole("button", { name: "申請する" }).click();
  await member.waitForURL(/\/expenses\/[0-9a-f-]{36}$/);
});

test("同時に10回送っても、振込と入金は1回しか計上されない", async () => {
  secret = await enrollMfa(treasurer);
  await member.goto("/mypage/bank");
  for (const [label, value] of [["金融機関名", "架空銀行"], ["支店名", "三田支店"], ["口座番号", "7654321"], ["口座名義", "カクウ ハナコ"]]) await member.getByLabel(label).fill(value);
  await member.getByRole("button", { name: "保存する" }).click();
  await member.waitForURL("**/mypage");

  const api = await apiAs(treasurer);
  const request = sql("select id from public.expense_requests where status = 'submitted'");
  expect((await api.rpc("approve_expense", { p_id: request, p_amount: 1200, p_reason: null, p_revision: 1 })).error).toBeNull();
  // 1回ごとに違うキーを使い、キーの重複ではなく承認額の確認で止まることを確かめる
  const payments = await Promise.all(Array.from({ length: 10 }, (_, i) => api.rpc("record_expense_payment", { p_id: request, p_paid_on: todayJst(), p_amount: 1200, p_key: `concurrent-key-${i}` })));
  expect(payments.filter((r) => !r.error)).toHaveLength(1);

  const purpose = sql("select id from public.categories where kind = 'collection_purpose' limit 1");
  const created = await api.rpc("create_collection", { p_purpose: purpose, p_date: todayJst(), p_amount: 500, p_remit_to: "現金", p_note: null, p_users: [MEMBER2], p_key: "concurrent-collection" });
  expect(created.error).toBeNull();
  const target = sql("select id from public.collection_members");
  await Promise.all(Array.from({ length: 10 }, () => api.rpc("confirm_collection_payment", { p_id: target })));
  expect(sql("select source, count(*), sum(signed_amount) from public.accounting_transactions group by 1 order by 1")).toBe("collection|1|500\nexpense_payment|1|1200");

  // 同じキー（同じ画面からの二重送信）を同時に10回送っても、収入と徴収依頼は1つだけ。どれも同じ記録を返す
  const income = sql("select id from public.categories where kind = 'income' order by sort_order limit 1");
  const incomes = await Promise.all(Array.from({ length: 10 }, () => api.rpc("create_manual_entry", { p_direction: "income", p_category: income, p_title: "同時送信", p_date: todayJst(), p_amount: 3000, p_note: null, p_key: "concurrent-income" })));
  expect(incomes.filter((r) => r.error)).toHaveLength(0);
  expect(new Set(incomes.map((r) => r.data)).size).toBe(1);
  const collections = await Promise.all(Array.from({ length: 10 }, () => api.rpc("create_collection", { p_purpose: purpose, p_date: todayJst(), p_amount: 500, p_remit_to: "現金", p_note: null, p_users: [MEMBER2], p_key: "concurrent-collection-2" })));
  expect(collections.filter((r) => r.error)).toHaveLength(0);
  expect(new Set(collections.map((r) => r.data)).size).toBe(1);
  expect(sql("select count(*) from public.collection_requests where idempotency_key = 'concurrent-collection-2'")).toBe("1");
  // 同じ取引を同時に10回取り消しても、取消は1回だけ
  const txn = sql("select id from public.accounting_transactions where source = 'manual_income'");
  const reversals = await Promise.all(Array.from({ length: 10 }, () => api.rpc("reverse_transaction", { p_id: txn, p_reason: "同時の取消" })));
  expect(reversals.filter((r) => !r.error)).toHaveLength(1);
  expect(sql("select source, count(*), sum(signed_amount) from public.accounting_transactions group by 1 order by 1")).toBe("manual_income|1|3000\ncollection|1|500\nexpense_payment|1|1200\nreversal|1|-3000");
});

test("口座番号は DB にも操作履歴にも平文で残らない", async () => {
  expect(sql("select count(*) from public.bank_accounts")).toBe("1");
  for (const table of ["public.bank_accounts", "public.audit_logs", "public.email_outbox", "public.notifications"]) {
    expect(sql(`select count(*) from ${table} t where t::text like '%7654321%'`), table).toBe("0");
  }
});

test("通知先の変更：確認メールのリンクを開くと切り替わり、元のアドレスにも届く", async ({ browser }) => {
  await clearMails();
  await member.goto("/mypage");
  await member.getByLabel("新しい通知先").fill("new-address@example.com");
  await member.getByRole("button", { name: "確認メールを送る" }).click();
  const received = async (to: string) => (await listMails()).filter((m) => m.To.some((t) => t.Address === to));
  await expect.poll(async () => (await received("new-address@example.com")).length).toBe(1);
  const [mail] = await received("new-address@example.com");
  expect(mail.Subject).toContain("[開発環境]");
  const link = (await mailText(mail.ID)).match(/http:\/\/localhost:3100\/notify-email\?token=\S+/)![0];
  const notify = () => sql(`select coalesce(notify_email, '') from public.profiles where id = '${MEMBER1}'`);

  // ログインしていない端末で開く。開いただけでは切り替わらない
  const phone = await (await browser.newContext()).newPage();
  await phone.goto(link);
  await expect(phone.getByRole("button", { name: "このアドレスで受け取る" })).toBeVisible();
  expect(notify()).toBe("");
  await phone.getByRole("button", { name: "このアドレスで受け取る" }).click();
  await phone.waitForURL("**/login");
  await expect(phone.getByText("通知先を変更しました")).toBeVisible();
  expect(notify()).toBe("new-address@example.com");
  await expect.poll(async () => (await received("test-member1@keio.jp")).filter((m) => m.Subject.includes("通知先")).length).toBe(1);

  await phone.goto(link);
  await phone.getByRole("button", { name: "このアドレスで受け取る" }).click();
  await expect(phone.getByText(/すでに使われています/)).toBeVisible();
});

test("認証コードを入れ直すと投稿が続き、許可したアドレスにだけメールが届く", async () => {
  test.setTimeout(90_000);
  await clearMails();
  await treasurer.goto("/treasury/notices/new");
  await treasurer.context().clearCookies({ name: "kaikei_mfa" });
  await treasurer.getByLabel("タイトル").fill("合宿の精算について");
  await treasurer.getByLabel("本文").fill("今月中に申請してください。");
  await treasurer.getByLabel(/重要なお知らせにする/).check();
  await treasurer.getByRole("button", { name: "投稿する" }).click();
  await confirmDialog(treasurer, "投稿する");
  await expect(treasurer.getByText("認証コードの入力")).toBeVisible();
  // 同じコードは2回使えないので、次の30秒まで待つ
  await treasurer.waitForTimeout(31_000 - (Date.now() % 30_000));
  await treasurer.getByRole("textbox", { name: "認証コード" }).fill(totp(secret));
  await treasurer.getByRole("button", { name: "確認する" }).click();
  await treasurer.waitForURL("**/treasury/notices");
  await expect(treasurer.getByText("合宿の精算について")).toBeVisible();

  await expect.poll(() => sql("select count(*) from public.email_outbox where status in ('pending', 'sending')")).toBe("0");
  expect((await listMails()).map((m) => m.To[0].Address)).toEqual(["new-address@example.com"]);
  await member.goto("/");
  await expect(member.getByText("合宿の精算について")).toBeVisible();
});

test("認証コードを入れる前に通知から会計管理画面を開くと、コードの入力後にそのページへ戻る", async ({ browser }) => {
  test.setTimeout(90_000);
  // 新しくログインした直後（aal1）の会計担当者。通知は会員画面の一覧から開く
  const fresh = await openAs(browser, "treasurer");
  sql(`insert into public.notifications (user_id, type, title, body, link)
       select id, 'test', '会員の確認のお願い', '会員一覧を確認してください', '/treasury/members' from public.profiles where login_email = 'test-treasurer@keio.jp'`);
  await fresh.goto("/notifications");
  await fresh.getByRole("link", { name: /会員の確認のお願い/ }).click();
  await fresh.waitForURL("**/mfa?next=%2Ftreasury%2Fmembers");
  await fresh.waitForTimeout(31_000 - (Date.now() % 30_000));
  await fresh.getByRole("textbox", { name: "認証コード" }).fill(totp(secret));
  await fresh.getByRole("button", { name: "確認する" }).click();
  await fresh.waitForURL("**/treasury/members");
  await fresh.context().close();
});
