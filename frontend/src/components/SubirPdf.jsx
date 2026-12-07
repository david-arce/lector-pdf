import { useRef, useState } from "react";
import { subirDocumento } from "../api.js";

export default function SubirPdf({ onSubido }) {
  const inputRef = useRef(null);
  const [over, setOver] = useState(false);
  const [estado, setEstado] = useState({ subiendo: false, error: "", ok: "" });

  const subir = async (file) => {
    if (!file) return;
    const isPdf = file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");
    if (!isPdf) return setEstado({ subiendo: false, error: "El archivo debe ser un PDF.", ok: "" });
    setEstado({ subiendo: true, error: "", ok: "" });
    try {
      const doc = await subirDocumento(file);
      setEstado({ subiendo: false, error: "", ok: `“${doc.nombre}” se subió correctamente.` });
      onSubido();
    } catch (err) {
      setEstado({ subiendo: false, error: err.message, ok: "" });
    }
  };

  return (
    <>
      <div
        className={"drop" + (over ? " over" : "") + (estado.subiendo ? " busy" : "")}
        onClick={() => !estado.subiendo && inputRef.current.click()}
        onDragOver={(e) => { e.preventDefault(); setOver(true); }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); if (!estado.subiendo) subir(e.dataTransfer.files[0]); }}
      >
        {estado.subiendo ? (
          <strong>Subiendo…</strong>
        ) : (
          <>
            <strong>Haz clic para elegir un PDF</strong> o arrástralo aquí
            <small>Solo archivos .pdf (máx. 50 MB)</small>
          </>
        )}
      </div>
      <input
        ref={inputRef}
        type="file"
        accept="application/pdf,.pdf"
        hidden
        onChange={(e) => { subir(e.target.files[0]); e.target.value = ""; }}
      />
      <div className={estado.error ? "error" : "success"}>{estado.error || estado.ok}</div>
    </>
  );
}
