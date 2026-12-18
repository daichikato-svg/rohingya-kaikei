import { expect, it } from "vitest";
import { treasuryReturnPath } from "@/lib/treasury-path";

it("会計管理画面の中のパスだけを戻り先にする", () => {
  for (const ok of ["/treasury", "/treasury/expenses/abc-123", "/treasury/reports?mode=month&month=2026-12", "/treasury/members/", "/treasury/expenses?name=%E8%8A%B1%E5%AD%90+%E5%A4%AA%E9%83%8E&page=2"]) expect(treasuryReturnPath(ok), ok).toBe(ok);
  for (const bad of [
    "https://evil.example.com/treasury", "//evil.example.com", "/treasury//evil.example.com", "/\\evil.example.com", "/treasuryx",
    "/treasury/../mypage", "/treasury?next=https://evil.example.com", "/", "/mypage", "", null, 1, "/treasury/" + "a".repeat(400),
  ]) expect(treasuryReturnPath(bad), String(bad)).toBeNull();
});
