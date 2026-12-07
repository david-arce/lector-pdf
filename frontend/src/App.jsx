import { useEffect, useState } from "react";
import { logout, tieneSesion, usuarioActual } from "./api.js";
import Login from "./components/Login.jsx";
import Biblioteca from "./components/Biblioteca.jsx";
import PdfViewer from "./components/PdfViewer.jsx";

export default function App() {
  const [usuario, setUsuario] = useState(null);
  const [verificando, setVerificando] = useState(tieneSesion);
  const [abierto, setAbierto] = useState(null);

  // Recuperar la sesión si la pestaña ya tenía una
  useEffect(() => {
    if (!verificando) return;
    usuarioActual().then(setUsuario).catch(() => {}).finally(() => setVerificando(false));
  }, [verificando]);

  useEffect(() => {
    const expirada = () => { setAbierto(null); setUsuario(null); };
    window.addEventListener("sesion-expirada", expirada);
    return () => window.removeEventListener("sesion-expirada", expirada);
  }, []);

  const salir = async () => {
    await logout();
    setAbierto(null);
    setUsuario(null);
  };

  if (verificando) return null;
  if (!usuario) return <Login onLogin={setUsuario} />;
  if (abierto) return <PdfViewer doc={abierto} onClose={() => setAbierto(null)} />;
  return <Biblioteca usuario={usuario} onAbrir={setAbierto} onSalir={salir} />;
}
