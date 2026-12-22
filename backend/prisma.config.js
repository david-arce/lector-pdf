import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

// Los comandos de Prisma usan la misma DATABASE_URL que el servidor.
const env = fileURLToPath(new URL(".env", import.meta.url));
if (existsSync(env)) process.loadEnvFile(env);

export default {
  schema: "prisma/schema.prisma",
  migrations: { path: "prisma/migrations" },
  datasource: { url: process.env.DATABASE_URL ?? "" },
};
