/**
 * Un ciclo de precios intradía: para cada especie con posición o con regla en el plan vigente, una petición a Yahoo con las
 * barras de 1 minuto de hoy y el último negocio de la meta, guardados sin duplicar (`guardar.ts`). Lo corre el servicio de precios cada minuto durante la
 * rueda, como un proceso hijo (`scripts/actualizar-intradia.ts`).
 * - Una petición por especie (el endpoint de barras es de un símbolo), una tras otra y espaciadas por `pausaMs`: nunca en
 *   paralelo. Con N especies, N peticiones por ciclo.
 * - Bloqueo (código 7): algún 401, 403, 429 o 999 de Yahoo corta el ciclo en la primera petición (no se insiste con las demás
 *   especies); o TODAS las peticiones fallaron por red, por tiempo o por un 5xx (Yahoo cae o no responde). Las barras ya guardadas quedan.
 * - Fallo de datos (código 8): TODAS las peticiones fallaron, pero no por bloqueo (404, sin datos, formato raro, moneda, o una
 *   mezcla): el símbolo o la respuesta está mal, no Yahoo. El servicio espera como con un fallo, pero no cuenta para la racha de
 *   bloqueos ni dispara el aviso del vigía. Un 404 de una especie suelta tampoco es un bloqueo: código 3.
 * - Otro fallo de una especie (sin datos, respuesta rara, red) queda en `fallidas` con su código y el id interno de la
 *   especie, nunca su nemotécnico ni cifras; las demás siguen.
 * - Topes fijos (`tope.ts`): a lo sumo 20 especies por ciclo y 9 000 peticiones por día (aproximado: el contador se reinicia con el
 *   servicio); al llegar, sale un aviso (`avisos`). Con el tope del día alcanzado (o un contador ilegible) no pide nada y sale con 5.
 *   Si no se puede guardar el contador, el resultado del ciclo no se tapa: queda un aviso.
 * - Día no hábil (fin de semana o festivo de calendario_bvc): no pide nada y sale con 4. Un año que calendario_bvc no cubre se
 *   trata como hábil si es entre semana y se avisa en `sinCalendario`; pero si pasadas las 10:30 (Yahoo entrega con ~20 min de
 *   retraso, así que antes de las 9:50 no hay barras de hoy) ninguna especie trae una sola barra de hoy ni un negocio de hoy en la meta, y ninguna falló, sale con
 *   6 («sin barras de hoy y sin calendario del año: posible día no hábil»). El servicio decide tras DOS ciclos seguidos y reintenta
 *   cada 30 min: este ciclo no congela el día.
 * - Pedido final (`final`, el de las 17:10 COT del servicio): trae otra vez el día de cada especie y lo coteja con lo guardado (`correcciones.ts`):
 *   las barras nuevas se guardan como siempre; si Yahoo publica un precio distinto para una barra ya guardada, la barra NO se toca y se registra una
 *   corrección encadenada (`guardarCorrecciones`: la secuencia es la siguiente y el precio anterior el vigente); las barras guardadas que Yahoo ya no
 *   publica solo se cuentan. El último negocio de la meta entra como en cualquier ciclo. Un rechazo de la base a las correcciones de una especie va a
 *   `fallidas` con CORRECCION_RECHAZADA y las demás siguen. Los topes son los de siempre (20 especies, 9 000 peticiones por día).
 * Salida: 0 bien · 3 alguna especie falló · 4 día no hábil · 5 tope diario de peticiones · 6 sin barras sin calendario · 7 bloqueo ·
 * 8 fallo de datos. Un error de la base  * se propaga (el CLI sale con 1).
 */
import type { PrismaClient } from "@prisma/client";
import { simboloDe } from "../actualizar";
import { leerCalendarioBvc } from "../guardar";
import { esDiaHabil, fechaEnBogota, minutosDelDiaEnBogota } from "../horario";
import type { Buscar } from "../yahoo";
import { especiesIntradia, type EspecieIntradia } from "./especies";
import { cotejar, type Cotejo } from "./correcciones";
import { guardarBarras, guardarCorrecciones, guardarNegocio, type CorreccionAGuardar } from "./guardar";
import { TOPE_ESPECIES_CICLO, TOPE_PETICIONES_DIA, type ContadorDia } from "./tope";
import { leerVigentesDelDia, type BarraDelDia } from "./vigente";
import { obtenerBarrasIntradia, type BarraIntradia, type NegocioIntradia } from "./yahoo";

export interface FalloIntradia {
  readonly instrumentoId: string;
  readonly codigo: string;
}

export interface ResultadoCicloIntradia {
  readonly codigo: 0 | 3 | 4 | 5 | 6 | 7 | 8;
  readonly especies: number;
  readonly peticiones: number;
  readonly barrasNuevas: number;
  /** Negocios de la meta de Yahoo que eran nuevos (a lo sumo uno por especie y ciclo). */
  readonly negociosNuevos: number;
  /** Especies cuya petición salió bien pero no trajo ninguna barra de hoy (las que fallaron van en `fallidas`, no aquí). */
  readonly sinBarras: number;
  readonly fallidas: readonly FalloIntradia[];
  /** Solo en el pedido final: lo que se cotejó contra lo guardado (conteos; sin precios ni nemotécnicos). */
  readonly pedidoFinal?: { readonly nuevas: number; readonly corregidas: number; readonly ausentes: number };
  readonly sinCalendario: boolean;
  /** Avisos del ciclo (topes, día tratado como no hábil): sin nemotécnicos ni cifras. */
  readonly avisos: readonly string[];
}

export interface OpcionesCicloIntradia {
  readonly buscar: Buscar;
  readonly ahora: Date;
  readonly urlYahoo: string;
  /** Espera entre una petición y la siguiente (0: sin espera). */
  readonly pausaMs: number;
  /** La espera (inyectable en las pruebas). */
  readonly dormir?: (ms: number) => Promise<void>;
  /** Desde qué especie se empieza (módulo el número de especies): rotarlo evita que, si el ciclo se corta por el plazo, las últimas queden siempre sin precios. */
  readonly arranque?: number;
  /** Tope de especies por ciclo (por omisión, 20). */
  readonly topeEspecies?: number;
  /** Tope de peticiones por día de Colombia (por omisión, 9 000). */
  readonly topePeticionesDia?: number;
  /** Dónde se cuentan las peticiones del día; sin él, no hay tope diario. */
  readonly contadorDia?: ContadorDia;
  /** Las especies a pedir (inyectable en las pruebas); por omisión, las del plan y las de posición. */
  readonly especies?: (hoy: Date) => Promise<readonly EspecieIntradia[]>;
  /** Guarda las barras de una especie (inyectable en las pruebas); por omisión, `guardarBarras`. */
  readonly guardar?: (instrumentoId: string, barras: readonly BarraIntradia[], conRetraso: boolean) => Promise<number>;
  /** El pedido final del día: trae otra vez el día y lo coteja con lo guardado (correcciones registradas, barras nuevas y ausentes). */
  readonly final?: boolean;
  /** Las barras de hoy de una especie con su precio vigente (inyectable en las pruebas); por omisión, `leerVigentesDelDia`. */
  readonly leerVigentes?: (instrumentoId: string, hoy: Date) => Promise<readonly BarraDelDia[]>;
  /** Guarda las correcciones de una especie (inyectable en las pruebas); por omisión, `guardarCorrecciones`. */
  readonly guardarCorrecciones?: (correcciones: readonly CorreccionAGuardar[]) => Promise<number>;
  /** Guarda el último negocio de la meta de una especie (inyectable en las pruebas); por omisión, `guardarNegocio`. */
  readonly guardarNegocio?: (instrumentoId: string, negocio: NegocioIntradia) => Promise<number>;
}

/** Los códigos con que Yahoo bloquea: pedir de más (429), acceso denegado (401, 403) o su bloqueo propio (999). Un 404 no lo es. */
const BLOQUEO: ReadonlySet<string> = new Set(["YAHOO_HTTP_429", "YAHOO_HTTP_401", "YAHOO_HTTP_403", "YAHOO_HTTP_999"]);
/** Fallos de transporte: la red, el tiempo o un 5xx. Si TODAS las peticiones fallan así, Yahoo cae o no responde: cuenta como bloqueo. */
const esTransporte = (codigo: string): boolean => codigo === "YAHOO_RED" || /^YAHOO_HTTP_5\d\d$/.test(codigo);
/** Antes de esta hora de Colombia (10:30) es normal no tener barras de hoy: Yahoo entrega con 16 a 30 min de retraso (rango medido) y la rueda abre a las 9:30. */
const MINUTO_SIN_BARRAS_DE_HOY = 10 * 60 + 30;
/** Código de la especie cuyos datos la base rechazó (un CHECK o un disparador): sin valores ni mensajes. */
export const CODIGO_RECHAZO_BASE = "DATO_RECHAZADO_BASE";
/** Código de la especie cuyas correcciones registradas la base rechazó (cadena rota, precio anterior distinto del vigente, barra vieja…): sin valores ni mensajes. */
export const CODIGO_CORRECCION_RECHAZADA = "CORRECCION_RECHAZADA";
/** Códigos de Prisma de una restricción violada (P2002 único, P2003 llave, P2004 CHECK o disparador); no cubren la conexión caída (P1xxx). */
const CODIGOS_RECHAZO = new Set(["P2002", "P2003", "P2004"]);
/** ¿El error es la base rechazando el dato (CHECK o disparador de precio_intradia, precio_negocio o correccion_precio_intradia) y no una falla de la base? */
function esRechazoDeLaBase(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  const codigo = (error as { code?: unknown }).code;
  return (typeof codigo === "string" && CODIGOS_RECHAZO.has(codigo)) || /\b(correccion_precio_intradia|precio_(intradia|negocio))\b|check_violation|restrict_violation/.test(error.message);
}
const dormirReal = (ms: number): Promise<void> => new Promise((resolver) => setTimeout(resolver, ms));

const vacio = (codigo: ResultadoCicloIntradia["codigo"], sinCalendario: boolean, avisos: readonly string[] = []): ResultadoCicloIntradia => ({
  codigo, especies: 0, peticiones: 0, barrasNuevas: 0, negociosNuevos: 0, sinBarras: 0, fallidas: [], sinCalendario, avisos,
});

/** Las correcciones a registrar: cada precio distinto sobre la barra vigente de su instante, con la secuencia siguiente de su cadena. */
function correccionesDe(cotejo: Cotejo, vigentes: readonly BarraDelDia[]): CorreccionAGuardar[] {
  const porInstante = new Map(vigentes.map((v) => [v.instante.getTime(), v] as const));
  return cotejo.corregidas.flatMap((c) => {
    const v = porInstante.get(c.instante.getTime());
    return v === undefined ? [] : [{ precioIntradiaId: v.id, instante: c.instante, secuencia: v.secuencia + 1, precioAnterior: c.precioAnterior, precio: c.precio }];
  });
}

type RespuestaOk = Extract<Awaited<ReturnType<typeof obtenerBarrasIntradia>>, { ok: true }>;

/** Lo que el ciclo necesita para pedir y guardar una especie: las dependencias ya resueltas (las inyectadas o las de la base). */
interface Contexto {
  readonly db: PrismaClient;
  readonly opciones: OpcionesCicloIntradia;
  readonly hoy: Date;
  readonly dormir: (ms: number) => Promise<void>;
  readonly guardar: NonNullable<OpcionesCicloIntradia["guardar"]>;
  readonly guardarElNegocio: NonNullable<OpcionesCicloIntradia["guardarNegocio"]>;
  readonly leerLosVigentes: NonNullable<OpcionesCicloIntradia["leerVigentes"]>;
  readonly guardarLasCorrecciones: NonNullable<OpcionesCicloIntradia["guardarCorrecciones"]>;
}

/** Lo acumulado por el ciclo tras cada especie; cada paso devuelve uno nuevo. */
interface Estado {
  readonly peticiones: number;
  readonly barrasNuevas: number;
  readonly negociosNuevos: number;
  readonly corregidas: number;
  readonly ausentes: number;
  readonly datosDeHoy: number;
  readonly especiesSinBarras: number;
  readonly fallidas: readonly FalloIntradia[];
  readonly bloqueado: boolean;
  readonly falloDeBase: unknown;
}

const ESTADO_INICIAL: Estado = {
  peticiones: 0, barrasNuevas: 0, negociosNuevos: 0, corregidas: 0, ausentes: 0, datosDeHoy: 0, especiesSinBarras: 0, fallidas: [], bloqueado: false, falloDeBase: null,
};

/** Lo que dejó una especie con su petición bien hecha. `fallo` es el código si la base rechazó sus datos o sus correcciones. */
interface ResultadoEspecie {
  readonly nuevas: number;
  readonly corregidas: number;
  readonly ausentes: number;
  readonly negociosNuevos: number;
  readonly fallo?: string;
}

type Intento<T> = { readonly ok: true; readonly valor: T } | { readonly ok: false };

/** Corre la acción; un rechazo de la base (CHECK o disparador) vuelve como `ok: false`, cualquier otro error se propaga. */
async function conRechazo<T>(accion: () => Promise<T>): Promise<Intento<T>> {
  try {
    return { ok: true, valor: await accion() };
  } catch (error) {
    if (!esRechazoDeLaBase(error)) throw error;
    return { ok: false };
  }
}

function crearContexto(db: PrismaClient, opciones: OpcionesCicloIntradia, hoy: Date): Contexto {
  return {
    db,
    opciones,
    hoy,
    dormir: opciones.dormir ?? dormirReal,
    guardar: opciones.guardar ?? ((id, barras, conRetraso) => guardarBarras(db, id, barras, conRetraso, opciones.ahora)),
    guardarElNegocio: opciones.guardarNegocio ?? ((id, negocio) => guardarNegocio(db, id, negocio, opciones.ahora)),
    leerLosVigentes: opciones.leerVigentes ?? ((id, dia) => leerVigentesDelDia(db, id, dia)),
    guardarLasCorrecciones: opciones.guardarCorrecciones ?? ((cs) => guardarCorrecciones(db, cs)),
  };
}

/** Las especies de este ciclo: rotadas desde `arranque`, recortadas al cupo, con el aviso del tope que las recortó. */
function elegirEspecies(
  todas: readonly EspecieIntradia[],
  arranque: number,
  topeEspecies: number,
  topeDia: number,
  usadas: number,
): { readonly especies: readonly EspecieIntradia[]; readonly avisos: readonly string[] } {
  const desde = todas.length === 0 ? 0 : Math.abs(Math.trunc(arranque)) % todas.length;
  const rotadas = [...todas.slice(desde), ...todas.slice(0, desde)];
  const cupo = Math.min(topeEspecies, topeDia - usadas);
  if (rotadas.length <= cupo) return { especies: rotadas, avisos: [] };
  const aviso =
    cupo < topeEspecies
      ? `tope de peticiones por día (${topeDia}): este ciclo pide ${cupo} de ${rotadas.length} especies`
      : `tope de especies por ciclo (${topeEspecies}): este ciclo pide ${cupo} de ${rotadas.length} especies`;
  return { especies: rotadas.slice(0, cupo), avisos: [aviso] };
}

/** En el pedido final lee lo guardado y lo coteja con lo que trae Yahoo; en un ciclo normal no hay cotejo. */
async function leerYCotejar(contexto: Contexto, instrumentoId: string, barras: readonly BarraIntradia[]): Promise<{ readonly cotejo: Cotejo | null; readonly vigentes: readonly BarraDelDia[] }> {
  if (!contexto.opciones.final) return { cotejo: null, vigentes: [] };
  const vigentes = await contexto.leerLosVigentes(instrumentoId, contexto.hoy);
  return { cotejo: cotejar(vigentes, barras), vigentes };
}

interface Guardado {
  readonly nuevas: number;
  readonly negociosNuevos: number;
  readonly rechazado: boolean;
}

/** Guarda las barras (todas, o solo las nuevas del cotejo) y el último negocio. Lo guardado antes de un rechazo cuenta. */
async function guardarHechos(contexto: Contexto, instrumentoId: string, r: RespuestaOk, cotejo: Cotejo | null): Promise<Guardado> {
  const aGuardar = cotejo === null ? r.barras : cotejo.nuevas;
  const barras: Intento<number> =
    cotejo === null || aGuardar.length > 0 ? await conRechazo(() => contexto.guardar(instrumentoId, aGuardar, r.conRetraso)) : { ok: true, valor: 0 };
  if (!barras.ok) return { nuevas: 0, negociosNuevos: 0, rechazado: true };
  const negocioAGuardar = r.negocio;
  const negocio: Intento<number> = negocioAGuardar === null ? { ok: true, valor: 0 } : await conRechazo(() => contexto.guardarElNegocio(instrumentoId, negocioAGuardar));
  return negocio.ok ? { nuevas: barras.valor, negociosNuevos: negocio.valor, rechazado: false } : { nuevas: barras.valor, negociosNuevos: 0, rechazado: true };
}

/** Cuenta las ausentes del cotejo y registra las correcciones; un rechazo de la base a las correcciones queda como fallo de la especie. */
async function registrarCorrecciones(contexto: Contexto, base: ResultadoEspecie, cotejo: Cotejo, vigentes: readonly BarraDelDia[]): Promise<ResultadoEspecie> {
  const ausentes = cotejo.ausentes.length;
  const aCorregir = correccionesDe(cotejo, vigentes);
  if (aCorregir.length === 0) return { ...base, ausentes };
  const guardadas = await conRechazo(() => contexto.guardarLasCorrecciones(aCorregir));
  return guardadas.ok ? { ...base, ausentes, corregidas: guardadas.valor } : { ...base, ausentes, fallo: CODIGO_CORRECCION_RECHAZADA };
}

/** Guarda lo que trajo Yahoo para una especie (y, en el pedido final, cotejo y correcciones). Un rechazo de la base no corta el ciclo. */
async function procesarEspecie(contexto: Contexto, instrumentoId: string, r: RespuestaOk): Promise<ResultadoEspecie> {
  const lectura = await conRechazo(() => leerYCotejar(contexto, instrumentoId, r.barras));
  if (!lectura.ok) return { nuevas: 0, corregidas: 0, ausentes: 0, negociosNuevos: 0, fallo: CODIGO_RECHAZO_BASE };
  const { cotejo, vigentes } = lectura.valor;
  const guardado = await guardarHechos(contexto, instrumentoId, r, cotejo);
  const base: ResultadoEspecie = { nuevas: guardado.nuevas, corregidas: 0, ausentes: 0, negociosNuevos: guardado.negociosNuevos };
  if (guardado.rechazado) return { ...base, fallo: CODIGO_RECHAZO_BASE };
  return cotejo === null ? base : registrarCorrecciones(contexto, base, cotejo, vigentes);
}

function sumarEspecie(estado: Estado, instrumentoId: string, r: RespuestaOk, resultado: ResultadoEspecie): Estado {
  return {
    ...estado,
    barrasNuevas: estado.barrasNuevas + resultado.nuevas,
    negociosNuevos: estado.negociosNuevos + resultado.negociosNuevos,
    corregidas: estado.corregidas + resultado.corregidas,
    ausentes: estado.ausentes + resultado.ausentes,
    datosDeHoy: estado.datosDeHoy + r.barras.length + (r.negocio === null ? 0 : 1),
    especiesSinBarras: estado.especiesSinBarras + (r.barras.length === 0 ? 1 : 0),
    fallidas: resultado.fallo === undefined ? estado.fallidas : [...estado.fallidas, { instrumentoId, codigo: resultado.fallo }],
  };
}

/** Una petición fallida: un código de bloqueo corta el ciclo; cualquier otro queda en `fallidas` y siguen las demás. */
function registrarFallo(estado: Estado, instrumentoId: string, codigo: string): Estado {
  return BLOQUEO.has(codigo) ? { ...estado, bloqueado: true } : { ...estado, fallidas: [...estado.fallidas, { instrumentoId, codigo }] };
}

const falloDe = (estado: Estado, error: unknown): Estado => ({ ...estado, falloDeBase: error ?? new Error("fallo") });

/** Pide y guarda la especie `i`. Un error que no es rechazo de la base queda en `falloDeBase` y corta el ciclo, con las peticiones ya hechas contadas. */
async function avanzar(contexto: Contexto, estado: Estado, especie: EspecieIntradia, i: number): Promise<Estado> {
  const { opciones, hoy } = contexto;
  let respuesta: Awaited<ReturnType<typeof obtenerBarrasIntradia>>;
  try {
    if (i > 0 && opciones.pausaMs > 0) await contexto.dormir(opciones.pausaMs);
    const simbolo = await simboloDe(contexto.db, especie.id, especie.nemotecnico, hoy);
    respuesta = await obtenerBarrasIntradia(simbolo, { baseUrl: opciones.urlYahoo, buscar: opciones.buscar, ahora: opciones.ahora });
  } catch (error) {
    return falloDe(estado, error);
  }
  const conPeticion: Estado = { ...estado, peticiones: estado.peticiones + 1 };
  if (!respuesta.ok) return registrarFallo(conPeticion, especie.id, respuesta.codigo);
  try {
    return sumarEspecie(conPeticion, especie.id, respuesta, await procesarEspecie(contexto, especie.id, respuesta));
  } catch (error) {
    return falloDe(conPeticion, error);
  }
}

/** Las especies una tras otra (nunca en paralelo) hasta agotarlas, un bloqueo o un error de la base. */
async function recorrer(contexto: Contexto, especies: readonly EspecieIntradia[], i: number, estado: Estado): Promise<Estado> {
  if (i >= especies.length || estado.bloqueado || estado.falloDeBase !== null) return estado;
  return recorrer(contexto, especies, i + 1, await avanzar(contexto, estado, especies[i], i));
}

/** El contador del día se guarda pase lo que pase, pero un fallo al guardarlo no tapa el resultado: queda un aviso. */
async function guardarContador(contador: ContadorDia | undefined, dia: string, usadas: number, peticiones: number): Promise<readonly string[]> {
  if (!contador || peticiones === 0) return [];
  try {
    await contador.guardar(dia, usadas + peticiones);
    return [];
  } catch {
    return ["no se pudo guardar el contador de peticiones del día: el tope diario puede quedar corto"];
  }
}

/** El código de salida de un ciclo que no falló en la base, y si fue el caso «sin barras de hoy y sin calendario». */
export function clasificarSalida(
  estado: Pick<Estado, "peticiones" | "fallidas" | "bloqueado" | "datosDeHoy">,
  sinCalendario: boolean,
  ahora: Date,
): { readonly codigo: ResultadoCicloIntradia["codigo"]; readonly sinBarrasDeHoy: boolean } {
  const { peticiones, fallidas, bloqueado, datosDeHoy } = estado;
  const todasFallaron = peticiones > 0 && fallidas.length === peticiones;
  // Bloqueo: un código de bloqueo, o TODAS las peticiones fallaron por transporte (red, tiempo, 5xx).
  if (bloqueado || (todasFallaron && fallidas.every((f) => esTransporte(f.codigo)))) return { codigo: 7, sinBarrasDeHoy: false };
  // Fallo de datos: todas fallaron, pero no por bloqueo (404, sin datos, formato raro o una mezcla): no cuenta como bloqueo.
  if (todasFallaron) return { codigo: 8, sinBarrasDeHoy: false };
  const sinBarrasDeHoy = sinCalendario && peticiones > 0 && fallidas.length === 0 && datosDeHoy === 0 && minutosDelDiaEnBogota(ahora) >= MINUTO_SIN_BARRAS_DE_HOY;
  if (sinBarrasDeHoy) return { codigo: 6, sinBarrasDeHoy };
  return { codigo: fallidas.length > 0 ? 3 : 0, sinBarrasDeHoy };
}

export async function correrCicloIntradia(db: PrismaClient, opciones: OpcionesCicloIntradia): Promise<ResultadoCicloIntradia> {
  const hoy = fechaEnBogota(opciones.ahora);
  const calendario = await leerCalendarioBvc(db, hoy, hoy);
  const sinCalendario = !calendario.aniosCubiertos.has(hoy.getUTCFullYear());
  if (!esDiaHabil(hoy, calendario.noHabiles)) return vacio(4, sinCalendario);

  const dia = hoy.toISOString().slice(0, 10);
  const topeEspecies = opciones.topeEspecies ?? TOPE_ESPECIES_CICLO;
  const topeDia = opciones.topePeticionesDia ?? TOPE_PETICIONES_DIA;
  const usadas = opciones.contadorDia ? await opciones.contadorDia.leer(dia) : 0;
  if (usadas >= topeDia) return vacio(5, sinCalendario, [`tope de peticiones por día (${topeDia}) alcanzado: hoy no se piden más precios`]);

  const todas = await (opciones.especies ? opciones.especies(hoy) : especiesIntradia(db, hoy));
  const { especies, avisos: avisosDeTope } = elegirEspecies(todas, opciones.arranque ?? 0, topeEspecies, topeDia, usadas);
  const estado = await recorrer(crearContexto(db, opciones, hoy), especies, 0, ESTADO_INICIAL);
  const avisosDeContador = await guardarContador(opciones.contadorDia, dia, usadas, estado.peticiones);
  if (estado.falloDeBase !== null) throw estado.falloDeBase;

  const { codigo, sinBarrasDeHoy } = clasificarSalida(estado, sinCalendario, opciones.ahora);
  const avisosSinBarras = sinBarrasDeHoy ? ["sin barras de hoy y sin calendario del año: posible día no hábil"] : [];
  return {
    codigo,
    especies: especies.length,
    peticiones: estado.peticiones,
    barrasNuevas: estado.barrasNuevas,
    negociosNuevos: estado.negociosNuevos,
    sinBarras: estado.especiesSinBarras,
    fallidas: estado.fallidas,
    sinCalendario,
    avisos: [...avisosDeTope, ...avisosDeContador, ...avisosSinBarras],
    ...(opciones.final ? { pedidoFinal: { nuevas: estado.barrasNuevas, corregidas: estado.corregidas, ausentes: estado.ausentes } } : {}),
  };
}
