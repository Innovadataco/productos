import "server-only";
/**
 * UNA SOLA CORRIDA del motor por simulación del dueño (E3b (b), B3; plan de Fábrica Inv del 17-12): lee con el lector ampliado (`leer-escenarios.ts`: la especie operada, se tenga o no) y corre `escenariosEspecie` UNA vez,
 * dentro del turno de las proyecciones con la clave de la decisión (`${usuarioId}:decision`: la cuota por simulación sigue siendo UNA). De esa corrida salen la señal 8 y la decisión (`calcularTodo`): no hay segundo sorteo
 * ni segundo lector (D4: la línea principal y «Probabilidad y plazo» salen de la misma fuente que la 8).
 * - Turno no concedido (EN_VUELO, FRECUENCIA u OCUPADO): `{ estado: "OCUPADO" }`; el motor no corre.
 * - Corrió: `{ estado: "CORRIDA", escenarios, cierres }`, con `cierres` = los días HÁBILES que cuenta el motor (`escenarios.dias`), no las filas del lector (que no filtra fines de semana ni festivos): HISTORIA_CORTA trae sus `dias`; SIN_CIERRES, 0.
 * - Si el lector o el motor lanzan, LANZA el error original: quien llama lo corre dentro de su savepoint (`opcional`) y lo vuelve `{ estado: "FALLO" }` (la 8 sale NO_CALCULADA) con UNA sola degradación «DECISION».
 * Solo lee (precio_cierre, evento_corporativo, calendario_bvc): corre dentro de la foto de solo lectura.
 */
import type { Prisma } from "@prisma/client";
import { SEMILLA_PANTALLA, TRAYECTORIAS_PANTALLA } from "@/app/proyecciones/controles";
import { conTurno } from "@/app/proyecciones/turno";
import { escenariosEspecie, type EscenariosEspecie } from "@/operar/decision/escenarios-especie";
import { PARAMETROS_ESPECIE } from "@/operar/practico/proyeccion";
import type { CorridaEscenarios } from "@/operar/senales/escenarios";
import { validarParametros } from "@/proyecciones/parametros";
import type { Cierre } from "@/proyecciones/tipos";
import { leerEntradasDeEscenarios } from "./leer-escenarios";

type Decimal = Prisma.Decimal;

/** Sufijo de la clave del turno de la decisión: cuota propia, distinta de la del análisis de la misma simulación (la de siempre: una por simulación). */
export const CLAVE_TURNO_DECISION = ":decision";

/** Una corrida que se dio o no: el FALLO lo pone quien llama al atrapar el error de `correrEscenarios`. */
export type CorridaDelMotor = Exclude<CorridaEscenarios, { readonly estado: "FALLO" }>;

export interface EntradaCorrida {
  readonly usuarioId: string;
  /** El día de Colombia de la simulación (medianoche UTC). */
  readonly hoy: Date;
  readonly instrumentoId: string;
  readonly nemotecnico: string | null;
  /** Lo que tiene hoy de la especie (0n si no la tiene). */
  readonly cantidad: bigint;
  /** El precio actual que escribió el dueño; null si no escribió. */
  readonly precioActual: Decimal | null;
  /** El cierre con que se valora la posición operada; null si no tiene. */
  readonly cierrePosicion: Decimal | null;
  /** El instante del turno (la frecuencia por usuario se cuenta con él). */
  readonly ahoraMs: number;
}

/** Solo para una especie sin ningún precio: el motor ni lo mira (sin cierres no hay trayectorias). */
const REFERENCIA_SIN_CIERRES = 1;

/** El precio de arranque de cada trayectoria: el precio actual escrito, o el cierre de la posición, o el último cierre de la serie, o 1 (la regla de la decisión, movida tal cual). */
export function referenciaDeEscenarios(precioActual: Decimal | null, cierrePosicion: Decimal | null, cierres: readonly Cierre[]): number {
  return (precioActual ?? cierrePosicion)?.toNumber() ?? cierres[cierres.length - 1]?.precio ?? REFERENCIA_SIN_CIERRES;
}

/** Los cierres hábiles que usó el motor: sus días en OK y HISTORIA_CORTA; 0 sin cierres. */
const cierresDelMotor = (esc: EscenariosEspecie): number => (esc.estado === "SIN_CIERRES" ? 0 : esc.dias);

export async function correrEscenarios(tx: Parameters<typeof leerEntradasDeEscenarios>[0], e: EntradaCorrida): Promise<CorridaDelMotor> {
  const historia = await leerEntradasDeEscenarios(tx, e.hoy, { instrumentoId: e.instrumentoId, nemotecnico: e.nemotecnico, cantidad: e.cantidad });
  const accion = historia.posiciones[0];
  if (accion === undefined || accion.tipo !== "ACCION") throw new TypeError("Escenarios: el lector no devolvió la acción operada.");
  const referencia = referenciaDeEscenarios(e.precioActual, e.cierrePosicion, accion.cierres);
  const parametros = validarParametros({ ...PARAMETROS_ESPECIE, trayectorias: TRAYECTORIAS_PANTALLA, semilla: SEMILLA_PANTALLA });
  if (!parametros.ok) throw new RangeError("Parámetros de los escenarios inválidos.");
  const turno = await conTurno(`${e.usuarioId}${CLAVE_TURNO_DECISION}`, e.ahoraMs, async () => escenariosEspecie({ historia, accion, referencia, parametros: parametros.valor }));
  if (!turno.ok) {
    console.error(`[operar:simular] decisión no calculada (TURNO_${turno.motivo})`);
    return { estado: "OCUPADO" };
  }
  return { estado: "CORRIDA", escenarios: turno.valor, cierres: cierresDelMotor(turno.valor) };
}
