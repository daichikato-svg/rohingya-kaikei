import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getViewer } from "@/lib/auth";
import { logUnexpected } from "@/lib/log";
import { loginUrl } from "@/lib/return-path";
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
  // 新しいタブで開いたときに文字だけの画面で止まらないよう、ログインの画面へ移す（ログインのあと、このファイルを開き直す）
  if (!viewer) return NextResponse.redirect(new URL(loginUrl(request.nextUrl.pathname), request.url));
  if (viewer === "blocked") return NextResponse.redirect(new URL("/auth/signout", request.url));
  if (!z.uuid().safeParse(id).success) return notFound();

  // 読み込みに失敗したときは「見つからない」と取り違えず、やり直せる案内を返す
  const failed = (where: string, e: unknown) => {
    logUnexpected(where, e);
    return new NextResponse("ファイルを表示できませんでした。時間をおいてもう一度お試しください", { status: 503 });
  };

  const supabase = await createClient();
  let target: { bucket: string; path: string } | null = null;
  // 保存先から外した画像（#100）。読める行のときだけ案内の画面へ移す（見る権限のない人には 404 のまま）
  let archived = false;
  if (kind === "receipt") {
    const { data, error } = await supabase.from("expense_receipts").select("storage_path, archived_at").eq("id", id).is("purged_at", null).maybeSingle();
    if (error) return failed("files receipt", error);
    if (data) target = { bucket: "receipts", path: data.storage_path };
    archived = !!data?.archived_at;
  } else if (kind === "proof") {
    const { data, error } = await supabase.from("collection_members").select("report_attachment_path, attachment_archived_at").eq("id", id).is("attachment_purged_at", null).maybeSingle();
    if (error) return failed("files proof", error);
    if (data?.report_attachment_path) target = { bucket: "payment-proofs", path: data.report_attachment_path };
    archived = !!data?.attachment_archived_at;
  } else if (kind === "manual") {
    const { data, error } = await supabase.from("manual_expenses").select("receipt_path, receipt_archived_at").eq("id", id).is("receipt_purged_at", null).maybeSingle();
    if (error) return failed("files manual", error);
    if (data?.receipt_path) target = { bucket: "manual-receipts", path: data.receipt_path };
    archived = !!data?.receipt_archived_at;
  }
  if (!target) return notFound();
  if (archived) {
    const response = NextResponse.redirect(new URL("/files/archived", request.url));
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  }
  const { data, error } = await supabase.storage.from(target.bucket).createSignedUrl(target.path, EXPIRES_IN);
  if (error || !data) {
    // Storage にファイルがないときもエラーになるので、ここは「見つからない」のまま返し、記録だけ残す
    if (error) logUnexpected("createSignedUrl", error);
    return notFound();
  }
  const response = NextResponse.redirect(data.signedUrl);
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}
