/**
 * S5a · resultados de calcularTodo INVENTADOS (FICTICIA-*, 2027) para las pruebas de la pantalla de la decisión: se arman con el
 * motor real, así la forma es la que de verdad llega a la pantalla. Solo códigos y cifras ficticias.
 */
import { Prisma } from "@prisma/client";
import { proximos, type DecretoVigente } from "@/datos-oficiales/decretos/proximos";
import { calcularTodo, type EntradaCalcular, type ResultadoCalculo } from "@/operar/decision/calcular";
import { escenariosEspecie, type EntradaEscenariosEspecie, type EscenariosEspecie } from "@/operar/decision/escenarios-especie";
import { PARAMETROS_ESPECIE } from "@/operar/practico/proyeccion";
import type { OperacionSimulada, ReglaSimulada, TarifasVigentes } from "@/operar/simulador/tipos";
import { validarParametros } from "@/proyecciones/parametros";
import type { AccionEntrada } from "@/proyecciones/tipos";
import type { CalendarioBvc } from "@/precios/negociacion";
import { diasHabiles, portafolio, retornosRepetidos, serieDeRetornos } from "../../../analisis/fixtures/portafolio.ficticio";
import { tarifaSimple } from "../../tarifa/apoyo/tarifa.ficticio";

export const D = (v: string | number): Prisma.Decimal => new Prisma.Decimal(v);
export const dia = (iso: string): Date => new Date(`${iso}T00:00:00Z`);
export const HOY = dia("2027-06-09");
export const CALENDARIO: CalendarioBvc = { noHabiles: new Set<string>(), aniosCubiertos: new Set([2027]) };
export const DOS_LADOS: TarifasVigentes = { COMPRA: tarifaSimple("COMPRA"), VENTA: tarifaSimple("VENTA") };
export const TEXTO_LIBRE = "TEXTO LIBRE DEL PLAN QUE NO DEBE SALIR";

/** `escala` -1 invierte los retornos de la serie inventada: una historia que baja (la probabilidad de superar el equilibrio queda baja). */
export function escenariosFicticios(id = "FICT-A", dias = diasHabiles("2019-01-02", 300), referencia = 1300, escala = 1): EntradaEscenariosEspecie {
  const p = validarParametros({ ...PARAMETROS_ESPECIE, trayectorias: 200, semilla: 46133 });
  if (!p.ok) throw new Error("parámetros inválidos");
  const cierres = serieDeRetornos(dias, 1237.4, retornosRepetidos(dias.length - 1, escala));
  const e = portafolio([{ id, cantidad: 37, cierres }], {});
  const accion = e.historia.posiciones.find((x): x is AccionEntrada => x.tipo === "ACCION")!;
  return { historia: e.historia, accion, referencia, parametros: p.valor };
}

export const decreto = (c: Partial<DecretoVigente> = {}): DecretoVigente => ({
  id: "dec-1", instrumentoId: "ins-a", nemotecnico: "FICTA", tipo: "ORDINARIO", cuota: 1, moneda: "COP", valorPorAccion: D("2.5"), fechaAnuncio: dia("2027-03-17"),
  fechaEx: dia("2027-06-16"), fechaPago: dia("2027-06-23"), referenciaOficial: "sfc:FICT-1", version: 1, vigente: true, anulada: false, ...c,
});
export const reglaFicticia = (c: Partial<ReglaSimulada> = {}): ReglaSimulada => ({
  id: "r1", instrumentoId: null, condicion: "MONTO_ORDEN_BAJO", nivel: D(1), accion: "COMPRAR", cantidad: null, plazoHasta: null, detalle: TEXTO_LIBRE, ...c,
});

/**
 * D-039 fase 1: `calcularTodo` ya no lee las reglas del plan (el tipo `EntradaCalcular` no las tiene). Las `reglas` SÍ se meten en la entrada en tiempo de ejecución (con un cast,
 * `ENTRADA_CON_REGLAS`): así, una implementación que volviera a leerlas cambiaría el resultado y las pruebas de «no mueven nada» fallarían.
 */
/** B3 · `calcularTodo` recibe los escenarios YA calculados (una sola corrida por simulación): las pruebas pueden darle la ENTRADA del motor (se corre aquí, una vez) o los escenarios ya hechos. */
export type ParcialCalcular = Omit<Partial<EntradaCalcular>, "escenarios"> & { readonly escenarios?: EntradaEscenariosEspecie | EscenariosEspecie };
export const escenariosCalculados = (e: EntradaEscenariosEspecie | EscenariosEspecie): EscenariosEspecie => ("historia" in e ? escenariosEspecie(e) : e);

export function entradaCalcular(cc: ParcialCalcular = {}, op: Partial<OperacionSimulada> = {}, reglas: ReglaSimulada[] = [reglaFicticia()]): EntradaCalcular {
  const operacion: OperacionSimulada = { instrumentoId: "FICT-A", lado: "COMPRAR", cantidad: 37n, precioLimite: D(1300), ...op };
  const c = { ...cc, escenarios: escenariosCalculados(cc.escenarios ?? escenariosFicticios()) };
  return {
    operacion, tarifas: DOS_LADOS,
    hoy: HOY, costoDeLotes: null, tenenciaActual: 100n, especie: "FICTA", proximos: proximos([decreto()], new Map(), HOY), calendario: CALENDARIO,
    ...c, reglas,
  } as unknown as EntradaCalcular;
}
/** Las reglas que lleva (en tiempo de ejecución) una entrada armada con `entradaCalcular`: el control de que la prueba no es vacua. */
export const reglasDeLaEntrada = (e: EntradaCalcular): readonly unknown[] => (e as unknown as { reglas?: readonly unknown[] }).reglas ?? [];

/**
 * B5 · la señal 8 de las pruebas se arma con `senalEscenarios` sobre LOS MISMOS escenarios que usó el motor para este resultado. El resultado de `calcularTodo` viene congelado y no los trae:
 * `calcular` devuelve una copia con los escenarios en una clave de símbolo (no sale en JSON y las copias con `{ ...r }` la conservan). Quien arma las señales (`senales-del-motor.ficticio.ts`) la lee.
 */
export const ESCENARIOS_DEL_RESULTADO = Symbol("escenarios-del-resultado");
export interface InsumosDelResultado { readonly escenarios: EscenariosEspecie; readonly tarifas: TarifasVigentes }
export const insumosDelResultado = (r: ResultadoCalculo): InsumosDelResultado | undefined => (r as unknown as Record<symbol, InsumosDelResultado | undefined>)[ESCENARIOS_DEL_RESULTADO];
/** `calcularTodo` con la entrada de `entradaCalcular`, y los escenarios y las tarifas que usó anotados para la señal 8 de las pruebas. */
export const calcular = (e: EntradaCalcular): ResultadoCalculo => ({ ...calcularTodo(e), [ESCENARIOS_DEL_RESULTADO]: { escenarios: e.escenarios, tarifas: e.tarifas } }) as unknown as ResultadoCalculo;

export const compra = (c: ParcialCalcular = {}, reglas?: ReglaSimulada[]): ResultadoCalculo => calcular(entradaCalcular(c, {}, reglas));
/** Una venta de 37 a 1.300 con el costo de los lotes dado (por omisión, 61.250: una pérdida). */
export const venta = (costoDeLotes = "61250", c: ParcialCalcular = {}): ResultadoCalculo =>
  calcular(entradaCalcular({ costoDeLotes: D(costoDeLotes), ...c }, { lado: "VENDER" }, []));

/**
 * M1: el mismo resultado con las probabilidades de cada mes cambiadas (`porMes`: mes a probabilidad), para que los meses 1, 3 y 6 den cifras DISTINTAS. B5: el % de la pantalla sale de la señal 8, así que el cambio se anota también
 * (`PROBABILIDADES_DEL_OCHO`) y quien arma la 8 de las pruebas lo aplica a sus plazos con dato: la prueba sigue midiendo que la línea toma el mes 3 y no el 1 ni el 6.
 */
export const PROBABILIDADES_DEL_OCHO = Symbol("probabilidades-del-ocho");
export const probabilidadesDelOcho = (r: ResultadoCalculo): Readonly<Record<number, number>> | undefined => (r as unknown as Record<symbol, Readonly<Record<number, number>> | undefined>)[PROBABILIDADES_DEL_OCHO];
export function conHorizontes(r: ResultadoCalculo, porMes: Readonly<Record<number, number>>): ResultadoCalculo {
  const d = r.decision as unknown as { horizontes: readonly { mes: number; probabilidad: number }[] };
  return { ...r, decision: { ...d, horizontes: d.horizontes.map((h) => ({ ...h, probabilidad: porMes[h.mes] ?? h.probabilidad })) }, [PROBABILIDADES_DEL_OCHO]: porMes } as unknown as ResultadoCalculo;
}
