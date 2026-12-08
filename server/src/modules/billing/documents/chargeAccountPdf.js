// PDF de la cuenta de cobro (docs/info/ANALISIS_CUENTA_COBRO.md; DESGLOSE_COBRO_ETAPA1, "PDF"). Solo
// presenta (DEC-027): recibe el documento ya armado (DTO con las copias del emisor, el cliente y las
// líneas) y las imágenes de la empresa. Carta vertical, con el diseño de la cuenta de cobro de muestra
// N. 6324: encabezado con logo y descripción en cada página, recuadros naranja con celdas azul claro, y
// pie con el QR de pago y "Página X | Y".
import PDFDocument from "pdfkit";
import { formatMoneyText } from "../../../common/services/export.service.js";
import { amountInWords } from "../../../common/utils/numberToWords.js";
import { DOCUMENT_TYPES, STATES } from "./documentsTerms.js";

// Título de cada tipo (DESGLOSE_COBRO_ETAPA2, N13): las notas usan el mismo diseño que la cuenta.
const TITLES = Object.freeze({ CHARGE_ACCOUNT: "CUENTA DE COBRO", CREDIT_NOTE: "NOTA CRÉDITO", DEBIT_NOTE: "NOTA DÉBITO" });

/** "2026-12-02" → "02/12/2026". */
const shortDate = (text) => (text ? String(text).slice(0, 10).split("-").reverse().join("/") : "");

const ORANGE = "#ED7D31";
const BLUE = "#DAE3F3";
const BLACK = "#000000";
const GREY = "#7F7F7F";
const GREEN = "#4F6228";
const RED = "#C00000";

const MARGIN = 40;
const HEADER_HEIGHT = 66;
const FOOTER_HEIGHT = 72;

const BOLD = "Helvetica-Bold";
const REGULAR = "Helvetica";

/** "5000.00" → "$5.000"; con centavos, "$5.000,50" (como la muestra). */
export const pdfMoney = (text) => {
  const formatted = formatMoneyText(String(text ?? "0"));
  return `$${formatted.endsWith(",00") ? formatted.slice(0, -3) : formatted}`;
};

/** "(57604) 3007107359" → "3007107359": el indicativo entre paréntesis del inicio no va en el PDF. */
const withoutAreaCode = (phone) => String(phone ?? "").replace(/^\s*\(\d+\)\s*/, "").trim();

const tryImage =(doc, buffer, x, y, options) => {
  if (!buffer) return false;
  try {
    doc.image(buffer, x, y, options);
    return true;
  } catch {
    // Una imagen dañada no impide el documento: se omite.
    return false;
  }
};

/**
 * @param {object} args
 * @param {object} args.document  detailDto de documents.service (numberText, issueDate, total, customer, issuer, lines, state).
 * @param {{ logo: Buffer|null, signature: Buffer|null, paymentQr: Buffer|null }} args.images
 * @returns {Promise<Buffer>}
 */
export const renderChargeAccountPdf = ({ document, images }) =>
  new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: "LETTER", margins: { top: MARGIN, bottom: MARGIN, left: MARGIN, right: MARGIN }, bufferPages: true, autoFirstPage: false });
    const chunks = [];
    doc.on("data", (chunk) => chunks.push(chunk));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);

    const issuer = document.issuer ?? {};
    // La nota crédito no cobra: no lleva "Debe a", forma de pago, observación legal ni cuenta para pagar.
    const isCredit = document.type === DOCUMENT_TYPES.CREDIT_NOTE;
    const customer = document.customer ?? {};
    const left = MARGIN;
    const width = 612 - MARGIN * 2;
    const right = left + width;
    const contentTop = MARGIN + HEADER_HEIGHT;
    const contentBottom = () => doc.page.height - MARGIN - FOOTER_HEIGHT;

    // — Dibujo básico —

    const box = (x, y, w, h, fill) => {
      if (fill) doc.rect(x, y, w, h).fill(fill);
      doc.lineWidth(1.2).rect(x, y, w, h).stroke(ORANGE);
    };

    /** Escribe en una posición fija sin mover el cursor: cada bloque avanza doc.y por su cuenta. */
    const text = (value, x, y, w, { font = REGULAR, size = 8, align = "left", color = BLACK, ...rest } = {}) => {
      const cursor = doc.y;
      doc.font(font).fontSize(size).fillColor(color).text(String(value ?? ""), x, y, { width: w, align, ...rest });
      doc.y = cursor;
    };

    const heightOf = (value, w, { font = REGULAR, size = 8, ...rest } = {}) => doc.font(font).fontSize(size).heightOfString(String(value ?? " ") || " ", { width: w, ...rest });

    const drawHeader = () => {
      if (!tryImage(doc, images.logo, left, MARGIN - 10, { fit: [150, 66], align: "center", valign: "center" })) {
        text(issuer.COMPANY_TRADE_NAME, left, MARGIN + 20, 150, { font: BOLD, size: 12, align: "center" });
      }
      text(issuer.COMPANY_DESCRIPTION, left + 200, MARGIN + 4, width - 200, { size: 7.5, align: "justify" });
    };

    const newPage = () => {
      doc.addPage();
      drawHeader();
      doc.y = contentTop;
    };

    /** Pasa de página si lo que sigue (h) no cabe. */
    const ensure = (h) => {
      if (doc.y + h > contentBottom()) newPage();
    };

    const sectionNumber = (label) => {
      ensure(11);
      text(label, left + 80, doc.y + 1.5, 40, { font: BOLD, size: 8 });
      doc.y += 10;
    };

    // — 1. Título, emisor y fecha —

    const drawTitle = () => {
      const titleHeight = 14;
      box(left, doc.y, width, titleHeight, BLUE);
      const title = `${TITLES[document.type] ?? TITLES.CHARGE_ACCOUNT} N. ${document.number}`;
      text(title, left, doc.y + 3.5, width, { font: BOLD, size: 8.5, align: "center" });
      doc.y += titleHeight;

      const rowHeight = 44;
      const colLeft = width * 0.3;
      const colMid = width * 0.4;
      const colRight = width - colLeft - colMid;
      const top = doc.y;
      box(left, top, colLeft, rowHeight);
      box(left + colLeft, top, colMid, rowHeight);
      box(left + colLeft + colMid, top, colRight, rowHeight);

      const issuerLines = [`NIT ${issuer.COMPANY_NIT ?? ""}`, issuer.COMPANY_PERSON_TYPE, issuer.COMPANY_REGIME].filter(Boolean).join("\n");
      text(issuerLines, left, top + 7, colLeft, { size: 8, align: "center" });

      const midX = left + colLeft;
      const cell = colMid / 3;
      text("FECHA", midX, top + 3, colMid, { font: BOLD, size: 8, align: "center" });
      const [year, month, day] = String(document.issueDate ?? "").split("-");
      ["DIA", "MES", "AÑO"].forEach((label, i) => {
        box(midX + cell * i, top + 14, cell, 14, BLUE);
        text(label, midX + cell * i, top + 18, cell, { font: BOLD, size: 8, align: "center" });
        box(midX + cell * i, top + 28, cell, rowHeight - 28);
        text([day, month, year][i], midX + cell * i, top + 32, cell, { size: 8, align: "center" });
      });

      const rightLines = [issuer.CHARGE_ACCOUNT_FORMAT, issuer.COMPANY_VAT_CONDITION].filter(Boolean).join("\n");
      text(rightLines, left + colLeft + colMid, top + 12, colRight, { size: 8, align: "center" });
      doc.y = top + rowHeight;
    };

    // — 1. Debe a —

    const drawOwedTo = () => {
      sectionNumber("1.");
      const owed = isCredit ? "EMITE" : "DEBE A";
      const lines = [owed, `${issuer.COMPANY_ISSUER_NAME ?? ""} NIT ${String(issuer.COMPANY_NIT ?? "").replaceAll(".", "")}`, issuer.COMPANY_TRADE_NAME].filter(Boolean).join("\n");
      const h = heightOf(lines, width, { font: BOLD }) + 6;
      ensure(h);
      box(left, doc.y, width, h);
      text(lines, left, doc.y + 3, width, { font: BOLD, size: 8, align: "center" });
      doc.y += h;
    };

    // — Nota: la cuenta que corrige y el motivo (N13) —

    const drawCorrects = () => {
      if (!document.parent) return;
      const reason = [document.reasonName, document.observation].filter(Boolean).join(": ");
      const value = [
        `CORRIGE LA CUENTA DE COBRO N. ${document.parent.numberText?.replace(/^CC-/, "") ?? ""} DEL ${shortDate(document.parent.issueDate)}`,
        reason && `MOTIVO: ${reason.toUpperCase()}`,
      ]
        .filter(Boolean)
        .join("\n");
      const h = heightOf(value, width - 6, { font: BOLD }) + 6;
      ensure(h);
      box(left, doc.y, width, h, BLUE);
      text(value, left + 3, doc.y + 3, width - 6, { font: BOLD, size: 8, align: "center" });
      doc.y += h;
    };

    // — 2. Empresa solicitante —

    const drawCustomer = () => {
      sectionNumber("2.");
      const rows = [
        ["NIT /CC", customer.document],
        ["EMPRESA", customer.businessName],
        ["DIRECCION", customer.address],
        ["TELEFONO", [...new Set([customer.phone, customer.contactPhone].map(withoutAreaCode).filter(Boolean))].join(" · ")],
        ["SOLICITANTE DEL SERVICIO Y/O EQUIPO", customer.contactName],
      ];
      const labelWidth = width * 0.4;
      ensure(14 + rows.length * 13);
      box(left, doc.y, width, 13);
      text("EMPRESA Y/O PERSONA SOLICITANTE:", left, doc.y + 3, width, { font: BOLD, size: 8, align: "center" });
      doc.y += 13;
      for (const [label, value] of rows) {
        const h = Math.max(13, heightOf(value, width - labelWidth - 6) + 5);
        box(left, doc.y, labelWidth, h, BLUE);
        box(left + labelWidth, doc.y, width - labelWidth, h);
        text(label, left + 3, doc.y + 3, labelWidth - 6, { font: BOLD, size: 7.5 });
        text(value, left + labelWidth + 3, doc.y + 3, width - labelWidth - 6, { size: 8 });
        doc.y += h;
      }
    };

    // — 3. Descripción —

    const columns = [
      { header: "ÍTEMS", width: 0.1, align: "left" },
      { header: "POR CONCEPTO DE COMPRA", width: 0.58, align: "left" },
      { header: "VALOR", width: 0.11, align: "right" },
      { header: "UNIDAD", width: 0.1, align: "right" },
      { header: "SUB-TOTAL", width: 0.11, align: "right" },
    ].map((c) => ({ ...c, w: width * c.width }));

    const drawColumnsHeader = () => {
      let x = left;
      for (const c of columns) {
        box(x, doc.y, c.w, 12, BLUE);
        text(c.header, x, doc.y + 2.5, c.w, { font: BOLD, size: 7.5, align: "center" });
        x += c.w;
      }
      doc.y += 12;
    };

    const drawLines = () => {
      sectionNumber("3.");
      ensure(40);
      box(left, doc.y, width, 12, BLUE);
      text("DESCRIPCIÓN:", left, doc.y + 2.5, width, { font: BOLD, size: 8, align: "center" });
      doc.y += 12;
      drawColumnsHeader();

      for (const line of document.lines ?? []) {
        const concept = [line.name, line.description].filter(Boolean).join(" ");
        const conceptWidth = columns[1].w - 6;
        // Se mide todo en negrilla (más ancha): la fila nunca queda corta.
        const h = Math.max(18, heightOf(concept, conceptWidth, { font: BOLD, size: 7.5, lineGap: 1.5 }) + 6);
        if (doc.y + h > contentBottom()) {
          newPage();
          drawColumnsHeader();
        }
        const top = doc.y;
        let x = left;
        columns.forEach((c, i) => {
          box(x, top, c.w, h, i === 0 ? BLUE : null);
          x += c.w;
        });
        text(line.itemCode, left + 3, top + 3, columns[0].w - 6, { size: 7 });
        const conceptX = left + columns[0].w + 3;
        const name = line.description ? `${line.name} ` : line.name;
        doc.font(BOLD).fontSize(7.5).fillColor(BLACK).text(name, conceptX, top + 3, { width: conceptWidth, continued: Boolean(line.description), lineGap: 1.5, align: "justify" });
        if (line.description) doc.font(REGULAR).text(line.description, { lineGap: 1.5, align: "justify" });
        let valueX = left + columns[0].w + columns[1].w;
        const values = [pdfMoney(line.unitPrice), String(line.quantity), pdfMoney(line.subtotal)];
        values.forEach((value, i) => {
          const c = columns[i + 2];
          text(value, valueX + 3, top + 3, c.w - 6, { font: i === 2 ? BOLD : REGULAR, size: 7.5, align: "right" });
          valueX += c.w;
        });
        doc.y = top + h;
      }
    };

    // — Total, letras, forma de pago y observación —

    const drawTotals = () => {
      const labelWidth = width * 0.22;
      const words = amountInWords(document.total);
      const legal = isCredit ? "" : (issuer.CHARGE_ACCOUNT_LEGAL_TEXT ?? "");
      const legalHeight = legal ? heightOf(`OBSERVACION: ${legal}`, width - 6, { size: 7, align: "justify" }) + 6 : 0;
      const paymentHeight = isCredit ? 0 : 24;
      ensure(30 + 14 + paymentHeight + legalHeight);

      box(left, doc.y, labelWidth, 30);
      box(left + labelWidth, doc.y, width - labelWidth, 30, BLUE);
      text("TOTAL", left + 3, doc.y + 3, labelWidth - 6, { font: BOLD, size: 8 });
      text(pdfMoney(document.total), left + labelWidth, doc.y + 4, width - labelWidth - 8, { size: 22, align: "right" });
      doc.y += 30;

      const wordsHeight = Math.max(13, heightOf(words, width - labelWidth - 6, { size: 7.5 }) + 5);
      box(left, doc.y, labelWidth, wordsHeight);
      box(left + labelWidth, doc.y, width - labelWidth, wordsHeight);
      text("LETRAS", left + 3, doc.y + 3, labelWidth - 6, { font: BOLD, size: 8 });
      text(words, left + labelWidth + 3, doc.y + 3, width - labelWidth - 6, { size: 7.5 });
      doc.y += wordsHeight;

      if (!isCredit) {
        box(left, doc.y, labelWidth, 24);
        box(left + labelWidth, doc.y, width - labelWidth, 24, BLUE);
        text("FORMA DE PAGO", left + 3, doc.y + 3, labelWidth - 6, { font: BOLD, size: 8 });
        text(`PLAZO MÁXIMO DE PAGO ${issuer.PAYMENT_TERM_DAYS ?? ""} DÍAS`, left + labelWidth + 8, doc.y + 4, width - labelWidth - 12, { font: BOLD, size: 16 });
        doc.y += 24;
      }

      if (legal) {
        const top = doc.y;
        box(left, top, width, legalHeight);
        doc.font(BOLD).fontSize(7).fillColor(BLACK).text("OBSERVACION: ", left + 3, top + 3, { width: width - 6, continued: true, align: "justify" });
        doc.font(REGULAR).text(legal, { align: "justify" });
        doc.y = top + legalHeight;
      }
    };

    // — Firma y pago —

    const drawSignature = () => {
      const x = left + 3;
      const w = width - 6;
      const contact = [
        [issuer.COMPANY_MOBILE && `CELULAR. ${issuer.COMPANY_MOBILE}`, issuer.COMPANY_PHONE && `TELÉFONO. ${issuer.COMPANY_PHONE}`].filter(Boolean).join(" Y "),
        issuer.COMPANY_EMAIL && `CORREO ELECTRÓNICO: ${issuer.COMPANY_EMAIL}.`,
        issuer.COMPANY_ADDRESS && `DIRECCIÓN. ${issuer.COMPANY_ADDRESS}`,
      ].filter(Boolean);
      const signatureHeight = images.signature ? 32 : 14;
      // Lo que de verdad ocupa: aire, título, firma, nombre, contacto y la línea de la cuenta bancaria.
      const bankHeight = issuer.COMPANY_BANK_ACCOUNT && !isCredit ? 13 : 0;
      ensure(8 + 11 + signatureHeight + 11 + contact.length * 10 + bankHeight);
      doc.y += 8;
      text("EMITE Y TRANSCRIBE ESTE DOCUMENTO,", x, doc.y, w, { font: BOLD, size: 8, underline: true });
      doc.y += 11;
      tryImage(doc, images.signature, x, doc.y, { fit: [140, 32] });
      doc.y += signatureHeight;
      text(issuer.COMPANY_ISSUER_NAME, x, doc.y, w, { font: BOLD, size: 8, underline: true });
      doc.y += 11;
      for (const line of contact) {
        text(line, x, doc.y, w, { size: 7.5 });
        doc.y += 10;
      }
      if (issuer.COMPANY_BANK_ACCOUNT && !isCredit) {
        doc.y += 2;
        text(`PAGOS POR TRANSFERENCIA ELECTRÓNICA: ${issuer.COMPANY_BANK_ACCOUNT}`, x, doc.y, w, { size: 9 });
      }
    };

    newPage();
    drawTitle();
    drawCorrects();
    drawOwedTo();
    drawCustomer();
    drawLines();
    drawTotals();
    drawSignature();

    // Pie en cada página: QR de pago y "Página X | Y".
    const range = doc.bufferedPageRange();
    for (let i = range.start; i < range.start + range.count; i += 1) {
      doc.switchToPage(i);
      const bottom = doc.page.height - MARGIN;
      const hasQr = tryImage(doc, images.paymentQr, left, bottom - 64, { fit: [64, 64] });
      if (hasQr) text("PARA MAYOR INFORMACIÓN ESCANEA ESTE CÓDIGO QR", left + 76, bottom - 24, 300, { font: BOLD, size: 8, color: GREEN, lineBreak: false });
      text(`Página ${i + 1} | ${range.count}`, right - 150, bottom - 50, 150, { size: 11, color: GREY, align: "right", characterSpacing: 1.5, lineBreak: false });
      // La marca de anulada va al final, encima de las celdas con fondo.
      if (document.state === STATES.CANCELLED) {
        doc.save();
        doc.rotate(-20, { origin: [306, 400] }).fillOpacity(0.25);
        text("ANULADA", 106, 360, 400, { font: BOLD, size: 72, align: "center", color: RED, lineBreak: false });
        doc.restore();
      }
    }
    doc.end();
  });
