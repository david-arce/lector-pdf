import { useEffect, useState } from "react";
import { listarActividad } from "../api.js";

const ACCIONES = {
  login: "Ingresó",
  login_denegado: "Intento de acceso denegado",
  password_incorrecta: "Contraseña incorrecta",
  bloqueo_por_intentos: "Bloqueado por intentos fallidos",
  cambiar_password: "Cambió su contraseña",
  ver_documento: "Vio documento",
  descargar_documento: "Descargó documento",
  subir_documento: "Subió documento",
  eliminar_documento: "Eliminó documento",
  admin_por_comando: "Administrador creado por comando",
  crear_usuario: "Creó usuario",
  importar_usuarios: "Importó usuarios desde Excel",
  modificar_usuario: "Modificó usuario",
  eliminar_usuario: "Eliminó usuario",
};

const fmtFecha = (iso) => new Date(iso).toLocaleString("es", { dateStyle: "short", timeStyle: "short" });

export default function Actividad() {
  const [filas, setFilas] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => { listarActividad().then(setFilas).catch((e) => setError(e.message)); }, []);

  return (
    <>
      <h1>Actividad</h1>
      <p className="sub">Últimos 200 eventos: ingresos, documentos vistos, subidos y eliminados.</p>
      <div className="error">{error}</div>
      {filas === null && !error && <p className="empty">Cargando…</p>}
      {filas?.length === 0 && <p className="empty">Aún no hay actividad.</p>}
      {filas?.length > 0 && (
        <div className="table-wrap">
          <table className="log">
            <thead>
              <tr><th>Fecha</th><th>ID</th><th>Acción</th><th>Detalle</th></tr>
            </thead>
            <tbody>
              {filas.map((f) => (
                <tr key={f.id} className={["login_denegado", "password_incorrecta", "bloqueo_por_intentos"].includes(f.accion) ? "warn" : ""}>
                  <td>{fmtFecha(f.creado_en)}</td>
                  <td>{f.identificacion || "—"}</td>
                  <td>{ACCIONES[f.accion] || f.accion}</td>
                  <td>{f.detalle || ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
