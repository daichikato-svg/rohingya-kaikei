import { expect, it } from "vitest";
import { auditLabel, auditTable, auditTargetHref } from "@/lib/labels";

const id = "0b6f5c1e-0000-4000-8000-000000000001";

it("操作履歴の対象は、開ける画面があればリンクにする", () => {
  expect(auditTargetHref("expense_requests", id)).toBe(`/treasury/expenses/${id}`);
  expect(auditTargetHref("collection_requests", id)).toBe(`/treasury/collections/${id}`);
  expect(auditTargetHref("accounting_transactions", id)).toBe(`/treasury/ledger/${id}`);
  expect(auditTargetHref("notices", id)).toBe(`/treasury/notices/${id}`);
  // 口座情報と権限は、会員の ID が対象
  for (const t of ["profiles", "bank_accounts", "user_roles"]) expect(auditTargetHref(t, id), t).toBe(`/treasury/members/${id}`);
});

it("開ける画面がない・ID の形が違うときはリンクにしない", () => {
  expect(auditTargetHref("app_settings", "1")).toBeNull();
  expect(auditTargetHref("storage", id)).toBeNull();
  expect(auditTargetHref("expense_requests", "../../mypage")).toBeNull();
  expect(auditTargetHref("expense_requests", `${id}/edit`)).toBeNull();
  expect(auditTargetHref("expense_requests", null)).toBeNull();
  expect(auditTargetHref(null, id)).toBeNull();
  expect(auditTargetHref("constructor", id)).toBeNull();
});

it("操作履歴に出てくる対象には、画面の言葉がある", () => {
  for (const t of ["accounting_transactions", "app_settings", "bank_accounts", "categories", "collection_members", "collection_requests", "expense_requests", "fiscal_year_rules", "notices", "opening_balances", "profiles", "storage", "user_roles"]) {
    expect(auditTable[t], t).toBeTruthy();
  }
});

it("古い画像を外した操作（#100）には、操作履歴の言葉がある", () => {
  expect(auditLabel["images.archive"]).toBe("古い画像を保存先から外す");
});

it("エラーの記録を確認済みにした操作には、操作履歴の言葉がある", () => {
  expect(auditLabel["app_errors.ack"]).toBeTruthy();
  expect(auditTable.app_errors).toBe("エラーの記録");
});
