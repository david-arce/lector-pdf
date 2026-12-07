import pg from "pg";
import { hashPassword, passwordValida, PASSWORD_MIN } from "./auth.js";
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

export async function inicializar() {
  if (!DATABASE_URL) throw new Error("falta DATABASE_URL en backend/.env.");
  await crearBaseSiFalta();
  await pool.query(readFileSync(path.join(__dirname, "schema.sql"), "utf8"));

  // Administrador inicial: ADMIN_ID y ADMIN_PASSWORD en .env.
  const adminId = process.env.ADMIN_ID?.trim();
  const adminPw = process.env.ADMIN_PASSWORD;
  const { rows } = await pool.query("SELECT 1 FROM usuarios WHERE rol = 'admin' AND activo LIMIT 1");

  if (rows.length === 0) {
    if (!/^\d{5,20}$/.test(adminId || "") || !passwordValida(adminPw)) {
      console.warn(`Aviso: no hay administrador. Define ADMIN_ID y ADMIN_PASSWORD (mín. ${PASSWORD_MIN} caracteres) en .env y reinicia.`);
      return;
    }
    await pool.query(
      `INSERT INTO usuarios (identificacion, nombre, rol, password_hash) VALUES ($1, 'Administrador', 'admin', $2)
       ON CONFLICT (identificacion) DO UPDATE SET rol = 'admin', activo = TRUE, password_hash = EXCLUDED.password_hash`,
      [adminId, await hashPassword(adminPw)]
    );
    console.log(`Administrador inicial creado con ID ${adminId}.`);
  } else if (adminId && passwordValida(adminPw)) {
    // Si el administrador de ADMIN_ID aún no tiene contraseña, se le asigna ADMIN_PASSWORD.
    // Una vez asignada, cambiar ADMIN_PASSWORD no tiene efecto: se cambia desde la aplicación.
    const r = await pool.query(
      `UPDATE usuarios SET password_hash = $2
        WHERE identificacion = $1 AND rol = 'admin' AND password_hash IS NULL
        RETURNING id`,
      [adminId, await hashPassword(adminPw)]
    );
    if (r.rows[0]) {
      await pool.query("DELETE FROM sesiones WHERE usuario_id = $1", [r.rows[0].id]);
      console.log(`Contraseña asignada al administrador ${adminId}.`);
    }
  }

  const sinPw = await pool.query(
    "SELECT identificacion FROM usuarios WHERE rol = 'admin' AND activo AND password_hash IS NULL"
  );
  for (const u of sinPw.rows) {
    console.warn(`Aviso: el administrador ${u.identificacion} no tiene contraseña y no podrá ingresar. Define ADMIN_PASSWORD en .env.`);
  }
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
