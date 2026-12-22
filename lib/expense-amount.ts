import { yenText } from "@/lib/format";
import type { Enums } from "@/lib/supabase/database.types";

type Request = { status: Enums<"expense_status">; requested_amount: number | null; approved_amount: number | null };

/**
 * 会員の申請一覧に出す金額。状態に合った金額を大きく出し、申請額と違うときは申請額を小さく添える。
 * - 承認前（下書き・申請済み・確認中・差し戻し・取り下げ）：申請額
 * - 承認済み・振込待ち：承認額（一部を振り込んだあとは、振込済みの額も添える）
 * - 振込済み：振込額
 * paid は台帳から数えた振込済みの額（expense_paid_totals）。読めなかったときは undefined（振込済みなら承認額で代える）。
 * 金額はすべて整数の円
 */
export function memberListAmount(e: Request, paid: number | undefined): { amount: number | null; note: string | null } {
  const approved = e.approved_amount ?? e.requested_amount;
  const amount = e.status === "paid" ? (paid ?? approved) : e.status === "approved" ? approved : e.requested_amount;
  const notes: string[] = [];
  if (amount !== e.requested_amount && e.requested_amount != null) notes.push(`申請 ${yenText(e.requested_amount)}`);
  if (e.status === "approved" && paid != null && paid > 0) notes.push(`振込済み ${yenText(paid)}`);
  return { amount, note: notes.length ? notes.join("・") : null };
}

/** 振込済みの額を読む必要がある申請（承認済み・振込済み）の id */
export const needsPaidTotal = (rows: { id: string; status: Enums<"expense_status"> }[]) =>
  rows.filter((r) => r.status === "approved" || r.status === "paid").map((r) => r.id);
