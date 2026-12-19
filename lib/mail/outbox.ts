import "server-only";
import { z } from "zod";
import { appBaseUrl } from "@/lib/env";
import { createAdminClient } from "@/lib/supabase/admin";
import { sendMail } from "./send";
import { renderMail } from "./templates";

const payload = z.object({ name: z.string(), title: z.string(), body: z.string(), link: z.string().nullable() });

/**
 * 送信待ちのメールを送る。操作の応答を返した後に呼ばれる。
 * 時間内に送り切れなかった分や失敗した分は、次に誰かが操作したときに送り直す（最大5回）。
 */
export async function flushOutbox() {
  const deadline = Date.now() + 40_000;
  try {
    // 本番で APP_BASE_URL が未設定のまま取り出すと、送れないまま試行回数を使い切って全部「失敗」になる。
    // 設定されるまで送信待ちのまま残す
    appBaseUrl();
  } catch (e) {
    console.error("outbox flush skipped:", e instanceof Error ? e.message : "unknown");
    return;
  }
  const db = createAdminClient();
  const failed = new Set<string>();
  try {
    while (Date.now() < deadline) {
      const { data, error } = await db.rpc("claim_emails", { p_limit: 15 });
      if (error) throw new Error(`claim_emails: ${error.code}`);
      if (!data.length) {
        // 送り終えたメールの記録（宛先と名前が入っている）は90日、サイト内通知（差し戻しの理由などが入る）は1年たったら消す
        const [emails, notifications] = await Promise.all([db.rpc("purge_old_emails"), db.rpc("purge_old_notifications")]);
        if (emails.error) console.error(`purge_old_emails failed: ${emails.error.code}`);
        if (notifications.error) console.error(`purge_old_notifications failed: ${notifications.error.code}`);
        return;
      }
      await Promise.all(
        data.map(async (row) => {
          let status = "error";
          let reason: string | null = null;
          try {
            status = await sendMail({ to: row.to_address, ...renderMail(payload.parse(row.payload)) });
          } catch (e) {
            failed.add(row.id);
            reason = e instanceof Error ? e.message : "unknown";
          }
          const finished = await db.rpc("finish_email", { p_id: row.id, p_status: status, p_error: reason as string });
          // 記録に失敗しても、10分後に拾い直される（5回目なら「失敗」になる）。宛先は個人情報なので記録しない
          if (finished.error) console.error(`finish_email failed: ${finished.error.code}`);
        }),
      );
      if (failed.size) return; // 同じ失敗をその場で繰り返さず、次の機会に送り直す
    }
  } catch (e) {
    console.error("outbox flush failed:", e instanceof Error ? e.message : "unknown");
  }
}
