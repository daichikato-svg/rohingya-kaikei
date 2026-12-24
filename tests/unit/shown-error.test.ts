import { describe, expect, it } from "vitest";
import { NETWORK_ERROR, shownMessage, ShownError } from "@/lib/shown-error";
import { MfaRequiredError } from "@/lib/upload-client";

describe("shownMessage", () => {
  it("画面に出してよいエラーは、その文を出す", () => {
    expect(shownMessage(new ShownError("ファイルは1つ5MBまでです"))).toBe("ファイルは1つ5MBまでです");
    expect(shownMessage(new MfaRequiredError("認証コードを入力してください"))).toBe("認証コードを入力してください");
  });
  it("ブラウザの英語のエラーは出さず、日本語の案内にする", () => {
    expect(shownMessage(new TypeError("Failed to fetch"))).toBe(NETWORK_ERROR);
    expect(shownMessage("unknown")).toBe(NETWORK_ERROR);
    expect(shownMessage(new Error("Load failed"), "アップロードに失敗しました")).toBe("アップロードに失敗しました");
  });
});
