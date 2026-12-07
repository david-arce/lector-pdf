const TOKEN_KEY = "pdfViewerToken";

export const tieneSesion = () => !!sessionStorage.getItem(TOKEN_KEY);

async function request(path, opts = {}) {
  const token = sessionStorage.getItem(TOKEN_KEY);
  const res = await fetch("/api" + path, {
    ...opts,
    headers: { ...opts.headers, ...(token ? { Authorization: `Bearer ${token}` } : {}) },
  });
  if (res.status === 401) {
    sessionStorage.removeItem(TOKEN_KEY);
    window.dispatchEvent(new Event("sesion-expirada"));
  }
  if (!res.ok) {
    let msg;
    try { msg = (await res.json()).error; } catch { /* sin cuerpo JSON */ }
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

// ----- Solo administrador -----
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
