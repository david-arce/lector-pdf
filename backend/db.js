import pg from "pg";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Toda la conexión se define con un solo enlace en .env:
//   DATABASE_URL=postgresql://usuario:contraseña@servidor:puerto/base
const DATABASE_URL = process.env.DATABASE_URL;
export const pool = new pg.Pool({ connectionString: DATABASE_URL, max: 10 });

export const query = (text, params) => pool.query(text, params);

async function crearBaseSiFalta() {
  try {
    await pool.query("SELECT 1");
  } catch (err) {
    if (err.code !== "3D000") throw err; // 3D000 = la base de datos no existe
    // Conectarse a la base "postgres" del mismo servidor para crearla.
    const url = new URL(DATABASE_URL);
    const nombre = decodeURIComponent(url.pathname.slice(1));
    url.pathname = "/postgres";
    const admin = new pg.Client({ connectionString: url.toString() });
    await admin.connect();
    await admin.query(`CREATE DATABASE ${admin.escapeIdentifier(nombre)}`);
    await admin.end();
    console.log(`Base de datos "${nombre}" creada.`);
  }
}

export async function inicializar({ avisar = true } = {}) {
  if (!DATABASE_URL) throw new Error("falta DATABASE_URL en backend/.env.");
  await crearBaseSiFalta();
  await pool.query(readFileSync(path.join(__dirname, "schema.sql"), "utf8"));

  if (!avisar) return;
  const { rows } = await pool.query(
    "SELECT 1 FROM usuarios WHERE rol = 'admin' AND activo AND password_hash IS NOT NULL LIMIT 1"
  );
  if (rows.length === 0) console.warn("Aviso: ningún administrador puede ingresar todavía. Crea uno con: pnpm crear-admin");
}

export async function registrar(usuario, accion, { documentoId = null, detalle = null, identificacion } = {}) {
  try {
    await pool.query(
      `INSERT INTO registro_actividad (usuario_id, identificacion, accion, documento_id, detalle)
       VALUES ($1, $2, $3, $4, $5)`,
      [usuario?.id ?? null, usuario?.identificacion ?? identificacion ?? null, accion, documentoId, detalle]
    );
  } catch (err) {
    console.error("No se pudo registrar la actividad:", err.message);
  }
}
