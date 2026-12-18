import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { isUuid } from "@/lib/paging";

/** 通知を開いたら既読にして、対象の画面へ移動する */
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  let link = "/notifications";
  // 先読みでは既読にしない
  if (isUuid(id) && !request.headers.has("next-router-prefetch")) {
    const supabase = await createClient();
    const { data } = await supabase.from("notifications").select("link").eq("id", id).maybeSingle();
    // サイト内のパスだけに移動する（"//" や "/\\" で始まると別のサイトに移動できてしまうため）
    if (data && /^\/(?![/\\])/.test(data.link)) {
      link = data.link;
      await supabase.rpc("mark_notifications_read", { p_id: id });
    }
  }
  return NextResponse.redirect(new URL(link, request.url));
}
