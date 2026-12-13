import "server-only";
import nodemailer, { type Transporter } from "nodemailer";
import { serverEnv } from "../env.server";

export type OutgoingEmail = { to: string; subject: string; text: string; html: string; replyTo?: string };
export type SendResult = { ok: true; id: string } | { ok: false; error: string; retry: boolean };

let transport: Transporter | null | undefined;

/** The SMTP sender, or null when email isn't set up on this server. */
function getTransport(): Transporter | null {
  if (transport !== undefined) return transport;
  const url = serverEnv().EMAIL_SMTP_URL;
  transport = url ? nodemailer.createTransport(url) : null;
  return transport;
}

export function emailConfigured(): boolean {
  const env = serverEnv();
  return !!env.EMAIL_SMTP_URL && !!env.EMAIL_FROM;
}

export async function sendEmail(mail: OutgoingEmail): Promise<SendResult> {
  const t = getTransport();
  const from = serverEnv().EMAIL_FROM;
  if (!t || !from) return { ok: false, error: "Email isn't set up on this server", retry: true };
  try {
    const info = await t.sendMail({
      from,
      to: mail.to,
      subject: mail.subject,
      text: mail.text,
      html: mail.html,
      replyTo: mail.replyTo,
      // Nothing outside this message may be read into it.
      disableFileAccess: true,
      disableUrlAccess: true,
    });
    return { ok: true, id: String(info.messageId ?? "") };
  } catch (e) {
    const err = e as { responseCode?: number; message?: string };
    // 5xx means the address or message was refused for good; anything else may work later.
    const permanent = typeof err.responseCode === "number" && err.responseCode >= 500;
    return { ok: false, error: (err.message ?? "Sending failed").slice(0, 300), retry: !permanent };
  }
}
