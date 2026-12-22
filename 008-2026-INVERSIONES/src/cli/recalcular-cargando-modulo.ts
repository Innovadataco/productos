/**
 * INV-SPEC-18 · F3b · El recálculo tras guardar un decreto para los comandos (scripts/importar-decretos.ts) y la siembra del E2E: cargan el módulo AL
 * LLAMARLO y no al arrancar, porque lee con módulos «server-only» y esos procesos pueden correr sin la condición `react-server` de Node (sin ella,
 * importarlo lanza). Si no carga, sube MODULO_NO_CARGA sin el mensaje de la carga (puede traer rutas, nemotécnicos o valores): `guardarDecretos` lo
 * atrapa, el decreto ya guardado se queda y la huella dice codigo=MODULO_NO_CARGA. Aquí vive el único import dinámico del camino; la ruta de la app
 * nunca llega a este archivo (usa `recalcularTrasDecreto` con import estático) y el candado de escrituras lo comprueba.
 */
import type { RecalcularTrasGuardar } from "../datos-oficiales/decretos/guardar";
import { ErrorEsperados } from "../esperados/errores";

async function cargarRecalculo(): Promise<typeof import("../datos-oficiales/decretos/recalcular-tras")> {
  try {
    return await import("../datos-oficiales/decretos/recalcular-tras");
  } catch {
    throw new ErrorEsperados("MODULO_NO_CARGA");
  }
}

export const recalcularCargandoModulo: RecalcularTrasGuardar = async (db, instrumentoIds) => {
  const { recalcularTrasDecreto } = await cargarRecalculo();
  await recalcularTrasDecreto(db, instrumentoIds);
};
