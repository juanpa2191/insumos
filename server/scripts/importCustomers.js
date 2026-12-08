// Carga inicial de clientes desde docs/info/datos faltantes/clientes.csv (resumen de ventas anteriores).
// Crea cada cliente POR EL SERVICE de la aplicación (customers.service.js): mismas reglas que la pantalla
// (tipo de documento, DV calculado por el servidor, municipio DANE, documento único) y bitácora con el
// administrador como autor.
//
// `node scripts/importCustomers.js --dry-run` arma y revisa los datos sin escribir en la BD.
// `node scripts/importCustomers.js` los guarda. Se puede repetir: un cliente con el mismo tipo y número de
// documento (no eliminado) no se vuelve a crear. El resultado queda en docs/info/carga/resultado_clientes.csv.
//
// Lo que el archivo no trae se completa así, y queda anotado en las observaciones del cliente:
// - Municipio: el que nombra la dirección; si no nombra ninguno, Medellín.
// - Dirección vacía o "NO APLICA": "SIN DIRECCIÓN".
// - Documento con DV (o NIT de empresa, 9 dígitos que empiezan en 8 o 9): NIT; si no, cédula de ciudadanía.
// No se carga la fila sin documento o con una cédula imposible: el documento es obligatorio y único.
// docs/info/carga/clientes_correcciones.json trae lo que el usuario completó: por fila, el documento y los
// nombres, o el motivo para no cargarla ("skip"); y en "cambios", correcciones a clientes ya cargados.
import "../src/bootstrap/loadEnv.js";
import { randomUUID } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const SOURCE = fileURLToPath(new URL("../../docs/info/datos faltantes/clientes.csv", import.meta.url));
const RESULT = fileURLToPath(new URL("../../docs/info/carga/resultado_clientes.csv", import.meta.url));
const CORRECTIONS = fileURLToPath(new URL("../../docs/info/carga/clientes_correcciones.json", import.meta.url));
const DRY_RUN = process.argv.includes("--dry-run");

const { prisma } = await import("../src/common/configs/prismaClient.js");
const { DELETED_STATUS } = await import("../src/common/constants/status.constants.js");
const { saveCustomer } = await import("../src/modules/partners/customers/customers.service.js");
const { checkDigit } = await import("../src/common/utils/identityDocument.utils.js");

const ADMIN_PROFILE_ID = 1;
const ID_TYPE = Object.freeze({ NIT: 1, CC: 2 });
const MEDELLIN = 5001;
const LOAD_DATE = new Date().toISOString().slice(0, 10);
const BOM_TEXT = String.fromCodePoint(0xfeff);
const BOM = new RegExp(`^${BOM_TEXT}`);

/** Municipio por texto de la dirección, sin tildes y en mayúsculas. El primero que aparece gana. */
const MUNICIPALITIES = [
  [/PUERTO BERRIO/, 5579],
  [/VEGACHI/, 5858],
  [/RIOHACHA/, 44001],
  [/\bBUGA\b/, 76111],
  [/LA UNION/, 5400],
  [/CARMEN DE VIBORAL/, 5148],
  [/PUERTO JORDAN/, 81065],
  [/GUARNE/, 5318],
  [/LA ESTRELLA/, 5380],
  [/COPACABANA/, 5212],
  [/SABANETA/, 5631],
  [/ENVIGADO|ENVIDAGO/, 5266],
  [/ITAGUI/, 5360],
  [/\bBELLO\b/, 5088],
  [/RIONEGRO/, 5615],
  [/\bCALDAS\b/, 5129],
  [/MEDELLIN/, MEDELLIN],
];

const plain = (text) =>
  String(text ?? "")
    .normalize("NFD")
    .replaceAll(/[̀-ͯ]/g, "")
    .toUpperCase();

const clean = (text) =>
  String(text ?? "")
    .replaceAll("(cid:13)", "")
    .replaceAll("FUNDACI?N", "FUNDACIÓN")
    .replaceAll(/\s+/g, " ")
    .trim();

const EMAIL = /[\w.+-]+@[\w-]+(\.[\w-]+)+/;
const EMAIL_LABEL = /\/?\s*CORRE[OA] ELECTR[OÓ]NICO:?/i;
const NO_CONTACT = new Set(["", "DEL SERVICIO Y/O EQUIPO", "NO APLICA"]);
const NO_ADDRESS = new Set(["", "NO APLICA"]);
const looksLikeAddress = (text) => /\b(CARRERA|CALLE|CRA|CL|CR)\b/i.test(text) && !/^\(?\+?\d/.test(text.trim());

const money = (value) => Number(value || 0).toLocaleString("es-CO");

/** Documento del archivo → tipo, número limpio, persona y avisos. null si no hay documento. */
export const parseDocument = (raw) => {
  const text = clean(raw);
  if (!text || text === "/CC") return null;
  const notes = [];
  const withDv = text.match(/^(.+?)[\s.]*[-–]\s*(\d)$/);
  const number = (withDv ? withDv[1] : text).replaceAll(/\D/g, "");
  const isCompanyNit = number.length === 9 && /^[89]/.test(number);
  const idtId = withDv || isCompanyNit ? ID_TYPE.NIT : ID_TYPE.CC;
  if (withDv && checkDigit(number) !== withDv[2]) {
    notes.push(`DV del archivo ${withDv[2]}, el calculado es ${checkDigit(number)}`);
  }
  if (idtId === ID_TYPE.CC && (number.length < 6 || number.length > 10)) return { invalid: `cédula imposible (${text}): ${number.length} dígitos` };
  if (idtId === ID_TYPE.CC && number.length === 10 && !number.startsWith("1")) notes.push(`cédula con forma rara (${text}): revisar`);
  if (idtId === ID_TYPE.NIT && number.length > 10) notes.push(`NIT con forma rara (${text}): revisar`);
  return { idtId, number, personType: isCompanyNit ? "LEGAL" : "NATURAL", notes };
};

const municipalityOf = (address) => {
  const text = plain(address);
  return MUNICIPALITIES.find(([pattern]) => pattern.test(text))?.[1] ?? null;
};

/** Documento que dio el usuario en clientes_correcciones.json: se toma tal cual, sin las reglas del archivo. */
const correctedDocument = ({ idtId, number }) => ({
  idtId,
  number,
  personType: idtId === ID_TYPE.NIT && number.length === 9 && /^[89]/.test(number) ? "LEGAL" : "NATURAL",
  notes: ["documento dado por el usuario"],
});

/**
 * Una fila del CSV → { input } listo para saveCustomer, o { skip } con el motivo.
 * @param {string[]} cells  Columnas de la fila.
 * @param {object} [fix]  Corrección de la fila en clientes_correcciones.json.
 */
export const buildCustomer = (cells, fix = {}) => {
  let [name, doc, phone, address, contact, purchases, total, last] = cells.map(clean);
  if (fix.skip) return { skip: fix.skip };
  if (/^Y\/O PERSONA/i.test(name)) return { skip: "fila sin cliente (encabezado del formato)" };
  const document = fix.document ? correctedDocument(fix.document) : parseDocument(doc);
  if (!document) return { skip: "sin número de documento" };
  if (document.invalid) return { skip: document.invalid };
  name = fix.businessName ?? name.replace(/\s*-\s*(NOTA CREDITO|CXC \d+)$/i, "");
  if (fix.contactName) contact = fix.contactName;

  const notes = [`Carga inicial ${LOAD_DATE} desde clientes.csv. Histórico: ${purchases} compras por $${money(total)}, última ${last}.`];
  notes.push(...document.notes);
  if (fix.note) notes.push(fix.note);

  if (looksLikeAddress(phone) && !looksLikeAddress(address)) {
    [phone, address] = [address, phone];
    notes.push("teléfono y dirección venían cruzados");
  }

  const emails = [phone, contact].map((t) => t.match(EMAIL)?.[0]).filter(Boolean);
  phone = phone.replace(EMAIL, "").replace(EMAIL_LABEL, "").replace(/^O?\s*TELEFONO\s*/i, "").trim();
  contact = contact.replace(EMAIL, "").replace(EMAIL_LABEL, "").replace(/[/\s]+$/, "").trim();
  if (phone.length > 30) {
    notes.push(`teléfonos: ${phone}`);
    phone = phone.slice(0, 30).replace(/[\s/–-]+\S*$/, "").trim();
  }
  if (NO_CONTACT.has(contact.toUpperCase())) contact = "";

  let munId = fix.munId ?? municipalityOf(address) ?? municipalityOf(phone);
  if (NO_ADDRESS.has(address.toUpperCase())) {
    address = "SIN DIRECCIÓN";
    notes.push("dirección por confirmar");
  }
  if (!munId) {
    munId = MEDELLIN;
    notes.push("municipio supuesto: Medellín");
  }

  return {
    document,
    input: {
      idtId: document.idtId,
      documentNumber: document.number,
      personType: document.personType,
      businessName: name.toUpperCase().slice(0, 150),
      tradeName: fix.tradeName ?? null,
      phone: phone || null,
      email: emails[0]?.toLowerCase() ?? null,
      contactName: contact ? contact.toUpperCase().slice(0, 120) : null,
      contactPhone: null,
      notes: notes.join(" · ").slice(0, 500),
      addresses: [{ name: "PRINCIPAL", address: address.toUpperCase().replace(/^\./, "").slice(0, 200), munId, phone: null, deliveryNotes: null, isMain: true }],
    },
  };
};

const csvCell = (value) => `"${String(value ?? "").replaceAll('"', '""')}"`;

const CUSTOMER_SELECT = {
  cus_id: true,
  idt_id: true,
  cus_document_number: true,
  cus_person_type: true,
  cus_business_name: true,
  cus_trade_name: true,
  cus_phone: true,
  cus_email: true,
  cus_contact_name: true,
  cus_contact_phone: true,
  cus_notes: true,
  tbl_customer_addresses: { where: { cad_active: true }, orderBy: { cad_order: "asc" } },
};

/** Cliente de la BD → input de saveCustomer para editarlo sin perder nada. */
const toInput = (row) => ({
  idtId: row.idt_id,
  documentNumber: row.cus_document_number,
  personType: row.cus_person_type,
  businessName: row.cus_business_name,
  tradeName: row.cus_trade_name,
  phone: row.cus_phone,
  email: row.cus_email,
  contactName: row.cus_contact_name,
  contactPhone: row.cus_contact_phone,
  notes: row.cus_notes,
  addresses: row.tbl_customer_addresses.map((a) => ({
    cadId: a.cad_id,
    name: a.cad_name,
    address: a.cad_address,
    munId: a.mun_id,
    phone: a.cad_phone,
    deliveryNotes: a.cad_delivery_notes,
    isMain: a.cad_is_main,
  })),
});

/**
 * Corrige un cliente ya cargado (clientes_correcciones.json, "cambios"): cambia los campos de `set` y agrega
 * la nota a las observaciones. Ya aplicada si el cliente tiene la nota.
 */
const applyChange = async (change, useId) => {
  const where = { idt_id: change.cliente.idtId, sta_id: { not: DELETED_STATUS } };
  const row =
    (await prisma.tbl_customers.findFirst({ where: { ...where, cus_document_number: change.cliente.number }, select: CUSTOMER_SELECT })) ??
    (change.set.documentNumber
      ? await prisma.tbl_customers.findFirst({ where: { ...where, cus_document_number: change.set.documentNumber }, select: CUSTOMER_SELECT })
      : null);
  if (!row) throw new Error("no se encontró el cliente");
  if (row.cus_notes?.includes(change.note)) return { status: "corrección ya aplicada", cusId: row.cus_id };
  const input = { ...toInput(row), ...change.set, notes: [row.cus_notes, change.note].filter(Boolean).join(" · ").slice(0, 500) };
  if (DRY_RUN) return { status: "se corregiría", cusId: row.cus_id };
  const ctx = { useId, ip: "importCustomers", operationId: randomUUID() };
  await saveCustomer({ cusId: row.cus_id, input, ctx, idempotencyKey: null });
  return { status: "corregido", cusId: row.cus_id };
};

const run = async () => {
  const admin = await prisma.tbl_users.findFirst({
    where: { pro_id: ADMIN_PROFILE_ID, sta_id: { not: DELETED_STATUS } },
    orderBy: { use_id: "asc" },
    select: { use_id: true, use_email: true },
  });
  if (!admin) throw new Error("No hay un usuario con el perfil Administrador para firmar la carga.");

  const corrections = JSON.parse(readFileSync(CORRECTIONS, "utf8"));
  const results = [];
  // Primero las correcciones a clientes ya cargados: una puede cambiar el documento que busca una fila.
  for (const change of corrections.cambios) {
    const label = `cambio ${change.cliente.number}`;
    try {
      const { status, cusId } = await applyChange(change, admin.use_id);
      results.push({ row: "", name: label, document: change.cliente.number, status, cusId, message: change.note });
    } catch (err) {
      results.push({ row: "", name: label, document: change.cliente.number, status: "ERROR", cusId: "", message: err.message });
    }
  }

  const lines = readFileSync(SOURCE, "utf8").replace(BOM, "").split(/\r?\n/).filter(Boolean);
  const seen = new Map();
  for (const [index, line] of lines.slice(1).entries()) {
    const row = index + 2;
    const cells = line.split(";");
    const base = { row, name: clean(cells[0]), document: clean(cells[1]) };
    try {
      if (cells.length !== 8) throw new Error(`la fila trae ${cells.length} columnas, se esperaban 8`);
      const built = buildCustomer(cells, corrections.filas[String(row)]);
      if (built.skip) {
        results.push({ ...base, status: "NO CARGADO", cusId: "", message: built.skip });
        continue;
      }
      const key = `${built.document.idtId}-${built.document.number}`;
      if (seen.has(key)) {
        results.push({ ...base, status: "NO CARGADO", cusId: "", message: `mismo documento que la fila ${seen.get(key)}` });
        continue;
      }
      seen.set(key, row);
      const existing = await prisma.tbl_customers.findFirst({
        where: { idt_id: built.document.idtId, cus_document_number: built.document.number, sta_id: { not: DELETED_STATUS } },
        select: { cus_id: true },
      });
      if (existing) {
        results.push({ ...base, status: "ya existía", cusId: existing.cus_id, message: "", input: built.input });
        continue;
      }
      const message = built.input.notes.split(" · ").slice(1).join(" · ");
      if (DRY_RUN) {
        results.push({ ...base, status: "se crearía", cusId: "", message, input: built.input });
        continue;
      }
      const ctx = { useId: admin.use_id, ip: "importCustomers", operationId: randomUUID() };
      const { cusId } = await saveCustomer({ cusId: 0, input: built.input, ctx, idempotencyKey: null });
      results.push({ ...base, status: "creado", cusId, message, input: built.input });
    } catch (err) {
      results.push({ ...base, status: "ERROR", cusId: "", message: err.message });
    }
  }

  const header = ["fila", "cliente", "documento_archivo", "estado", "cus_id", "tipo", "documento", "municipio", "observaciones"];
  const typeName = (input) => (input?.idtId === ID_TYPE.NIT ? "NIT" : "CC");
  const out = results.map((r) =>
    [r.row, r.name, r.document, r.status, r.cusId, r.input ? typeName(r.input) : "", r.input?.documentNumber ?? "", r.input?.addresses[0].munId ?? "", r.message]
      .map(csvCell)
      .join(";")
  );
  writeFileSync(RESULT, `${BOM_TEXT}${[header.join(";"), ...out].join("\r\n")}\r\n`, "utf8");

  const count = (status) => results.filter((r) => r.status === status).length;
  console.log(`${DRY_RUN ? "PRUEBA (no se escribió nada). " : ""}Autor de la carga: ${admin.use_email}.`);
  console.log(
    `Filas y cambios: ${results.length}. Creados: ${count("creado")}. Se crearían: ${count("se crearía")}. Ya existían: ${count("ya existía")}. ` +
      `Corregidos: ${count("corregido")}. Se corregirían: ${count("se corregiría")}. Corrección ya aplicada: ${count("corrección ya aplicada")}. ` +
      `No cargados: ${count("NO CARGADO")}. Con error: ${count("ERROR")}.`
  );
  const shown = new Set(["ERROR", "NO CARGADO", "creado", "se crearía", "corregido", "se corregiría"]);
  for (const r of results.filter((x) => shown.has(x.status))) console.log(`  ${r.status} ${r.row ? `fila ${r.row} ` : ""}${r.name}: ${r.message}`);
};

try {
  await run();
} finally {
  await prisma.$disconnect();
}
