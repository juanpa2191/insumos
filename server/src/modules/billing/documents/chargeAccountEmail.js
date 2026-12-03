// Correo de la cuenta de cobro (SPEC_NOTIFICACIONES, etapa B; DESGLOSE_CORREO_ETAPA_B, ficha B2).
// renderChargeAccountEmail es pura: recibe el documento ya armado (detailDto, con las copias del emisor y
// del cliente) y devuelve asunto, HTML con estilos en línea y texto plano. buildChargeAccountEmail es el
// constructor que la bandeja de salida llama al enviar (DEC-041): arma el correo y adjunta el PDF.
import { SETTINGS } from "../../../common/constants/settings.constants.js";
import { findCompanyImage } from "../../app/settings/companyImages.js";
import { pdfMoney } from "./chargeAccountPdf.js";
import { chargeAccountSubject } from "./documentsTerms.js";
import { getDocument, getDocumentPdf } from "./documents.service.js";

const ORANGE = "#ED7D31";
const LOGO_CID = "logo";

const escapeHtml = (value) => String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

/** "2026-12-02" → "02/12/2026". */
export const emailDate = (text) => {
  if (!text) return "";
  const [year, month, day] = String(text).split("-");
  return `${day}/${month}/${year}`;
};

const issuerValue = (issuer, setting) => issuer?.[setting.key] || "";

/** Nombre de la empresa en el asunto y la firma: el comercial, o el del emisor. */
const companyName = (issuer) => issuerValue(issuer, SETTINGS.COMPANY_TRADE_NAME) || issuerValue(issuer, SETTINGS.COMPANY_ISSUER_NAME);

/**
 * @param {{ document: object, hasLogo?: boolean }} args  document: detailDto de documents.service.
 * @returns {{ subject: string, html: string, text: string }}
 */
export const renderChargeAccountEmail = ({ document, hasLogo = false }) => {
  const issuer = document.issuer ?? {};
  const customer = document.customer ?? {};
  const company = companyName(issuer);
  const issuerName = issuerValue(issuer, SETTINGS.COMPANY_ISSUER_NAME);
  const nit = issuerValue(issuer, SETTINGS.COMPANY_NIT);
  const bank = issuerValue(issuer, SETTINGS.COMPANY_BANK_ACCOUNT);
  const phones = [issuerValue(issuer, SETTINGS.COMPANY_MOBILE), issuerValue(issuer, SETTINGS.COMPANY_PHONE)].filter(Boolean).join(" · ");
  const email = issuerValue(issuer, SETTINGS.COMPANY_EMAIL);
  const total = pdfMoney(document.total);
  const rows = [
    ["Cuenta de cobro", document.numberText],
    ["Fecha", emailDate(document.issueDate)],
    ["Vence", emailDate(document.dueDate)],
    ["Total a pagar", total],
  ];

  const text = [
    `Señores ${customer.businessName ?? ""}:`,
    "",
    `Adjuntamos la cuenta de cobro ${document.numberText}.`,
    ...rows.map(([label, value]) => `${label}: ${value}`),
    bank ? `Pago por transferencia: ${bank}` : null,
    "",
    "Cordialmente,",
    company,
    issuerName && issuerName !== company ? issuerName : null,
    nit ? `NIT ${nit}` : null,
    phones || null,
    email || null,
  ]
    .filter((line) => line !== null)
    .join("\n");

  const cell = "padding:6px 10px;border-bottom:1px solid #eee;font-size:14px;";
  const html = `<!DOCTYPE html>
<html lang="es"><head><meta charset="utf-8"><title>${escapeHtml(chargeAccountSubject(document.numberText, document.issuer))}</title></head>
<body style="margin:0;padding:0;background:#f5f5f5;font-family:Arial,Helvetica,sans-serif;color:#222;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f5f5f5;padding:16px 0;"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#ffffff;border-top:4px solid ${ORANGE};">
<tr><td style="padding:20px 24px 8px;">
${hasLogo ? `<img src="cid:${LOGO_CID}" alt="${escapeHtml(company)}" style="max-height:64px;max-width:220px;display:block;margin-bottom:12px;">` : ""}
<p style="margin:0 0 12px;font-size:15px;">Señores <strong>${escapeHtml(customer.businessName)}</strong>:</p>
<p style="margin:0 0 16px;font-size:15px;">Adjuntamos la cuenta de cobro <strong>${escapeHtml(document.numberText)}</strong> en PDF.</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;margin-bottom:16px;">
${rows.map(([label, value]) => `<tr><td style="${cell}color:#666;">${escapeHtml(label)}</td><td style="${cell}text-align:right;font-weight:bold;">${escapeHtml(value)}</td></tr>`).join("\n")}
</table>
${bank ? `<p style="margin:0 0 16px;font-size:14px;">Pago por transferencia: <strong>${escapeHtml(bank)}</strong></p>` : ""}
<p style="margin:0 0 4px;font-size:14px;">Cordialmente,</p>
<p style="margin:0 0 20px;font-size:14px;line-height:1.5;"><strong>${escapeHtml(company)}</strong>${issuerName && issuerName !== company ? `<br>${escapeHtml(issuerName)}` : ""}${nit ? `<br>NIT ${escapeHtml(nit)}` : ""}${phones ? `<br>${escapeHtml(phones)}` : ""}${email ? `<br>${escapeHtml(email)}` : ""}</p>
</td></tr>
</table>
</td></tr></table>
</body></html>`;

  return { subject: chargeAccountSubject(document.numberText, document.issuer), html, text };
};

/** Constructor de la bandeja de salida (registerEmailKind en modules/main.emails.js). */
export const buildChargeAccountEmail = async (bdoId) => {
  const [document, pdf, logo] = await Promise.all([getDocument(bdoId), getDocumentPdf(bdoId), findCompanyImage("LOGO")]);
  const { html, text } = renderChargeAccountEmail({ document, hasLogo: Boolean(logo) });
  const attachments = [{ filename: pdf.fileName, content: pdf.buffer, contentType: pdf.contentType }];
  if (logo) attachments.push({ filename: `logo.${logo.mime === "image/png" ? "png" : "jpg"}`, content: logo.data, contentType: logo.mime, cid: LOGO_CID });
  return { html, text, attachments };
};
