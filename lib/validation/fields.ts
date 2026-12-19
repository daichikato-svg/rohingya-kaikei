import { z } from "zod";
import { todayJst } from "@/lib/format";

// 文言を指定していない検証でも、英語のエラーを画面に出さない
z.config(z.locales.ja());

const toHalf = (v: string) => v.replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0));
const text = (v: unknown) => (typeof v === "string" ? v.trim() : "");

export const id = z.uuid("選択してください");
export const optionalId = z.preprocess((v) => text(v) || null, z.uuid().nullable());

/** 円。全角数字とカンマを許し、整数だけを受け付ける */
export const yen = z.preprocess(
  (v) => toHalf(text(v)).replace(/[,，\s]/g, ""),
  z
    .string()
    .regex(/^\d+$/, "金額を整数で入力してください")
    .transform(Number)
    .pipe(z.number().min(1, "1円以上で入力してください").max(99_999_999, "金額が大きすぎます")),
);
/** 期首残高。0円も許す。全角数字とカンマも受け付ける */
export const balanceYen = z.preprocess(
  (v) => toHalf(text(v)).replace(/[,，\s]/g, ""),
  z.string().regex(/^\d{1,9}$/, "0円以上の整数で入力してください").transform(Number),
);
export const optionalYen = z.preprocess((v) => text(v) || null, yen.nullable());

export const date = z.iso.date("日付を入力してください");
export const pastDate = date.refine((v) => v <= todayJst(), "今日までの日付を入力してください");
export const optionalDate = z.preprocess((v) => text(v) || null, date.nullable());

export const requiredText = (max: number, message = "入力してください") =>
  z.preprocess(text, z.string().min(1, message).max(max, `${max}文字以内で入力してください`));
export const optionalText = (max: number) =>
  z.preprocess((v) => text(v) || null, z.string().max(max, `${max}文字以内で入力してください`).nullable());
export const checkbox = z.preprocess((v) => v === "on" || v === "true", z.boolean());
export const key = z.string().min(8).max(100);

/** 認証アプリのコード。「123 456」のような区切りや全角数字も受け付ける */
export const totpCode = z.preprocess(
  (v) => (typeof v === "string" ? toHalf(v).replace(/\s/g, "") : ""),
  z.string().regex(/^\d{6}$/, "6桁の数字を入力してください"),
);
/** 通知先メールの確認リンクのトークン（32バイトの base64url） */
export const notifyToken = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
/** 画面に表示した版番号（隠し項目）。空や数字以外は null にして、呼び出し側で読み込み直しを案内する */
export const revision = z.preprocess((v) => (typeof v === "string" && /^\d{1,9}$/.test(v.trim()) ? Number(v) : typeof v === "number" ? v : null), z.number().int().min(0).nullable());
