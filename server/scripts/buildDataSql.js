// Genera docs/info/carga/datos_iniciales.sql: un solo script SQL con los datos iniciales del negocio, para
// montar un servidor nuevo desde cero sin correr los scripts de carga uno por uno.
//
// Cómo lo arma, desde server/ con el DATABASE_URL de desarrollo: `npm run db:build-sql`
//   1. Crea una BD temporal en el mismo servidor MySQL (necesita permiso para crear bases) y la arma con
//      `db:setup` (bdtemplate.sql, migraciones y seed).
//   2. Carga los datos POR LOS SERVICES de la aplicación, con los mismos scripts de `npm run db:load`:
//      importPortfolio, importLots, importCustomers (dos veces: la segunda aplica las correcciones a clientes
//      ya creados) e importSuppliers. Así el SQL trae lo mismo que la carga por la aplicación, con su bitácora.
//   3. Escribe los INSERT de las tablas que llenó la carga, más el logo y la firma de la BD de desarrollo.
//   4. Borra la BD temporal. Los resultado_*.csv de docs/info/carga/ quedan como estaban.
//
// Sin compras: cambian con el tiempo y crean existencias (ver copyPurchases.js).
//
// Cómo se usa el SQL en el servidor nuevo: primero `npm run db:setup` (crea las tablas y el administrador,
// que debe ser el usuario 1), después el SQL completo, una sola vez, en una BD sin estos datos. Los ids van
// explícitos para que las relaciones y la bitácora coincidan; si la BD ya tiene productos, el script se
// detiene en la primera línea y no escribe nada (todo va en una transacción).
import "../src/bootstrap/loadEnv.js";
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import mariadb from "mariadb";
import { parseDatabaseUrl } from "../src/common/configs/dbUrl.config.js";

const SERVER_DIR = fileURLToPath(new URL("..", import.meta.url));
const CARGA = fileURLToPath(new URL("../../docs/info/carga/", import.meta.url));
const OUTPUT = join(CARGA, "datos_iniciales.sql");
const BUILD_DB = "datos_iniciales_build";
const BATCH = 100;
const LOAD_STEPS = ["importPortfolio", "importLots", "importCustomers", "importCustomers", "importSuppliers"];

// En orden de dependencias: cada tabla después de las que referencia.
const TABLES = [
  "tbl_categories",
  "tbl_brands",
  "tbl_laboratories",
  "tbl_presentations",
  "tbl_pharmaceutical_forms",
  "tbl_administration_routes",
  "tbl_products",
  "tbl_product_barcodes",
  "tbl_product_ingredients",
  "tbl_product_routes",
  "tbl_inventory_lots",
  "tbl_suppliers",
  "tbl_customers",
  "tbl_customer_addresses",
  "tbl_audit_log",
];

const sourceUrl = process.env.DATABASE_URL;
const buildUrl = (() => {
  const url = new URL(sourceUrl);
  url.pathname = `/${BUILD_DB}`;
  return url.toString();
})();

const connect = (url) =>
  mariadb.createConnection({ ...parseDatabaseUrl(url), timezone: "+00:00", dateStrings: true, bigIntAsNumber: true, decimalAsNumber: false });

const runStep = (script, env) => {
  const { status } = spawnSync(process.execPath, [`scripts/${script}.js`], { cwd: SERVER_DIR, stdio: ["ignore", "ignore", "inherit"], env });
  if (status !== 0) throw new Error(`${script} falló (código ${status}).`);
};

const escape = (value) => {
  if (value === null || value === undefined) return "NULL";
  if (Buffer.isBuffer(value)) return `X'${value.toString("hex")}'`;
  if (typeof value === "number" || typeof value === "bigint") return String(value);
  if (typeof value === "boolean") return value ? "1" : "0";
  const text = typeof value === "object" ? JSON.stringify(value) : String(value);
  return `'${text.replaceAll("\\", "\\\\").replaceAll("'", "''").replaceAll("\0", "\\0").replaceAll("\n", "\\n").replaceAll("\r", "\\r").replaceAll("\x1a", "\\Z")}'`;
};

/** INSERT de las columnas que se escriben (sin las generadas), en lotes. */
const dumpTable = async (conn, table) => {
  const columns = (
    await conn.query(
      "SELECT column_name AS name FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = ? AND extra NOT IN ('VIRTUAL GENERATED', 'STORED GENERATED') ORDER BY ordinal_position",
      [table]
    )
  ).map((c) => c.name);
  if (!columns.length) throw new Error(`La tabla ${table} no existe en la BD temporal.`);
  const list = columns.map((c) => `\`${c}\``).join(", ");
  const rows = await conn.query(`SELECT ${list} FROM \`${table}\` ORDER BY 1`);
  const statements = [`-- ${table}: ${rows.length} filas`];
  for (let i = 0; i < rows.length; i += BATCH) {
    const values = rows.slice(i, i + BATCH).map((row) => `(${columns.map((c) => escape(row[c])).join(", ")})`);
    statements.push(`INSERT INTO \`${table}\` (${list}) VALUES\n${values.join(",\n")};`);
  }
  return { sql: statements.join("\n"), count: rows.length };
};

/** Logo y firma de la BD de desarrollo: se suben a mano en Parámetros, ningún script los carga. */
const dumpImages = async () => {
  const conn = await connect(sourceUrl);
  try {
    const rows = await conn.query("SELECT cim_key, cim_mime, cim_data, cim_size FROM tbl_company_images ORDER BY cim_key");
    const sql = rows.map(
      (r) =>
        `INSERT INTO \`tbl_company_images\` (\`cim_key\`, \`cim_mime\`, \`cim_data\`, \`cim_size\`, \`cim_update_by\`) VALUES ` +
        `(${escape(r.cim_key)}, ${escape(r.cim_mime)}, ${escape(r.cim_data)}, ${r.cim_size}, 1)\n` +
        "  ON DUPLICATE KEY UPDATE `cim_mime` = VALUES(`cim_mime`), `cim_data` = VALUES(`cim_data`), `cim_size` = VALUES(`cim_size`);"
    );
    return { sql: [`-- tbl_company_images: ${rows.length} imágenes (${rows.map((r) => r.cim_key).join(", ")})`, ...sql].join("\n"), count: rows.length };
  } finally {
    await conn.end();
  }
};

const backupResults = () => {
  const dir = mkdtempSync(join(tmpdir(), "resultados-"));
  const files = readdirSync(CARGA).filter((f) => f.startsWith("resultado_"));
  for (const f of files) copyFileSync(join(CARGA, f), join(dir, f));
  return () => {
    for (const f of readdirSync(CARGA).filter((name) => name.startsWith("resultado_") && !files.includes(name))) rmSync(join(CARGA, f));
    for (const f of files) copyFileSync(join(dir, f), join(CARGA, f));
    rmSync(dir, { recursive: true, force: true });
  };
};

const dropBuildDb = async () => {
  const conn = await connect(sourceUrl);
  try {
    await conn.query(`DROP DATABASE IF EXISTS \`${BUILD_DB}\``);
  } finally {
    await conn.end();
  }
};

const run = async () => {
  if (!existsSync(join(CARGA, "proveedores.json"))) throw new Error("Falta docs/info/carga/proveedores.json (node scripts/importSuppliers.js --export).");
  await dropBuildDb();
  const restoreResults = backupResults();
  const env = { ...process.env, DATABASE_URL: buildUrl, SEED_ADMIN_EMAIL: "admin@build.local", SEED_ADMIN_PASSWORD: "build-only-password-1" };
  try {
    console.log(`BD temporal ${BUILD_DB}: esquema, migraciones y seed...`);
    runStep("dbSetup", env);
    for (const step of LOAD_STEPS) {
      console.log(`  ${step}...`);
      runStep(step, env);
    }

    const conn = await connect(buildUrl);
    const parts = [];
    const summary = [];
    try {
      for (const table of TABLES) {
        const { sql, count } = await dumpTable(conn, table);
        if (!count) continue;
        parts.push(sql);
        summary.push(`${table} ${count}`);
      }
    } finally {
      await conn.end();
    }
    const images = await dumpImages();
    if (images.count) {
      parts.push(images.sql);
      summary.push(`tbl_company_images ${images.count}`);
    }

    const header = [
      "-- Datos iniciales del negocio. Lo genera server/scripts/buildDataSql.js (npm run db:build-sql): no editar a mano.",
      `-- Generado: ${new Date().toISOString()}`,
      `-- Contiene: ${summary.join(", ")}.`,
      "--",
      "-- Uso, en un servidor nuevo: 1) npm run db:setup (tablas, migraciones y administrador, que queda como usuario 1);",
      "-- 2) este script completo, una sola vez. Datos reales de clientes y proveedores: no subirlo a un repositorio público.",
      "",
      "SET NAMES utf8mb4;",
      "SET time_zone = '+00:00';",
      "",
      "-- Si la BD ya tiene productos, la siguiente línea falla (\"Subquery returns more than 1 row\") y no se escribe nada.",
      "SELECT IF((SELECT COUNT(*) FROM `tbl_products`) = 0, 1, (SELECT 1 UNION SELECT 2)) AS `bd_sin_productos`;",
      "",
      "START TRANSACTION;",
      "",
    ];
    writeFileSync(OUTPUT, `${header.join("\n")}${parts.join("\n\n")}\n\nCOMMIT;\n`, "utf8");
    console.log(`Escrito docs/info/carga/datos_iniciales.sql: ${summary.join(", ")}.`);
  } finally {
    restoreResults();
    await dropBuildDb();
  }
};

await run();
