// Convierte un documento de Word (.docx) a PDF.
// Usa LibreOffice (es lo que se instala en Railway, ver railpack.json); en Windows, si no está, usa Microsoft Word.
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";

const ejecutar = promisify(execFile);
const TIEMPO_MAX = 120_000; // 2 minutos por documento

export class ErrorConversion extends Error {
  constructor(mensaje, estado = 422) {
    super(mensaje);
    this.estado = estado; // código HTTP de la respuesta
  }
}

// Un .docx es un ZIP que contiene word/document.xml (los nombres de archivo van sin comprimir).
// Los protegidos con contraseña no son un ZIP, así que también se descartan aquí.
export const esDocx = (buffer) =>
  buffer.subarray(0, 4).equals(Buffer.from("PK\x03\x04", "latin1")) && buffer.includes("word/document.xml");

const LIBREOFFICE = [
  "/usr/bin/soffice",
  "C:\\Program Files\\LibreOffice\\program\\soffice.com",
  "C:\\Program Files (x86)\\LibreOffice\\program\\soffice.com",
  "/Applications/LibreOffice.app/Contents/MacOS/soffice",
];

function conLibreOffice(soffice, dir, entrada) {
  return ejecutar(
    soffice,
    [
      // Perfil propio dentro de la carpeta temporal: no depende de otra instancia abierta.
      `-env:UserInstallation=${pathToFileURL(path.join(dir, "perfil"))}`,
      "--headless", "--norestore", "--convert-to", "pdf:writer_pdf_Export", "--outdir", dir, entrada,
    ],
    { timeout: TIEMPO_MAX, killSignal: "SIGKILL", windowsHide: true }
  );
}

// Script de Windows Script Host que maneja Word (17 = PDF, 3 = macros desactivadas).
const SCRIPT_WORD = `
var word = new ActiveXObject("Word.Application");
try {
  word.Visible = false;
  word.DisplayAlerts = 0;
  word.AutomationSecurity = 3;
  var doc = word.Documents.Open(WScript.Arguments(0), false, true, false);
  doc.ExportAsFixedFormat(WScript.Arguments(1), 17);
  doc.Close(0);
} finally {
  word.Quit(0);
}`;

async function conWord(dir, entrada, salida) {
  const script = path.join(dir, "convertir.js");
  await writeFile(script, SCRIPT_WORD);
  return ejecutar("cscript.exe", ["//nologo", "//B", "//E:JScript", script, entrada, salida], {
    timeout: TIEMPO_MAX,
    windowsHide: true,
  });
}

async function convertir(buffer) {
  const soffice = LIBREOFFICE.find(existsSync);
  if (!soffice && process.platform !== "win32") {
    throw new ErrorConversion("El servidor no tiene LibreOffice para convertir .docx. Sube el documento en PDF.", 503);
  }

  const dir = await mkdtemp(path.join(tmpdir(), "docx-"));
  const entrada = path.join(dir, "documento.docx");
  const salida = path.join(dir, "documento.pdf");
  try {
    await writeFile(entrada, buffer);
    if (soffice) await conLibreOffice(soffice, dir, entrada);
    else await conWord(dir, entrada, salida);
    return await readFile(salida);
  } catch (err) {
    console.error("Error al convertir .docx:", err.stderr || err.message);
    throw new ErrorConversion(
      err.killed
        ? "La conversión tardó demasiado. Guarda el documento como PDF y súbelo."
        : "No se pudo convertir el documento. Ábrelo en Word, guárdalo como PDF y súbelo."
    );
  } finally {
    await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch((e) =>
      console.error("No se pudo borrar la carpeta temporal:", e.message)
    );
  }
}

// De uno en uno: cada conversión consume bastante memoria.
let cola = Promise.resolve();
export function docxAPdf(buffer) {
  const turno = cola.then(() => convertir(buffer));
  cola = turno.catch(() => {});
  return turno;
}
