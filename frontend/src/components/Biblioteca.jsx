import { useCallback, useEffect, useState } from "react";
import { eliminarDocumento, guardarDocumento, listarDocumentos } from "../api.js";
import SubirPdf from "./SubirPdf.jsx";
import Usuarios from "./Usuarios.jsx";
import Actividad from "./Actividad.jsx";

const PESTANAS = [["documentos", "Documentos"], ["usuarios", "Usuarios"], ["actividad", "Actividad"]];

const fmtFecha = (iso) => new Date(iso).toLocaleString("es", { dateStyle: "medium", timeStyle: "short" });
const fmtTamano = (b) => (b < 1024 * 1024 ? `${Math.max(1, Math.round(b / 1024))} KB` : `${(b / 1024 / 1024).toFixed(1)} MB`);

export default function Biblioteca({ usuario, onAbrir, onSalir }) {
  const esAdmin = usuario.rol === "admin";
  const [docs, setDocs] = useState(null);
  const [error, setError] = useState("");
  const [pestana, setPestana] = useState("documentos");
  const [descargando, setDescargando] = useState(null); // id del documento en descarga

  const cargar = useCallback(() => {
    listarDocumentos().then((d) => { setDocs(d); setError(""); }).catch((e) => setError(e.message));
  }, []);

  useEffect(cargar, [cargar]);

  const eliminar = async (doc) => {
    if (!confirm(`¿Eliminar “${doc.nombre}”? Los lectores ya no podrán verlo.`)) return;
    try { await eliminarDocumento(doc.id); cargar(); }
    catch (e) { setError(e.message); }
  };

  const descargar = async (doc) => {
    setError("");
    setDescargando(doc.id);
    try { await guardarDocumento(doc); }
    catch (e) { setError(e.message); }
    finally { setDescargando(null); }
  };

  return (
    <section className="screen">
      <div className="card library">
        <div className="topline">
          <span>
            Sesión: <strong>{usuario.id}</strong>{" "}
            <span className={"role " + usuario.rol}>{esAdmin ? "Administrador" : "Lector"}</span>
          </span>
          <button className="btn-link" type="button" onClick={onSalir}>Cerrar sesión</button>
        </div>

        {esAdmin && (
          <nav className="tabs">
            {PESTANAS.map(([clave, texto]) => (
              <button
                key={clave} type="button"
                className={pestana === clave ? "active" : ""}
                onClick={() => setPestana(clave)}
              >
                {texto}
              </button>
            ))}
          </nav>
        )}
        {pestana === "usuarios" && <Usuarios usuarioActual={usuario} />}
        {pestana === "actividad" && <Actividad />}

        {pestana === "documentos" && <>
        {esAdmin && (
          <>
            <h1>Subir documento</h1>
            <p className="sub">Los documentos que subas estarán disponibles para todos los lectores.</p>
            <SubirPdf onSubido={cargar} />
          </>
        )}

        <h1 className={esAdmin ? "section-title" : ""}>Documentos</h1>
        {!esAdmin && <p className="sub">Abre un documento en el visor.</p>}
        <div className="error">{error}</div>

        {docs === null && !error && <p className="empty">Cargando…</p>}
        {docs?.length === 0 && (
          <p className="empty">{esAdmin ? "Aún no has subido documentos." : "No hay documentos disponibles."}</p>
        )}
        {docs?.length > 0 && (
          <ul className="doc-list">
            {docs.map((d) => (
              <li key={d.id} className="doc-row">
                {/* Ocupa todo el recuadro (ver .doc-open en styles.css): un clic en cualquier parte abre el documento */}
                <button type="button" className="doc-info doc-open" title={`Abrir ${d.nombre}`} onClick={() => onAbrir(d)}>
                  <span className="doc-name">{d.nombre}</span>
                  <span className="doc-meta">{fmtFecha(d.fecha)} · {fmtTamano(d.tamano)}</span>
                </button>
                <button type="button" className="btn-small" onClick={() => onAbrir(d)}>Ver</button>
                {esAdmin && (
                  <>
                    <button type="button" className="btn-small ghost" disabled={descargando === d.id} onClick={() => descargar(d)}>
                      {descargando === d.id ? "Descargando…" : "Descargar"}
                    </button>
                    <button type="button" className="btn-small danger" onClick={() => eliminar(d)}>Eliminar</button>
                  </>
                )}
              </li>
            ))}
          </ul>
        )}
        </>}
      </div>
    </section>
  );
}
