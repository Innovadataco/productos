/**
 * La captura diaria del historial de dividendos de Yahoo: para cada especie con posición o con regla en el plan vigente (las mismas del intradía),
 * una petición con 5 años de eventos (`yahoo-div.ts`), guardados sin duplicar y sin sobrescribir (`guardar.ts`). Lo corre el servicio de precios
 * una vez por día, a las 18:00 COT, después de `fondo` (la tarea `dividendos`; `scripts/actualizar-dividendos.ts`).
 * - Una petición por especie, una tras otra y espaciadas por `pausaMs`: nunca en paralelo.
 * - Una vez por día de Colombia: si la corrida del día ya se hizo (`estado.ts`), no pide nada y sale con 0 (`yaHecho`). Queda «hecha» cuando
 *   terminó sin bloqueo ni error de la base (con 0 o con 3).
 * - Bloqueo (código 7): algún 401, 403, 429 o 999 de Yahoo corta la corrida en esa petición, sin reintentos ni pedir las demás. La corrida NO
 *   queda hecha, pero la petición cuenta para el tope del día.
 * - Otro fallo de una especie (404, sin datos, sin eventos, formato, moneda, red) queda en `fallidas` con su código y el id interno de la especie,
 *   nunca su nemotécnico ni cifras; las demás siguen y la salida es 3. Un rechazo de la base a un DATO (`rechazo.ts`) también. Una respuesta sin
 *   `events` no es falla: es una especie sin dividendos.
 * - Topes (`estado.ts`): a lo sumo 20 especies por corrida y 60 peticiones por día. Con más especies que el cupo, cada día de Colombia empieza en
 *   donde terminó el anterior (rotación por día): en días seguidos se cubren todas. Con el tope del día alcanzado (o un estado ilegible) no pide nada y sale con 5.
 * - Un evento defectuoso no tumba a los demás: el parser lo descarta y solo se cuenta (`descartados`).
 * - Lo que Yahoo ya no publica no se borra (la base lo prohíbe): `guardar.ts` lo cuenta en `yaNoPublicados`.
 * - Lo que el tope de 5 valores por evento omite (`guardar.ts`) NO es una falla: se cuenta (`omitidosPorTope`, y por especie `omitidosPorEspecie`), no deja la
 *   especie en `fallidas` ni pone avisos, y la salida sigue en 0. El rechazo por el tope de 2.000 filas de la especie sale con su propio código (`TOPE_FILAS_ESPECIE`, salida 3).
 * Salida: 0 bien (o ya hecho) · 3 alguna especie falló · 5 tope diario de peticiones · 7 bloqueo. Un error de la base que no es un rechazo se
 * propaga (el CLI sale con 1).
 */
import type { PrismaClient } from "@prisma/client";
import { simboloDe } from "../../precios/actualizar";
import { especiesIntradia, type EspecieIntradia } from "../../precios/intradia/especies";
import { fechaEnBogota } from "../../precios/horario";
import type { Buscar } from "../../precios/yahoo";
import { TOPE_ESPECIES_CORRIDA, TOPE_PETICIONES_DIA, type EstadoDividendos } from "./estado";
import { guardarDividendos, TOPE_FILAS_POR_ESPECIE, type ResultadoGuardado } from "./guardar";
import { causaDelRechazo, esRechazoDeDato } from "./rechazo";
import { obtenerDividendosYahoo, type DividendoYahoo } from "./yahoo-div";

export interface FalloCaptura {
  readonly instrumentoId: string;
  readonly codigo: string;
}

export interface ResultadoCaptura {
  readonly codigo: 0 | 3 | 5 | 7;
  /** La corrida del día ya se había hecho: no se pidió nada. */
  readonly yaHecho: boolean;
  readonly especies: number;
  readonly peticiones: number;
  /** Filas que entraron (incluye las correcciones de Yahoo). */
  readonly nuevos: number;
  /** De las nuevas, las que son un valor distinto para un instante ya guardado. */
  readonly corregidos: number;
  /** Instantes guardados que la respuesta ya no trae (no se borran). */
  readonly yaNoPublicados: number;
  /** Eventos que el parser descartó por defectuosos (sin valores). */
  readonly descartados: number;
  /** Especies cuya petición salió bien y no trajo ningún dividendo. */
  readonly sinDividendos: number;
  /** Especies cuyo valor vigente difiere de lo que Yahoo publica hoy. */
  readonly vigentesDistintos: number;
  /** Valores omitidos por el tope de 5 valores por evento, sumados una sola vez por corrida (informativo: no deja especies en fallidas ni la corrida en AVISO). */
  readonly omitidosPorTope: number;
  /** Por especie con omitidos > 0, su id interno y el conteo (sin valores ni nemotécnico). */
  readonly omitidosPorEspecie: readonly { readonly instrumentoId: string; readonly omitidos: number }[];
  readonly fallidas: readonly FalloCaptura[];
  /** Avisos de la corrida (topes): sin nemotécnicos ni cifras del portafolio. */
  readonly avisos: readonly string[];
}

export interface OpcionesCaptura {
  readonly buscar: Buscar;
  readonly ahora: Date;
  readonly urlYahoo: string;
  /** Espera entre una petición y la siguiente (0: sin espera). */
  readonly pausaMs: number;
  /** La espera (inyectable en las pruebas). */
  readonly dormir?: (ms: number) => Promise<void>;
  /** Tope de especies por corrida (por omisión, 20). */
  readonly topeEspecies?: number;
  /** Tope de peticiones por día de Colombia (por omisión, 60). */
  readonly topePeticionesDia?: number;
  /** Dónde se cuentan las peticiones y si la corrida ya se hizo; sin él, no hay guarda de una vez por día ni tope diario. */
  readonly estado?: EstadoDividendos;
  /** Las especies a pedir (inyectable en las pruebas); por omisión, las del plan y las de posición. */
  readonly especies?: (hoy: Date) => Promise<readonly EspecieIntradia[]>;
  /** El símbolo de Yahoo de una especie (inyectable en las pruebas); por omisión, el de `simbolo_precio` o `<NEMO>.CL`. */
  readonly simbolo?: (especie: EspecieIntradia, hoy: Date) => Promise<string>;
  /** Guarda los dividendos de una especie (inyectable en las pruebas); por omisión, `guardarDividendos`. */
  readonly guardar?: (instrumentoId: string, dividendos: readonly DividendoYahoo[], ahora: Date) => Promise<ResultadoGuardado>;
}

/** Los códigos con que Yahoo bloquea: pedir de más (429), acceso denegado (401, 403) o su bloqueo propio (999). Un 404 no lo es. */
const BLOQUEO: ReadonlySet<string> = new Set(["YAHOO_HTTP_429", "YAHOO_HTTP_401", "YAHOO_HTTP_403", "YAHOO_HTTP_999"]);
/** Código de la especie cuyos datos la base rechazó (un CHECK o un disparador): sin valores ni mensajes. */
export const CODIGO_RECHAZO_BASE = "DATO_RECHAZADO_BASE";
/** Código de la especie que la base rechazó por su tope de 2.000 filas (una anomalía: sale con 3). */
export const CODIGO_TOPE_FILAS = "TOPE_FILAS_ESPECIE";
/** Etiqueta de lo omitido por el tope de 5 valores por evento (informativa: no es una falla; solo la imprime el reporte). */
export const CODIGO_TOPE_VALORES_EVENTO = "TOPE_VALORES_EVENTO";
const MS_POR_DIA = 24 * 60 * 60 * 1000;

const dormirReal = (ms: number): Promise<void> => new Promise((resolver) => setTimeout(resolver, ms));

const vacio = (codigo: ResultadoCaptura["codigo"], yaHecho: boolean, avisos: readonly string[] = []): ResultadoCaptura => ({
  codigo, yaHecho, especies: 0, peticiones: 0, nuevos: 0, corregidos: 0, yaNoPublicados: 0, descartados: 0, sinDividendos: 0, vigentesDistintos: 0, omitidosPorTope: 0, omitidosPorEspecie: [], fallidas: [], avisos,
});

/** Lo que se lleva la corrida, SIN mutar: cada paso devuelve uno nuevo. */
interface Acumulado {
  readonly peticiones: number;
  readonly nuevos: number;
  readonly corregidos: number;
  readonly yaNoPublicados: number;
  readonly descartados: number;
  readonly sinDividendos: number;
  readonly vigentesDistintos: number;
  readonly omitidosPorTope: number;
  readonly omitidosPorEspecie: readonly { readonly instrumentoId: string; readonly omitidos: number }[];
  /** Especies que pasaron el tope de filas guardadas de la lectura. */
  readonly truncadas: number;
  readonly fallidas: readonly FalloCaptura[];
  readonly bloqueado: boolean;
  /** Un error de la base que no es un rechazo de dato: corta la corrida y se propaga al final. */
  readonly error: { readonly causa: unknown } | null;
}

const INICIAL: Acumulado = { peticiones: 0, nuevos: 0, corregidos: 0, yaNoPublicados: 0, descartados: 0, sinDividendos: 0, vigentesDistintos: 0, omitidosPorTope: 0, omitidosPorEspecie: [], truncadas: 0, fallidas: [], bloqueado: false, error: null };

interface Contexto {
  readonly opciones: OpcionesCaptura;
  readonly hoy: Date;
  readonly dormir: (ms: number) => Promise<void>;
  readonly simbolo: (especie: EspecieIntradia, hoy: Date) => Promise<string>;
  readonly guardar: (instrumentoId: string, dividendos: readonly DividendoYahoo[], ahora: Date) => Promise<ResultadoGuardado>;
}

const conFallo = (acc: Acumulado, instrumentoId: string, codigo: string): Acumulado => ({ ...acc, fallidas: [...acc.fallidas, { instrumentoId, codigo }] });

/** Las fallas de una especie según lo que la base rechazó uno por uno: cada causa una vez. */
const fallosDelGuardado = (g: ResultadoGuardado): readonly string[] => [...(g.rechazados > 0 ? [CODIGO_RECHAZO_BASE] : []), ...(g.rechazadosPorTopeFilas > 0 ? [CODIGO_TOPE_FILAS] : [])];

/** Suma lo que devolvió el guardado de una especie; lo omitido por el tope de 5 solo se cuenta; si la base rechazó eventos uno por uno, la especie queda en fallidas. */
function sumarGuardado(acc: Acumulado, instrumentoId: string, g: ResultadoGuardado, descartados: number): Acumulado {
  const sumado: Acumulado = {
    ...acc,
    nuevos: acc.nuevos + g.nuevos,
    corregidos: acc.corregidos + g.corregidos,
    yaNoPublicados: acc.yaNoPublicados + g.yaNoPublicados,
    descartados: acc.descartados + descartados + g.fueraDeVentana,
    vigentesDistintos: acc.vigentesDistintos + (g.vigentesDistintos > 0 ? 1 : 0),
    omitidosPorTope: acc.omitidosPorTope + g.omitidosPorTope,
    omitidosPorEspecie: g.omitidosPorTope > 0 ? [...acc.omitidosPorEspecie, { instrumentoId, omitidos: g.omitidosPorTope }] : acc.omitidosPorEspecie,
    truncadas: acc.truncadas + (g.truncada ? 1 : 0),
  };
  return fallosDelGuardado(g).reduce((a, codigo) => conFallo(a, instrumentoId, codigo), sumado);
}

/** El código de una especie cuyo rechazo de dato llegó propagado: por el texto de su disparador; lo no clasificado, DATO_RECHAZADO_BASE. */
const codigoDelRechazo = (causa: unknown): string => (causaDelRechazo(causa) === "TOPE_FILAS_ESPECIE" ? CODIGO_TOPE_FILAS : CODIGO_RECHAZO_BASE);

/** Guarda los eventos de una especie. Un rechazo de dato de la base a UNA especie no corta la corrida; otro error de la base sí. */
async function guardarEspecie(ctx: Contexto, acc: Acumulado, especie: EspecieIntradia, dividendos: readonly DividendoYahoo[], descartados: number): Promise<Acumulado> {
  const sinDatos: Acumulado = { ...acc, sinDividendos: acc.sinDividendos + (dividendos.length === 0 ? 1 : 0) };
  try {
    return sumarGuardado(sinDatos, especie.id, await ctx.guardar(especie.id, dividendos, ctx.opciones.ahora), descartados);
  } catch (causa) {
    return esRechazoDeDato(causa) ? conFallo({ ...sinDatos, descartados: sinDatos.descartados + descartados }, especie.id, codigoDelRechazo(causa)) : { ...sinDatos, error: { causa } };
  }
}

/** La petición de una especie (ya contada) y lo que se hace con la respuesta. Si lanza, el error queda en el acumulado: la petición intentada cuenta. */
async function pedirYGuardar(ctx: Contexto, contada: Acumulado, especie: EspecieIntradia, simbolo: string): Promise<Acumulado> {
  try {
    const r = await obtenerDividendosYahoo(simbolo, { baseUrl: ctx.opciones.urlYahoo, buscar: ctx.opciones.buscar, ahora: ctx.opciones.ahora });
    if (r.ok) return await guardarEspecie(ctx, contada, especie, r.dividendos, r.descartados.length);
    return BLOQUEO.has(r.codigo) ? { ...contada, bloqueado: true } : conFallo(contada, especie.id, r.codigo);
  } catch (causa) {
    return { ...contada, error: { causa } };
  }
}

/** Una especie: su pausa, su símbolo y su petición. Un error inesperado NO tumba la corrida aquí: queda en el acumulado para guardar el estado del día antes de propagarlo. */
async function pasoDeEspecie(ctx: Contexto, acc: Acumulado, especie: EspecieIntradia, i: number): Promise<Acumulado> {
  try {
    if (i > 0 && ctx.opciones.pausaMs > 0) await ctx.dormir(ctx.opciones.pausaMs);
    const simbolo = await ctx.simbolo(especie, ctx.hoy);
    return await pedirYGuardar(ctx, { ...acc, peticiones: acc.peticiones + 1 }, especie, simbolo);
  } catch (causa) {
    return { ...acc, error: { causa } };
  }
}

/** Las especies de a una, nunca en paralelo; un bloqueo o un error de la base corta la corrida. */
async function recorrer(ctx: Contexto, especies: readonly EspecieIntradia[], i: number, acc: Acumulado): Promise<Acumulado> {
  const especie = especies[i];
  if (especie === undefined || acc.bloqueado || acc.error !== null) return acc;
  return recorrer(ctx, especies, i + 1, await pasoDeEspecie(ctx, acc, especie, i));
}

/** Las especies de esta corrida: el cupo, la rotación por día y el aviso del tope. */
function elegirEspecies(todas: readonly EspecieIntradia[], hoy: Date, cupo: number, topeEspecies: number, topeDia: number): { readonly especies: readonly EspecieIntradia[]; readonly avisos: readonly string[] } {
  // Con más especies que el cupo, cada día de Colombia empieza donde terminó el anterior (día × cupo): en días seguidos se cubren todas. Dentro del cupo, sin rotar.
  const desde = todas.length > cupo ? (Math.floor(hoy.getTime() / MS_POR_DIA) * cupo) % todas.length : 0;
  const rotadas = [...todas.slice(desde), ...todas.slice(0, desde)];
  const avisos = rotadas.length > cupo ? [cupo < topeEspecies ? `tope de peticiones por día (${topeDia}): esta corrida pide ${cupo} de ${rotadas.length} especies` : `tope de especies por corrida (${topeEspecies}): esta corrida pide ${cupo} de ${rotadas.length} especies`] : [];
  return { especies: rotadas.slice(0, cupo), avisos };
}

/** El estado del día se guarda pase lo que pase (la petición cuenta aunque falle lo demás); un fallo al guardarlo no tapa el resultado: queda un aviso. */
async function guardarEstado(opciones: OpcionesCaptura, dia: string, antes: number, acc: Acumulado): Promise<readonly string[]> {
  if (!opciones.estado || acc.peticiones === 0) return [];
  try {
    await opciones.estado.guardar(dia, { peticiones: antes + acc.peticiones, hecho: !acc.bloqueado && acc.error === null });
    return [];
  } catch {
    return ["no se pudo guardar el estado del día: la corrida puede repetirse y el tope diario puede quedar corto"];
  }
}

/** Cuántas especies pasaron el tope de filas guardadas (sin nombres ni cifras del portafolio). */
const avisoDeTruncadas = (n: number): readonly string[] =>
  n === 0 ? [] : [`${n} ${n === 1 ? "especie pasó" : "especies pasaron"} el tope de filas guardadas (${TOPE_FILAS_POR_ESPECIE}): lo de «ya no publicados» y «vigentes distintos» puede estar incompleto`];

const codigoDe = (acc: Acumulado): ResultadoCaptura["codigo"] => (acc.bloqueado ? 7 : acc.fallidas.length > 0 ? 3 : 0);

export async function correrCapturaDividendos(db: PrismaClient, opciones: OpcionesCaptura): Promise<ResultadoCaptura> {
  const hoy = fechaEnBogota(opciones.ahora);
  const dia = hoy.toISOString().slice(0, 10);
  const topeEspecies = opciones.topeEspecies ?? TOPE_ESPECIES_CORRIDA;
  const topeDia = opciones.topePeticionesDia ?? TOPE_PETICIONES_DIA;
  const antes = opciones.estado ? await opciones.estado.leer(dia) : { peticiones: 0, hecho: false };
  if (antes.hecho) return vacio(0, true);
  if (antes.peticiones >= topeDia) return vacio(5, false, [`tope de peticiones por día (${topeDia}) alcanzado: hoy no se piden más dividendos`]);
  const todas = await (opciones.especies ? opciones.especies(hoy) : especiesIntradia(db, hoy));
  const { especies, avisos } = elegirEspecies(todas, hoy, Math.min(topeEspecies, topeDia - antes.peticiones), topeEspecies, topeDia);
  const ctx: Contexto = {
    opciones,
    hoy,
    dormir: opciones.dormir ?? dormirReal,
    simbolo: opciones.simbolo ?? ((e, dia0) => simboloDe(db, e.id, e.nemotecnico, dia0)),
    guardar: opciones.guardar ?? ((id, dividendos, ahora) => guardarDividendos(db, id, dividendos, ahora)),
  };
  const acc = await recorrer(ctx, especies, 0, INICIAL);
  const avisosDelEstado = await guardarEstado(opciones, dia, antes.peticiones, acc);
  if (acc.error !== null) throw acc.error.causa;
  const { error: _error, bloqueado: _bloqueado, truncadas, ...cuentas } = acc;
  return { ...cuentas, codigo: codigoDe(acc), yaHecho: false, especies: especies.length, avisos: [...avisos, ...avisoDeTruncadas(truncadas), ...avisosDelEstado] };
}
