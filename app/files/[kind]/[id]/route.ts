import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getViewer } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

const EXPIRES_IN = 60; // 秒

/**
 * 領収書などの表示。行が読めるか（本人か、MFA を通した会計担当者か）を RLS で確認してから、
 * 短い期限の署名付きURLに移動させる。署名付きURLの発行にも Storage の RLS が効く。
 */
export async function GET(request: NextRequest, { params }: { params: Promise<{ kind: string; id: string }> }) {
  const { kind, id } = await params;
  const notFound = () => new NextResponse("ファイルが見つかりません", { status: 404 });
  const viewer = await getViewer();
  // 新しいタブで開いたときに文字だけの画面で止まらないよう、ログインの画面へ移す
  if (!viewer) return NextResponse.redirect(new URL("/login", request.url));
  if (viewer === "blocked") return NextResponse.redirect(new URL("/auth/signout", request.url));
  if (!z.uuid().safeParse(id).success) return notFound();

  const supabase = await createClient();
  let target: { bucket: string; path: string } | null = null;
  if (kind === "receipt") {
    const { data } = await supabase.from("expense_receipts").select("storage_path").eq("id", id).is("purged_at", null).maybeSingle();
    if (data) target = { bucket: "receipts", path: data.storage_path };
  } else if (kind === "proof") {
    const { data } = await supabase.from("collection_members").select("report_attachment_path").eq("id", id).is("attachment_purged_at", null).maybeSingle();
    if (data?.report_attachment_path) target = { bucket: "payment-proofs", path: data.report_attachment_path };
  } else if (kind === "manual") {
    const { data } = await supabase.from("manual_expenses").select("receipt_path").eq("id", id).is("receipt_purged_at", null).maybeSingle();
    if (data?.receipt_path) target = { bucket: "manual-receipts", path: data.receipt_path };
  }
  if (!target) return notFound();
  const { data } = await supabase.storage.from(target.bucket).createSignedUrl(target.path, EXPIRES_IN);
  if (!data) return notFound();
  const response = NextResponse.redirect(data.signedUrl);
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}
