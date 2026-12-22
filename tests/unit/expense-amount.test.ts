import { describe, expect, it } from "vitest";
import { memberListAmount, needsPaidTotal } from "@/lib/expense-amount";
import type { Enums } from "@/lib/supabase/database.types";

const req = (status: Enums<"expense_status">, requested: number | null, approved: number | null = null) => ({ status, requested_amount: requested, approved_amount: approved });

describe("会員の申請一覧に出す金額（memberListAmount）", () => {
  it.each(["draft", "submitted", "reviewing", "returned", "withdrawn"] as const)("承認前（%s）は申請額だけを出す", (status) => {
    expect(memberListAmount(req(status, 8680), undefined)).toEqual({ amount: 8680, note: null });
  });
  it("金額が未入力の下書きは、金額なしにする", () => {
    expect(memberListAmount(req("draft", null), undefined)).toEqual({ amount: null, note: null });
  });
  it("承認済み・振込待ちは承認額を出す。申請額と同じなら添えない", () => {
    expect(memberListAmount(req("approved", 8680, 8680), 0)).toEqual({ amount: 8680, note: null });
  });
  it("減額して承認したときは、承認額を出し、申請額を添える", () => {
    expect(memberListAmount(req("approved", 8680, 8000), 0)).toEqual({ amount: 8000, note: "申請 8,680円" });
  });
  it("一部を振り込んだあとは、承認額を出し、振込済みの額も添える", () => {
    expect(memberListAmount(req("approved", 8680, 8000), 2)).toEqual({ amount: 8000, note: "申請 8,680円・振込済み 2円" });
    expect(memberListAmount(req("approved", 8000, 8000), 3000)).toEqual({ amount: 8000, note: "振込済み 3,000円" });
  });
  it("振込済みは振込額を出す。減額していれば申請額を添える（例：8,680円で申請 → 8,000円振込）", () => {
    expect(memberListAmount(req("paid", 8680, 8000), 8000)).toEqual({ amount: 8000, note: "申請 8,680円" });
    expect(memberListAmount(req("paid", 8680, 8680), 8680)).toEqual({ amount: 8680, note: null });
  });
  it("振込済みで振込額を読めなかったときは、承認額で代える", () => {
    expect(memberListAmount(req("paid", 8680, 8000), undefined)).toEqual({ amount: 8000, note: "申請 8,680円" });
  });
  it("承認前の状態では、振込済みの額を渡されても使わない", () => {
    expect(memberListAmount(req("returned", 8680, null), 100)).toEqual({ amount: 8680, note: null });
  });
});

describe("振込済みの額を読む申請（needsPaidTotal）", () => {
  it("承認済みと振込済みの申請だけを選ぶ", () => {
    const rows = (["draft", "submitted", "reviewing", "approved", "paid", "returned", "withdrawn"] as const).map((status) => ({ id: status, status }));
    expect(needsPaidTotal(rows)).toEqual(["approved", "paid"]);
  });
});
