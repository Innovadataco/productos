import "server-only";
/**
 * Lo que el servidor le entrega al reloj de la bolsa: SU hora (nunca la del navegador, leída en cada pedido, sin caché) y el
 * calendario de la BVC en una forma que viaja por props. El layout no puede fallar ni colgarse por el reloj: cualquier
 * falla de la lectura, o pasar de 1.500 ms, cae al calendario de respaldo y el reloj lo avisa.
 */
import { db } from "@/lib/db";
import { CALENDARIO_DE_RESPALDO } from "@/precios/atraso";
import type { CalendarioBvc } from "@/precios/negociacion";
import { calendarioConRespaldo } from "../calendario-con-respaldo";
import type { DatosReloj } from "./RelojBolsa";

export const LIMITE_LECTURA_MS = 1500;

export function aDatosReloj(ahora: Date, calendario: CalendarioBvc): DatosReloj {
  return {
    ahoraMs: ahora.getTime(),
    noHabiles: [...calendario.noHabiles].sort(),
    aniosCubiertos: [...calendario.aniosCubiertos].sort((a, b) => a - b),
    respaldo: calendario.respaldo === true,
  };
}

async function leerCalendario(): Promise<CalendarioBvc> {
  let temporizador: ReturnType<typeof setTimeout> | undefined;
  const limite = new Promise<CalendarioBvc>((resolver) => {
    temporizador = setTimeout(() => resolver(CALENDARIO_DE_RESPALDO), LIMITE_LECTURA_MS);
  });
  try {
    return await Promise.race([calendarioConRespaldo(db, "reloj"), limite]);
  } catch (error) {
    // Solo el nombre del error: su mensaje puede traer la URL de la base.
    console.error(`[reloj] no se pudo leer el calendario (${error instanceof Error ? error.name : "desconocido"})`);
    return CALENDARIO_DE_RESPALDO;
  } finally {
    clearTimeout(temporizador);
  }
}

export async function datosReloj(): Promise<DatosReloj> {
  const calendario = await leerCalendario();
  return aDatosReloj(new Date(), calendario);
}
