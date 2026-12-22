import { useEffect, useState } from "react";
import { listarActividad } from "../api.js";
import Frecuencia from "./Frecuencia.jsx";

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
  programar_informe: "Programó envío del informe",
  cancelar_informe: "Canceló envío del informe",
  enviar_informe: "Informe enviado por correo",
  error_informe: "No se pudo enviar el informe",
  cerrar_lectores: "Cerró el acceso de lectores",
  abrir_lectores: "Abrió el acceso de lectores",
};

const fmtFecha = (iso) => new Date(iso).toLocaleString("es", { dateStyle: "short", timeStyle: "short" });

export default function Actividad() {
  const [filas, setFilas] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => { listarActividad().then(setFilas).catch((e) => setError(e.message)); }, []);

  return (
    <>
      <Frecuencia />

      <h1 className="section-title">Actividad</h1>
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
                <tr key={f.id} className={["login_denegado", "error_informe", "password_incorrecta", "bloqueo_por_intentos"].includes(f.accion) ? "warn" : ""}>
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
