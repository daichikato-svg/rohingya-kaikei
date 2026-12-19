import "server-only";
import nodemailer, { type Transporter } from "nodemailer";
import { isProduction } from "@/lib/env";

export type Mail = { to: string; subject: string; text: string };

let transporter: Transporter | undefined;
/** 手元のテスト用の受信サーバー（Supabase 付属の Mailpit）。本番では設定されていても使わない */
const localSmtpPort = () => (isProduction() ? 0 : Number(process.env.LOCAL_SMTP_PORT ?? 0));
function getTransporter() {
  if (localSmtpPort()) return (transporter ??= nodemailer.createTransport({ host: "127.0.0.1", port: localSmtpPort(), ignoreTLS: true }));
  const user = process.env.GMAIL_USER;
  const pass = process.env.GMAIL_APP_PASSWORD;
  if (!user || !pass) return null;
  return (transporter ??= nodemailer.createTransport({ host: "smtp.gmail.com", port: 465, secure: true, pool: true, maxConnections: 3, auth: { user, pass } }));
}

/** 本番以外では DEV_MAIL_ALLOWLIST に書いたアドレスにだけ送る */
export function isAllowedRecipient(to: string) {
  if (isProduction()) return true;
  const allow = (process.env.DEV_MAIL_ALLOWLIST ?? "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
  return allow.includes(to.toLowerCase());
}

/** 宛先が1件のアドレスだけか。「a@x, b@y」や「名前 <a@x>」のような値で、ほかの人に送らないため */
export function isSingleAddress(to: string) {
  return /^[^\s@,;<>"()]+@[^\s@,;<>"()]+\.[^\s@,;<>"()]+$/.test(to) && to.length <= 254;
}

export async function sendMail(mail: Mail): Promise<"sent" | "skipped"> {
  if (!isSingleAddress(mail.to)) throw new Error("宛先の形式が正しくありません");
  if (!isAllowedRecipient(mail.to)) return "skipped";
  const t = getTransporter();
  if (!t) throw new Error("GMAIL_USER / GMAIL_APP_PASSWORD が設定されていません");
  await t.sendMail({
    from: { name: "ロヒンギャプロジェクト会計局", address: process.env.GMAIL_USER || "kaikei@localhost.test" },
    to: mail.to,
    subject: (isProduction() ? "" : "[開発環境] ") + mail.subject,
    text: mail.text,
  });
  return "sent";
}
