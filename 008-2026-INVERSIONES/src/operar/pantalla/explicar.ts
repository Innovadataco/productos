import "server-only";
/**
 * Lo que lee «Explicar con IA» de /operar (GET /api/operar/explicar?h=<sha256 del paquete>): el resultado del último
 * intento de ESE paquete, de SOLO LECTURA (inv_app hace SELECT de `resumen_ia`).
 * - Solo filas SIMULACION, de ese hash, las más nuevas primero; el RECHAZADO con YA_PUBLICADO (la segunda de dos corridas
 *   a la vez con los mismos hechos) no cuenta.
 * - El PUBLICADO se valida DE NUEVO con `validarSalida` sobre su salida y su paquete guardados (`leerPaquete`): el texto
 *   sale del validador, nunca del guardado; si ya no pasa, se dice en palabras.
 * - Un RECHAZADO o un FALLIDO se dicen en palabras simples, sin códigos ni cifras.
 * No importa el módulo que escribe (`registrarResumen`): una pantalla de lectura no debe alcanzarlo (candado de escrituras).
 */
import type { PrismaClient } from "@prisma/client";
import { TEXTOS_RESUMEN_IA } from "@/app/_comun/resumen-ia/textos";
import { corridaDe } from "@/ia/config/cableado";
import type { ConfigIaVigente } from "@/ia/config/leer";
import { PATRON_HASH } from "@/ia/hash";
import { leerPaqueteCiego } from "@/ia/paquete";
import { MOTIVO_YA_PUBLICADO } from "@/ia/registro/fila";
import { validarSalida } from "@/ia/validador/validar";

/** Las filas que se miran por hash: las últimas, de sobra para saltar los YA_PUBLICADO. */
const MAX_FILAS = 10;

export type ResultadoExplicacion =
  | { readonly estado: "PUBLICADO"; readonly frases: readonly string[]; readonly revisar: readonly string[]; readonly aviso: string; readonly generadoEn: string }
  | { readonly estado: "RECHAZADO"; readonly motivos: readonly string[] }
  | { readonly estado: "FALLIDO"; readonly motivo: string };

/** Por qué no hubo salida del modelo, en palabras (el motivo del FALLIDO; el detalle no se muestra). */
export const MOTIVOS_FALLO_EXPLICAR: Readonly<Record<string, string>> = Object.freeze({
  TIEMPO_AGOTADO: "la IA tardó más de lo permitido",
  MODELO_NO_DISPONIBLE: "el modelo de IA no está disponible",
  PUERTA_APAGADA: "la IA local no está disponible",
  ERROR_PROVEEDOR: "la IA respondió con un error",
  VISTA_NO_CIEGA: "el sistema detuvo el pedido por seguridad",
});
export const FALLO_GENERAL = "la IA no pudo responder";
const SIN_REVISION: ResultadoExplicacion = Object.freeze({ estado: "RECHAZADO", motivos: Object.freeze([TEXTOS_RESUMEN_IA.descartado.sinResumen]) });

const SELECCION = Object.freeze({ id: true, estado: true, hechos: true, hechosHash: true, salidaModelo: true, motivos: true, generadoEn: true } as const);

interface Fila {
  readonly estado: string;
  readonly hechos: unknown;
  readonly hechosHash: string;
  readonly salidaModelo: string | null;
  readonly motivos: readonly string[];
  readonly generadoEn: Date;
}

/** El PUBLICADO vuelto a validar con el paquete guardado; si algo no cuadra, «ya no pasa la revisión». */
function publicado(fila: Fila, hash: string): ResultadoExplicacion {
  try {
    const paquete = leerPaqueteCiego(fila.hechos);
    if (paquete.tipo !== "SIMULACION" || paquete.hash !== hash || fila.hechosHash !== hash || fila.salidaModelo === null) return SIN_REVISION;
    const r = validarSalida(fila.salidaModelo, paquete);
    if (!r.ok) return SIN_REVISION;
    return Object.freeze({
      estado: "PUBLICADO", frases: Object.freeze(r.resumen.frases.map((f) => f.texto)), revisar: Object.freeze(r.resumen.revisar.map((f) => f.texto)),
      aviso: r.resumen.aviso, generadoEn: fila.generadoEn.toISOString(),
    });
  } catch {
    return SIN_REVISION;
  }
}

const palabrasDeRechazo = (motivos: readonly string[]): readonly string[] => {
  const dichas = motivos.map((m) => (TEXTOS_RESUMEN_IA.motivosRechazo as Readonly<Record<string, string>>)[m] ?? TEXTOS_RESUMEN_IA.rechazoGeneral);
  return Object.freeze([...new Set(dichas)]);
};

/** El resultado más reciente de ese paquete, o null si no hay (o si el hash no es un sha256: no se consulta nada). */
export async function leerResultadoExplicacion(db: Pick<PrismaClient, "resumenIa">, hash: string): Promise<ResultadoExplicacion | null> {
  if (typeof hash !== "string" || !PATRON_HASH.test(hash)) return null;
  const filas: readonly Fila[] = await db.resumenIa.findMany({
    where: { tipo: "SIMULACION", hechosHash: hash }, orderBy: [{ generadoEn: "desc" }, { id: "desc" }], take: MAX_FILAS, select: SELECCION,
  });
  const fila = filas.find((f) => !(f.estado === "RECHAZADO" && f.motivos.includes(MOTIVO_YA_PUBLICADO)));
  if (fila === undefined) return null;
  if (fila.estado === "PUBLICADO") return publicado(fila, hash);
  if (fila.estado === "RECHAZADO") return Object.freeze({ estado: "RECHAZADO", motivos: palabrasDeRechazo(fila.motivos) });
  return Object.freeze({ estado: "FALLIDO", motivo: MOTIVOS_FALLO_EXPLICAR[fila.motivos[0] ?? ""] ?? FALLO_GENERAL });
}

/**
 * ¿La página ofrece «Explicar con IA»? Solo el dueño (la familia, en solo lectura, nunca) y con los dos interruptores:
 * `analisisDemanda` (el apagado de PI) y la tarea SIMULACION activa con la puerta local (SIMULACION no va por la nube).
 * Sin configuración, apagado. La ruta lo vuelve a exigir en cada pedido.
 */
export function explicarHabilitado(config: ConfigIaVigente | null, soloLectura: boolean): boolean {
  return !soloLectura && config !== null && config.analisisDemanda && corridaDe(config, "SIMULACION").estado === "LISTA";
}
