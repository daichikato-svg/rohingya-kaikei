import { expect, type Browser, type Page } from "@playwright/test";
import sharp from "sharp";
import { enrollMfa, openAs, resetDb, sql, thisFiscalYear, todayJst } from "./helpers";

// 画面の目視確認（tests/screenshots）とアクセシビリティの検査（a11y.spec.ts）で使う、データのある状態。
// DB を seed に戻し、架空の会員を足して、申請・徴収・収入・お知らせを画面から作る。どれも架空のデータ

const confirmDialog = (p: Page, name: string) => p.getByRole("alertdialog").getByRole("button", { name, exact: true }).click();
const toast = (p: Page, text: string) => expect(p.getByText(text, { exact: true }).first()).toBeVisible();
const DETAIL = /\/[0-9a-f-]{36}$/;

/** seed の4人に加えて、一覧が長いときの見た目を確かめるための架空の会員を足す */
function addMembers(count: number) {
  sql(`do $$
declare i int;
begin
  for i in 1..${count} loop
    insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data,
      created_at, updated_at, confirmation_token, recovery_token, email_change_token_new, email_change)
    values ('00000000-0000-0000-0000-000000000000', ('00000000-0000-4000-8000-1000000000' || lpad(i::text, 2, '0'))::uuid, 'authenticated', 'authenticated',
      'test-extra' || i || '@keio.jp', '', now(), '{"provider":"email","providers":["email"]}',
      jsonb_build_object('full_name', '架空 会員' || lpad(i::text, 2, '0')), now(), now(), '', '', '', '');
  end loop;
end $$;`);
}

async function applyExpense(p: Page, fields: { project: string; content: string; amount: string; receipt?: Buffer }) {
  await p.goto("/expenses/new");
  // プロジェクト名と内容の欄は「その他の経費」のときに出る
  await p.getByLabel("申請区分").selectOption({ label: "その他の経費" });
  await p.getByLabel("利用日").fill(todayJst());
  await p.getByLabel("プロジェクト名").fill(fields.project);
  await p.getByLabel("内容").fill(fields.content);
  await p.getByLabel("申請金額").fill(fields.amount);
  if (fields.receipt) await p.getByLabel("写真・ファイルから選ぶ").setInputFiles({ name: "領収書.png", mimeType: "image/png", buffer: fields.receipt });
  await p.getByRole("button", { name: "申請する" }).click();
  await p.waitForURL(DETAIL);
  await expect(p.getByRole("heading", { name: "申請の詳細" })).toBeVisible();
  return p.url().split("/").pop()!;
}

export type SampleData = {
  member: Page; other: Page; treasurer: Page; admin: Page;
  /** 会員の画面（member1 で開く） */
  memberPaths: string[];
  /** 会計管理の画面（管理者で開く。管理者だけの設定画面も含む） */
  treasuryPaths: string[];
};

export async function buildSampleData(browser: Browser): Promise<SampleData> {
  await resetDb();
  addMembers(16);
  // 画面で写っているか見分けられるよう、白地に色の帯を入れた領収書の代わりの画像にする
  const stripes = Array.from({ length: 8 }, (_, i) => `<rect x="120" y="${200 + i * 150}" width="${960 - (i % 3) * 200}" height="60" fill="${i % 2 ? "#2a6" : "#36c"}"/>`).join("");
  const receipt = await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="1600"><rect width="1200" height="1600" fill="#fff"/>${stripes}</svg>`)).png().toBuffer();
  const [member, other, treasurer, admin] = await Promise.all((["member1", "member2", "treasurer", "admin"] as const).map((w) => openAs(browser, w)));
  await enrollMfa(treasurer);
  await enrollMfa(admin);

  // 口座
  await member.goto("/mypage/bank");
  for (const [label, value] of [["金融機関名", "架空銀行"], ["支店名", "三田支店"], ["口座番号", "7654321"], ["口座名義", "カクウ ハナコ"]]) await member.getByLabel(label).fill(value);
  await member.getByRole("button", { name: "保存する" }).click();
  await member.waitForURL("**/mypage");

  // 経費：振込済み（差し戻し → 再提出 → 減額して承認 → 振込）
  const paid = await applyExpense(member, { project: "三田祭", content: "材料費", amount: "8,680", receipt });
  await treasurer.goto(`/treasury/expenses/${paid}`);
  await treasurer.getByRole("button", { name: "確認中にする" }).click();
  await toast(treasurer, "確認中にしました");
  await treasurer.getByLabel("差し戻しの理由").fill("内訳を書いてください");
  await treasurer.getByRole("button", { name: "差し戻す" }).click();
  await confirmDialog(treasurer, "差し戻す");
  await toast(treasurer, "差し戻しました");
  await member.goto(`/expenses/${paid}/edit`);
  await member.getByLabel("内容").fill("材料費（木材・塗料）");
  await member.getByRole("button", { name: "再提出する" }).click();
  await member.waitForURL(DETAIL);
  await treasurer.reload();
  // 減額の理由の欄は、承認額を減らして一度送ると出る（flow.spec.ts と同じ手順）
  await treasurer.getByLabel("承認額").fill("8000");
  await treasurer.getByRole("button", { name: "承認する" }).click();
  await confirmDialog(treasurer, "承認する");
  await expect(treasurer.getByText("減額する理由を入力してください")).toBeVisible();
  await treasurer.getByLabel("減額の理由").fill("対象外の品を除く");
  await treasurer.getByRole("button", { name: "承認する" }).click();
  await confirmDialog(treasurer, "承認する");
  await toast(treasurer, "承認しました");
  await treasurer.getByLabel("振込額").fill("8000");
  await treasurer.getByRole("button", { name: "振込を記録する" }).click();
  await confirmDialog(treasurer, "振込を記録する");
  await expect(treasurer.getByText("振込済み", { exact: true }).first()).toBeVisible();

  // 経費：差し戻し中（会員の修正画面を見るため）と、申請済み（会計担当者の審査画面を見るため）
  const rejected = await applyExpense(member, { project: "新歓合宿", content: "交通費（バス）", amount: "12,400" });
  await treasurer.goto(`/treasury/expenses/${rejected}`);
  await treasurer.getByRole("button", { name: "確認中にする" }).click();
  await toast(treasurer, "確認中にしました");
  await treasurer.getByLabel("差し戻しの理由").fill("領収書を添付してください");
  await treasurer.getByRole("button", { name: "差し戻す" }).click();
  await confirmDialog(treasurer, "差し戻す");
  await toast(treasurer, "差し戻しました");
  const open = await applyExpense(other, { project: "館林訪問", content: "文房具（模造紙・ペン）", amount: "1,980", receipt });
  await applyExpense(member, { project: "勉強会", content: "資料の印刷代", amount: "640" });

  // 徴収：全員に依頼 → 1人が送金報告 → 入金確認
  await treasurer.goto("/treasury/collections/new");
  await treasurer.getByLabel("徴収日（活動日）").fill(todayJst());
  await treasurer.getByLabel("送金先").fill("PayPay ID: kaikei-test");
  await treasurer.getByRole("button", { name: "全員選択" }).click();
  await treasurer.getByRole("button", { name: "作成して通知する" }).click();
  await confirmDialog(treasurer, "作成して通知する");
  await treasurer.waitForURL(DETAIL);
  const collection = treasurer.url().split("/").pop()!;
  const cm = sql(`select id from public.collection_members where collection_request_id = '${collection}' and user_id = '00000000-0000-4000-8000-000000000001'`);
  await member.goto(`/collections/${cm}`);
  await member.getByLabel("写真・ファイルから選ぶ").setInputFiles({ name: "shot.png", mimeType: "image/png", buffer: receipt });
  await toast(member, "添付しました");
  await member.getByLabel("支払い方法").selectOption("app");
  await member.getByRole("button", { name: "送金を報告する" }).click();
  await confirmDialog(member, "報告する");
  await expect(member.getByText("送金報告済み（未確認）")).toBeVisible();
  await treasurer.reload();
  await treasurer.getByRole("button", { name: "入金を確認した" }).first().click();
  await confirmDialog(treasurer, "記録する");
  await toast(treasurer, "入金を確認しました");

  // 期首残高・収入・手動の支出
  await treasurer.goto("/treasury/settings");
  await treasurer.getByLabel("金額（円）").fill("100000");
  await treasurer.getByRole("button", { name: "期首残高を登録する" }).click();
  await confirmDialog(treasurer, "期首残高を登録する");
  await toast(treasurer, `${thisFiscalYear()}年度の期首残高を登録しました`);
  await treasurer.goto("/treasury/ledger/new?type=income");
  await treasurer.getByLabel("詳細名").fill("模擬店の売上");
  await treasurer.getByLabel("金額（円）").fill("30000");
  await treasurer.getByRole("button", { name: "登録する" }).click();
  await treasurer.getByRole("alertdialog").getByRole("button", { name: "記録する", exact: true }).click();
  await treasurer.waitForURL("**/treasury/ledger");
  await treasurer.goto("/treasury/ledger/new?type=expense");
  await treasurer.getByLabel("詳細名").fill("会場の使用料");
  await treasurer.getByLabel("金額（円）").fill("3000");
  await treasurer.getByRole("button", { name: "登録する" }).click();
  await treasurer.getByRole("alertdialog").getByRole("button", { name: "記録する", exact: true }).click();
  await treasurer.waitForURL(DETAIL);
  const ledgerEntry = treasurer.url().split("/").pop()!;

  // お知らせ（重要と通常）
  for (const [title, body, important] of [["合宿の精算について", "今月中に経費を申請してください。\n領収書の写真も忘れずに添付してください。", true], ["新歓の連絡", "4月の新歓の集合場所は、三田キャンパスの南校舎前です。", false]] as const) {
    await treasurer.goto("/treasury/notices/new");
    await treasurer.getByLabel("タイトル").fill(title);
    await treasurer.getByLabel("本文").fill(body);
    if (important) await treasurer.getByLabel(/重要なお知らせにする/).check();
    await treasurer.getByRole("button", { name: "投稿する" }).click();
    await confirmDialog(treasurer, "投稿する");
    await toast(treasurer, "お知らせを投稿しました");
  }
  const notice = sql("select id from public.notices order by created_at desc limit 1");

  return {
    member, other, treasurer, admin,
    memberPaths: [
      "/", "/notices", `/notices/${notice}`, "/expenses", "/expenses/new", `/expenses/${paid}`, `/expenses/${rejected}`, `/expenses/${rejected}/edit`,
      "/collections", `/collections/${cm}`, "/notifications", "/mypage", "/mypage/bank", "/mypage/mfa", "/privacy", "/files/archived",
    ],
    treasuryPaths: [
      "/treasury", "/treasury/notices", `/treasury/notices/${notice}`, "/treasury/notices/new", "/treasury/expenses", `/treasury/expenses/${open}`, `/treasury/expenses/${paid}`,
      "/treasury/collections", "/treasury/collections/new", `/treasury/collections/${collection}`, `/treasury/collections/${collection}/edit`,
      "/treasury/ledger", "/treasury/ledger/new?type=income", "/treasury/ledger/new?type=expense", `/treasury/ledger/${ledgerEntry}`,
      "/treasury/members", "/treasury/members/00000000-0000-4000-8000-000000000001", "/treasury/reports", "/treasury/reports?mode=year",
      "/treasury/settings", "/treasury/settings/audit", "/treasury/settings/images", "/treasury/settings/mail",
    ],
  };
}
