import { describe, expect, it } from "vitest";
import { internalLink } from "@/lib/internal-link";

const base = "https://kaikei.example/notifications/00000000-0000-0000-0000-000000000000";

describe("通知のリンクの移動先", () => {
  it.each(["/expenses/abc", "/treasury/expenses/abc?tab=1", "/"])("サイト内の %s は移動する", (link) => {
    expect(internalLink(link, base)?.href).toBe(`https://kaikei.example${link}`);
  });
  it.each([
    "/\t/evil.example",
    "/\n/evil.example",
    "/\r/evil.example",
    "//evil.example",
    "/\\evil.example",
    "\\/evil.example",
    "https://evil.example/",
    "javascript:alert(1)",
    "expenses/abc",
    "",
    null,
    undefined,
    42,
  ])("%j は受け付けない", (link) => {
    expect(internalLink(link, base)).toBeNull();
  });
});
