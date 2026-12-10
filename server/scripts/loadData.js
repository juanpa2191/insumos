// Carga de los datos iniciales en la BD de DATABASE_URL, con un solo comando: `npm run db:load` desde server/.
// Corre en orden los scripts de carga, cada uno por los services de la aplicación (mismas reglas que la
// pantalla, bitácora con el administrador como autor):
//
//   1. importPortfolio   catálogos (categorías, marcas, laboratorios, presentaciones, formas farmacéuticas,
//                        vías de administración) y productos
//   2. importLots        lotes del portafolio con su vencimiento, sin existencia
//   3. importCustomers   clientes
//   4. importSuppliers   proveedores (docs/info/carga/proveedores.json)
//
// Sin compras: crean existencias. Si hacen falta, aparte: `node scripts/copyPurchases.js`.
// Para un servidor nuevo, lo mismo en un solo SQL: `npm run db:build-sql` (buildDataSql.js).
//
// Se puede repetir: cada paso salta lo que ya existe. Si un paso falla, se detiene ahí.
// La BD tiene que estar creada antes (`npm run db:setup`, o el pre-deploy en Railway).
// Antes de empezar muestra a qué BD va a escribir y espera 10 segundos: Ctrl+C para cancelar.
import "../src/bootstrap/loadEnv.js";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const STEPS = ["importPortfolio", "importLots", "importCustomers", "importSuppliers"];
const WAIT_SECONDS = 10;
const SERVER_DIR = fileURLToPath(new URL("..", import.meta.url));

const target = () => {
  try {
    const url = new URL(process.env.DATABASE_URL);
    return `${url.hostname}:${url.port || 3306}${url.pathname}`;
  } catch {
    throw new Error("DATABASE_URL no es una URL válida.");
  }
};

console.log(`Base de datos de destino: ${target()}`);
console.log(`Empieza en ${WAIT_SECONDS} segundos. Ctrl+C para cancelar.`);
await new Promise((resolve) => setTimeout(resolve, WAIT_SECONDS * 1000));

for (const [index, step] of STEPS.entries()) {
  console.log(`\n=== ${index + 1}/${STEPS.length} ${step} ===`);
  const started = Date.now();
  const { status } = spawnSync(process.execPath, [`scripts/${step}.js`], { cwd: SERVER_DIR, stdio: "inherit", env: process.env });
  if (status !== 0) {
    console.error(`\n${step} falló: la carga se detuvo aquí. Corrige el error y vuelve a correr el comando: lo ya cargado se salta.`);
    process.exit(status ?? 1);
  }
  console.log(`(${Math.round((Date.now() - started) / 1000)} s)`);
}
console.log("\nCarga completa.");
