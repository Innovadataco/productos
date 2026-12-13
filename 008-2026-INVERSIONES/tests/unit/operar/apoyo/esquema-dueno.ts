// D-039 fase 2 · el esquema del DTO cerrado del dueño (src/operar/guardadas/dto-dueno.ts) para el detector de claves-del-portafolio.ts: la segunda capa de las pruebas de ausencia.
// Uso: `clavesDelDueno(x, OPCIONES_HTTP_DUENO)` (respuesta) y `clavesDelDueno(x, OPCIONES_FILA_DUENO)` (fila). El barrido de palabras no tiene excepciones.
import type { OpcionesDelDueno } from "@/operar/guardadas/claves-del-portafolio";
import { ESQUEMA_FILA_DUENO, ESQUEMA_RESPUESTA_DUENO } from "@/operar/guardadas/dto-dueno";

/** Para el sobre HTTP del dueño: `{ ok, vista, guardada }` o `{ ok: false, errores }`. */
export const OPCIONES_HTTP_DUENO: OpcionesDelDueno = { esquema: ESQUEMA_RESPUESTA_DUENO };
/** Para la fila completa del dueño (`armarFila` o la fila leída con `filaDeLaBase`). */
export const OPCIONES_FILA_DUENO: OpcionesDelDueno = { esquema: ESQUEMA_FILA_DUENO };
