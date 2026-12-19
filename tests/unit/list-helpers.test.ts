import { describe, expect, it } from "vitest";
import { addMonths, monthRange } from "@/lib/format";
import { PAGE_SIZE, pageRange, pageRows } from "@/lib/paging";
import { likeText } from "@/lib/search";

const items = (n: number) => Array.from({ length: n }, (_, i) => i);

describe("ページ送り（pageRows）", () => {
  it("1件多く読めたときは、1ページ分だけ出して次のページがあるとする", () => {
    const { rows, hasNext } = pageRows(items(PAGE_SIZE + 1));
    expect(rows).toEqual(items(PAGE_SIZE));
    expect(hasNext).toBe(true);
  });
  it("ちょうど1ページ分以下なら、すべて出して次のページはない", () => {
    expect(pageRows(items(PAGE_SIZE))).toEqual({ rows: items(PAGE_SIZE), hasNext: false });
    expect(pageRows(items(3))).toEqual({ rows: items(3), hasNext: false });
    expect(pageRows([])).toEqual({ rows: [], hasNext: false });
  });
  it("pageRange で読む件数（1ページ＋1件）と組み合わせて使える", () => {
    const [from, to] = pageRange(2);
    expect(to - from + 1).toBe(PAGE_SIZE + 1);
  });
});

describe("部分一致の検索（likeText）", () => {
  it("前後に % を付ける", () => {
    expect(likeText("山田")).toBe("%山田%");
  });
  it("% _ \\ は文字そのものとして探すようにエスケープする", () => {
    expect(likeText("100%")).toBe("%100\\%%");
    expect(likeText("a_b")).toBe("%a\\_b%");
    expect(likeText("c\\d")).toBe("%c\\\\d%");
  });
});

describe("月の範囲（monthRange）", () => {
  it("月の初日と翌月の初日を返す", () => {
    expect(monthRange("2026-04")).toEqual(["2026-04-01", "2026-05-01"]);
  });
  it("12月は翌年の1月1日まで", () => {
    expect(monthRange("2026-12")).toEqual(["2026-12-01", "2027-01-01"]);
  });
  it("翌月の初日は addMonths と同じ月になる", () => {
    expect(monthRange("2027-01")[1]).toBe(`${addMonths("2027-01", 1)}-01`);
  });
});
