// Informe de frecuencia de ingresos: cuántas veces entró cada persona, en PDF.
import PDFDocument from "pdfkit";
import { prisma } from "./db.js";

const ZONA = process.env.ZONA_HORARIA || "America/Bogota";
export const fechaLocal = (f) =>
  new Date(f).toLocaleString("es-CO", { timeZone: ZONA, dateStyle: "medium", timeStyle: "short" }).replace(/[\u00a0\u202f]/g, " ");

// Incluye a quienes nunca han ingresado (0) y a personas ya eliminadas que tengan ingresos registrados.
export async function frecuenciaIngresos() {
  const [usuarios, ingresos] = await Promise.all([
    prisma.usuario.findMany({ select: { identificacion: true, nombre: true, rol: true } }),
    prisma.actividad.groupBy({
      by: ["identificacion"],
      where: { accion: "login", identificacion: { not: null } },
      _count: { _all: true },
      _max: { creado_en: true },
    }),
  ]);
  const personas = new Map(usuarios.map((u) => [u.identificacion, { ...u, ingresos: 0, ultimo: null }]));
  for (const { identificacion, _count, _max } of ingresos) {
    const persona = personas.get(identificacion) ?? { identificacion, nombre: null, rol: null };
    personas.set(identificacion, { ...persona, ingresos: _count._all, ultimo: _max.creado_en });
  }
  return [...personas.values()].sort(
    (a, b) => b.ingresos - a.ingresos || a.identificacion.localeCompare(b.identificacion)
  );
}

const ROLES = { admin: "Administrador", lector: "Lector" };
const COLUMNAS = [
  { titulo: "Identificación", ancho: 118, valor: (f) => f.identificacion },
  { titulo: "Nombre", ancho: 157, valor: (f) => f.nombre || "—" },
  { titulo: "Rol", ancho: 75, valor: (f) => ROLES[f.rol] || "Eliminado" },
  { titulo: "Ingresos", ancho: 55, valor: (f) => String(f.ingresos) },
  { titulo: "Último ingreso", ancho: 110, valor: (f) => (f.ultimo ? fechaLocal(f.ultimo) : "Nunca") },
];

export async function informePdf() {
  const filas = await frecuenciaIngresos();
  const doc = new PDFDocument({ size: "LETTER", margin: 48, bufferPages: true, info: { Title: "Informe de ingresos" } });
  const partes = [];
  const listo = new Promise((resolve, reject) => {
    doc.on("data", (p) => partes.push(p));
    doc.on("end", () => resolve(Buffer.concat(partes)));
    doc.on("error", reject);
  });

  const { left } = doc.page.margins;
  const ancho = COLUMNAS.reduce((s, c) => s + c.ancho, 0);
  let y;
  const fila = (textos, { negrita = false, fondo } = {}) => {
    doc.font(negrita ? "Helvetica-Bold" : "Helvetica").fontSize(9);
    // La fila crece si un nombre largo ocupa varias líneas.
    const alto = 10 + Math.max(...textos.map((t, i) => doc.heightOfString(t, { width: COLUMNAS[i].ancho - 10 })));
    if (y + alto > doc.page.height - 60) {
      doc.addPage();
      y = doc.page.margins.top;
      encabezado();
      doc.font("Helvetica").fontSize(9);
    }
    if (fondo) doc.rect(left, y, ancho, alto).fill(fondo);
    doc.fillColor("#1f2933");
    let x = left;
    textos.forEach((t, i) => {
      doc.text(t, x + 5, y + 6, { width: COLUMNAS[i].ancho - 10 });
      x += COLUMNAS[i].ancho;
    });
    y += alto;
    doc.moveTo(left, y).lineTo(left + ancho, y).lineWidth(0.5).strokeColor("#d9dee4").stroke();
  };
  const encabezado = () => fila(COLUMNAS.map((c) => c.titulo), { negrita: true, fondo: "#eef1f5" });

  const total = filas.reduce((s, f) => s + f.ingresos, 0);
  const entraron = filas.filter((f) => f.ingresos > 0).length;
  doc.font("Helvetica-Bold").fontSize(16).fillColor("#1f2933").text("Informe de frecuencia de ingresos");
  doc.moveDown(0.4).font("Helvetica").fontSize(10).fillColor("#616e7c")
    .text(`Generado el ${fechaLocal(new Date())}`)
    .text(`Personas: ${filas.length} · Ingresaron: ${entraron} · Nunca ingresaron: ${filas.length - entraron} · Total de ingresos: ${total}`);
  y = doc.y + 14;

  encabezado();
  for (const f of filas) fila(COLUMNAS.map((c) => c.valor(f)));

  const { count } = doc.bufferedPageRange();
  for (let i = 0; i < count; i++) {
    doc.switchToPage(i);
    doc.page.margins.bottom = 0; // permite escribir en el pie sin crear otra página
    doc.font("Helvetica").fontSize(8).fillColor("#616e7c")
      .text(`Página ${i + 1} de ${count}`, left, doc.page.height - 36, { width: ancho, align: "center" });
  }
  doc.end();
  return listo;
}
