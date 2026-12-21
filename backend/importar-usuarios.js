import leerExcel from "read-excel-file/node";

// Lee los lectores de un archivo Excel (.xlsx) con las columnas "Número de ID" y "Nombre".
export const MAX_FILAS = 5000;

export class ErrorExcel extends Error {}

const COLUMNAS_ID = ["numerodeid", "id", "identificacion", "numerodeidentificacion", "cedula", "documento", "numerodedocumento"];
const COLUMNAS_NOMBRE = ["nombre", "nombres", "nombrecompleto", "nombreopcional"];

// "Número de ID" -> "numerodeid"
const normalizar = (v) =>
  String(v ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");

// Devuelve { usuarios: [{ identificacion, nombre }], errores: [{ fila, valor, motivo }] }
export async function leerUsuarios(buffer) {
  let hojas;
  try {
    hojas = await leerExcel(buffer);
  } catch {
    throw new ErrorExcel("No se pudo leer el archivo. Debe ser un Excel .xlsx válido.");
  }
  const datos = (hojas.find((h) => normalizar(h.sheet) === "usuarios") ?? hojas[0])?.data ?? [];

  const encabezado = (datos[0] ?? []).map(normalizar);
  const colId = encabezado.findIndex((c) => COLUMNAS_ID.includes(c));
  const colNombre = encabezado.findIndex((c) => COLUMNAS_NOMBRE.includes(c));
  if (colId === -1) throw new ErrorExcel('La primera fila debe tener la columna "Número de ID". Usa la plantilla.');
  if (datos.length - 1 > MAX_FILAS) throw new ErrorExcel(`El archivo supera el máximo de ${MAX_FILAS} filas.`);

  const usuarios = [];
  const errores = [];
  const vistos = new Set();

  datos.slice(1).forEach((celdas, i) => {
    const fila = i + 2; // número de fila tal como se ve en Excel
    const valor = celdas[colId];
    const nombre = colNombre === -1 ? "" : String(celdas[colNombre] ?? "").trim();
    const identificacion = String(valor ?? "").replace(/\s/g, "");
    const error = (motivo) => errores.push({ fila, valor: identificacion, motivo });

    if (!identificacion && !nombre) return; // fila vacía
    if (!identificacion) return error("Falta el número de ID.");
    // Excel solo conserva 15 dígitos en las celdas numéricas: con más, el número ya llegó alterado.
    if (typeof valor === "number" && valor >= 1e15) {
      return error("ID de más de 15 dígitos en una celda numérica: escríbelo con formato Texto.");
    }
    if (!/^\d{5,20}$/.test(identificacion)) return error("El ID debe tener entre 5 y 20 dígitos, sin puntos ni letras.");
    if (nombre.length > 120) return error("El nombre supera los 120 caracteres.");
    if (vistos.has(identificacion)) return error("ID repetido en el archivo.");
    vistos.add(identificacion);
    usuarios.push({ identificacion, nombre: nombre || null });
  });

  if (usuarios.length === 0 && errores.length === 0) throw new ErrorExcel("El archivo no tiene usuarios.");
  return { usuarios, errores };
}
