// Correo con el código de recuperación (DEC-004; DESGLOSE_CORREO_ETAPA_C, ficha C3). Pura: recibe el
// código y el nombre visible de la empresa. Se envía con sendMail directo, nunca por la bandeja de salida
// (guardaría el código en claro, DEC-041).
const escapeHtml = (value) =>
  String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

/**
 * @param {{ code: string, companyName: string, minutes: number }} args
 * @returns {{ subject: string, html: string, text: string }}
 */
export const renderResetCodeEmail = ({ code, companyName, minutes }) => {
  const subject = `Código para restablecer tu contraseña — ${companyName}`;
  const text = [
    `Tu código para restablecer la contraseña de ${companyName} es: ${code}`,
    "",
    `Vence en ${minutes} minutos y sirve una sola vez.`,
    "Si no pediste cambiar la contraseña, ignora este correo: tu contraseña sigue igual.",
  ].join("\n");
  const html = `<!DOCTYPE html>
<html lang="es"><head><meta charset="utf-8"><title>${escapeHtml(subject)}</title></head>
<body style="margin:0;padding:0;background:#f5f5f5;font-family:Arial,Helvetica,sans-serif;color:#222;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f5f5f5;padding:16px 0;"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;">
<tr><td style="padding:24px;">
<p style="margin:0 0 12px;font-size:15px;">Tu código para restablecer la contraseña de <strong>${escapeHtml(companyName)}</strong> es:</p>
<p style="margin:0 0 16px;font-size:32px;font-weight:bold;letter-spacing:8px;font-family:'Courier New',monospace;">${escapeHtml(code)}</p>
<p style="margin:0 0 8px;font-size:14px;">Vence en ${escapeHtml(minutes)} minutos y sirve una sola vez.</p>
<p style="margin:0;font-size:13px;color:#666;">Si no pediste cambiar la contraseña, ignora este correo: tu contraseña sigue igual.</p>
</td></tr>
</table>
</td></tr></table>
</body></html>`;
  return { subject, html, text };
};
