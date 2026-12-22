import { useState } from "react";
import { login } from "../api.js";

export default function Login({ aviso = "", onLogin }) {
  const [id, setId] = useState("");
  const [password, setPassword] = useState("");
  const [pidePassword, setPidePassword] = useState(false);
  const [error, setError] = useState(aviso);
  const [enviando, setEnviando] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    const value = id.trim();
    if (!/^\d{5,20}$/.test(value)) return setError("Ingresa un número de identificación válido.");
    if (pidePassword && !password) return setError("Ingresa tu contraseña.");
    setEnviando(true);
    try {
      const r = await login(value, pidePassword ? password : undefined);
      if (r.requierePassword) {
        setPidePassword(true);
        setEnviando(false);
        return;
      }
      await onLogin(r);
    } catch (err) {
      setError(err.message);
      setPassword("");
      setEnviando(false);
    }
  };

  const cambiarId = () => {
    setPidePassword(false);
    setPassword("");
    setError("");
  };

  return (
    <section className="screen">
      <form className="card" onSubmit={submit} autoComplete="off">
        <h1>Acceso al visualizador del Libro Asamblea</h1>
        <p className="sub">
          {pidePassword
            ? "Este ID corresponde a un administrador. Ingresa tu contraseña."
            : "Ingresa tu número de Cédula para Personas Naturales o NIT sin dígito de verificación para Personas Jurídicas"}
        </p>

        <div className="id-row">
          <input
            id="idInput"
            aria-label="Número de Cédula o NIT"
            type="text"
            inputMode="numeric"
            placeholder="Ej. 1712345678"
            maxLength={20}
            required
            autoFocus={!pidePassword}
            readOnly={pidePassword}
            value={id}
            onChange={(e) => { setId(e.target.value.replace(/\D/g, "")); setError(""); }}
          />
          {pidePassword && (
            <button type="button" className="btn-link" onClick={cambiarId}>Cambiar</button>
          )}
        </div>
        {!pidePassword && <p className="nota">Nota: no ingreses puntos ni comas</p>}

        {pidePassword && (
          <>
            <label htmlFor="pwInput" className="spaced">Contraseña</label>
            <input
              id="pwInput"
              type="password"
              autoComplete="current-password"
              autoFocus
              value={password}
              onChange={(e) => { setPassword(e.target.value); setError(""); }}
            />
          </>
        )}

        <div className="error">{error}</div>
        <button type="submit" className="btn-primary" disabled={enviando}>
          {enviando ? "Verificando…" : pidePassword ? "Ingresar" : "Continuar"}
        </button>
      </form>
    </section>
  );
}
