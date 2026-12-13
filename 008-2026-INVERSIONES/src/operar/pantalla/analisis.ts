import "server-only";
/**
 * El análisis del antes y el después de una operación simulada (POST /api/operar/simular), con los motores tal cual:
 * src/analisis/ (analizar y observaciones) sobre el tablero y la historia de hoy y sobre el portafolio simulado, y
 * src/proyecciones/ (con la caja como parte fija, src/operar/analisis/escenarios.ts) con los parámetros por omisión de la pantalla de proyecciones y horizonte de
 * 12, DENTRO del turno de las proyecciones (src/app/proyecciones/turno.ts): con el turno ocupado, sin escenarios. Solo
 * lectura; nada se guarda. Las decisiones no entran (solo se comparan los puntos que cambian con la operación).
 */
import { Prisma, type PrismaClient } from "@prisma/client";
import { diasHabilesDeAtraso } from "@/precios/atraso";
import { diaIso, esDiaHabil, fechaEnBogota } from "@/precios/horario";
import { datosEspecie, type DatosEspecie } from "@/operar/practico/especie";
import { PARAMETROS_ESPECIE, proyectarEspecie } from "@/operar/practico/proyeccion";
import type { ProyeccionEspecie } from "@/operar/practico/tipos";
import type { AccionEntrada, EntradasProyeccion, ParametrosProyeccion } from "@/proyecciones/tipos";
import { analizar } from "@/analisis/analizar";
import { observaciones } from "@/analisis/observaciones";
import { cambiosDeLaOperacion } from "@/analisis/puntos/simulacion";
import { VERSION_PUNTOS, type PuntoCambio } from "@/analisis/puntos/tipos";
import type { EntradasAnalisis, ReglaParaAnalisis } from "@/analisis/tipos";
import { CONTROLES_INICIALES } from "@/app/proyecciones/opciones";
import { SEMILLA_PANTALLA, TRAYECTORIAS_PANTALLA } from "@/app/proyecciones/controles";
import { conTurno } from "@/app/proyecciones/turno";
import { leerEntradas } from "@/proyecciones/leer";
import { validarParametros } from "@/proyecciones/parametros";
import { obtenerResumen } from "@/tablero/datos";
import type { Tablero } from "@/tablero/calculo";
import { compararAnalisis } from "../analisis/comparar";
import { portafolioDespues } from "../analisis/despues";
import { tableroConPrecioActual } from "../analisis/precio-actual";
import { escenariosAntesDespues, type EntradaEscenario } from "../analisis/escenarios";
import type { AntesDespues, ComparacionAnalisis, ResumenEscenario } from "../analisis/tipos";

export const HORIZONTE_ESCENARIOS = 12;

export interface PedidoAnalisis {
  readonly hoy: Date;
  readonly usuarioId: string;
  readonly instrumentoId: string;
  readonly cantidadDespues: bigint;
  readonly reglas: readonly ReglaParaAnalisis[];
  /** La caja del simulador: antes, la vigente (escrita por el dueño o la de A&V); después, con la orden y la comisión. */
  readonly caja: AntesDespues<Prisma.Decimal>;
  /** El precio actual de trii Pro escrito para la especie operada, o null: el tablero la valora con él en lugar de su último cierre. */
  readonly precioActual?: Prisma.Decimal | null;
  /** El precio límite de la orden: con él se mide cada regla de nivel (el precio de mercado es el mismo antes y después). */
  readonly precioLimite: Prisma.Decimal;
  /** El instante de la simulación (para contar los días hábiles de atraso del cierre); por omisión, ahora. */
  readonly ahora?: Date;
  /** Pide también los datos de la especie en su historia y su proyección (el resultado práctico de /operar). */
  readonly conEspecie?: boolean;
}

/** Los datos de la especie operada: su historia, su proyección (null si no se pudo calcular) y los días hábiles de atraso de su cierre. */
export interface EspecieAnalizada {
  readonly datos: DatosEspecie;
  readonly proyeccion: ProyeccionEspecie | null;
  readonly atrasoHabil: number | null;
  /** Hoy (en Colombia) es día hábil de rueda: ni fin de semana ni festivo del calendario de la historia. */
  readonly hoyHabil: boolean;
}

export interface AnalisisSimulado {
  readonly comparacion: ComparacionAnalisis;
  readonly escenarios: AntesDespues<ResumenEscenario> | null;
  readonly nombres: ReadonlyMap<string, string>;
  /** Los puntos que cambian de rango (JSON puro). */
  readonly cambios: readonly PuntoCambio[];
  readonly versionPuntos: typeof VERSION_PUNTOS;
  /** Solo si se pidió (`conEspecie`); null si no. */
  readonly especie: EspecieAnalizada | null;
}

const paraAnalisis = (r: ReglaParaAnalisis): ReglaParaAnalisis => ({ id: r.id, instrumentoId: r.instrumentoId, condicion: r.condicion, nivel: r.nivel, plazoHasta: r.plazoHasta });

function parametros() {
  const v = validarParametros({ ...CONTROLES_INICIALES, horizonteMeses: HORIZONTE_ESCENARIOS, trayectorias: TRAYECTORIAS_PANTALLA, semilla: SEMILLA_PANTALLA });
  if (!v.ok) throw new RangeError("Parámetros de los escenarios inválidos.");
  return v.valor;
}

/** La entrada de un escenario: la historia, la caja y, si la historia no trae la especie operada, su valor al cierre. */
function entradaEscenario(historia: EntradasAnalisis["historia"], tablero: Tablero, caja: Prisma.Decimal, instrumentoId: string): EntradaEscenario {
  // Sin cierres en la historia, el motor tampoco la valora: su valor sale del tablero, como parte fija.
  const enHistoria = historia.posiciones.some((p) => p.tipo === "ACCION" && p.instrumentoId === instrumentoId && p.cierres.length > 0);
  const fila = enHistoria ? undefined : tablero.filas.find((f) => f.instrumentoId === instrumentoId);
  return { historia, caja: caja.toNumber(), accionesSinHistoria: fila?.valor?.toNumber() ?? 0 };
}

function parametrosEspecie(): ParametrosProyeccion {
  const v = validarParametros({ ...PARAMETROS_ESPECIE, trayectorias: TRAYECTORIAS_PANTALLA, semilla: SEMILLA_PANTALLA });
  if (!v.ok) throw new RangeError("Parámetros de la proyección de la especie inválidos.");
  return v.valor;
}

/** Corre lo que dependa del turno; si falla, null y al registro solo el nombre del error. */
function intentar<T>(que: string, calcular: () => T): T | null {
  try {
    return calcular();
  } catch (error) {
    console.error(`[operar:simular] ${que} no calculados (${error instanceof Error ? error.name : "desconocido"})`);
    return null;
  }
}

/**
 * Lo que se calcula dentro del turno de las proyecciones (síncrono: bloquea el proceso): los escenarios del portafolio y, si se
 * pide, la proyección de la especie. Con el turno ocupado, ninguno de los dos.
 */
async function enElTurno(usuarioId: string, antes: EntradaEscenario, despues: EntradaEscenario, proyectar: (() => ProyeccionEspecie) | null): Promise<{ readonly esc: AntesDespues<ResumenEscenario> | null; readonly proyeccion: ProyeccionEspecie | null }> {
  const p = parametros();
  try {
    const turno = await conTurno(usuarioId, Date.now(), async () => ({
      esc: intentar("escenarios", () => escenariosAntesDespues(antes, despues, p)),
      proyeccion: proyectar === null ? null : intentar("proyección de la especie", proyectar),
    }));
    return turno.ok ? turno.valor : { esc: null, proyeccion: null };
  } catch (error) {
    // Sin escenarios (p. ej. demasiado trabajo): el resto del análisis sigue. Al registro, solo el nombre del error.
    console.error(`[operar:simular] escenarios no calculados (${error instanceof Error ? error.name : "desconocido"})`);
    return { esc: null, proyeccion: null };
  }
}

/** Los días hábiles que lleva el último cierre guardado de la especie, con los festivos de la historia; null sin cierre. */
function atrasoDe(tablero: Tablero, id: string, historia: EntradasProyeccion, ahora: Date): number | null {
  const cierre = [...tablero.filas, ...tablero.cerradas].find((f) => f.instrumentoId === id)?.cierre;
  if (cierre == null) return null;
  const noHabiles = new Set(historia.noHabiles.map(diaIso));
  const anios = historia.noHabiles.map((d) => d.getUTCFullYear());
  const cubiertos = new Set(anios.length === 0 ? [] : Array.from({ length: Math.max(...anios) - Math.min(...anios) + 1 }, (_, k) => Math.min(...anios) + k));
  return diasHabilesDeAtraso(cierre.fecha, ahora, { noHabiles, aniosCubiertos: cubiertos }).dias;
}

const accionDe = (h: EntradasProyeccion, id: string): AccionEntrada | undefined => h.posiciones.find((p): p is AccionEntrada => p.tipo === "ACCION" && p.instrumentoId === id);

export async function analizarSimulacion(db: PrismaClient, pedido: PedidoAnalisis): Promise<AnalisisSimulado> {
  const { hoy, instrumentoId } = pedido;
  const { tablero: leido } = await obtenerResumen(db, { conComision: true });
  const tablero = pedido.precioActual == null ? leido : tableroConPrecioActual(leido, instrumentoId, pedido.precioActual);
  const historia = await leerEntradas(db, hoy);
  const base: EntradasAnalisis = { hoy, historia, tablero, decisiones: [] };
  const simulado = portafolioDespues({ tablero, historia }, instrumentoId, pedido.cantidadDespues);
  const antes = analizar(base);
  const despues = analizar({ ...base, ...simulado });
  const plan = { reglas: pedido.reglas.map(paraAnalisis) };
  const fila = [...tablero.filas, ...tablero.cerradas].find((f) => f.instrumentoId === instrumentoId);
  const accion = accionDe(historia, instrumentoId);
  // La referencia REAL: el precio escrito si lo hay (aunque la especie ya no tenga acciones) y, si no, el último cierre guardado.
  const referencia = pedido.precioActual ?? [...leido.filas, ...leido.cerradas].find((f) => f.instrumentoId === instrumentoId)?.cierre?.precio ?? null;
  const proyectar = !pedido.conEspecie ? null : accion === undefined || referencia === null ? (): ProyeccionEspecie => ({ estado: "SIN_CIERRES" }) : (): ProyeccionEspecie => proyectarEspecie({ historia, accion, referencia: referencia.toNumber(), parametros: parametrosEspecie() });
  const { esc, proyeccion } = await enElTurno(
    pedido.usuarioId,
    entradaEscenario(historia, tablero, pedido.caja.antes, instrumentoId),
    entradaEscenario(simulado.historia, simulado.tablero, pedido.caja.despues, instrumentoId),
    proyectar,
  );
  const especie: EspecieAnalizada | null = !pedido.conEspecie
    ? null
    : {
        datos: datosEspecie({
          analisis: antes.especies.find((e) => e.instrumentoId === instrumentoId), cierres: accion?.cierres ?? [], avisos: antes.avisos, escisiones: historia.escisiones, instrumentoId,
          limite: pedido.precioLimite, precioReferencia: referencia, costoConComision: fila?.costoConComision ?? new Prisma.Decimal(0), cantidad: fila?.cantidad ?? 0n,
        }),
        proyeccion,
        atrasoHabil: atrasoDe(leido, instrumentoId, historia, pedido.ahora ?? new Date()),
        hoyHabil: esDiaHabil(fechaEnBogota(pedido.ahora ?? new Date()), new Set(historia.noHabiles.map(diaIso))),
      };
  const cambios = cambiosDeLaOperacion({
    antes,
    despues,
    probabilidad: esc === null ? null : { antes: esc.antes.probabilidadBajoAportado, despues: esc.despues.probabilidadBajoAportado },
    reglas: pedido.reglas,
    instrumentoId,
    precioLimite: pedido.precioLimite,
    hoy,
  });
  return {
    comparacion: compararAnalisis({ antes, despues, puntosAntes: observaciones(antes, plan, hoy), puntosDespues: observaciones(despues, plan, hoy), instrumentoId }),
    escenarios: esc,
    nombres: new Map([...tablero.filas, ...tablero.cerradas].map((f) => [f.instrumentoId, f.nemotecnico] as const)),
    cambios,
    versionPuntos: VERSION_PUNTOS,
    especie,
  };
}
