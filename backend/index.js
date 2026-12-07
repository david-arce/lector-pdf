import express from "express";
import multer from "multer";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { inicializar, query, registrar } from "./db.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// API_PORT para desarrollo local; en Railway (y la mayoría de hostings) el puerto llega en PORT.
const PORT = process.env.API_PORT || process.env.PORT || 3001;
const DIST_DIR = path.join(__dirname, "..", "frontend", "dist");
const SESION_HORAS = 8;
const MAX_MB = 50;
const ES_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ES_ID = /^\d{5,20}$/;

// ---------- Autenticación ----------
async function autenticar(req, res, next) {
  const token = req.get("Authorization")?.replace(/^Bearer /, "");
  if (!token || !ES_UUID.test(token)) return res.status(401).json({ error: "Sesión no válida o expirada." });
  const { rows } = await query(
    `SELECT u.id, u.identificacion, u.nombre, u.rol
       FROM sesiones s JOIN usuarios u ON u.id = s.usuario_id
      WHERE s.token = $1 AND s.expira_en > now() AND u.activo`,
    [token]
  );
  if (!rows[0]) return res.status(401).json({ error: "Sesión no válida o expirada." });
  req.usuario = rows[0];
  req.token = token;
  next();
}

function soloAdmin(req, res, next) {
  if (req.usuario.rol !== "admin") return res.status(403).json({ error: "Solo el administrador puede hacer esto." });
  next();
}

const publico = (u) => ({ id: u.identificacion, nombre: u.nombre, rol: u.rol });

// ---------- API ----------
const app = express();
app.use(express.json());

app.post("/api/login", async (req, res) => {
  const id = String(req.body?.id ?? "").trim();
  if (!ES_ID.test(id)) return res.status(400).json({ error: "Ingresa un número de identificación válido." });

  const { rows } = await query("SELECT * FROM usuarios WHERE identificacion = $1 AND activo", [id]);
  const usuario = rows[0];
  if (!usuario) {
    await registrar(null, "login_denegado", { identificacion: id });
    return res.status(403).json({ error: "Acceso denegado: ID no autorizado." });
  }

  await query("DELETE FROM sesiones WHERE expira_en < now()");
  const s = await query(
    `INSERT INTO sesiones (usuario_id, expira_en) VALUES ($1, now() + make_interval(hours => $2)) RETURNING token`,
    [usuario.id, SESION_HORAS]
  );
  await registrar(usuario, "login");
  res.json({ token: s.rows[0].token, ...publico(usuario) });
});

app.get("/api/me", autenticar, (req, res) => res.json(publico(req.usuario)));

app.post("/api/logout", autenticar, async (req, res) => {
  await query("DELETE FROM sesiones WHERE token = $1", [req.token]);
  res.json({ ok: true });
});

// ----- Documentos -----
app.get("/api/documentos", autenticar, async (req, res) => {
  const { rows } = await query(
    `SELECT d.id, d.nombre, d.tamano, d.creado_en AS fecha, u.identificacion AS "subidoPor"
       FROM documentos d LEFT JOIN usuarios u ON u.id = d.subido_por
      ORDER BY d.creado_en DESC`
  );
  res.json(rows);
});

app.get("/api/documentos/:id", autenticar, async (req, res) => {
  if (!ES_UUID.test(req.params.id)) return res.status(404).json({ error: "Documento no encontrado." });
  const { rows } = await query("SELECT nombre, contenido FROM documentos WHERE id = $1", [req.params.id]);
  if (!rows[0]) return res.status(404).json({ error: "Documento no encontrado." });
  await registrar(req.usuario, "ver_documento", { documentoId: req.params.id, detalle: rows[0].nombre });
  res.set({ "Content-Type": "application/pdf", "Content-Disposition": "inline", "Cache-Control": "no-store" });
  res.send(rows[0].contenido);
});

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_MB * 1024 * 1024 } });

app.post("/api/documentos", autenticar, soloAdmin, upload.single("archivo"), async (req, res) => {
  const f = req.file;
  if (!f) return res.status(400).json({ error: "No se recibió ningún archivo." });
  if (f.buffer.subarray(0, 5).toString() !== "%PDF-") return res.status(400).json({ error: "El archivo no es un PDF válido." });

  const nombre = Buffer.from(f.originalname, "latin1").toString("utf8").slice(0, 255);
  const { rows } = await query(
    `INSERT INTO documentos (nombre, tamano, contenido, subido_por) VALUES ($1, $2, $3, $4)
     RETURNING id, nombre, tamano, creado_en AS fecha`,
    [nombre, f.size, f.buffer, req.usuario.id]
  );
  await registrar(req.usuario, "subir_documento", { documentoId: rows[0].id, detalle: nombre });
  res.status(201).json(rows[0]);
});

app.delete("/api/documentos/:id", autenticar, soloAdmin, async (req, res) => {
  if (!ES_UUID.test(req.params.id)) return res.status(404).json({ error: "Documento no encontrado." });
  const { rows } = await query("DELETE FROM documentos WHERE id = $1 RETURNING nombre", [req.params.id]);
  if (!rows[0]) return res.status(404).json({ error: "Documento no encontrado." });
  await registrar(req.usuario, "eliminar_documento", { documentoId: req.params.id, detalle: rows[0].nombre });
  res.json({ ok: true });
});

// ----- Usuarios (solo administrador) -----
app.get("/api/usuarios", autenticar, soloAdmin, async (req, res) => {
  const { rows } = await query(
    "SELECT id, identificacion, nombre, rol, activo, creado_en FROM usuarios ORDER BY rol, identificacion"
  );
  res.json(rows);
});

app.post("/api/usuarios", autenticar, soloAdmin, async (req, res) => {
  const identificacion = String(req.body?.identificacion ?? "").trim();
  const nombre = String(req.body?.nombre ?? "").trim().slice(0, 120) || null;
  const rol = req.body?.rol;
  if (!ES_ID.test(identificacion)) return res.status(400).json({ error: "El ID debe tener entre 5 y 20 dígitos." });
  if (!["admin", "lector"].includes(rol)) return res.status(400).json({ error: "Rol no válido." });

  const { rows } = await query(
    `INSERT INTO usuarios (identificacion, nombre, rol) VALUES ($1, $2, $3)
     ON CONFLICT (identificacion) DO NOTHING
     RETURNING id, identificacion, nombre, rol, activo, creado_en`,
    [identificacion, nombre, rol]
  );
  if (!rows[0]) return res.status(409).json({ error: "Ya existe un usuario con ese ID." });
  await registrar(req.usuario, "crear_usuario", { detalle: `${identificacion} (${rol})` });
  res.status(201).json(rows[0]);
});

app.patch("/api/usuarios/:id", autenticar, soloAdmin, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) return res.status(404).json({ error: "Usuario no encontrado." });
  if (id === req.usuario.id) return res.status(400).json({ error: "No puedes modificar tu propio usuario." });

  const { activo, rol } = req.body ?? {};
  if (activo !== undefined && typeof activo !== "boolean") return res.status(400).json({ error: "Valor no válido." });
  if (rol !== undefined && !["admin", "lector"].includes(rol)) return res.status(400).json({ error: "Rol no válido." });

  const { rows } = await query(
    `UPDATE usuarios SET activo = COALESCE($2, activo), rol = COALESCE($3, rol) WHERE id = $1
     RETURNING id, identificacion, nombre, rol, activo, creado_en`,
    [id, activo ?? null, rol ?? null]
  );
  if (!rows[0]) return res.status(404).json({ error: "Usuario no encontrado." });
  // Cerrar sus sesiones para que el cambio aplique de inmediato.
  await query("DELETE FROM sesiones WHERE usuario_id = $1", [id]);
  const cambio = [activo !== undefined && (activo ? "activado" : "desactivado"), rol && `rol ${rol}`].filter(Boolean).join(", ");
  await registrar(req.usuario, "modificar_usuario", { detalle: `${rows[0].identificacion}: ${cambio}` });
  res.json(rows[0]);
});

// ----- Actividad (solo administrador) -----
app.get("/api/actividad", autenticar, soloAdmin, async (req, res) => {
  const { rows } = await query(
    `SELECT id, identificacion, accion, detalle, creado_en FROM registro_actividad
      ORDER BY creado_en DESC LIMIT 200`
  );
  res.json(rows);
});

// En producción el mismo servidor entrega la página compilada.
if (existsSync(DIST_DIR)) app.use(express.static(DIST_DIR));

app.use((err, req, res, next) => {
  if (err.code === "LIMIT_FILE_SIZE") return res.status(413).json({ error: `El archivo supera el máximo de ${MAX_MB} MB.` });
  console.error(err);
  res.status(500).json({ error: "Error interno del servidor." });
});

try {
  await inicializar();
  app.listen(PORT, () => console.log(`Servidor en http://localhost:${PORT}`));
} catch (err) {
  console.error("No se pudo conectar a PostgreSQL:", err.message);
  console.error("Revisa DATABASE_URL en backend/.env.");
  process.exit(1);
}
