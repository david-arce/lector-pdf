import { useEffect, useState } from "react";
import { listarDocumentos, logout, tieneSesion, usuarioActual } from "./api.js";
import Login from "./components/Login.jsx";
import Biblioteca from "./components/Biblioteca.jsx";
import PdfViewer from "./components/PdfViewer.jsx";

export default function App() {
  const [usuario, setUsuario] = useState(null);
  const [verificando, setVerificando] = useState(tieneSesion);
  const [abierto, setAbierto] = useState(null);

  const [aviso, setAviso] = useState("");

  // El lector entra directo al documento más reciente; si no hay ninguno (o falla), ve la lista.
  const entrar = async (u) => {
    if (u.rol === "lector") {
      try { setAbierto((await listarDocumentos())[0] ?? null); } // la lista llega del más nuevo al más antiguo
      catch { /* la lista mostrará el error */ }
    }
    setAviso("");
    setUsuario(u);
  };

  // Recuperar la sesión si la pestaña ya tenía una
  useEffect(() => {
    if (!verificando) return;
    usuarioActual().then(entrar).catch(() => {}).finally(() => setVerificando(false));
  }, [verificando]);

  useEffect(() => {
    const expirada = (e) => { setAbierto(null); setUsuario(null); setAviso(e.detail || ""); };
    window.addEventListener("sesion-expirada", expirada);
    return () => window.removeEventListener("sesion-expirada", expirada);
  }, []);

  // Mientras un lector está dentro, comprobar cada 30 s que su acceso siga abierto.
  useEffect(() => {
    if (usuario?.rol !== "lector") return;
    const t = setInterval(() => usuarioActual().catch(() => {}), 30000);
    return () => clearInterval(t);
  }, [usuario]);

  const salir = async () => {
    await logout();
    setAbierto(null);
    setUsuario(null);
  };

  if (verificando) return null;
  if (!usuario) return <Login aviso={aviso} onLogin={entrar} />;
  if (abierto) return <PdfViewer doc={abierto} onClose={() => setAbierto(null)} />;
  return <Biblioteca usuario={usuario} onAbrir={setAbierto} onSalir={salir} />;
}
