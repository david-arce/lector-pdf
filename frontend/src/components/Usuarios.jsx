import { useCallback, useEffect, useState } from "react";
import { actualizarUsuario, crearUsuario, listarUsuarios } from "../api.js";

const VACIO = { identificacion: "", nombre: "", rol: "lector" };

export default function Usuarios({ usuarioActual }) {
  const [usuarios, setUsuarios] = useState(null);
  const [form, setForm] = useState(VACIO);
  const [error, setError] = useState("");
  const [ok, setOk] = useState("");

  const cargar = useCallback(() => {
    listarUsuarios().then(setUsuarios).catch((e) => setError(e.message));
  }, []);
  useEffect(cargar, [cargar]);

  const agregar = async (e) => {
    e.preventDefault();
    setError(""); setOk("");
    try {
      const u = await crearUsuario(form);
      setOk(`Usuario ${u.identificacion} agregado como ${u.rol === "admin" ? "administrador" : "lector"}.`);
      setForm(VACIO);
      cargar();
    } catch (err) { setError(err.message); }
  };

  const cambiar = async (u, cambios) => {
    setError(""); setOk("");
    try { await actualizarUsuario(u.id, cambios); cargar(); }
    catch (err) { setError(err.message); }
  };

  return (
    <>
      <h1>Usuarios</h1>
      <p className="sub">Agrega a las personas que pueden ingresar. Los lectores solo pueden ver documentos.</p>

      <form className="user-form" onSubmit={agregar} autoComplete="off">
        <input
          type="text" inputMode="numeric" placeholder="Número de ID" maxLength={20} required
          value={form.identificacion}
          onChange={(e) => setForm({ ...form, identificacion: e.target.value.replace(/\D/g, "") })}
        />
        <input
          type="text" placeholder="Nombre (opcional)" maxLength={120}
          value={form.nombre}
          onChange={(e) => setForm({ ...form, nombre: e.target.value })}
        />
        <select value={form.rol} onChange={(e) => setForm({ ...form, rol: e.target.value })}>
          <option value="lector">Lector</option>
          <option value="admin">Administrador</option>
        </select>
        <button type="submit" className="btn-small">Agregar</button>
      </form>
      <div className={error ? "error" : "success"}>{error || ok}</div>

      {usuarios === null && !error && <p className="empty">Cargando…</p>}
      {usuarios?.length > 0 && (
        <ul className="doc-list">
          {usuarios.map((u) => {
            const yo = u.identificacion === usuarioActual.id;
            return (
              <li key={u.id} className={u.activo ? "" : "inactive"}>
                <div className="doc-info">
                  <span className="doc-name">
                    {u.identificacion}
                    <span className={"role " + u.rol}>{u.rol === "admin" ? "Administrador" : "Lector"}</span>
                    {!u.activo && <span className="role off">Desactivado</span>}
                    {yo && <span className="role me">Tú</span>}
                  </span>
                  <span className="doc-meta">{u.nombre || "Sin nombre"}</span>
                </div>
                {!yo && (
                  <>
                    <select
                      className="select-small" value={u.rol}
                      onChange={(e) => cambiar(u, { rol: e.target.value })}
                      aria-label={`Rol de ${u.identificacion}`}
                    >
                      <option value="lector">Lector</option>
                      <option value="admin">Administrador</option>
                    </select>
                    <button
                      type="button" className={"btn-small" + (u.activo ? " danger" : "")}
                      onClick={() => cambiar(u, { activo: !u.activo })}
                    >
                      {u.activo ? "Desactivar" : "Activar"}
                    </button>
                  </>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
