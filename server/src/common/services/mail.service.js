// Envío de correo (SPEC_NOTIFICACIONES, etapa A; DEC-041). Único archivo que importa nodemailer.
//
// - Con SMTP_HOST: transporte SMTP, creado una vez.
// - Sin SMTP_HOST (modo vista previa): nodemailer arma el mensaje real pero no sale nada; se guarda
//   en server/logs/mail/ como .eml (abre con sus adjuntos en Outlook o Thunderbird) y .html.
//
// Un correo de negocio no se envía desde aquí directamente: se encola en la bandeja de salida
// (emailOutbox.service.js), que llama a sendMail después del commit.
import crypto from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import nodemailer from "nodemailer";
import { ENV } from "../configs/env.config.js";
import { logger } from "../configs/logger.config.js";
import { SERVER_ROOT } from "../../bootstrap/loadEnv.js";

export const MAIL_PREVIEW_DIR = path.join(SERVER_ROOT, "logs", "mail");
const MAX_ERROR_LENGTH = 500;

let smtpTransport = null;
// eslint-disable-next-line sonarjs/no-clear-text-protocols -- no abre conexión: solo arma el mensaje para guardarlo (vista previa).
const previewTransport = nodemailer.createTransport({ streamTransport: true, buffer: true, newline: "windows" });

const getSmtpTransport = () => {
  smtpTransport ??= nodemailer.createTransport({
    host: ENV.mail.host,
    port: ENV.mail.port,
    secure: ENV.mail.secure,
    auth: ENV.mail.user ? { user: ENV.mail.user, pass: ENV.mail.pass } : undefined,
  });
  return smtpTransport;
};

const pad = (n) => String(n).padStart(2, "0");
const fileStamp = (date) =>
  `${date.getUTCFullYear()}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}-${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}`;

const escapeHtml = (text) => String(text).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

const savePreview = async (message, raw, dir) => {
  await mkdir(dir, { recursive: true });
  const base = path.join(dir, `${fileStamp(new Date())}-${crypto.randomBytes(3).toString("hex")}`);
  const cc = message.cc ? ` · Cc: ${escapeHtml(message.cc)}` : "";
  const header = `<!-- Vista previa: no se envió. Para: ${escapeHtml(message.to)}${cc} · Asunto: ${escapeHtml(message.subject)} -->\n`;
  await writeFile(`${base}.eml`, raw);
  await writeFile(`${base}.html`, header + (message.html ?? `<pre>${escapeHtml(message.text ?? "")}</pre>`));
  return `${base}.eml`;
};

/**
 * Envía un correo, o lo guarda en modo vista previa si no hay SMTP configurado.
 * @param {{ to: string, cc?: string|null, subject: string, html?: string, text?: string, attachments?: object[] }} message
 *        attachments con la forma de nodemailer ({ filename, content, contentType, cid }).
 * @param {{ previewDir?: string }} [options]  Solo para los tests.
 * @returns {Promise<{ messageId: string|null, preview: boolean }>}
 */
export const sendMail = async (message, { previewDir = MAIL_PREVIEW_DIR } = {}) => {
  const mail = {
    from: ENV.mail.from,
    to: message.to,
    cc: message.cc || undefined,
    subject: message.subject,
    html: message.html,
    text: message.text,
    attachments: message.attachments ?? [],
  };
  if (ENV.mail.configured) {
    const info = await getSmtpTransport().sendMail(mail);
    return { messageId: info.messageId ?? null, preview: false };
  }
  const info = await previewTransport.sendMail(mail);
  const file = await savePreview(mail, info.message, previewDir);
  logger.info(`[mail] Vista previa (sin SMTP_HOST): "${mail.subject}" para ${mail.to} → ${file}`);
  return { messageId: info.messageId ?? null, preview: true };
};

/** Mensaje de error para guardar en la bandeja: recortado y sin la contraseña del SMTP. */
export const describeMailError = (err) => {
  let text = String(err?.response || err?.message || err || "Error desconocido al enviar el correo.");
  if (ENV.mail.pass) text = text.split(ENV.mail.pass).join("***");
  return text.length > MAX_ERROR_LENGTH ? `${text.slice(0, MAX_ERROR_LENGTH - 1)}…` : text;
};
