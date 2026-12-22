import { useCallback, useEffect, useState } from "react";
import { actualizarUsuario, cambiarMiPassword, crearUsuario, listarUsuarios } from "../api.js";
import AccesoLectores from "./AccesoLectores.jsx";
import ImportarUsuarios from "./ImportarUsuarios.jsx";

const VACIO = { identificacion: "", nombre: "", rol: "lector", password: "" };
const MIN = 8;

// Formulario en línea para escribir una contraseña dentro de la fila de un usuario.
function FormPassword({ modo, onGuardar, onCancelar }) {
  const [actual, setActual] = useState("");
  const [nueva, setNueva] = useState("");
  const [confirmar, setConfirmar] = useState("");
  const [error, setError] = useState("");

  const titulos = {
    promover: "Contraseña para el nuevo administrador",
    restablecer: "Nueva contraseña para este administrador",
    propia: "Cambiar mi contraseña",
  };

  const guardar = async (e) => {
    e.preventDefault();
    if (nueva.length < MIN) return setError(`La contraseña debe tener al menos ${MIN} caracteres.`);
    if (nueva !== confirmar) return setError("Las contraseñas no coinciden.");
    try { await onGuardar({ actual, nueva }); }
    catch (err) { setError(err.message); }
  };

  return (
    <form className="pw-form" onSubmit={guardar}>
      <strong>{titulos[modo]}</strong>
      {modo === "propia" && (
        <input type="password" placeholder="Contraseña actual" autoComplete="current-password" required
               value={actual} onChange={(e) => setActual(e.target.value)} />
      )}
      <input type="password" placeholder={`Nueva contraseña (mín. ${MIN})`} autoComplete="new-password" required
             autoFocus={modo !== "propia"} value={nueva} onChange={(e) => setNueva(e.target.value)} />
      <input type="password" placeholder="Repite la contraseña" autoComplete="new-password" required
             value={confirmar} onChange={(e) => setConfirmar(e.target.value)} />
      <div className="pw-actions">
        <button type="submit" className="btn-small">Guardar</button>
        <button type="button" className="btn-small ghost" onClick={onCancelar}>Cancelar</button>
      </div>
      <div className="error">{error}</div>
    </form>
  );
}

export default function Usuarios({ usuarioActual }) {
  const [usuarios, setUsuarios] = useState(null);
  const [form, setForm] = useState(VACIO);
  const [error, setError] = useState("");
  const [ok, setOk] = useState("");
  const [editando, setEditando] = useState(null); // { userId, modo }

  const cargar = useCallback(() => {
    listarUsuarios().then(setUsuarios).catch((e) => setError(e.message));
  }, []);
  useEffect(cargar, [cargar]);

  const avisar = (msg) => { setError(""); setOk(msg); };

  const agregar = async (e) => {
    e.preventDefault();
    setError(""); setOk("");
    if (form.rol === "admin" && form.password.length < MIN) {
      return setError(`La contraseña del administrador debe tener al menos ${MIN} caracteres.`);
    }
    try {
      const datos = { ...form, password: form.rol === "admin" ? form.password : undefined };
      const u = await crearUsuario(datos);
      avisar(`Usuario ${u.identificacion} agregado como ${u.rol === "admin" ? "administrador" : "lector"}.`);
      setForm(VACIO);
      cargar();
    } catch (err) { setError(err.message); }
  };

  const cambiar = async (u, cambios) => {
    setError(""); setOk("");
    try { await actualizarUsuario(u.id, cambios); cargar(); }
    catch (err) { setError(err.message); }
  };

  const cambiarRol = (u, rol) => {
    // Pasar a administrador exige una contraseña: se pide en la fila.
    if (rol === "admin" && !u.tienePassword) return setEditando({ userId: u.id, modo: "promover" });
    cambiar(u, { rol });
  };

  const guardarPassword = async (u, { actual, nueva }) => {
    const { modo } = editando;
    if (modo === "propia") {
      await cambiarMiPassword(actual, nueva);
      avisar("Tu contraseña se cambió correctamente.");
    } else {
      await actualizarUsuario(u.id, modo === "promover" ? { rol: "admin", password: nueva } : { password: nueva });
      avisar(modo === "promover"
        ? `${u.identificacion} ahora es administrador.`
        : `Contraseña de ${u.identificacion} restablecida.`);
    }
    setEditando(null);
    cargar();
  };

  return (
    <>
      <h1>Usuarios</h1>
      <p className="sub">
        Agrega a las personas que pueden ingresar. Los lectores entran solo con su ID; los administradores, además, con contraseña.
      </p>

      <form className={"user-form" + (form.rol === "admin" ? " with-pw" : "")} onSubmit={agregar} autoComplete="off">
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
        {form.rol === "admin" && (
          <input
            type="password" placeholder={`Contraseña (mín. ${MIN})`} autoComplete="new-password" required
            value={form.password}
            onChange={(e) => setForm({ ...form, password: e.target.value })}
          />
        )}
        <button type="submit" className="btn-small">Agregar</button>
      </form>
      <div className={error ? "error" : "success"}>{error || ok}</div>

      <AccesoLectores />
      <ImportarUsuarios onImportado={cargar} />

      {usuarios === null && !error && <p className="empty">Cargando…</p>}
      {usuarios?.length > 0 && (
        <ul className="doc-list">
          {usuarios.map((u) => {
            const yo = u.identificacion === usuarioActual.id;
            const abierto = editando?.userId === u.id;
            return (
              <li key={u.id} className={"user-row" + (u.activo ? "" : " inactive")}>
                <div className="user-main">
                  <div className="doc-info">
                    <span className="doc-name">
                      {u.identificacion}
                      <span className={"role " + u.rol}>{u.rol === "admin" ? "Administrador" : "Lector"}</span>
                      {!u.activo && <span className="role off">Desactivado</span>}
                      {yo && <span className="role me">Tú</span>}
                    </span>
                    <span className="doc-meta">{u.nombre || "Sin nombre"}</span>
                  </div>
                  {yo && !abierto && (
                    <button type="button" className="btn-small ghost" onClick={() => setEditando({ userId: u.id, modo: "propia" })}>
                      Cambiar mi contraseña
                    </button>
                  )}
                  {!yo && (
                    <>
                      {u.rol === "admin" && !abierto && (
                        <button type="button" className="btn-small ghost"
                                onClick={() => setEditando({ userId: u.id, modo: "restablecer" })}>
                          Contraseña
                        </button>
                      )}
                      <select
                        className="select-small" value={abierto && editando.modo === "promover" ? "admin" : u.rol}
                        onChange={(e) => cambiarRol(u, e.target.value)}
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
                </div>
                {abierto && (
                  <FormPassword
                    modo={editando.modo}
                    onGuardar={(datos) => guardarPassword(u, datos)}
                    onCancelar={() => setEditando(null)}
                  />
                )}
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
