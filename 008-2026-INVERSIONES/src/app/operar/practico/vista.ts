/**
 * La vista práctica del simulador de /operar: lo que el dueño necesita para analizar y decidir, como TEXTO ya armado por
 * el servidor (la pantalla no calcula). Arriba el foco (el titular, los datos al día, el resumen, su plan, dónde mirar,
 * el riesgo, su precio límite y la sensibilidad); la historia y la proyección de la especie cierran. Todo es un dato o un
 * hecho calculado con sus datos: no recomienda comprar, vender ni mantener; el precio es una sensibilidad («a $ X recibe
 * Y»). Si el análisis no se pudo calcular, cada bloque que depende de él lo dice. Puro.
 */
import type { Prisma } from "@prisma/client";
import type { PuntoCambio } from "@/analisis/puntos/tipos";
import { cantidadEs } from "@/plan/edicion/formato";
import { horaColombia } from "@/app/_comun/fecha-dato/hora";
import { diaIso, fechaEnBogota, minutosDelDiaEnBogota } from "@/precios/horario";
import { HORA_CORRIDA_COT } from "@/servicio-precios/programa";
import type { FuenteCaja } from "@/operar/analisis/tipos";
import { pctEs, porcentajeEs } from "@/operar/analisis/texto";
import { costoPromedio, type DatosEspecie } from "@/operar/practico/especie";
import { tickDe } from "@/bolsa/tick";
import type { Punta } from "@/operar/decision/punta";
import { PASOS_PCT, type FilaPrecio } from "@/operar/practico/sensibilidad";
import type { ProyeccionEspecie } from "@/operar/practico/tipos";
import { textoAviso, textoPesos } from "@/operar/simulador/textos";
import type { OperacionSimulada, Simulacion } from "@/operar/simulador/tipos";
import { AVISO_CAJA_AV_NEGATIVA, cuandoYahoo, textoPeso } from "../serializar-simulacion";
import { TEXTOS_SIMULADOR_DUENO as DUENO } from "../textos-simulador-dueno";
import { itemsDondeMirar } from "./donde-mirar";
import { bloqueHistoria, bloqueProyeccion } from "./historia";
import { suPlanDice } from "./plan";
import { CAMBIOS_DE_REGLAS } from "./donde-mirar";
import { TEXTOS_PRACTICO as T, diaDeFecha, diaEs, horaEs, porcentajeConSigno, variacionFrente } from "./textos";
import type { BloqueLineas, FilaSensibilidad, VistaPractica } from "./tipos";

type Decimal = Prisma.Decimal;

/** Menos que esta diferencia (en puntos) entre el movimiento del portafolio de antes y el de después es «casi igual». */
export const UMBRAL_CASI_IGUAL_PUNTOS = 0.5;
/** Desde esta diferencia (en puntos) es «bastante más» o «bastante menos»; entre los dos umbrales, «un poco». */
export const UMBRAL_BASTANTE_PUNTOS = 3;
const PUNTOS_POR_FRACCION = 100;
const FUENTE_VALIDA = /^[A-Za-z0-9:_.-]{1,40}$/;
const COMISIONISTAS = { TRII: "Trii", AV: "Acciones & Valores" } as const;
const LADOS_ORDEN = { COMPRA: "compra", VENTA: "venta" } as const;

export interface EntradaVistaPractica {
  readonly ahora: Date;
  readonly operacion: OperacionSimulada;
  readonly simulacion: Simulacion;
  /** El nemotécnico de la especie operada. */
  readonly nombre: string;
  readonly caja: { readonly fuente: FuenteCaja; readonly fechaCorte: Date | null };
  /** El último cierre guardado de la especie, con su fuente y cuándo lo trajo Inversiones (opcionales). */
  readonly cierre: { readonly precio: Decimal; readonly fecha: Date; readonly fuente?: string; readonly traidoEn?: Date } | null;
  /** Días hábiles que lleva sin renovarse el cierre; null si no se pudo contar. */
  readonly atrasoHabil: number | null;
  /** Hoy es día hábil de rueda; null si no se pudo saber. */
  readonly hoyHabil: boolean | null;
  /** El precio actual de trii Pro que escribió el dueño (no se guarda), o null. */
  readonly precioEscrito: Decimal | null;
  /** R5b (D6): solo si el precio era la foto de Yahoo VERIFICADA en el servidor, la hora de su barra; la vista del dueño dice «Yahoo» en vez de «escrito». */
  readonly yahoo?: { readonly instante: Date } | null;
  /** La punta de trii que escribió el dueño (ya validada), o null/ausente: entra en las referencias del precio límite, no lo reemplaza. */
  readonly punta?: Punta | null;
  /** El costo de lo que tiene vivo de la especie CON la comisión de compra (el de los lotes de la decisión), o null si no se leyó. */
  readonly costoVivoConComision: Decimal | null;
  readonly planDesde: Date | null;
  readonly sensibilidad: readonly FilaPrecio[];
  readonly especie: DatosEspecie | null;
  readonly proyeccion: ProyeccionEspecie | null;
  /** El análisis del antes y el después; null si no se pudo calcular. */
  readonly analisis: {
    readonly cambios: readonly PuntoCambio[];
    readonly nombres: ReadonlyMap<string, string>;
    readonly volatilidad: { readonly antes: number | null; readonly despues: number | null };
  } | null;
}

const rotuloMonto = (o: OperacionSimulada): "Recibe" | "Paga" => (o.lado === "VENDER" ? "Recibe" : "Paga");

const MINUTOS_POR_HORA = 60;
/**
 * Minutos tras la hora de la corrida de precios (`HORA_CORRIDA_COT`) en que un cierre del día hábil anterior sigue siendo lo normal: la corrida
 * baja los datos, los verifica y los guarda, y no termina a las 18:00 en punto. Sin el margen, entre las 18:00 y el fin de la carga un cierre
 * normal se rotularía «hace 1 día hábil»: una falsa alarma.
 */
export const MARGEN_CARGA_MINUTOS = 30;
const HORA_CARGA = `${HORA_CORRIDA_COT.hora}:${String(HORA_CORRIDA_COT.minuto).padStart(2, "0")}`;

/**
 * El rótulo de los precios, sin decir «al día» cuando el cierre de hoy aún no está:
 * - el cierre es de hoy: «Precios al cierre de hoy, 26-mar-2027»;
 * - hoy hay rueda, todavía no corre la carga de precios y solo falta el cierre de hoy: «… (el de hoy se carga después de las 18:00)»;
 * - más atrasado: «… (hace N días hábiles)»; fin de semana o festivo con el último cierre: sin nada más.
 */
function lineaPrecios(e: EntradaVistaPractica): string {
  if (e.cierre === null) return T.SIN_CIERRE;
  const dia = diaDeFecha(e.cierre.fecha);
  if (dia === diaIso(fechaEnBogota(e.ahora))) return `Precios al cierre de hoy, ${diaEs(dia)}`;
  const base = `Precios al cierre del ${diaEs(dia)}`;
  const atraso = e.atrasoHabil ?? 0;
  // Sin el atraso conocido no se afirma que solo falta el cierre de hoy.
  const antesDeLaCarga = minutosDelDiaEnBogota(e.ahora) < HORA_CORRIDA_COT.hora * MINUTOS_POR_HORA + HORA_CORRIDA_COT.minuto + MARGEN_CARGA_MINUTOS;
  if (e.hoyHabil === true && e.atrasoHabil !== null && antesDeLaCarga && atraso <= 1) return `${base} (el de hoy se carga después de las ${HORA_CARGA})`;
  return atraso >= 1 ? `${base} (hace ${atraso} ${atraso === 1 ? "día hábil" : "días hábiles"})` : base;
}

/** La línea de la caja: la del DUEÑO dice su fuente (D-038); la de la familia, como hoy. */
function lineaCaja(e: EntradaVistaPractica, dueno: boolean): string {
  // Sin camino vivo desde D-039 fase 1 (el saldo ya no se escribe): se quita o se reconecta en la fase 2 (spec D-039, puntos de la fase 2).
  const t = dueno ? DUENO : T;
  return e.caja.fuente === "ESCRITA" ? t.CAJA_ESCRITA : e.caja.fuente === "SIN_CERTIFICACION" || e.caja.fechaCorte === null ? t.CAJA_SIN_CERTIFICACION : `${t.CAJA_AV} ${diaEs(diaDeFecha(e.caja.fechaCorte))}`;
}

function lineaDatos(e: EntradaVistaPractica, dueno: boolean): string {
  const caja = lineaCaja(e, dueno);
  return `${lineaPrecios(e)} · ${caja}`;
}

function lineaFuente(e: EntradaVistaPractica): string[] {
  if (e.cierre === null) return [];
  const fuente = e.cierre.fuente !== undefined && FUENTE_VALIDA.test(e.cierre.fuente) ? e.cierre.fuente : null;
  const traido = e.cierre.traidoEn === undefined ? null : horaEs(horaColombia(e.cierre.traidoEn));
  const cuando = traido === null ? null : `traído el ${traido.dia} a las ${traido.hora}`;
  if (fuente !== null) return [cuando === null ? `Fuente ${fuente}` : `Fuente ${fuente} · ${cuando}`];
  return cuando === null ? [] : [`Traído${cuando.slice("traído".length)}`];
}

function lineaTarifa(e: EntradaVistaPractica): string {
  const c = e.simulacion.comision;
  if (c.estado === "SIN_HISTORIA") return T.SIN_TARIFA;
  if (c.estado === "ESTIMADA") return `Comisión estimada con su historia de órdenes de ${LADOS_ORDEN[c.lado]} (no hay tarifa cargada)`;
  const t = c.tarifa;
  return `Tarifa de ${COMISIONISTAS[t.comisionista]} para ${LADOS_ORDEN[t.lado]} · versión ${t.version} · desde el ${diaEs(diaDeFecha(t.vigenteDesde))}`;
}

/** «de las 15:26» / «del 25-mar-2027 14:00 COT» si el precio es la barra de Yahoo verificada y la vista es del dueño; si no, null (rótulos de siempre). */
const cuandoYahooDe = (e: EntradaVistaPractica, dueno: boolean): string | null => (dueno && e.yahoo != null && e.precioEscrito !== null ? cuandoYahoo(e.yahoo.instante, e.ahora) : null);

function lineaPrecioEscrito(e: EntradaVistaPractica, dueno: boolean): string[] {
  if (e.precioEscrito === null) return [];
  const yahoo = cuandoYahooDe(e, dueno);
  if (yahoo !== null) return [`${DUENO.PRECIO_YAHOO} ${yahoo}`];
  const hora = horaEs(horaColombia(e.ahora));
  return hora === null ? [] : [`Precio de trii Pro escrito por usted a las ${hora.hora}${dueno ? "" : " (no se guarda)"}`];
}

function bloqueDatos(e: EntradaVistaPractica, dueno: boolean): VistaPractica["datos"] {
  const deLaAccion = [
    ...lineaFuente(e),
    ...lineaPrecioEscrito(e, dueno),
    lineaTarifa(e),
  ];
  return {
    titulo: T.TITULO_DATOS,
    linea: lineaDatos(e, dueno),
    lineaAccion: lineaPrecios(e),
    fuentes: {
      titulo: T.TITULO_FUENTES,
      // D-039 fase 1: al dueño no se le dice (ni se le guarda) la versión del plan.
      lineas: [...deLaAccion, ...(dueno ? [] : [e.planDesde === null ? T.SIN_PLAN : `Plan vigente desde el ${diaEs(diaDeFecha(e.planDesde))}`])],
      lineasAccion: deLaAccion,
    },
  };
}

/** Con qué precio se midió la ganancia o pérdida sin vender: el de trii Pro escrito o el último cierre; null si no hay ninguno (nunca el límite). */
function referenciaGanancia(e: EntradaVistaPractica, dueno: boolean): string | null {
  const yahoo = cuandoYahooDe(e, dueno);
  if (e.precioEscrito !== null && yahoo !== null) return `con ${textoPesos(e.precioEscrito)}, ${DUENO.ORIGEN_YAHOO} ${yahoo}`;
  if (e.precioEscrito !== null) return `con ${textoPesos(e.precioEscrito)}, el precio de trii Pro que escribió`;
  return e.cierre === null ? null : `con el cierre del ${diaEs(diaDeFecha(e.cierre.fecha))}`;
}

function bloqueResumen(e: EntradaVistaPractica): VistaPractica["resumen"] {
  const s = e.simulacion;
  const comision = s.comision.estado === "SIN_HISTORIA" ? null : s.comision.valor;
  const venta = e.operacion.lado === "VENDER";
  const monto = comision === null ? s.valorOrden : venta ? s.valorOrden.sub(comision) : s.valorOrden.add(comision);
  const orden =
    comision === null
      ? `Orden ${textoPesos(s.valorOrden)} · ${T.SIN_COMISION_RESUMEN}`
      : `Orden ${textoPesos(s.valorOrden)} ${venta ? "−" : "+"} comisión ${textoPesos(comision)} · comisión = ${porcentajeEs(comision.div(s.valorOrden).mul(PUNTOS_POR_FRACCION).toDecimalPlaces(2, 4).toFixed(2))} % de la orden`;
  const operada = s.especies.find((x) => x.instrumentoId === e.operacion.instrumentoId);
  const avisoCaja = e.caja.fuente === "AV" && s.cajaAntes.isNeg() && !s.cajaAntes.isZero() ? [AVISO_CAJA_AV_NEGATIVA] : [];
  const recibe = `${rotuloMonto(e.operacion)} ${textoPesos(monto)}`;
  const acciones = operada === undefined ? null : `${e.nombre} ${cantidadEs(operada.antes.cantidad)} → ${cantidadEs(operada.despues.cantidad)} acciones`;
  return {
    titulo: T.TITULO_RESUMEN,
    lineas: [
      recibe,
      orden,
      `Caja ${textoPesos(s.cajaAntes)} → ${textoPesos(s.cajaDespues)}`,
      ...(operada === undefined ? [] : [`${acciones} · pesa ${textoPeso(operada.antes)} → ${textoPeso(operada.despues)}`]),
    ],
    avisos: [...avisoCaja, ...s.avisos.map(textoAviso)],
    lineasAccion: [recibe, orden, ...(acciones === null ? [] : [acciones])],
    avisosAccion: s.avisos.flatMap((a) => (a.codigo === "ESPECIES_SIN_CIERRE" && a.especies.some((x) => x.instrumentoId === e.operacion.instrumentoId) ? [T.sinCierreDeLaAccion(e.nombre)] : [])),
  };
}

function bloqueRiesgo(e: EntradaVistaPractica): BloqueLineas {
  const a = e.analisis;
  if (a === null) return { titulo: T.TITULO_RIESGO, lineas: [T.NO_SE_PUDO] };
  const { antes, despues } = a.volatilidad;
  if (antes === null || despues === null) return { titulo: T.TITULO_RIESGO, lineas: [T.RIESGO_SIN_HISTORIA] };
  const dif = (despues - antes) * PUNTOS_POR_FRACCION;
  const puntos = Math.abs(Number(dif.toFixed(6)));
  const palabra =
    puntos < UMBRAL_CASI_IGUAL_PUNTOS ? T.RIESGO_CASI_IGUAL
    : puntos < UMBRAL_BASTANTE_PUNTOS ? (dif > 0 ? T.RIESGO_UN_POCO_MAS : T.RIESGO_UN_POCO_MENOS)
    : dif > 0 ? T.RIESGO_BASTANTE_MAS : T.RIESGO_BASTANTE_MENOS;
  return { titulo: T.TITULO_RIESGO, lineas: [`${palabra}: de ${pctEs(antes)} a ${pctEs(despues)}`] };
}

function bloqueLimite(e: EntradaVistaPractica, antes: bigint, dueno: boolean): BloqueLineas {
  const limite = e.operacion.precioLimite;
  const costo = e.costoVivoConComision === null ? null : costoPromedio(e.costoVivoConComision, antes);
  const lineas = [
    ...(e.cierre === null ? [] : [`${variacionFrente(e.cierre.precio, limite) ?? T.SIN_DATO} frente al cierre del ${diaEs(diaDeFecha(e.cierre.fecha))} (${textoPesos(e.cierre.precio)})`]),
    ...(e.precioEscrito === null ? [] : [`${variacionFrente(e.precioEscrito, limite) ?? T.SIN_DATO} frente al ${cuandoYahooDe(e, dueno) === null ? "precio de trii Pro" : DUENO.PRECIO_YAHOO_MINUSCULA} (${textoPesos(e.precioEscrito)})`]),
    ...(e.punta == null ? [] : [
      `${variacionFrente(e.punta.compra, limite) ?? T.SIN_DATO} frente a la punta de compra que escribió (${textoPesos(e.punta.compra)})`,
      `${variacionFrente(e.punta.venta, limite) ?? T.SIN_DATO} frente a la punta de venta que escribió (${textoPesos(e.punta.venta)})`,
    ]),
    ...(costo === null ? [] : [`${variacionFrente(costo, limite) ?? T.SIN_DATO} frente a su costo promedio con comisión de compra (${textoPesos(costo)})`]),
  ];
  return { titulo: T.TITULO_LIMITE, lineas: lineas.length === 0 ? [T.LIMITE_SIN_BASE] : lineas };
}

const ETIQUETA_LIMITE = "Su límite";

/** «Su límite», o el % REAL del precio que se muestra frente al límite: el salto de precio puede alejarlo del −2 % o +1 % nominal. */
function etiquetaDe(f: FilaPrecio, limite: Decimal): string {
  return f.pct === 0 ? ETIQUETA_LIMITE : porcentajeConSigno(f.precio.sub(limite).div(limite).mul(PUNTOS_POR_FRACCION));
}

function filaDe(f: FilaPrecio, limite: Decimal): FilaSensibilidad {
  const etiqueta = etiquetaDe(f, limite);
  const esLimite = f.pct === 0;
  if (!f.calculo.ok) return { etiqueta, esLimite, superaCaja: false, precio: textoPesos(f.precio), comision: T.SIN_DATO, resultado: T.NO_CALCULADO };
  return {
    etiqueta,
    esLimite,
    superaCaja: f.calculo.superaCaja,
    precio: textoPesos(f.precio),
    comision: f.calculo.comision === null ? T.SIN_ESTIMAR : textoPesos(f.calculo.comision),
    resultado: textoPesos(f.calculo.monto),
  };
}

/** El salto de precio de la tabla (su rótulo y si algún precio redondeado cae en un borde); null sin filas. */
function tickDeLaTabla(filas: readonly FilaPrecio[]): VistaPractica["sensibilidad"]["tick"] {
  if (filas.length === 0) return null;
  const { rotulo, enBorde } = tickDe(filas.filter((f) => f.pct !== 0).map((f) => f.precio));
  return { rotulo, enBorde };
}

/** Las notas de la tabla: qué dice cada porcentaje y, si el salto grueso juntó porcentajes en un mismo precio (menos de cinco filas), que cada precio sale una sola vez. */
function notasDeSensibilidad(filas: readonly FilaPrecio[]): readonly string[] {
  if (filas.length === 0) return [];
  return [T.NOTA_PORCENTAJES, ...(filas.length < PASOS_PCT.length ? [T.TICK_FILAS_REPETIDAS] : [])];
}

export function aVistaPractica(e: EntradaVistaPractica, dueno = false): VistaPractica {
  const operada = e.simulacion.especies.find((x) => x.instrumentoId === e.operacion.instrumentoId);
  // D-039 fase 1: al dueño, sin nada que salga de las reglas del plan (ni «Su plan dice», ni los cambios de regla, ni su cuenta).
  const cambios = e.analisis === null ? [] : dueno ? e.analisis.cambios.filter((c) => !CAMBIOS_DE_REGLAS.has(c.clave)) : e.analisis.cambios;
  const mirar = e.analisis === null ? { items: [], mas: null, vacio: T.NO_SE_PUDO } : itemsDondeMirar(cambios, e.analisis.nombres);
  return {
    titular: `${e.operacion.lado === "VENDER" ? "Vender" : "Comprar"} ${cantidadEs(e.operacion.cantidad)} ${e.nombre} a ${textoPesos(e.operacion.precioLimite)}`,
    resumen: bloqueResumen(e),
    datos: bloqueDatos(e, dueno),
    ...(dueno ? {} : { suPlan: { ...suPlanDice(e.simulacion.reglasAfectadas, e.operacion, e.nombre), alerta: e.simulacion.reglasAfectadas.length > 0 } }),
    dondeMirar: { titulo: T.TITULO_MIRAR, ...mirar },
    riesgo: bloqueRiesgo(e),
    limite: bloqueLimite(e, operada?.antes.cantidad ?? 0n, dueno),
    sensibilidad: {
      titulo: T.TITULO_SENSIBILIDAD,
      encabezados: { precio: "Precio", comision: "Comisión", resultado: rotuloMonto(e.operacion) },
      filas: e.sensibilidad.map((f) => filaDe(f, e.operacion.precioLimite)),
      tick: tickDeLaTabla(e.sensibilidad),
      notas: notasDeSensibilidad(e.sensibilidad),
    },
    historia: bloqueHistoria(e.nombre, e.especie, referenciaGanancia(e, dueno)),
    proyeccion: bloqueProyeccion(e.nombre, e.proyeccion, e.precioEscrito === null ? null : e.precioEscrito.toNumber(), cuandoYahooDe(e, dueno) === null ? undefined : DUENO.ORIGEN_YAHOO),
  };
}
