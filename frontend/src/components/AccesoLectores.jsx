import { useEffect, useState } from "react";
import { cambiarAccesoLectores, verAccesoLectores } from "../api.js";

const fmtFecha = (iso) => new Date(iso).toLocaleString("es", { dateStyle: "long", timeStyle: "short" });

// Cierra la entrada de todos los lectores, ya mismo o desde una fecha.
export default function AccesoLectores() {
  const [estado, setEstado] = useState(null); // { hasta, cerrado }
  const [fecha, setFecha] = useState("");
  const [error, setError] = useState("");

  useEffect(() => { verAccesoLectores().then(setEstado).catch((e) => setError(e.message)); }, []);

  const guardar = async (hasta) => {
    setError("");
    try { setEstado(await cambiarAccesoLectores(hasta)); setFecha(""); }
    catch (e) { setError(e.message); }
  };

  const cerrarAhora = () => {
    if (confirm("¿Cerrar ahora el acceso de todos los lectores? Los que estén dentro saldrán en menos de un minuto.")) guardar("ahora");
  };

  return (
    <section className="import-box">
      <h2>Acceso de todos los lectores</h2>
      {estado && (
        <p className={estado.cerrado ? "estado cerrado" : "estado"}>
          {!estado.hasta && "Abierto, sin fecha de cierre."}
          {estado.hasta && !estado.cerrado && <>Abierto. Se cerrará el <strong>{fmtFecha(estado.hasta)}</strong>.</>}
          {estado.cerrado && <>Cerrado desde el <strong>{fmtFecha(estado.hasta)}</strong>.</>}
        </p>
      )}
      <form className="fecha-form" onSubmit={(e) => { e.preventDefault(); guardar(new Date(fecha).toISOString()); }}>
        <input type="datetime-local" required aria-label="Fecha y hora de cierre" value={fecha} onChange={(e) => setFecha(e.target.value)} />
        <button type="submit" className="btn-small">Programar cierre</button>
        {estado && !estado.cerrado && (
          <button type="button" className="btn-small danger" onClick={cerrarAhora}>Cerrar ahora</button>
        )}
        {estado?.hasta && (
          <button type="button" className="btn-small ghost" onClick={() => guardar(null)}>
            {estado.cerrado ? "Volver a abrir" : "Quitar cierre"}
          </button>
        )}
      </form>
      {error && <div className="error">{error}</div>}
    </section>
  );
}
