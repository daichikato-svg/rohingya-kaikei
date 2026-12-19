"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { toUserError, UserError } from "@/lib/action";
import { getViewer, isMfaFresh, type Viewer } from "@/lib/auth";
import { FILE_TYPES, MAX_FILE_BYTES, MAX_PDF_BYTES, PDF_TOO_LARGE, safeFileName, sniffType, type FileType } from "@/lib/files";
import { logUnexpected } from "@/lib/log";
import { createAdminClient } from "@/lib/supabase/admin";

const kind = z.enum(["receipt", "proof", "manual"]);
const buckets = { receipt: "receipts", proof: "payment-proofs", manual: "manual-receipts" } as const;
type Kind = z.infer<typeof kind>;

/** 認証コードの入力が必要なとき。画面では入力欄を開いて、やり直せるようにする */
class MfaRequired extends Error {}

async function currentViewer(k: Kind): Promise<Viewer> {
  const viewer = await getViewer();
  if (!viewer || viewer === "blocked") throw new UserError("ログインが切れています。ログインし直してください");
  if (k === "manual") {
    if (!viewer.isTreasurer) throw new UserError("会計担当者だけが添付できます");
    if (!viewer.aal2 || !(await isMfaFresh())) throw new MfaRequired();
  }
  return viewer;
}
const prefix = (k: Kind, viewer: Viewer, targetId: string) => (k === "manual" ? `${targetId}/` : `${viewer.id}/${targetId}/`);

type Fail = { ok: false; error: string; needMfa?: boolean };
function fail(where: string, e: unknown): Fail {
  if (e instanceof MfaRequired) return { ok: false, needMfa: true, error: "認証コードを入力してください" };
  if (e instanceof UserError) return { ok: false, error: e.message };
  logUnexpected(where, e);
  return { ok: false, error: "アップロードに失敗しました" };
}

const requestSchema = z.object({
  kind,
  targetId: z.uuid(),
  type: z.enum(Object.keys(FILE_TYPES) as [FileType, ...FileType[]], "画像（JPEG・PNG・WebP）か PDF を選んでください"),
  size: z.number().int().min(1).max(MAX_FILE_BYTES, "ファイルは1つ5MBまでです"),
}).refine((v) => v.type !== "application/pdf" || v.size <= MAX_PDF_BYTES, PDF_TOO_LARGE);

/** 本人の申請・徴収であることを確認してから、1回だけ使えるアップロード用URLを発行する */
export async function requestUpload(input: z.input<typeof requestSchema>): Promise<{ ok: true; url: string; path: string } | Fail> {
  try {
    const parsed = requestSchema.safeParse(input);
    if (!parsed.success) throw new UserError(parsed.error.issues[0].message);
    const { kind: k, targetId, type } = parsed.data;
    const viewer = await currentViewer(k);
    const db = createAdminClient();
    if (k === "receipt") {
      const { error } = await db.rpc("can_add_receipt", { p_actor: viewer.id, p_request: targetId });
      if (error) throw toUserError("can_add_receipt", error);
    } else if (k === "proof") {
      const { error } = await db.rpc("can_attach_proof", { p_actor: viewer.id, p_id: targetId });
      if (error) throw toUserError("can_attach_proof", error);
    }
    // 登録しないファイルで容量を埋められないよう、発行の回数を会員ごとに数える（権限を確かめたあと）
    const limit = await db.rpc("note_upload_request", { p_actor: viewer.id });
    if (limit.error) throw toUserError("note_upload_request", limit.error);
    const path = `${prefix(k, viewer, targetId)}${randomUUID()}.${FILE_TYPES[type]}`;
    const { data, error } = await db.storage.from(buckets[k]).createSignedUploadUrl(path);
    if (error) throw error;
    return { ok: true, url: data.signedUrl, path };
  } catch (e) {
    return fail("requestUpload", e);
  }
}

const completeSchema = z.object({ kind, targetId: z.uuid(), path: z.string().max(200), name: z.string().max(255) });

/** 保存されたファイルの中身を検証し、問題なければ申請に登録する。問題があればファイルを消す */
/** 経費の領収書のときは、登録した領収書を返す（画面の一覧にすぐ足すため） */
export async function completeUpload(input: z.input<typeof completeSchema>): Promise<{ ok: true; receipt?: { id: string; name: string } } | Fail> {
  try {
    const { kind: k, targetId, path, name } = completeSchema.parse(input);
    let viewer: Viewer;
    try {
      viewer = await currentViewer(k);
    } catch (e) {
      // 保存のあと、登録の前に認証コードを求められた（30分たった）とき。入力後は別の名前で送り直すので、
      // 保存したファイルが登録されずに残らないよう消しておく。MfaRequired は会計担当者であることを確認済み
      if (e instanceof MfaRequired && k === "manual" && path.startsWith(`${targetId}/`) && !path.includes("..")) {
        try {
          const db = createAdminClient();
          if (!(await isRegistered(db, k, path))) await db.storage.from(buckets[k]).remove([path]);
        } catch {
          // 消せなくても、認証コードの入力欄は出す。残ったファイルは「保管期間を過ぎた画像」から消せる
        }
      }
      throw e;
    }
    if (!path.startsWith(prefix(k, viewer, targetId)) || path.includes("..")) throw new UserError("保存先が正しくありません");
    const db = createAdminClient();
    const bucket = db.storage.from(buckets[k]);
    const { data: file, error } = await bucket.download(path);
    if (error) throw new UserError("ファイルが見つかりません。もう一度お試しください");

    let receipt: { id: string; name: string } | undefined;
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const type = sniffType(bytes);
      if (!type || !path.endsWith(`.${FILE_TYPES[type]}`)) throw new UserError("画像（JPEG・PNG・WebP）か PDF を選んでください");
      if (bytes.length > MAX_FILE_BYTES) throw new UserError("ファイルは1つ5MBまでです");
      if (type === "application/pdf" && bytes.length > MAX_PDF_BYTES) throw new UserError(PDF_TOO_LARGE);
      if (k === "receipt") {
        const fileName = safeFileName(name, type);
        const r = await db.rpc("register_receipt", { p_actor: viewer.id, p_request: targetId, p_path: path, p_mime: type, p_size: bytes.length, p_name: fileName });
        if (r.error) throw toUserError("register_receipt", r.error);
        receipt = { id: r.data, name: fileName };
      } else if (k === "proof") {
        const r = await db.rpc("register_proof", { p_actor: viewer.id, p_id: targetId, p_path: path });
        if (r.error) throw toUserError("register_proof", r.error);
        if (r.data) await bucket.remove([r.data]);
      } else {
        const r = await db.rpc("register_manual_receipt", { p_actor: viewer.id, p_id: targetId, p_path: path });
        if (r.error) throw toUserError("register_manual_receipt", r.error);
      }
    } catch (e) {
      // 登録済みのパスをもう一度送られたときに、既存のファイルを消さないようにする
      if (!(await isRegistered(db, k, path))) await bucket.remove([path]);
      throw e;
    }
    revalidatePath("/", "layout");
    return { ok: true, receipt };
  } catch (e) {
    return fail("completeUpload", e);
  }
}

async function isRegistered(db: ReturnType<typeof createAdminClient>, k: Kind, path: string) {
  const { data, error } = await db.rpc("is_registered_file", { p_kind: k, p_path: path });
  return error ? true : data;
}
