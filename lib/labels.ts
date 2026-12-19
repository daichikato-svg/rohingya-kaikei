import type { Enums } from "@/lib/supabase/database.types";

export type Tone = "neutral" | "info" | "success" | "warning" | "danger";
type Label = { text: string; tone: Tone };

export const expenseStatus: Record<Enums<"expense_status">, Label> = {
  draft: { text: "下書き", tone: "neutral" },
  submitted: { text: "申請済み", tone: "info" },
  reviewing: { text: "確認中", tone: "info" },
  approved: { text: "承認済み・振込待ち", tone: "warning" },
  paid: { text: "振込済み", tone: "success" },
  returned: { text: "差し戻し", tone: "danger" },
  withdrawn: { text: "取り下げ", tone: "neutral" },
};
export const collectionStatus: Record<Enums<"collection_member_status">, Label> = {
  unpaid: { text: "未払い", tone: "danger" },
  reported: { text: "送金報告済み（未確認）", tone: "warning" },
  confirmed: { text: "確認済み", tone: "success" },
};
export const memberStatus: Record<Enums<"member_status">, Label> = {
  active: { text: "利用中", tone: "success" },
  suspended: { text: "利用停止", tone: "warning" },
  withdrawn: { text: "退会", tone: "neutral" },
};
export const roleLabel: Record<Enums<"app_role">, string> = { member: "一般会員", treasurer: "会計担当者", admin: "管理者" };
export const methodLabel: Record<Enums<"payment_method">, string> = { bank: "銀行振込", cash: "現金手渡し", app: "送金アプリ（PayPayなど）" };
export const sourceLabel: Record<Enums<"txn_source">, string> = {
  manual_income: "収入登録",
  collection: "徴収の入金確認",
  expense_payment: "経費の振込",
  manual_expense: "支出登録",
  reversal: "取消",
  correction: "訂正",
};
export const categoryKind: Record<Enums<"category_kind">, string> = {
  expense_type: "経費の申請区分",
  income: "収入の区分",
  manual_expense: "手動支出の区分",
  collection_purpose: "徴収目的",
};
export const auditLabel: Record<string, string> = {
  "auth.login": "ログイン",
  "member.register": "会員登録",
  "member.suspend": "利用停止",
  "member.resume": "利用再開",
  "member.withdraw": "退会処理",
  "member.notify_email": "通知先メールの変更",
  "member.login_email": "ログイン用アドレスの変更",
  "role.change": "権限の変更",
  "role.bootstrap_admin": "最初の管理者の設定",
  "bank.create": "口座情報の登録",
  "bank.update": "口座情報の変更",
  "bank.reveal": "口座番号の全桁表示",
  "expense.submit": "経費の申請",
  "expense.withdraw": "経費の取り下げ",
  "expense.approve": "経費の承認",
  "expense.self_approve": "経費の自己承認",
  "expense.return": "経費の差し戻し",
  "expense.delete": "経費申請の削除",
  "expense.change_amount": "承認額の変更",
  "expense.payment": "振込の記録",
  "collection.create": "徴収依頼の作成",
  "collection.update": "徴収依頼の編集",
  "collection.delete": "徴収依頼の削除",
  "collection.report": "送金報告",
  "collection.confirm": "入金確認",
  "collection.return": "未払いへの差し戻し",
  "ledger.income": "収入の登録",
  "ledger.expense": "支出の登録",
  "ledger.reverse": "台帳の取消",
  "ledger.correct": "台帳の訂正",
  "ledger.opening_balance": "期首残高の登録",
  "notice.create": "お知らせの投稿",
  "notice.update": "お知らせの編集",
  "notice.delete": "お知らせの削除",
  "settings.self_approval": "自己承認の設定",
  "settings.fiscal_year": "会計年度の設定",
  "settings.category": "区分の変更",
  "images.purge": "保管期間を過ぎた画像の削除",
  "images.purge_unregistered": "登録されなかったファイルの削除",
  "mfa.enroll": "認証アプリの登録",
  "mfa.remove": "認証アプリの登録の削除",
  "mfa.reset": "認証アプリの登録の解除（管理者）",
};
