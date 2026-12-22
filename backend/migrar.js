// Aplica las migraciones pendientes de prisma/migrations. Prisma anota las aplicadas en la tabla _prisma_migrations.
import { execFile } from "node:child_process";
import { readdirSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { prisma } from "./db.js";

const CARPETA = path.dirname(fileURLToPath(import.meta.url));
const INICIAL = "0_inicial";
const requerir = createRequire(import.meta.url);
const PRISMA = path.join(path.dirname(requerir.resolve("prisma/package.json")), requerir("prisma/package.json").bin.prisma);

export async function ejecutarPrisma(...args) {
  try {
    const { stdout } = await promisify(execFile)(process.execPath, [PRISMA, ...args], {
      cwd: CARPETA,
      env: { ...process.env, CHECKPOINT_DISABLE: "1", PRISMA_HIDE_UPDATE_MESSAGE: "1" },
    });
    return stdout;
  } catch (err) {
    throw new Error((err.stderr || err.stdout || err.message).trim());
  }
}

// null si la base de datos todavía no existe (Prisma la crea al migrar).
async function estadoActual() {
  try {
    const [t] = await prisma.$queryRaw`
      SELECT to_regclass('public._prisma_migrations') IS NOT NULL AS historial,
             to_regclass('public.usuarios') IS NOT NULL AS tablas`;
    const aplicadas = t.historial
      ? await prisma.$queryRaw`SELECT migration_name AS nombre FROM _prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL`
      : [];
    return { ...t, aplicadas: new Set(aplicadas.map((m) => m.nombre)) };
  } catch (err) {
    if (err.message.includes("3D000")) return null; // 3D000 = la base de datos no existe
    throw err;
  }
}

export async function migrar() {
  const estado = await estadoActual();
  const pendientes = readdirSync(path.join(CARPETA, "prisma", "migrations"), { withFileTypes: true })
    .filter((d) => d.isDirectory() && !estado?.aplicadas.has(d.name))
    .map((d) => d.name);
  if (pendientes.length === 0) return;

  // Base creada antes de usar Prisma: completar lo que falte (sin tocar los datos) y anotar la migración inicial.
  if (estado?.tablas && !estado.historial) {
    await ejecutarPrisma("db", "execute", "--file", `prisma/migrations/${INICIAL}/migration.sql`);
    await ejecutarPrisma("migrate", "resolve", "--applied", INICIAL);
  }
  await ejecutarPrisma("migrate", "deploy");
  console.log(`Migraciones aplicadas: ${pendientes.join(", ")}`);
}
