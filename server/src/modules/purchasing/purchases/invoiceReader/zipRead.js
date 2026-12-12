// Abre en memoria el .zip de la factura electrónica y devuelve sus .xml (DESGLOSE_LECTURA_XML). Sin
// dependencias: el directorio central del zip y `zlib.inflateRawSync` con tope de salida, para que un
// .zip que se infla de más (zip bomb) se corte. Solo "guardado" (0) y "deflate" (8); sin cifrado ni ZIP64.
import { inflateRawSync } from "zlib";

export const MAX_ENTRY_BYTES = 5 * 1024 * 1024;
const MAX_XML_ENTRIES = 20;
const EOCD = 0x06054b50;
const CENTRAL = 0x02014b50;
const LOCAL = 0x04034b50;
const ZIP64 = 0xffffffff;

export class ZipReadError extends Error {}

const fail = (why) => {
  throw new ZipReadError(why);
};

export const isZip = (buffer) => buffer.length >= 4 && buffer.readUInt32LE(0) === LOCAL;

const u16 = (buffer, at) => {
  if (at + 2 > buffer.length) fail("zip cortado");
  return buffer.readUInt16LE(at);
};
const u32 = (buffer, at) => {
  if (at + 4 > buffer.length) fail("zip cortado");
  return buffer.readUInt32LE(at);
};

/** Fin del directorio central: se busca desde el final (el comentario puede medir hasta 65535). */
const endOfCentralDirectory = (buffer) => {
  const lowest = Math.max(0, buffer.length - 22 - 0xffff);
  for (let at = buffer.length - 22; at >= lowest; at -= 1) if (buffer.readUInt32LE(at) === EOCD) return at;
  return fail("sin directorio central");
};

const inflate = (entry, data) => {
  if (entry.method === 0) {
    if (data.length > MAX_ENTRY_BYTES) fail("entrada demasiado grande");
    return data;
  }
  if (entry.method !== 8) fail("método de compresión no soportado");
  try {
    return inflateRawSync(data, { maxOutputLength: MAX_ENTRY_BYTES });
  } catch {
    return fail("entrada dañada o demasiado grande");
  }
};

/**
 * Los .xml del zip como texto, en el orden del directorio. Lanza ZipReadError si está dañado, cifrado o
 * alguna entrada .xml supera el tope.
 * @param {Buffer} buffer
 * @returns {{ name: string, text: string }[]}
 */
export const readZipXmlEntries = (buffer) => {
  if (buffer.length < 22) fail("zip cortado");
  const eocd = endOfCentralDirectory(buffer);
  const count = u16(buffer, eocd + 10);
  const offset = u32(buffer, eocd + 16);
  const entries = [];
  let at = offset;
  for (let n = 0; n < count; n += 1) {
    if (u32(buffer, at) !== CENTRAL) fail("directorio central dañado");
    const flags = u16(buffer, at + 8);
    const method = u16(buffer, at + 10);
    const compressedSize = u32(buffer, at + 20);
    const nameLength = u16(buffer, at + 28);
    const extraLength = u16(buffer, at + 30);
    const commentLength = u16(buffer, at + 32);
    const localOffset = u32(buffer, at + 42);
    if (at + 46 + nameLength > buffer.length) fail("zip cortado");
    const name = buffer.toString("utf8", at + 46, at + 46 + nameLength);
    at += 46 + nameLength + extraLength + commentLength;
    const isXml = /\.xml$/i.test(name) && !name.endsWith("/") && !name.startsWith("__MACOSX/");
    if (!isXml) continue;
    if (entries.length >= MAX_XML_ENTRIES) fail("demasiadas entradas");
    if (flags & 1) fail("zip cifrado");
    if (compressedSize === ZIP64 || localOffset === ZIP64) fail("ZIP64 no soportado");
    entries.push({ name, method, compressedSize, localOffset });
  }
  return entries.map((entry) => {
    if (u32(buffer, entry.localOffset) !== LOCAL) fail("entrada dañada");
    const start = entry.localOffset + 30 + u16(buffer, entry.localOffset + 26) + u16(buffer, entry.localOffset + 28);
    if (start + entry.compressedSize > buffer.length) fail("zip cortado");
    return { name: entry.name, text: inflate(entry, buffer.subarray(start, start + entry.compressedSize)).toString("utf8") };
  });
};
