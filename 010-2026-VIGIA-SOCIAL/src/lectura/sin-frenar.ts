/**
 * Los seguidores y las cifras son secundarios: una falla suya no sube al ciclo, para que la pausa común no frene
 * las menciones. Si fallan de verdad la base, el saldo o el permiso, lo dirá la lectura de menciones. Lo que es de
 * toda la cuenta (límite, créditos, permiso) sí corta los demás extras.
 */
import { clasificar } from "@/gasto/clasificar";
import { ErrorXCancelado, ErrorXLimite, ErrorXTokenNoAceptado } from "@/x/errores";
import { ErrorTurnoPerdido } from "./almacen";
import type { DepsFuente } from "./leer-fuente";
import { datosDeError } from "./registro-de-error";
import { DIA_MS } from "./ventana";

/** Lo que cambia lo que el ciclo entero debe hacer. */
const SUBEN = [ErrorTurnoPerdido, ErrorXCancelado, ErrorXTokenNoAceptado];

const esDeLaCuenta = (error: unknown, ahora: Date): boolean =>
  // La espera no se usa aquí: solo importa la clase del evento.
  clasificar(error, { ahora, esperaCuentaMin: 1, conCursor: false }).tipo === "espera";

/** Con hora de X, ningún extra antes de ella; como mucho un día, su ventana más larga. */
async function anotarEspera(d: DepsFuente, error: unknown): Promise<void> {
  if (!(error instanceof ErrorXLimite)) return;
  const tope = d.ahora().getTime() + DIA_MS;
  await d.almacen.guardarRelectura(d.turnoId, { extrasNoAntesDe: new Date(Math.min(error.volverEn.getTime(), tope)) });
}

/** `false`: no se pide ningún extra más en este ciclo. */
export async function sinFrenar(d: DepsFuente, que: string, accion: () => Promise<void>): Promise<boolean> {
  try {
    await accion();
    return true;
  } catch (error) {
    if (SUBEN.some((clase) => error instanceof clase)) throw error;
    d.registro.error(`no se pudo leer ${que}`, datosDeError(error));
    if (!esDeLaCuenta(error, d.ahora())) return true;
    await anotarEspera(d, error);
    return false;
  }
}
