import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";

// Toda la conexión se define con un solo enlace en .env:
//   DATABASE_URL=postgresql://usuario:contraseña@servidor:puerto/base
if (!process.env.DATABASE_URL) {
  console.error("Falta DATABASE_URL en backend/.env.");
  process.exit(1);
}

export const prisma = new PrismaClient({
  adapter: new PrismaPg({
    connectionString: process.env.DATABASE_URL,
    max: 10,
    options: "-c TimeZone=UTC", // el adaptador ignora la zona horaria al leer: sin esto las fechas salen corridas
  }),
});

export async function registrar(usuario, accion, { documentoId = null, detalle = null, identificacion } = {}) {
  try {
    await prisma.actividad.create({
      data: {
        usuario_id: usuario?.id ?? null,
        identificacion: usuario?.identificacion ?? identificacion ?? null,
        accion,
        documento_id: documentoId,
        detalle,
      },
      select: { id: true },
    });
  } catch (err) {
    console.error("No se pudo registrar la actividad:", err.message);
  }
}
