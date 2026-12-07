import { useState } from "react";
import { login } from "../api.js";

export default function Login({ onLogin }) {
  const [id, setId] = useState("");
  const [password, setPassword] = useState("");
  const [pidePassword, setPidePassword] = useState(false);
  const [error, setError] = useState("");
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
      onLogin(r);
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
        <h1>Acceso al visualizador</h1>
        <p className="sub">
          {pidePassword
            ? "Este ID corresponde a un administrador. Ingresa tu contraseña."
            : "Ingresa tu número de identificación para continuar."}
        </p>

        <label htmlFor="idInput">Número de identificación (ID)</label>
        <div className="id-row">
          <input
            id="idInput"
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
