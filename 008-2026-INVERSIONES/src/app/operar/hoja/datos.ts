import "server-only";
/**
 * El ÚNICO punto de entrada de la hoja de vida de una especie (HOJA-SEC A1 y M1): la pantalla no llama al lector directo.
 * 1. Exige al dueño (`exigirDueno`: sin sesión, a /ingresar; la familia, 404) ANTES de cualquier otra cosa y FUERA del `try`: su
 *    redirección y su 404 son excepciones de Next y pasan. Un candado (tests/unit/operar/hoja/leer-dueno.candado.test.ts) exige
 *    que este sea el único archivo de src/app que importa `@/operar/hoja/leer`.
 * 2. Valida el formato de `?especie=` (`esIdDeInstrumento`) antes de la base: lo que no es un id es «no encontrada».
 * 3. Cualquier error de lectura se captura, se registra con `registrarFalloDeBase` (el origen y el código; nunca el mensaje, que
 *    puede traer la URL de la base) y se devuelve como `{tipo: "ERROR", codigo: "LECTURA_FALLIDA"}`, sin `error.message`.
 * Solo lectura. `hoy`: la fecha de negocio de Colombia (medianoche UTC).
 */
import type { PrismaClient } from "@prisma/client";
import { exigirDueno } from "@/auth/sesion";
import { esIdDeInstrumento } from "@/operar/hoja/id";
import { leerEspecie } from "@/operar/hoja/leer";
import type { DatosEspecie, Seccion } from "@/operar/hoja/tipos";
import { registrarFalloDeBase } from "../../_comun/sin-base";

const ORIGEN = "operar-hoja";

export async function datosDeHoja(db: PrismaClient, especie: unknown, hoy: Date): Promise<Seccion<DatosEspecie>> {
  const usuario = await exigirDueno();
  if (!esIdDeInstrumento(especie)) return { tipo: "ERROR", codigo: "ESPECIE_NO_ENCONTRADA" };
  try {
    const datos = await leerEspecie(db, usuario, especie, hoy);
    return datos === null ? { tipo: "ERROR", codigo: "ESPECIE_NO_ENCONTRADA" } : { tipo: "OK", valor: datos };
  } catch (error) {
    registrarFalloDeBase(ORIGEN, error);
    return { tipo: "ERROR", codigo: "LECTURA_FALLIDA" };
  }
}
