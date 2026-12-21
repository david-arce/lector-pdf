import { useEffect, useRef, useState } from "react";
import * as pdfjsLib from "pdfjs-dist";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { descargarDocumento } from "../api.js";

pdfjsLib.GlobalWorkerOptions.workerSrc = workerUrl;

const MIN_ZOOM = 0.5, MAX_ZOOM = 3, STEP = 0.25;

export default function PdfViewer({ doc: documento, onClose }) {
  const viewerRef = useRef(null);
  const pagesRef = useRef(null);
  const [pdfDoc, setPdfDoc] = useState(null);
  const [error, setError] = useState("");
  const [zoom, setZoom] = useState(1);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [ancho, setAncho] = useState(0); // ancho disponible: cambia al girar el teléfono

  // Cargar el documento
  useEffect(() => {
    let doc, cancelled = false;
    descargarDocumento(documento.id)
      .then((buf) => pdfjsLib.getDocument({ data: new Uint8Array(buf) }).promise)
      .then((d) => { doc = d; if (cancelled) d.destroy(); else setPdfDoc(d); })
      .catch((e) => !cancelled && setError(e.message || "No se pudo abrir el PDF."));
    return () => { cancelled = true; doc?.destroy(); };
  }, [documento.id]);

  // Volver a ajustar las páginas cuando cambia el ancho (girar el teléfono, pantalla completa)
  useEffect(() => {
    let espera;
    const medir = () => setAncho(pagesRef.current.offsetWidth);
    const obs = new ResizeObserver(() => { clearTimeout(espera); espera = setTimeout(medir, 150); });
    medir();
    obs.observe(pagesRef.current);
    return () => { clearTimeout(espera); obs.disconnect(); };
  }, []);

  // Renderizar páginas en canvas (sin texto seleccionable ni descarga)
  useEffect(() => {
    if (!pdfDoc || !ancho) return;
    let cancelled = false;
    const container = pagesRef.current;
    const width = Math.min(container.clientWidth - (ancho <= 720 ? 16 : 32), 1100);
    const dpr = Math.min(window.devicePixelRatio || 1, 2); // más de 2 agota la memoria de los teléfonos
    const canvases = [];
    setLoading(true);

    (async () => {
      for (let n = 1; n <= pdfDoc.numPages; n++) {
        const p = await pdfDoc.getPage(n);
        if (cancelled) return;
        const scale = (width / p.getViewport({ scale: 1 }).width) * zoom;
        const vp = p.getViewport({ scale: scale * dpr });
        const canvas = document.createElement("canvas");
        canvas.width = vp.width;
        canvas.height = vp.height;
        canvas.style.width = vp.width / dpr + "px";
        canvas.style.height = vp.height / dpr + "px";
        canvas.dataset.page = n;
        await p.render({ canvasContext: canvas.getContext("2d"), viewport: vp }).promise;
        if (cancelled) return;
        canvases.push(canvas);
      }
      container.replaceChildren(...canvases);
      setLoading(false);
    })();

    return () => { cancelled = true; };
  }, [pdfDoc, zoom, ancho]);

  // Página visible
  useEffect(() => {
    if (loading || !pdfDoc) return;
    const obs = new IntersectionObserver(
      (entries) => entries.forEach((e) => e.isIntersecting && setPage(+e.target.dataset.page)),
      { root: pagesRef.current, threshold: 0.5 }
    );
    pagesRef.current.querySelectorAll("canvas").forEach((c) => obs.observe(c));
    return () => obs.disconnect();
  }, [loading, pdfDoc]);

  // Pantalla completa al abrir; restricciones de solo lectura
  useEffect(() => {
    viewerRef.current.requestFullscreen?.().catch(() => {});
    const onKey = (e) => {
      if ((e.ctrlKey || e.metaKey) && ["s", "p", "c", "a"].includes(e.key.toLowerCase())) e.preventDefault();
    };
    const block = (e) => e.preventDefault();
    document.addEventListener("keydown", onKey);
    document.addEventListener("contextmenu", block);
    document.addEventListener("dragstart", block);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("contextmenu", block);
      document.removeEventListener("dragstart", block);
      if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    };
  }, []);

  const toggleFullscreen = () => {
    if (document.fullscreenElement) document.exitFullscreen();
    else viewerRef.current.requestFullscreen?.().catch(() => {});
  };

  return (
    <section className="viewer" ref={viewerRef}>
      <div className="toolbar">
        <span className="title">{documento.nombre}</span>
        <span className="badge solo-lectura">Solo lectura</span>
        <span className="badge">{pdfDoc ? `Página ${page} / ${pdfDoc.numPages}` : "–"}</span>
        <button type="button" title="Alejar" disabled={zoom <= MIN_ZOOM} onClick={() => setZoom((z) => z - STEP)}>−</button>
        <span className="badge">{Math.round(zoom * 100)}%</span>
        <button type="button" title="Acercar" disabled={zoom >= MAX_ZOOM} onClick={() => setZoom((z) => z + STEP)}>+</button>
        <button type="button" title="Pantalla completa" onClick={toggleFullscreen}>⛶</button>
        <button type="button" className="cerrar" onClick={onClose}>Cerrar</button>
      </div>
      {error && <div className="message">{error}</div>}
      {!error && loading && <div className="message">Cargando documento…</div>}
      <div className="pages" ref={pagesRef} />
    </section>
  );
}
