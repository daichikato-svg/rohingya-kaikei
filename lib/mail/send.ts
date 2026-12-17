import "server-only";
import nodemailer, { type Transporter } from "nodemailer";
import { isProduction } from "@/lib/env";

export type Mail = { to: string; subject: string; text: string };

let transporter: Transporter | undefined;
function getTransporter() {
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

export async function sendMail(mail: Mail): Promise<"sent" | "skipped"> {
  if (!isAllowedRecipient(mail.to)) return "skipped";
  const t = getTransporter();
  if (!t) throw new Error("GMAIL_USER / GMAIL_APP_PASSWORD が設定されていません");
  await t.sendMail({
    from: { name: "ロヒンギャプロジェクト会計局", address: process.env.GMAIL_USER! },
    to: mail.to,
    subject: (isProduction() ? "" : "[開発環境] ") + mail.subject,
    text: mail.text,
  });
  return "sent";
}
