import { useRef, useState } from "react";
import { importarUsuarios } from "../api.js";

const plural = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;

export default function ImportarUsuarios({ onImportado }) {
  const inputRef = useRef(null);
  const [subiendo, setSubiendo] = useState(false);
  const [error, setError] = useState("");
  const [resultado, setResultado] = useState(null);

  const subir = async (file) => {
    if (!file) return;
    setError("");
    setResultado(null);
    if (!file.name.toLowerCase().endsWith(".xlsx")) return setError("El archivo debe ser un Excel .xlsx.");
    setSubiendo(true);
    try {
      setResultado(await importarUsuarios(file));
      onImportado();
    } catch (err) {
      setError(err.message);
    } finally {
      setSubiendo(false);
    }
  };

  return (
    <section className="import-box">
      <h2>Agregar lectores desde Excel</h2>
      <div className="import-actions">
        <a className="btn-small ghost" href="/plantilla-usuarios.xlsx" download>Descargar plantilla</a>
        <button type="button" className="btn-small" disabled={subiendo} onClick={() => inputRef.current.click()}>
          {subiendo ? "Importando…" : "Subir Excel"}
        </button>
        <input
          ref={inputRef} type="file" accept=".xlsx" hidden
          onChange={(e) => { subir(e.target.files[0]); e.target.value = ""; }}
        />
      </div>

      <details>
        <summary>Guía: cómo llenar el archivo</summary>
        <ol>
          <li>Descarga la plantilla y ábrela en Excel.</li>
          <li>En la hoja <strong>Usuarios</strong> escribe una persona por fila, sin cambiar los títulos de la primera fila.</li>
          <li><strong>Número de ID</strong> (obligatorio): de 5 a 20 dígitos, sin puntos, guiones ni letras.</li>
          <li><strong>Nombre</strong> (opcional): hasta 120 caracteres.</li>
          <li>Guarda el archivo como <strong>.xlsx</strong> y súbelo con «Subir Excel».</li>
        </ol>
        <ul>
          <li>Si un ID empieza por cero, usa la plantilla: su columna tiene formato Texto y conserva los ceros.</li>
          <li>Todos se agregan como <strong>lectores</strong>. Los administradores se crean en el formulario de arriba, porque necesitan contraseña.</li>
          <li>Los ID que ya existen no se modifican. Puedes corregir el archivo y volver a subirlo completo.</li>
          <li>Máximo 5000 filas y 2 MB por archivo.</li>
        </ul>
      </details>

      <div role="status">
        {error && <div className="error">{error}</div>}
        {resultado && (
          <>
            <div className="success">
              {plural(resultado.creados, "lector agregado", "lectores agregados")}
              {resultado.existentes > 0 && ` · ${plural(resultado.existentes, "ya existía", "ya existían")}`}
            </div>
            {resultado.errores.length > 0 && (
              <>
                <div className="error">{plural(resultado.errores.length, "fila no se agregó", "filas no se agregaron")}:</div>
                <ul className="import-errors">
                  {resultado.errores.map((e) => (
                    <li key={e.fila}>Fila {e.fila}{e.valor && ` (${e.valor})`}: {e.motivo}</li>
                  ))}
                </ul>
              </>
            )}
          </>
        )}
      </div>
    </section>
  );
}
