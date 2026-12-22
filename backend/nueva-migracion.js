// Crea una migración con las diferencias entre la base de datos y prisma/schema.prisma: pnpm nueva-migracion nombre
// Solo lee la base; el cambio se aplica al arrancar el servidor. No usa "prisma migrate dev", que puede pedir borrar los datos.
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { prisma } from "./db.js";
import { ejecutarPrisma, migrar } from "./migrar.js";

const nombre = process.argv.slice(2).join("_").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "_");
try {
  if (!nombre) throw new Error("escribe un nombre, por ejemplo: pnpm nueva-migracion agregar_telefono");
  await migrar(); // la comparación solo es correcta si la base está al día
  const sql = await ejecutarPrisma("migrate", "diff", "--from-config-datasource", "--to-schema", "prisma/schema.prisma", "--script");
  if (!/^\s*[A-Z]/m.test(sql.replace(/^--.*$/gm, ""))) {
    console.log("No hay cambios: la base de datos ya coincide con prisma/schema.prisma.");
  } else {
    const fecha = new Date().toISOString().replace(/\D/g, "").slice(0, 14);
    const carpeta = path.join(path.dirname(fileURLToPath(import.meta.url)), "prisma", "migrations", `${fecha}_${nombre}`);
    mkdirSync(carpeta);
    writeFileSync(path.join(carpeta, "migration.sql"), sql);
    console.log(`Creada ${path.join(carpeta, "migration.sql")}\n\n${sql}\nRevísala: se aplicará la próxima vez que arranque el servidor.`);
  }
} catch (err) {
  console.error("No se pudo crear la migración:", err.message);
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
