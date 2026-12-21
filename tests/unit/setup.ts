import { vi } from "vitest";

// 想定外のエラーの DB への記録（lib/error-log.ts）は、ほかのテストの DB 呼び出しやログに混ざらないよう、ふだんは止める。
// 記録そのものは tests/unit/error-log.test.ts で vi.unmock して確かめる
vi.mock("@/lib/error-log", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/error-log")>()),
  scheduleAppError: vi.fn(),
  recordAppError: vi.fn(),
}));
