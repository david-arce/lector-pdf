import express from "express";
import multer from "multer";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { inicializar, query, registrar } from "./db.js";
import { hashPassword, passwordValida, PASSWORD_MIN, verificarPassword } from "./auth.js";
import { ErrorExcel, leerUsuarios } from "./importar-usuarios.js";
import { docxAPdf, ErrorConversion, esDocx } from "./convertir-docx.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// API_PORT para desarrollo local; en Railway (y la mayoría de hostings) el puerto llega en PORT.
const PORT = process.env.API_PORT || process.env.PORT || 3001;
const DIST_DIR = path.join(__dirname, "..", "frontend", "dist");
const SESION_HORAS = 8;
const MAX_MB = 50;
const MAX_EXCEL_MB = 2;
const ES_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ES_ID = /^\d{5,20}$/;
const MAX_INTENTOS = 5; // intentos de contraseña antes de bloquear
const BLOQUEO_MIN = 15; // minutos de bloqueo
const ERROR_PW = `La contraseña debe tener entre ${PASSWORD_MIN} y 128 caracteres.`;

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

  // Los administradores necesitan además su contraseña.
  if (usuario.rol === "admin") {
    if (!usuario.password_hash) {
      return res.status(403).json({ error: "Este administrador aún no tiene contraseña configurada." });
    }
    if (usuario.bloqueado_hasta && new Date(usuario.bloqueado_hasta) > new Date()) {
      const min = Math.ceil((new Date(usuario.bloqueado_hasta) - new Date()) / 60000);
      return res.status(429).json({ error: `Demasiados intentos fallidos. Intenta de nuevo en ${min} min.` });
    }
    const password = req.body?.password;
    if (!password) return res.json({ requierePassword: true }); // primer paso: pedir la contraseña

    if (!(await verificarPassword(password, usuario.password_hash))) {
      const { rows: [r] } = await query(
        `UPDATE usuarios
            SET intentos_fallidos = CASE WHEN intentos_fallidos + 1 >= $2 THEN 0 ELSE intentos_fallidos + 1 END,
                bloqueado_hasta   = CASE WHEN intentos_fallidos + 1 >= $2 THEN now() + make_interval(mins => $3) ELSE NULL END
          WHERE id = $1
          RETURNING bloqueado_hasta`,
        [usuario.id, MAX_INTENTOS, BLOQUEO_MIN]
      );
      await registrar(usuario, r.bloqueado_hasta ? "bloqueo_por_intentos" : "password_incorrecta");
      return res.status(403).json({
        error: r.bloqueado_hasta
          ? `Demasiados intentos fallidos. Intenta de nuevo en ${BLOQUEO_MIN} min.`
          : "Contraseña incorrecta.",
      });
    }
    await query("UPDATE usuarios SET intentos_fallidos = 0, bloqueado_hasta = NULL WHERE id = $1", [usuario.id]);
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

// El administrador cambia su propia contraseña (pide la actual).
app.post("/api/me/password", autenticar, soloAdmin, async (req, res) => {
  const { actual, nueva } = req.body ?? {};
  if (!passwordValida(nueva)) return res.status(400).json({ error: ERROR_PW });
  const { rows } = await query("SELECT password_hash FROM usuarios WHERE id = $1", [req.usuario.id]);
  if (!(await verificarPassword(actual, rows[0]?.password_hash))) {
    return res.status(403).json({ error: "La contraseña actual no es correcta." });
  }
  await query("UPDATE usuarios SET password_hash = $2 WHERE id = $1", [req.usuario.id, await hashPassword(nueva)]);
  // Cierra sus otras sesiones abiertas; conserva la actual.
  await query("DELETE FROM sesiones WHERE usuario_id = $1 AND token <> $2", [req.usuario.id, req.token]);
  await registrar(req.usuario, "cambiar_password");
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

// Descargar el archivo original: cualquier usuario con sesión.
app.get("/api/documentos/:id/descargar", autenticar, async (req, res) => {
  if (!ES_UUID.test(req.params.id)) return res.status(404).json({ error: "Documento no encontrado." });
  const { rows } = await query("SELECT nombre, contenido FROM documentos WHERE id = $1", [req.params.id]);
  if (!rows[0]) return res.status(404).json({ error: "Documento no encontrado." });
  await registrar(req.usuario, "descargar_documento", { documentoId: req.params.id, detalle: rows[0].nombre });
  res.attachment(rows[0].nombre).set({ "Content-Type": "application/pdf", "Cache-Control": "no-store" });
  res.send(rows[0].contenido);
});

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_MB * 1024 * 1024 } });

app.post("/api/documentos", autenticar, soloAdmin, upload.single("archivo"), async (req, res) => {
  const f = req.file;
  if (!f) return res.status(400).json({ error: "No se recibió ningún archivo." });

  let nombre = Buffer.from(f.originalname, "latin1").toString("utf8").slice(0, 255);
  let pdf = f.buffer;
  const esWord = /\.docx$/i.test(nombre);
  if (esWord) {
    if (!esDocx(f.buffer)) {
      return res.status(400).json({ error: "El archivo no es un .docx válido o está protegido con contraseña." });
    }
    try {
      pdf = await docxAPdf(f.buffer);
    } catch (err) {
      if (err instanceof ErrorConversion) return res.status(err.estado).json({ error: err.message });
      throw err;
    }
    nombre = nombre.replace(/\.docx$/i, ".pdf");
  }
  if (pdf.subarray(0, 5).toString() !== "%PDF-") return res.status(400).json({ error: "El archivo no es un PDF válido." });

  const { rows } = await query(
    `INSERT INTO documentos (nombre, tamano, contenido, subido_por) VALUES ($1, $2, $3, $4)
     RETURNING id, nombre, tamano, creado_en AS fecha`,
    [nombre, pdf.length, pdf, req.usuario.id]
  );
  await registrar(req.usuario, "subir_documento", {
    documentoId: rows[0].id,
    detalle: esWord ? `${nombre} (convertido desde .docx)` : nombre,
  });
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
const CAMPOS_USUARIO = `id, identificacion, nombre, rol, activo, creado_en, password_hash IS NOT NULL AS "tienePassword"`;

app.get("/api/usuarios", autenticar, soloAdmin, async (req, res) => {
  const { rows } = await query(`SELECT ${CAMPOS_USUARIO} FROM usuarios ORDER BY rol, identificacion`);
  res.json(rows);
});

app.post("/api/usuarios", autenticar, soloAdmin, async (req, res) => {
  const identificacion = String(req.body?.identificacion ?? "").trim();
  const nombre = String(req.body?.nombre ?? "").trim().slice(0, 120) || null;
  const { rol, password } = req.body ?? {};
  if (!ES_ID.test(identificacion)) return res.status(400).json({ error: "El ID debe tener entre 5 y 20 dígitos." });
  if (!["admin", "lector"].includes(rol)) return res.status(400).json({ error: "Rol no válido." });
  if (rol === "admin" && !passwordValida(password)) return res.status(400).json({ error: ERROR_PW });

  const { rows } = await query(
    `INSERT INTO usuarios (identificacion, nombre, rol, password_hash) VALUES ($1, $2, $3, $4)
     ON CONFLICT (identificacion) DO NOTHING
     RETURNING ${CAMPOS_USUARIO}`,
    [identificacion, nombre, rol, rol === "admin" ? await hashPassword(password) : null]
  );
  if (!rows[0]) return res.status(409).json({ error: "Ya existe un usuario con ese ID." });
  await registrar(req.usuario, "crear_usuario", { detalle: `${identificacion} (${rol})` });
  res.status(201).json(rows[0]);
});

// Agrega lectores desde un Excel. Las filas con error se informan y no impiden agregar las demás.
const uploadExcel = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_EXCEL_MB * 1024 * 1024 } });

app.post("/api/usuarios/importar", autenticar, soloAdmin, uploadExcel.single("excel"), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: "No se recibió ningún archivo." });
  let leido;
  try {
    leido = await leerUsuarios(req.file.buffer);
  } catch (err) {
    if (err instanceof ErrorExcel) return res.status(400).json({ error: err.message });
    throw err;
  }
  const { usuarios, errores } = leido;
  const { rowCount: creados } = await query(
    `INSERT INTO usuarios (identificacion, nombre, rol)
     SELECT identificacion, nombre, 'lector' FROM unnest($1::text[], $2::text[]) AS t(identificacion, nombre)
     ON CONFLICT (identificacion) DO NOTHING`,
    [usuarios.map((u) => u.identificacion), usuarios.map((u) => u.nombre)]
  );
  const existentes = usuarios.length - creados;
  await registrar(req.usuario, "importar_usuarios", {
    detalle: `${creados} agregados, ${existentes} ya existían, ${errores.length} con error`,
  });
  res.json({ creados, existentes, errores });
});

app.patch("/api/usuarios/:id", autenticar, soloAdmin, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) return res.status(404).json({ error: "Usuario no encontrado." });
  if (id === req.usuario.id) return res.status(400).json({ error: "No puedes modificar tu propio usuario." });

  const { activo, rol, password } = req.body ?? {};
  if (activo !== undefined && typeof activo !== "boolean") return res.status(400).json({ error: "Valor no válido." });
  if (rol !== undefined && !["admin", "lector"].includes(rol)) return res.status(400).json({ error: "Rol no válido." });
  if (password !== undefined && !passwordValida(password)) return res.status(400).json({ error: ERROR_PW });

  const { rows: [actual] } = await query("SELECT rol, password_hash FROM usuarios WHERE id = $1", [id]);
  if (!actual) return res.status(404).json({ error: "Usuario no encontrado." });

  const nuevoRol = rol ?? actual.rol;
  let hash = password !== undefined ? await hashPassword(password) : actual.password_hash;
  if (nuevoRol === "admin" && !hash) {
    return res.status(400).json({ error: "Asigna una contraseña para el nuevo administrador." });
  }
  if (nuevoRol === "lector") hash = null; // los lectores no usan contraseña

  const { rows } = await query(
    `UPDATE usuarios
        SET activo = COALESCE($2, activo), rol = $3, password_hash = $4,
            intentos_fallidos = 0, bloqueado_hasta = NULL
      WHERE id = $1
      RETURNING ${CAMPOS_USUARIO}`,
    [id, activo ?? null, nuevoRol, hash]
  );
  // Cerrar sus sesiones para que el cambio aplique de inmediato.
  await query("DELETE FROM sesiones WHERE usuario_id = $1", [id]);
  const cambio = [
    activo !== undefined && (activo ? "activado" : "desactivado"),
    rol && rol !== actual.rol && `rol ${rol}`,
    password !== undefined && "contraseña restablecida",
  ].filter(Boolean).join(", ");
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
  if (err.code === "LIMIT_FILE_SIZE") {
    const max = err.field === "excel" ? MAX_EXCEL_MB : MAX_MB;
    return res.status(413).json({ error: `El archivo supera el máximo de ${max} MB.` });
  }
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
