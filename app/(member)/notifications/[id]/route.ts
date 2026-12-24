import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { internalLink } from "@/lib/internal-link";
import { isUuid } from "@/lib/paging";

/** 通知を開いたら既読にして、対象の画面へ移動する */
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  let to = new URL("/notifications", request.url);
  // 先読みでは既読にしない
  if (isUuid(id) && !request.headers.has("next-router-prefetch")) {
    const supabase = await createClient();
    const { data } = await supabase.from("notifications").select("link").eq("id", id).maybeSingle();
    // サイト内のパスだけに移動する
    const link = data && internalLink(data.link, request.url);
    if (link) {
      to = link;
      await supabase.rpc("mark_notifications_read", { p_id: id });
    }
  }
  return NextResponse.redirect(to);
}
