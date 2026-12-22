const TOKEN_KEY = "pdfViewerToken";

export const tieneSesion = () => !!sessionStorage.getItem(TOKEN_KEY);

async function request(path, opts = {}) {
  const token = sessionStorage.getItem(TOKEN_KEY);
  const res = await fetch("/api" + path, {
    ...opts,
    headers: { ...opts.headers, ...(token ? { Authorization: `Bearer ${token}` } : {}) },
  });
  if (!res.ok) {
    let msg;
    try { msg = (await res.json()).error; } catch { /* sin cuerpo JSON */ }
    if (res.status === 401) {
      sessionStorage.removeItem(TOKEN_KEY);
      window.dispatchEvent(new CustomEvent("sesion-expirada", { detail: msg }));
    }
    throw new Error(msg || `Error del servidor (${res.status}).`);
  }
  return res;
}

// Devuelve el usuario, o { requierePassword: true } si es un administrador y falta la contraseña.
export async function login(id, password) {
  const res = await request("/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ id, password }),
  });
  const data = await res.json();
  if (data.requierePassword) return { requierePassword: true };
  sessionStorage.setItem(TOKEN_KEY, data.token);
  return { id: data.id, rol: data.rol };
}

export async function cambiarMiPassword(actual, nueva) {
  await request("/me/password", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ actual, nueva }),
  });
}

export const usuarioActual = async () => (await request("/me")).json();

export async function logout() {
  try { await request("/logout", { method: "POST" }); } catch { /* ya expirada */ }
  sessionStorage.removeItem(TOKEN_KEY);
}

export const listarDocumentos = async () => (await request("/documentos")).json();

export const descargarDocumento = async (id) => (await request(`/documentos/${id}`)).arrayBuffer();

export async function subirDocumento(file) {
  const fd = new FormData();
  fd.append("archivo", file);
  return (await request("/documentos", { method: "POST", body: fd })).json();
}

export const eliminarDocumento = (id) => request(`/documentos/${id}`, { method: "DELETE" });

async function guardarArchivo(ruta, nombre) {
  const url = URL.createObjectURL(await (await request(ruta)).blob());
  const a = document.createElement("a");
  a.href = url;
  a.download = nombre;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

// ----- Solo administrador -----
// Descarga el PDF original y lo guarda con su nombre.
export const guardarDocumento = (doc) => guardarArchivo(`/documentos/${doc.id}/descargar`, doc.nombre);

const enviarJson = (ruta, method, datos) =>
  request(ruta, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(datos) });

export const listarFrecuencia = async () => (await request("/frecuencia")).json();
export const descargarInforme = () => guardarArchivo("/informe", "informe-ingresos.pdf");
export const listarEnvios = async () => (await request("/envios")).json();
export const programarEnvio = (correo, fecha) => enviarJson("/envios", "POST", { correo, fecha });
export const cancelarEnvio = (id) => request(`/envios/${id}`, { method: "DELETE" });

// Cierre de acceso: hasta es una fecha ISO, "ahora" o null (sin cierre).
export const verAccesoLectores = async () => (await request("/acceso-lectores")).json();
export const cambiarAccesoLectores = async (hasta) => (await enviarJson("/acceso-lectores", "PUT", { hasta })).json();

// Devuelve { creados, existentes, errores: [{ fila, valor, motivo }] }
export async function importarUsuarios(file) {
  const fd = new FormData();
  fd.append("excel", file);
  return (await request("/usuarios/importar", { method: "POST", body: fd })).json();
}

export const listarUsuarios = async () => (await request("/usuarios")).json();

export async function crearUsuario(datos) {
  const res = await request("/usuarios", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(datos),
  });
  return res.json();
}

export async function actualizarUsuario(id, cambios) {
  const res = await request(`/usuarios/${id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(cambios),
  });
  return res.json();
}

export const listarActividad = async () => (await request("/actividad")).json();
