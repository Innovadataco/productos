/**
 * Las lecturas de X que hace el conector, página por página. Todo argumento se valida antes de reservar:
 * lo que no vale no gasta ni sale. Las cifras solo se piden y se leen en las publicaciones propias.
 * `desdeFecha` y `hastaFecha` solo valen en las cronologías: en la conversación ya acota su id y lo incremental
 * va con `desdeId`.
 * Tras `ErrorXPaginacionRepetida` no se reanuda con ese cursor. La conversación «reciente» solo cubre 7 días.
 */
import { PAGINA_DE_CRONOLOGIA, peorCasoDePagina, tarifaDe, type ClaseDeGasto, type Tarifa } from "./contador";
import { ErrorXConfiguracion, ErrorXPaginacionRepetida, ErrorXRespuestaInvalida } from "./errores";
import {
  contarRecibidos,
  seSabeCuanto,
  type FormaDeLectura,
  esCursor,
  esId,
  leerCuenta,
  leerPagina,
  leerPerfil,
  parametrosDeCampos,
  parametrosDeCuenta,
  parametrosDePerfil,
  type AutorX,
  type CuentaX,
  type PublicacionX,
} from "./esquema";
import { esperar, leerConGasto, type Lector } from "./lectura";
import { resolverAjustes, type AjustesX } from "./parametros";
import type { RutaLectura } from "./transporte";

export type AlcanceConversacion = "reciente" | "completa";

export interface OpcionesLectura {
  readonly desdeId?: string;
  /** Solo publicaciones propias y menciones, y sin `desdeId`. Con `cursor` hay que repetir la misma. */
  readonly desdeFecha?: Date;
  /** Incluida. Como `desdeFecha`: solo cronologías, sin `desdeId` y repetida al seguir con `cursor`. */
  readonly hastaFecha?: Date;
  readonly cursor?: string;
  readonly porPagina?: number;
  readonly topePaginas?: number;
  /** Los autores se pagan aparte: no se piden si no hacen falta. */
  readonly conAutor?: boolean;
  readonly senal?: AbortSignal;
}

export interface PaginaLeida {
  readonly publicaciones: readonly PublicacionX[];
  readonly descartadas: number;
  readonly erroresParciales: number;
  /** La más nueva de esta página según X, aunque se haya descartado; la de la lectura es la de la primera. */
  readonly masNueva: string | null;
  /** Cuántos ids de la página no sirven de marca por traer fecha futura. */
  readonly idsFuturos: number;
  readonly siguiente: string | null;
  readonly fin: "sigue" | "x_no_da_mas" | "tope_de_paginas";
}

interface Recurso {
  /** El id que va en la ruta o en la búsqueda. */
  readonly id: string;
  readonly ruta: RutaLectura;
  readonly filtro: Readonly<Record<string, string>>;
  readonly minimoPorPagina: number;
  readonly maximoPorPagina: number;
  readonly conCifras: boolean;
  readonly admiteDesdeFecha: boolean;
  readonly clase: ClaseDeGasto;
  readonly pausaMs: number;
}

const POR_PAGINA = 100;
// X admite una búsqueda por segundo en el archivo completo.
const PAUSA_ARCHIVO_COMPLETO_MS = 1_000;
// El `start_time` más antiguo que X admite en las cronologías.
const FECHA_MINIMA_MS = Date.parse("2010-11-06T00:00:00Z");

function exigir(condicion: boolean): void {
  if (!condicion) throw new ErrorXConfiguracion();
}

function msDe(fecha: Date, ahora: Date): number {
  exigir(fecha instanceof Date);
  const ms = fecha.getTime();
  // Una fecha inválida da NaN y no cumple ninguna de las dos.
  exigir(ms >= FECHA_MINIMA_MS && ms <= ahora.getTime());
  return ms;
}

const sinMilisegundos = (ms: number): string => `${new Date(ms).toISOString().slice(0, 19)}Z`;

/**
 * `start_time` y `end_time` de X, sin milisegundos y siempre hacia fuera: nunca se deja algo sin pedir. El final
 * va en el segundo siguiente porque no consta si X lo incluye (por verificar); si lo incluye, sobra ese segundo.
 */
function fechasDe({ desdeId, desdeFecha, hastaFecha }: OpcionesLectura, admite: boolean, ahora: Date) {
  if (desdeFecha === undefined && hastaFecha === undefined) return {};
  exigir(admite && desdeId === undefined);
  const desde = desdeFecha === undefined ? undefined : msDe(desdeFecha, ahora);
  const hasta = hastaFecha === undefined ? undefined : msDe(hastaFecha, ahora);
  exigir(desde === undefined || hasta === undefined || desde <= hasta);
  return {
    ...(desde === undefined ? {} : { start_time: sinMilisegundos(desde) }),
    ...(hasta === undefined ? {} : { end_time: sinMilisegundos(hasta + 1_000) }),
  };
}

/** Se cobra todo lo que X entregó, también lo que después se descarta. */
const costoCon = (t: Tarifa, forma: FormaDeLectura) => (cuerpo: unknown): number => {
  // Lo que no se entiende no cuesta cero: al fallar aquí, la reserva se da por gastada entera.
  if (!seSabeCuanto(cuerpo, forma)) throw new ErrorXRespuestaInvalida();
  const { publicaciones, usuarios } = contarRecibidos(cuerpo);
  return publicaciones * t.publicacion + usuarios * t.usuario;
};

async function leerUsuario(
  l: Lector,
  ruta: RutaLectura,
  parametros: Record<string, string>,
  clase: ClaseDeGasto,
  senal?: AbortSignal,
): Promise<unknown> {
  const tarifa = tarifaDe(ruta, l.cuentaPropia, resolverAjustes(l.ajustes));
  const consulta = new URLSearchParams(parametros);
  const costoMicroUsd = costoCon(tarifa, "usuario");
  return leerConGasto(l, { ruta, consulta, peorCasoMicroUsd: tarifa.usuario, clase, costoMicroUsd, senal });
}

export async function quienEntro(l: Lector, senal?: AbortSignal): Promise<CuentaX> {
  const cuenta = leerCuenta(await leerUsuario(l, "/2/users/me", parametrosDeCuenta(), "propio", senal));
  if (cuenta === null) throw new ErrorXRespuestaInvalida();
  return cuenta;
}

/** El perfil de cualquier cuenta: quien lo pide dice contra qué tope va. */
export async function leerPerfilDe(
  l: Lector,
  usuarioId: string,
  clase: ClaseDeGasto,
  senal?: AbortSignal,
): Promise<AutorX> {
  exigir(esId(usuarioId));
  const perfil = leerPerfil(await leerUsuario(l, `/2/users/${usuarioId}`, parametrosDePerfil(), clase, senal));
  if (perfil?.id !== usuarioId) throw new ErrorXRespuestaInvalida();
  return perfil;
}

/** Valida y completa las opciones; de aquí sale todo lo que no cambia entre páginas. */
function preparar(l: Lector, r: Recurso, o: OpcionesLectura) {
  const ajustes: AjustesX = resolverAjustes(l.ajustes);
  const { desdeId, cursor, senal, conAutor = false } = o;
  const { porPagina = POR_PAGINA, topePaginas = ajustes.paginasPorLectura } = o;
  exigir(esId(r.id) && (desdeId === undefined || esId(desdeId)) && (cursor === undefined || esCursor(cursor)));
  // Las cifras son solo de la cuenta propia: `conCifras` marca ese lector y con otro id serían de un tercero.
  exigir(!r.conCifras || l.cuentaPropia?.id === r.id);
  exigir(Number.isInteger(porPagina) && porPagina >= r.minimoPorPagina && porPagina <= r.maximoPorPagina);
  exigir(Number.isInteger(topePaginas) && topePaginas >= 1);
  const fechas = fechasDe(o, r.admiteDesdeFecha, l.dependencias.ahora());

  const tarifa = tarifaDe(r.ruta, l.cuentaPropia, ajustes);
  const parametros = {
    ...r.filtro,
    ...parametrosDeCampos(ajustes.nombres, { conAutor, conCifras: r.conCifras }),
    max_results: String(porPagina),
    ...(desdeId === undefined ? {} : { since_id: desdeId }),
    ...fechas,
  };
  const peorCasoMicroUsd = peorCasoDePagina(tarifa, porPagina, ajustes, conAutor);
  return { parametros, porPagina, peorCasoMicroUsd, costoMicroUsd: costoCon(tarifa, "pagina"), conAutor, cursor, topePaginas, senal };
}

async function leerUnaPagina(l: Lector, r: Recurso, p: ReturnType<typeof preparar>, token: string | undefined) {
  const consulta = new URLSearchParams({
    ...p.parametros,
    ...(token === undefined ? {} : { pagination_token: token }),
  });
  const { peorCasoMicroUsd, costoMicroUsd, senal } = p;
  const peticion = { ruta: r.ruta, consulta, peorCasoMicroUsd, clase: r.clase, costoMicroUsd, senal };
  const cuerpo = await leerConGasto(l, peticion);
  const { conAutor, porPagina: maximo } = p;
  const ahora = l.dependencias.ahora();
  const pagina = leerPagina(cuerpo, { conCifras: r.conCifras, conAutor, maximo, ahora });
  if (!pagina.valida) throw new ErrorXRespuestaInvalida();
  return pagina;
}

function finDe(siguiente: string | null, repetido: boolean, enElTope: boolean): PaginaLeida["fin"] {
  if (siguiente === null) return "x_no_da_mas";
  return enElTope && !repetido ? "tope_de_paginas" : "sigue";
}

async function* paginar(l: Lector, r: Recurso, o: OpcionesLectura): AsyncGenerator<PaginaLeida, void> {
  const p = preparar(l, r, o);
  const vistos = new Set<string>(p.cursor === undefined ? [] : [p.cursor]);
  let token = p.cursor;
  for (let numero = 1; ; numero += 1) {
    if (numero > 1 && r.pausaMs > 0) await esperar(l.dependencias, r.pausaMs, p.senal);
    const pagina = await leerUnaPagina(l, r, p, token);
    const { publicaciones, descartadas, erroresParciales, masNueva, idsFuturos, siguienteToken: siguiente } = pagina;
    const repetido = siguiente !== null && vistos.has(siguiente);
    const fin = finDe(siguiente, repetido, numero >= p.topePaginas);
    yield Object.freeze({ publicaciones, descartadas, erroresParciales, masNueva, idsFuturos, siguiente, fin });
    // La página ya se pagó: se entrega antes de cortar el bucle de X.
    if (repetido) throw new ErrorXPaginacionRepetida();
    if (siguiente === null || fin !== "sigue") return;
    vistos.add(siguiente);
    token = siguiente;
  }
}

const cronologia = (id: string, ruta: RutaLectura, conCifras: boolean, clase: ClaseDeGasto): Recurso => ({
  id,
  ruta,
  conCifras,
  admiteDesdeFecha: true,
  clase,
  filtro: {},
  minimoPorPagina: PAGINA_DE_CRONOLOGIA.minimo,
  maximoPorPagina: PAGINA_DE_CRONOLOGIA.maximo,
  pausaMs: 0,
});

export function publicacionesPropias(
  l: Lector,
  usuarioId: string,
  o: OpcionesLectura = {},
): AsyncGenerator<PaginaLeida, void> {
  return paginar(l, cronologia(usuarioId, `/2/users/${usuarioId}/tweets`, true, "propio"), o);
}

export function menciones(l: Lector, usuarioId: string, o: OpcionesLectura = {}): AsyncGenerator<PaginaLeida, void> {
  return paginar(l, cronologia(usuarioId, `/2/users/${usuarioId}/mentions`, false, "menciones"), o);
}

export function conversacion(
  l: Lector,
  id: string,
  alcance: AlcanceConversacion,
  clase: ClaseDeGasto,
  o: OpcionesLectura = {},
): AsyncGenerator<PaginaLeida, void> {
  const completa = alcance === "completa";
  const recurso: Recurso = {
    id,
    ruta: completa ? "/2/tweets/search/all" : "/2/tweets/search/recent",
    filtro: { query: `conversation_id:${id}` },
    minimoPorPagina: 10,
    maximoPorPagina: completa ? 500 : 100,
    conCifras: false,
    admiteDesdeFecha: false,
    clase,
    pausaMs: completa ? PAUSA_ARCHIVO_COMPLETO_MS : 0,
  };
  return paginar(l, recurso, o);
}
