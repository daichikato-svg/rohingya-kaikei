import { expect, it } from "vitest";
import { fiscalYearText } from "@/lib/format";

it("年度の題名は「{年}年度（{開始月}〜{終了月}）」にする", () => {
  expect(fiscalYearText(2026, "2026-04", "2027-03")).toBe("2026年度（2026年4月〜2027年3月）");
  expect(fiscalYearText(2025, "2025-01", "2025-12")).toBe("2025年度（2025年1月〜2025年12月）");
});
