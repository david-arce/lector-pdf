import express from "express";
import multer from "multer";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { prisma, registrar } from "./db.js";
import { migrar } from "./migrar.js";
import { hashPassword, passwordValida, PASSWORD_MIN, verificarPassword } from "./auth.js";
import { ErrorExcel, leerUsuarios } from "./importar-usuarios.js";
import { docxAPdf, ErrorConversion, esDocx } from "./convertir-docx.js";
import { fechaLocal, frecuenciaIngresos, informePdf } from "./informe.js";
import { correoConfigurado, iniciarEnvios } from "./envios.js";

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
const ERROR_CIERRE = "El acceso para lectores está cerrado.";
const ERROR_PW = `La contraseña debe tener entre ${PASSWORD_MIN} y 128 caracteres.`;

// ---------- Autenticación ----------
// Fecha de cierre para los lectores (null = sin cierre) y si ya se cumplió.
const estadoAcceso = (c) => {
  const hasta = c?.lectores_hasta ?? null;
  return { hasta, cerrado: hasta !== null && hasta <= new Date() };
};
const accesoLectores = async () => estadoAcceso(await prisma.configuracion.findUnique({ where: { id: true } }));

async function autenticar(req, res, next) {
  const token = req.get("Authorization")?.replace(/^Bearer /, "");
  if (!token || !ES_UUID.test(token)) return res.status(401).json({ error: "Sesión no válida o expirada." });
  const sesion = await prisma.sesion.findFirst({
    where: { token, expira_en: { gt: new Date() }, usuario: { activo: true } },
    select: { usuario: { select: { id: true, identificacion: true, nombre: true, rol: true } } },
  });
  if (!sesion) return res.status(401).json({ error: "Sesión no válida o expirada." });
  if (sesion.usuario.rol === "lector" && (await accesoLectores()).cerrado) {
    return res.status(401).json({ error: ERROR_CIERRE });
  }
  req.usuario = sesion.usuario;
  req.token = token;
  next();
}

function soloAdmin(req, res, next) {
  if (req.usuario.rol !== "admin") return res.status(403).json({ error: "Solo el administrador puede hacer esto." });
  next();
}

// delete() falla con P2025 si la fila no existe: se trata como "nada eliminado".
const nullSiNoExiste = (err) => {
  if (err.code === "P2025") return null;
  throw err;
};

const publico = (u) => ({ id: u.identificacion, nombre: u.nombre, rol: u.rol });

// ---------- API ----------
const app = express();
app.use(express.json());

app.post("/api/login", async (req, res) => {
  const id = String(req.body?.id ?? "").trim();
  if (!ES_ID.test(id)) return res.status(400).json({ error: "Ingresa un número de identificación válido." });

  const usuario = await prisma.usuario.findUnique({ where: { identificacion: id, activo: true } });
  if (!usuario) {
    await registrar(null, "login_denegado", { identificacion: id });
    return res.status(403).json({ error: "Acceso denegado: ID no autorizado." });
  }

  if (usuario.rol === "lector") {
    if ((await accesoLectores()).cerrado) {
      await registrar(usuario, "login_denegado", { detalle: "Acceso de lectores cerrado" });
      return res.status(403).json({ error: ERROR_CIERRE });
    }
  }

  // Los administradores necesitan además su contraseña.
  if (usuario.rol === "admin") {
    if (!usuario.password_hash) {
      return res.status(403).json({ error: "Este administrador aún no tiene contraseña configurada." });
    }
    if (usuario.bloqueado_hasta > new Date()) {
      const min = Math.ceil((usuario.bloqueado_hasta - new Date()) / 60000);
      return res.status(429).json({ error: `Demasiados intentos fallidos. Intenta de nuevo en ${min} min.` });
    }
    const password = req.body?.password;
    if (!password) return res.json({ requierePassword: true }); // primer paso: pedir la contraseña

    if (!(await verificarPassword(password, usuario.password_hash))) {
      // increment es atómico: los intentos simultáneos también cuentan.
      const { intentos_fallidos } = await prisma.usuario.update({
        where: { id: usuario.id },
        data: { intentos_fallidos: { increment: 1 } },
        select: { intentos_fallidos: true },
      });
      const bloqueado = intentos_fallidos >= MAX_INTENTOS;
      if (bloqueado) {
        await prisma.usuario.update({
          where: { id: usuario.id },
          data: { intentos_fallidos: 0, bloqueado_hasta: new Date(Date.now() + BLOQUEO_MIN * 60_000) },
          select: { id: true },
        });
      }
      await registrar(usuario, bloqueado ? "bloqueo_por_intentos" : "password_incorrecta");
      return res.status(403).json({
        error: bloqueado
          ? `Demasiados intentos fallidos. Intenta de nuevo en ${BLOQUEO_MIN} min.`
          : "Contraseña incorrecta.",
      });
    }
    await prisma.usuario.update({
      where: { id: usuario.id },
      data: { intentos_fallidos: 0, bloqueado_hasta: null },
      select: { id: true },
    });
  }

  await prisma.sesion.deleteMany({ where: { expira_en: { lt: new Date() } } });
  const { token } = await prisma.sesion.create({
    data: { usuario_id: usuario.id, expira_en: new Date(Date.now() + SESION_HORAS * 3_600_000) },
    select: { token: true },
  });
  await registrar(usuario, "login");
  res.json({ token, ...publico(usuario) });
});

app.get("/api/me", autenticar, (req, res) => res.json(publico(req.usuario)));

app.post("/api/logout", autenticar, async (req, res) => {
  await prisma.sesion.deleteMany({ where: { token: req.token } });
  res.json({ ok: true });
});

// El administrador cambia su propia contraseña (pide la actual).
app.post("/api/me/password", autenticar, soloAdmin, async (req, res) => {
  const { actual, nueva } = req.body ?? {};
  if (!passwordValida(nueva)) return res.status(400).json({ error: ERROR_PW });
  const yo = await prisma.usuario.findUnique({ where: { id: req.usuario.id }, select: { password_hash: true } });
  if (!(await verificarPassword(actual, yo?.password_hash))) {
    return res.status(403).json({ error: "La contraseña actual no es correcta." });
  }
  await prisma.usuario.update({
    where: { id: req.usuario.id },
    data: { password_hash: await hashPassword(nueva) },
    select: { id: true },
  });
  // Cierra sus otras sesiones abiertas; conserva la actual.
  await prisma.sesion.deleteMany({ where: { usuario_id: req.usuario.id, token: { not: req.token } } });
  await registrar(req.usuario, "cambiar_password");
  res.json({ ok: true });
});

// ----- Documentos -----
const buscarPdf = (id) => prisma.documento.findUnique({ where: { id }, select: { nombre: true, contenido: true } });

app.get("/api/documentos", autenticar, async (req, res) => {
  const docs = await prisma.documento.findMany({
    select: { id: true, nombre: true, tamano: true, creado_en: true, usuario: { select: { identificacion: true } } },
    orderBy: { creado_en: "desc" },
  });
  res.json(docs.map(({ creado_en, usuario, ...d }) => ({ ...d, fecha: creado_en, subidoPor: usuario?.identificacion ?? null })));
});

app.get("/api/documentos/:id", autenticar, async (req, res) => {
  if (!ES_UUID.test(req.params.id)) return res.status(404).json({ error: "Documento no encontrado." });
  const doc = await buscarPdf(req.params.id);
  if (!doc) return res.status(404).json({ error: "Documento no encontrado." });
  await registrar(req.usuario, "ver_documento", { documentoId: req.params.id, detalle: doc.nombre });
  res.set({ "Content-Type": "application/pdf", "Content-Disposition": "inline", "Cache-Control": "no-store" });
  res.send(Buffer.from(doc.contenido));
});

// Descargar el archivo original: solo administradores.
app.get("/api/documentos/:id/descargar", autenticar, soloAdmin, async (req, res) => {
  if (!ES_UUID.test(req.params.id)) return res.status(404).json({ error: "Documento no encontrado." });
  const doc = await buscarPdf(req.params.id);
  if (!doc) return res.status(404).json({ error: "Documento no encontrado." });
  await registrar(req.usuario, "descargar_documento", { documentoId: req.params.id, detalle: doc.nombre });
  res.attachment(doc.nombre).set({ "Content-Type": "application/pdf", "Cache-Control": "no-store" });
  res.send(Buffer.from(doc.contenido));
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

  const { creado_en, ...doc } = await prisma.documento.create({
    data: { nombre, tamano: pdf.length, contenido: pdf, subido_por: req.usuario.id },
    select: { id: true, nombre: true, tamano: true, creado_en: true },
  });
  await registrar(req.usuario, "subir_documento", {
    documentoId: doc.id,
    detalle: esWord ? `${nombre} (convertido desde .docx)` : nombre,
  });
  res.status(201).json({ ...doc, fecha: creado_en });
});

app.delete("/api/documentos/:id", autenticar, soloAdmin, async (req, res) => {
  if (!ES_UUID.test(req.params.id)) return res.status(404).json({ error: "Documento no encontrado." });
  const doc = await prisma.documento
    .delete({ where: { id: req.params.id }, select: { nombre: true } })
    .catch(nullSiNoExiste);
  if (!doc) return res.status(404).json({ error: "Documento no encontrado." });
  await registrar(req.usuario, "eliminar_documento", { documentoId: req.params.id, detalle: doc.nombre });
  res.json({ ok: true });
});

// ----- Usuarios (solo administrador) -----
const CAMPOS_USUARIO = {
  id: true, identificacion: true, nombre: true, rol: true, activo: true, creado_en: true, password_hash: true,
};
// La contraseña cifrada nunca sale del servidor: solo se informa si existe.
const usuarioParaAdmin = ({ password_hash, ...u }) => ({ ...u, tienePassword: password_hash !== null });

app.get("/api/usuarios", autenticar, soloAdmin, async (req, res) => {
  const usuarios = await prisma.usuario.findMany({
    select: CAMPOS_USUARIO,
    orderBy: [{ rol: "asc" }, { identificacion: "asc" }],
  });
  res.json(usuarios.map(usuarioParaAdmin));
});

app.post("/api/usuarios", autenticar, soloAdmin, async (req, res) => {
  const identificacion = String(req.body?.identificacion ?? "").trim();
  const nombre = String(req.body?.nombre ?? "").trim().slice(0, 120) || null;
  const { rol, password } = req.body ?? {};
  if (!ES_ID.test(identificacion)) return res.status(400).json({ error: "El ID debe tener entre 5 y 20 dígitos." });
  if (!["admin", "lector"].includes(rol)) return res.status(400).json({ error: "Rol no válido." });
  if (rol === "admin" && !passwordValida(password)) return res.status(400).json({ error: ERROR_PW });

  const password_hash = rol === "admin" ? await hashPassword(password) : null;
  let creado;
  try {
    creado = await prisma.usuario.create({ data: { identificacion, nombre, rol, password_hash }, select: CAMPOS_USUARIO });
  } catch (err) {
    if (err.code === "P2002") return res.status(409).json({ error: "Ya existe un usuario con ese ID." });
    throw err;
  }
  await registrar(req.usuario, "crear_usuario", { detalle: `${identificacion} (${rol})` });
  res.status(201).json(usuarioParaAdmin(creado));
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
  const { count: creados } = await prisma.usuario.createMany({
    data: usuarios.map(({ identificacion, nombre }) => ({ identificacion, nombre, rol: "lector" })),
    skipDuplicates: true,
  });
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

  const actual = await prisma.usuario.findUnique({ where: { id }, select: { rol: true, password_hash: true } });
  if (!actual) return res.status(404).json({ error: "Usuario no encontrado." });

  const nuevoRol = rol ?? actual.rol;
  let hash = password !== undefined ? await hashPassword(password) : actual.password_hash;
  if (nuevoRol === "admin" && !hash) {
    return res.status(400).json({ error: "Asigna una contraseña para el nuevo administrador." });
  }
  if (nuevoRol === "lector") hash = null; // los lectores no usan contraseña

  const modificado = await prisma.usuario.update({
    where: { id },
    data: { activo, rol: nuevoRol, password_hash: hash, intentos_fallidos: 0, bloqueado_hasta: null },
    select: CAMPOS_USUARIO,
  });
  // Cerrar sus sesiones para que el cambio aplique de inmediato.
  await prisma.sesion.deleteMany({ where: { usuario_id: id } });
  const cambio = [
    activo !== undefined && (activo ? "activado" : "desactivado"),
    rol && rol !== actual.rol && `rol ${rol}`,
    password !== undefined && "contraseña restablecida",
  ].filter(Boolean).join(", ");
  await registrar(req.usuario, "modificar_usuario", { detalle: `${modificado.identificacion}: ${cambio}` });
  res.json(usuarioParaAdmin(modificado));
});

// ----- Actividad (solo administrador) -----
app.get("/api/actividad", autenticar, soloAdmin, async (req, res) => {
  const actividad = await prisma.actividad.findMany({
    select: { id: true, identificacion: true, accion: true, detalle: true, creado_en: true },
    orderBy: { creado_en: "desc" },
    take: 200,
  });
  res.json(actividad.map((a) => ({ ...a, id: String(a.id) }))); // BigInt no se puede enviar como JSON
});

app.get("/api/frecuencia", autenticar, soloAdmin, async (req, res) => res.json(await frecuenciaIngresos()));

app.get("/api/informe", autenticar, soloAdmin, async (req, res) => {
  const pdf = await informePdf();
  res.attachment("informe-ingresos.pdf").set({ "Content-Type": "application/pdf", "Cache-Control": "no-store" });
  res.send(pdf);
});

// Convierte la fecha recibida; undefined si no es válida.
function leerFecha(valor) {
  const f = typeof valor === "string" ? new Date(valor) : new Date(NaN);
  return f.getFullYear() >= 2000 && f.getFullYear() < 2100 ? f : undefined;
}

app.get("/api/envios", autenticar, soloAdmin, async (req, res) => {
  const envios = await prisma.envioInforme.findMany({
    select: { id: true, correo: true, enviar_en: true, estado: true, error: true },
    orderBy: { enviar_en: "desc" },
    take: 50,
  });
  res.json({ correoConfigurado, envios });
});

app.post("/api/envios", autenticar, soloAdmin, async (req, res) => {
  if (!correoConfigurado) return res.status(503).json({ error: "El envío de correo no está configurado en el servidor." });
  const correo = String(req.body?.correo ?? "").trim();
  const fecha = leerFecha(req.body?.fecha);
  if (correo.length > 254 || !/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(correo)) {
    return res.status(400).json({ error: "Escribe un correo electrónico válido." });
  }
  if (!fecha || fecha < Date.now() - 60_000) return res.status(400).json({ error: "Elige una fecha y hora futuras." });
  await prisma.envioInforme.create({ data: { correo, enviar_en: fecha }, select: { id: true } });
  await registrar(req.usuario, "programar_informe", { detalle: correo });
  res.status(201).json({ ok: true });
});

app.delete("/api/envios/:id", autenticar, soloAdmin, async (req, res) => {
  const envio = /^\d{1,9}$/.test(req.params.id)
    ? await prisma.envioInforme
        .delete({ where: { id: Number(req.params.id), estado: "pendiente" }, select: { correo: true } })
        .catch(nullSiNoExiste)
    : null;
  if (!envio) return res.status(409).json({ error: "Este envío ya no se puede cancelar." });
  await registrar(req.usuario, "cancelar_informe", { detalle: envio.correo });
  res.json({ ok: true });
});

// ----- Cierre de acceso para todos los lectores (solo administrador) -----
app.get("/api/acceso-lectores", autenticar, soloAdmin, async (req, res) => {
  res.json(await accesoLectores());
});

// { hasta: fecha } programa el cierre, { hasta: "ahora" } cierra ya y { hasta: null } lo quita.
app.put("/api/acceso-lectores", autenticar, soloAdmin, async (req, res) => {
  const pedido = req.body?.hasta;
  const fecha = pedido === null || pedido === "ahora" ? pedido : leerFecha(pedido);
  if (fecha === undefined || (fecha instanceof Date && fecha <= new Date())) {
    return res.status(400).json({ error: "Elige una fecha y hora futuras." });
  }
  const lectores_hasta = fecha === "ahora" ? new Date() : fecha;
  const acceso = estadoAcceso(await prisma.configuracion.upsert({
    where: { id: true },
    create: { lectores_hasta },
    update: { lectores_hasta },
  }));
  await registrar(req.usuario, fecha === null ? "abrir_lectores" : "cerrar_lectores", {
    detalle: fecha === null ? null : `Desde ${fechaLocal(acceso.hasta)}`,
  });
  res.json(acceso);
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
  await migrar();
  if (!(await prisma.usuario.count({ where: { rol: "admin", activo: true, password_hash: { not: null } } }))) {
    console.warn("Aviso: ningún administrador puede ingresar todavía. Crea uno con: pnpm crear-admin");
  }
  iniciarEnvios();
  app.listen(PORT, () => console.log(`Servidor en http://localhost:${PORT}`));
} catch (err) {
  console.error("No se pudo preparar la base de datos:", err.message);
  console.error("Revisa DATABASE_URL en backend/.env.");
  process.exit(1);
}
