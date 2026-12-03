// `npm run job -- <nombre>`: corre un proceso programado una vez (src/cron/index.js). Sirve para probar
// en desarrollo, donde los jobs no arrancan solos.
import "../src/bootstrap/loadEnv.js";

const name = process.argv[2];
const { CRON_JOBS, runJob } = await import("../src/cron/index.js");
const { prisma } = await import("../src/common/configs/prismaClient.js");

if (!name) {
  console.error(`Uso: npm run job -- <nombre>. Disponibles: ${CRON_JOBS.map((j) => j.name).join(", ")}.`);
  process.exit(1);
}

try {
  const result = await runJob(name);
  console.log(`${name}: ${JSON.stringify(result ?? {})}`);
} catch (err) {
  console.error(err.message);
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
