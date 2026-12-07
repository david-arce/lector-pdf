import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";

// Contraseñas guardadas con scrypt (incluido en Node, sin dependencias): "scrypt$<sal>$<hash>".
const scryptAsync = promisify(scrypt);
const LARGO = 64;

export const PASSWORD_MIN = 8;

export const passwordValida = (pw) => typeof pw === "string" && pw.length >= PASSWORD_MIN && pw.length <= 128;

export async function hashPassword(pw) {
  const sal = randomBytes(16);
  const hash = await scryptAsync(pw, sal, LARGO);
  return `scrypt$${sal.toString("base64")}$${hash.toString("base64")}`;
}

export async function verificarPassword(pw, guardado) {
  if (typeof pw !== "string" || !guardado) return false;
  const [alg, sal, hash] = guardado.split("$");
  if (alg !== "scrypt" || !sal || !hash) return false;
  const esperado = Buffer.from(hash, "base64");
  const calculado = await scryptAsync(pw, Buffer.from(sal, "base64"), esperado.length);
  return timingSafeEqual(calculado, esperado);
}
