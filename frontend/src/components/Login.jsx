import { useState } from "react";
import { login } from "../api.js";

export default function Login({ onLogin }) {
  const [id, setId] = useState("");
  const [error, setError] = useState("");
  const [enviando, setEnviando] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    const value = id.trim();
    if (!/^\d{5,20}$/.test(value)) return setError("Ingresa un número de identificación válido.");
    setEnviando(true);
    try {
      onLogin(await login(value));
    } catch (err) {
      setError(err.message);
      setEnviando(false);
    }
  };

  return (
    <section className="screen">
      <form className="card" onSubmit={submit} autoComplete="off">
        <h1>Acceso al visualizador</h1>
        <p className="sub">Ingresa tu número de identificación para continuar.</p>
        <label htmlFor="idInput">Número de identificación (ID)</label>
        <input
          id="idInput"
          type="text"
          inputMode="numeric"
          placeholder="Ej. 1712345678"
          maxLength={20}
          required
          autoFocus
          value={id}
          onChange={(e) => { setId(e.target.value.replace(/\D/g, "")); setError(""); }}
        />
        <div className="error">{error}</div>
        <button type="submit" className="btn-primary" disabled={enviando}>
          {enviando ? "Verificando…" : "Ingresar"}
        </button>
      </form>
    </section>
  );
}
