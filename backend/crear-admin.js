// Crea un administrador desde la terminal: pnpm crear-admin
// Si el ID ya existe, lo convierte en administrador (o le cambia la contraseña), previa confirmación.
import { createInterface } from "node:readline";
import { Writable } from "node:stream";
import { hashPassword, passwordValida, PASSWORD_MIN } from "./auth.js";
import { inicializar, pool, query, registrar } from "./db.js";

class Cancelado extends Error {}

// ---------- Preguntas por consola ----------
let oculto = false; // mientras es true no se muestra lo que se escribe
const salida = new Writable({
  write(trozo, _enc, listo) {
    if (!oculto) process.stdout.write(trozo);
    listo();
  },
});
const rl = createInterface({ input: process.stdin, output: salida, terminal: Boolean(process.stdin.isTTY) });

const lineas = [];
let esperando = null;
let cerrado = false;
rl.on("line", (linea) => {
  if (esperando) {
    esperando.resolve(linea);
    esperando = null;
  } else lineas.push(linea);
});
rl.on("close", () => {
  cerrado = true;
  esperando?.reject(new Cancelado());
});

async function preguntar(texto, { secreto = false } = {}) {
  if (lineas.length === 0 && cerrado) throw new Cancelado();
  rl.setPrompt(texto);
  if (!cerrado) rl.prompt();
  else process.stdout.write(texto);
  oculto = secreto;
  try {
    if (lineas.length > 0) return lineas.shift();
    return await new Promise((resolve, reject) => { esperando = { resolve, reject }; });
  } finally {
    oculto = false;
    if (secreto) process.stdout.write("\n");
  }
}

// ---------- Datos del administrador ----------
async function pedirId() {
  for (;;) {
    const id = (await preguntar("Número de identificación (ID): ")).trim();
    if (/^\d{5,20}$/.test(id)) return id;
    console.log("  El ID debe tener entre 5 y 20 dígitos.");
  }
}

async function pedirPassword() {
  for (;;) {
    const pw = await preguntar(`Contraseña (mín. ${PASSWORD_MIN} caracteres, no se muestra): `, { secreto: true });
    if (!passwordValida(pw)) {
      console.log(`  La contraseña debe tener entre ${PASSWORD_MIN} y 128 caracteres.`);
      continue;
    }
    if (pw === (await preguntar("Repite la contraseña: ", { secreto: true }))) return pw;
    console.log("  Las contraseñas no coinciden.");
  }
}

async function main() {
  await inicializar({ avisar: false });
  const url = new URL(process.env.DATABASE_URL);
  console.log(`Crear administrador en la base "${url.pathname.slice(1)}" (${url.host})\n`);

  const id = await pedirId();
  const { rows: [existente] } = await query("SELECT nombre, rol, activo FROM usuarios WHERE identificacion = $1", [id]);
  let nombre = null;

  if (existente) {
    const pregunta = existente.rol === "admin"
      ? "Ya es administrador. ¿Asignarle una contraseña nueva? (s/N): "
      : "Ya existe como lector. ¿Convertirlo en administrador? (s/N): ";
    if (!/^s[ií]?$/i.test((await preguntar(pregunta)).trim())) throw new Cancelado();
  } else {
    nombre = (await preguntar("Nombre (opcional): ")).trim().slice(0, 120) || null;
  }

  const hash = await hashPassword(await pedirPassword());
  const { rows: [usuario] } = await query(
    `INSERT INTO usuarios (identificacion, nombre, rol, password_hash) VALUES ($1, $2, 'admin', $3)
     ON CONFLICT (identificacion) DO UPDATE
        SET rol = 'admin', activo = TRUE, password_hash = EXCLUDED.password_hash,
            intentos_fallidos = 0, bloqueado_hasta = NULL
     RETURNING id, identificacion`,
    [id, nombre, hash]
  );
  // Si ya existía, cerrar sus sesiones abiertas: debe entrar con la contraseña nueva.
  await query("DELETE FROM sesiones WHERE usuario_id = $1", [usuario.id]);
  await registrar(usuario, "admin_por_comando");

  console.log(existente ? `\nListo: ${id} es administrador y tiene contraseña nueva.` : `\nListo: administrador ${id} creado.`);
}

try {
  await main();
} catch (err) {
  if (err instanceof Cancelado) console.log("\nCancelado: no se hizo ningún cambio.");
  else console.error("\nNo se pudo crear el administrador:", err.message);
  process.exitCode = 1;
} finally {
  rl.close();
  await pool.end();
}
