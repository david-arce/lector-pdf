// Envío programado del informe por correo, con la API HTTPS de Brevo
// (Railway bloquea SMTP en los planes que no son Pro).
import { prisma, registrar } from "./db.js";
import { fechaLocal, informePdf } from "./informe.js";

const { BREVO_API_KEY, CORREO_REMITENTE } = process.env;
const MAX_INTENTOS = 3;
const haceSegundos = (s) => new Date(Date.now() - s * 1000);
export const correoConfigurado = Boolean(BREVO_API_KEY && CORREO_REMITENTE);

async function enviarCorreo(destino) {
  const pdf = await informePdf();
  const ahora = new Date();
  const res = await fetch("https://api.brevo.com/v3/smtp/email", {
    method: "POST",
    headers: { "api-key": BREVO_API_KEY, "Content-Type": "application/json" },
    body: JSON.stringify({
      sender: { email: CORREO_REMITENTE, name: "Visualizador del Libro Asamblea" },
      to: [{ email: destino }],
      subject: "Informe de frecuencia de ingresos",
      textContent: `Adjunto encontrarás el informe de frecuencia de ingresos, generado el ${fechaLocal(ahora)}`,
      attachment: [{ name: `informe-ingresos-${ahora.toISOString().slice(0, 10)}.pdf`, content: pdf.toString("base64") }],
    }),
    signal: AbortSignal.timeout(30_000),
  });
  if (!res.ok) throw new Error(`Brevo respondió ${res.status}: ${(await res.text()).slice(0, 200)}`);
}

async function procesarPendientes() {
  // Si el servidor se detuvo a mitad de un envío no se sabe si salió: se marca para que el administrador decida.
  await prisma.envioInforme.updateMany({
    where: { estado: "enviando", tomado_en: { lt: haceSegundos(600) } },
    data: { estado: "error", error: "El envío se interrumpió. Prográmalo de nuevo si no llegó." },
  });
  for (;;) {
    const listo = {
      estado: "pendiente",
      enviar_en: { lte: new Date() },
      OR: [{ tomado_en: null }, { tomado_en: { lt: haceSegundos(50) } }],
    };
    const envio = await prisma.envioInforme.findFirst({
      where: listo,
      orderBy: { enviar_en: "asc" },
      select: { id: true, correo: true, intentos: true },
    });
    if (!envio) return;
    // Tomarlo repitiendo la condición: si otra copia del servidor se adelantó, count es 0.
    const { count } = await prisma.envioInforme.updateMany({
      where: { id: envio.id, ...listo },
      data: { estado: "enviando", intentos: { increment: 1 }, tomado_en: new Date() },
    });
    if (count === 0) continue;
    try {
      await enviarCorreo(envio.correo);
    } catch (err) {
      console.error("No se pudo enviar el informe:", err.message);
      const definitivo = envio.intentos + 1 >= MAX_INTENTOS;
      await prisma.envioInforme.update({
        where: { id: envio.id },
        data: { estado: definitivo ? "error" : "pendiente", error: err.message },
      });
      if (definitivo) await registrar(null, "error_informe", { detalle: envio.correo });
      continue;
    }
    await prisma.envioInforme.update({
      where: { id: envio.id },
      data: { estado: "enviado", error: null, enviado_en: new Date() },
    });
    await registrar(null, "enviar_informe", { detalle: envio.correo });
  }
}

// Revisa cada minuto. Sin correo configurado no toca los envíos: otro servidor con la misma base puede hacerlos.
export function iniciarEnvios() {
  if (!correoConfigurado) return;
  let ocupado = false;
  const revisar = async () => {
    if (ocupado) return;
    ocupado = true;
    try { await procesarPendientes(); }
    catch (err) { console.error("Error al revisar los envíos programados:", err.message); }
    finally { ocupado = false; }
  };
  revisar();
  setInterval(revisar, 60_000);
}
