import { useCallback, useEffect, useState } from "react";
import { cancelarEnvio, descargarInforme, listarEnvios, listarFrecuencia, programarEnvio } from "../api.js";

const fmtFecha = (iso) => new Date(iso).toLocaleString("es", { dateStyle: "short", timeStyle: "short" });
const ESTADOS = { pendiente: "Pendiente", enviando: "Enviando", enviado: "Enviado", error: "No se pudo enviar" };

// Cuántas veces ingresó cada persona, con informe en PDF para descargar o enviar por correo.
export default function Frecuencia() {
  const [filas, setFilas] = useState(null);
  const [datos, setDatos] = useState(null); // { correoConfigurado, envios }
  const [form, setForm] = useState({ correo: "", fecha: "" });
  const [error, setError] = useState("");
  const [ok, setOk] = useState("");
  const [descargando, setDescargando] = useState(false);

  const cargarEnvios = useCallback(() => listarEnvios().then(setDatos).catch((e) => setError(e.message)), []);
  useEffect(() => {
    listarFrecuencia().then(setFilas).catch((e) => setError(e.message));
    cargarEnvios();
  }, [cargarEnvios]);

  const intentar = async (accion, mensaje) => {
    setError(""); setOk("");
    try { await accion(); if (mensaje) setOk(mensaje); return true; }
    catch (e) { setError(e.message); return false; }
  };

  const descargar = async () => {
    setDescargando(true);
    await intentar(descargarInforme);
    setDescargando(false);
  };

  const programar = async (e) => {
    e.preventDefault();
    const hecho = await intentar(
      () => programarEnvio(form.correo.trim(), new Date(form.fecha).toISOString()),
      `El informe se enviará a ${form.correo.trim()} el ${fmtFecha(form.fecha)}.`
    );
    if (hecho) { setForm({ correo: "", fecha: "" }); cargarEnvios(); }
  };

  const cancelar = async (envio) => {
    await intentar(() => cancelarEnvio(envio.id), "Envío cancelado.");
    cargarEnvios();
  };

  return (
    <>
      <h1>Frecuencia de ingresos</h1>
      <p className="sub">Cuántas veces ha ingresado cada persona.</p>
      {filas === null && !error && <p className="empty">Cargando…</p>}
      {filas?.length > 0 && (
        <div className="table-wrap tall">
          <table className="log frec">
            <thead><tr><th>ID</th><th>Nombre</th><th>Ingresos</th><th>Último ingreso</th></tr></thead>
            <tbody>
              {filas.map((f) => (
                <tr key={f.identificacion}>
                  <td>{f.identificacion}</td>
                  <td>{f.nombre || "Sin nombre"}</td>
                  <td>{f.ingresos} {f.ingresos === 1 ? "vez" : "veces"}</td>
                  <td>{f.ultimo ? fmtFecha(f.ultimo) : "Nunca"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <section className="import-box">
        <h2>Informe en PDF</h2>
        <div className="import-actions">
          <button type="button" className="btn-small" disabled={descargando} onClick={descargar}>
            {descargando ? "Generando…" : "Descargar informe"}
          </button>
        </div>
        <h2>Enviar por correo en una fecha</h2>
        {datos && !datos.correoConfigurado && (
          <p className="estado cerrado">Falta configurar el correo en el servidor (BREVO_API_KEY y CORREO_REMITENTE).</p>
        )}
        <form className="fecha-form" onSubmit={programar}>
          <input type="email" required maxLength={254} placeholder="correo@ejemplo.com" aria-label="Correo de destino"
                 value={form.correo} onChange={(e) => setForm({ ...form, correo: e.target.value })} />
          <input type="datetime-local" required aria-label="Fecha y hora de envío"
                 value={form.fecha} onChange={(e) => setForm({ ...form, fecha: e.target.value })} />
          <button type="submit" className="btn-small" disabled={!datos?.correoConfigurado}>Programar envío</button>
        </form>
        <div className={error ? "error" : "success"}>{error || ok}</div>
        {datos?.envios.length > 0 && (
          <ul className="doc-list envios">
            {datos.envios.map((e) => (
              <li key={e.id}>
                <div className="doc-info">
                  <span className="doc-name">{e.correo}</span>
                  <span className="doc-meta">{fmtFecha(e.enviar_en)} · {ESTADOS[e.estado]}</span>
                  {e.error && <span className="doc-meta aviso">{e.error}</span>}
                </div>
                {e.estado === "pendiente" && (
                  <button type="button" className="btn-small ghost" onClick={() => cancelar(e)}>Cancelar</button>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
