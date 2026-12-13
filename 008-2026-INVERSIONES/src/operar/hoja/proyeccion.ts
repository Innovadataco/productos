/**
 * El plegable «Proyección» de la hoja de vida (HOJA-PI), puro: p5, mediana y p95 del precio de la acción a 3, 6 y 12 meses, DESDE
 * EL PRECIO ACTUAL, con `escenariosEspecie` (src/operar/decision) y los mismos parámetros que el renglón de una línea y que /operar:
 * `parametrosEspecie()` (PARAMETROS_ESPECIE, TRAYECTORIAS_PANTALLA y SEMILLA_PANTALLA). Ninguna cifra se calcula aquí: se leen de sus abanicos
 * «Según la historia, no es una predicción.»
 * Con la historia corta o sin cierres, el motor no da cifras: la sección dice «datos insuficientes» y no lleva ninguna.
 *
 * SÍNCRONO Y BLOQUEANTE: `escenariosEspecie` simula 2.000 trayectorias en el hilo del proceso. Quien llame a `armarProyeccionHoja`
 * (o a `escenariosHoja`) lo hace dentro de `conTurno` (`@/app/proyecciones/turno`) con su propia clave `:hoja` (por ejemplo
 * `${usuarioId}:hoja`), para no pisar el turno del simulador de proyecciones ni el de la decisión de /operar: una a la vez por
 * proceso y con límite de frecuencia. Aquí no se toma ningún turno.
 *
 * `escenariosHoja` es la parte común con el renglón de 12 m (renglones.ts): la validación de la referencia y de la acción, los
 * parámetros y el motor. UNA sola vez por carga (HOJA-SEC ALTO-1): `armarProyeccionYRenglon` deriva los dos del mismo resultado.
 * Lo que devuelve es serializable (números y textos, sin Decimal): llega al navegador. Informa; no dice qué hacer con la acción.
 */
import type { Prisma } from "@prisma/client";
import { sumarMeses } from "../../app/proyecciones/abanico";
import type { PuntoHistoria } from "../../app/proyecciones/historia";
import type { AccionEntrada, Cierre, EntradasProyeccion } from "../../proyecciones/tipos";
import { escenariosEspecie, HORIZONTES_DECISION, type EscenariosEspecie } from "../decision/escenarios-especie";
import { parametrosEspecie } from "../practico/parametros-especie";
import { recortarHistoria } from "./recorte";
import { diaIso } from "./dia";
import type { DatosEspecie, MotivoInsuficiente, Seccion } from "./tipos";

/** Los plazos que se dicen en cifras. */
export const MESES_PROYECCION_HOJA = [3, 6, 12] as const;
export type MesesProyeccionHoja = (typeof MESES_PROYECCION_HOJA)[number];
/** Cuánta historia de precios se pinta antes de «Hoy», para que el abanico tenga de dónde venir. */
export const HISTORIA_MESES_HOJA = 12;

export type EscenariosOk = Extract<EscenariosEspecie, { readonly estado: "OK" }>;

export interface EscenariosHoja {
  /** El precio actual con el que arranca cada trayectoria. */
  readonly referencia: number;
  readonly escenarios: EscenariosOk;
}

export interface HorizonteHoja {
  readonly meses: MesesProyeccionHoja;
  readonly p5: number;
  /** La cifra grande. */
  readonly mediana: number;
  readonly p95: number;
}

/** Lo que la hoja pinta de cada mes del abanico: p5, mediana y p95. Sin p25, p75 ni «lo aportado»: nadie los lee (una acción no tiene aportes). */
export interface PuntoHoja {
  readonly mes: number;
  readonly p5: number;
  readonly p50: number;
  readonly p95: number;
}

export interface ProyeccionHoja {
  /** «AAAA-MM-DD»: el día de la hoja, donde arranca el abanico. */
  readonly hoy: string;
  /** El precio actual (el de Yahoo del día o, sin él, el último cierre). */
  readonly referencia: number;
  /** «AAAA-MM-DD»: el día al que corresponde ese precio actual (el de hoy, salvo que quien arma diga otro). */
  readonly fechaReferencia: string;
  readonly horizontes: readonly HorizonteHoja[];
  /** Para el abanico, en los meses 0, 1, 3, 6 y 12 (el mes 0 es el precio actual; el «Mes 1» también va a la gráfica). */
  readonly puntos: readonly PuntoHoja[];
  /** El último cierre de cada mes de los últimos 12 meses (sin ajustar) y, al final, hoy con el precio actual. */
  readonly historia: readonly PuntoHistoria[];
}

const insuficiente = (motivo: MotivoInsuficiente): Seccion<never> => ({ tipo: "DATOS_INSUFICIENTES", motivo });

const accionDe = (historia: EntradasProyeccion, instrumentoId: string): AccionEntrada | undefined =>
  historia.posiciones.find((p): p is AccionEntrada => p.tipo === "ACCION" && p.instrumentoId === instrumentoId);

const finitas = (xs: readonly number[]): boolean => xs.every(Number.isFinite);

/**
 * Los escenarios de la especie desde `referencia` (el precio actual): lo común del renglón y del plegable. Síncrono: ver arriba.
 * La historia es la de `leerEntradas`: los últimos ANIOS_HISTORIA_MAX años (`recortarHistoria`); lo anterior no cuenta, así que las
 * dos proyecciones y /operar salen con los mismos cierres. Un precio nulo, no positivo o no finito, o una especie sin su acción en la
 * historia, no se proyecta (SIN_CIERRES). Una cifra que no sea finita es un cálculo fallido: nunca un NaN en la pantalla.
 */
export function escenariosHoja(d: DatosEspecie, referencia: Prisma.Decimal | null): Seccion<EscenariosHoja> {
  const parametros = parametrosEspecie();
  if (!parametros.ok) return { tipo: "ERROR", codigo: "CALCULO_FALLIDO" };
  try {
    const historia = recortarHistoria(d.entradas);
    const accion = accionDe(historia, d.instrumento.id);
    if (referencia === null || !referencia.gt(0) || !Number.isFinite(referencia.toNumber()) || accion === undefined) return insuficiente("SIN_CIERRES");
    const escenarios = escenariosEspecie({ historia, accion, referencia: referencia.toNumber(), parametros: parametros.valor });
    if (escenarios.estado === "HISTORIA_CORTA") return insuficiente("HISTORIA_CORTA");
    if (escenarios.estado === "SIN_CIERRES") return insuficiente("SIN_CIERRES");
    if (![...escenarios.abanicos.values()].every((a) => finitas([a.p5, a.p50, a.p95]))) return { tipo: "ERROR", codigo: "CALCULO_FALLIDO" };
    return { tipo: "OK", valor: { referencia: escenarios.referencia, escenarios } };
  } catch (error) {
    console.error(`[operar:hoja] proyección no calculada (${error instanceof Error ? error.name : "Error"})`);
    return { tipo: "ERROR", codigo: "CALCULO_FALLIDO" };
  }
}

/** El último cierre de cada mes dentro de los últimos `HISTORIA_MESES_HOJA`, antes de hoy; y hoy con el precio actual. */
function historiaDePrecios(cierres: readonly Cierre[], hoy: string, referencia: number): PuntoHistoria[] {
  const desde = sumarMeses(hoy, -HISTORIA_MESES_HOJA);
  const porMes = new Map<string, PuntoHistoria>();
  for (const c of cierres) {
    const dia = diaIso(c.dia);
    if (dia >= desde && dia < hoy) porMes.set(dia.slice(0, 7), { dia, valor: c.precio });
  }
  return [...porMes.values(), { dia: hoy, valor: referencia }];
}

function puntosDe(e: EscenariosOk): PuntoHoja[] {
  const inicio: PuntoHoja = { mes: 0, p5: e.referencia, p50: e.referencia, p95: e.referencia };
  const meses = HORIZONTES_DECISION.map((mes): PuntoHoja => {
    const abanico = e.abanicos.get(mes)!;
    return { mes, p5: abanico.p5, p50: abanico.p50, p95: abanico.p95 };
  });
  return [inicio, ...meses];
}

/** La proyección a partir de escenarios YA simulados (`escenariosHoja`): no vuelve a correr el motor. */
export function proyeccionDeEscenarios(d: DatosEspecie, comun: Seccion<EscenariosHoja>, fechaReferencia: Date = d.hoy): Seccion<ProyeccionHoja> {
  if (comun.tipo !== "OK") return comun;
  const { escenarios } = comun.valor;
  const horizontes = MESES_PROYECCION_HOJA.map((meses): HorizonteHoja => {
    const a = escenarios.abanicos.get(meses)!;
    return { meses, p5: a.p5, mediana: a.p50, p95: a.p95 };
  });
  const hoy = diaIso(d.hoy);
  const accion = accionDe(d.entradas, d.instrumento.id)!;
  return {
    tipo: "OK",
    valor: { hoy, referencia: escenarios.referencia, fechaReferencia: diaIso(fechaReferencia), horizontes, puntos: puntosDe(escenarios), historia: historiaDePrecios(accion.cierres, hoy, escenarios.referencia) },
  };
}

/**
 * La proyección a 3, 6 y 12 meses desde `referencia`, el precio actual, que corresponde al día `fechaReferencia` (por omisión, hoy: quien
 * arma la carga pasa la fecha real del precio si es otra, por ejemplo el último cierre de un día anterior). SÍNCRONA (bloquea): quien llama usa `conTurno` con su
 * propia clave `:hoja`. Con la historia corta o sin cierres, «datos insuficientes» con su motivo y ninguna cifra. Si la carga
 * también lleva el renglón de 12 m, se arma con `armarProyeccionYRenglon` (renglones.ts): UNA sola simulación para los dos.
 */
export function armarProyeccionHoja(d: DatosEspecie, referencia: Prisma.Decimal | null, fechaReferencia: Date = d.hoy): Seccion<ProyeccionHoja> {
  return proyeccionDeEscenarios(d, escenariosHoja(d, referencia), fechaReferencia);
}
