/**
 * Las lecturas de X que hace el conector, página por página. Todo argumento se valida antes de reservar:
 * lo que no vale no gasta ni sale. Las cifras solo se piden y se leen en las publicaciones propias.
 */
import { tarifaDe, type Tarifa } from "./contador";
import { ErrorXCancelado, ErrorXConfiguracion, ErrorXPaginacionRepetida, ErrorXRespuestaInvalida } from "./errores";
import {
  contarRecibidos,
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
import { leerConGasto, type Lector } from "./lectura";
import { resolverAjustes, type AjustesX } from "./parametros";
import type { DependenciasX, RutaLectura } from "./transporte";

export type AlcanceConversacion = "reciente" | "completa";

export interface OpcionesLectura {
  readonly desdeId?: string;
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
  readonly pausaMs: number;
}

const ID = /^[0-9]{1,19}$/;
const POR_PAGINA = 100;
// X admite una búsqueda por segundo en el archivo completo.
const PAUSA_ARCHIVO_COMPLETO_MS = 1_000;

function exigir(condicion: boolean): void {
  if (!condicion) throw new ErrorXConfiguracion();
}

const esId = (valor: unknown): boolean => typeof valor === "string" && ID.test(valor);

/** Se cobra todo lo que X entregó, también lo que después se descarta. */
const costoCon = (t: Tarifa) => (cuerpo: unknown): number => {
  const { publicaciones, usuarios } = contarRecibidos(cuerpo);
  return publicaciones * t.publicacion + usuarios * t.usuario;
};

async function leerUsuario(
  l: Lector,
  ruta: RutaLectura,
  parametros: Record<string, string>,
  senal?: AbortSignal,
): Promise<unknown> {
  const tarifa = tarifaDe(ruta, l.cuentaPropia, resolverAjustes(l.ajustes));
  const consulta = new URLSearchParams(parametros);
  return leerConGasto(l, { ruta, consulta, peorCasoMicroUsd: tarifa.usuario, costoMicroUsd: costoCon(tarifa), senal });
}

export async function quienEntro(l: Lector, senal?: AbortSignal): Promise<CuentaX> {
  const cuenta = leerCuenta(await leerUsuario(l, "/2/users/me", parametrosDeCuenta(), senal));
  if (cuenta === null) throw new ErrorXRespuestaInvalida();
  return cuenta;
}

export async function leerPerfilDe(l: Lector, usuarioId: string, senal?: AbortSignal): Promise<AutorX> {
  exigir(esId(usuarioId));
  const perfil = leerPerfil(await leerUsuario(l, `/2/users/${usuarioId}`, parametrosDePerfil(), senal));
  if (perfil?.id !== usuarioId) throw new ErrorXRespuestaInvalida();
  return perfil;
}

/** Valida y completa las opciones; de aquí sale todo lo que no cambia entre páginas. */
function preparar(l: Lector, r: Recurso, o: OpcionesLectura) {
  const ajustes: AjustesX = resolverAjustes(l.ajustes);
  const { desdeId, cursor, senal, conAutor = false } = o;
  const { porPagina = POR_PAGINA, topePaginas = ajustes.paginasPorLectura } = o;
  exigir(esId(r.id) && (desdeId === undefined || esId(desdeId)) && cursor !== "");
  exigir(Number.isInteger(porPagina) && porPagina >= r.minimoPorPagina && porPagina <= r.maximoPorPagina);
  exigir(Number.isInteger(topePaginas) && topePaginas >= 1);

  const tarifa = tarifaDe(r.ruta, l.cuentaPropia, ajustes);
  // Con el juego «post» `author_id` es una expansión: pueden llegar usuarios aunque no se pidan autores.
  const porUsuario = conAutor || ajustes.nombres === "post" ? tarifa.usuario : 0;
  const parametros = {
    ...r.filtro,
    ...parametrosDeCampos(ajustes.nombres, { conAutor, conCifras: r.conCifras }),
    max_results: String(porPagina),
    ...(desdeId === undefined ? {} : { since_id: desdeId }),
  };
  const peorCasoMicroUsd = porPagina * (tarifa.publicacion + porUsuario);
  return { parametros, peorCasoMicroUsd, costoMicroUsd: costoCon(tarifa), cursor, topePaginas, senal };
}

async function leerUnaPagina(l: Lector, r: Recurso, p: ReturnType<typeof preparar>, token: string | undefined) {
  const consulta = new URLSearchParams({
    ...p.parametros,
    ...(token === undefined ? {} : { pagination_token: token }),
  });
  const { peorCasoMicroUsd, costoMicroUsd, senal } = p;
  const cuerpo = await leerConGasto(l, { ruta: r.ruta, consulta, peorCasoMicroUsd, costoMicroUsd, senal });
  const pagina = leerPagina(cuerpo, { conCifras: r.conCifras });
  if (!pagina.valida) throw new ErrorXRespuestaInvalida();
  return pagina;
}

async function pausar(d: DependenciasX, ms: number, senal?: AbortSignal): Promise<void> {
  if (senal?.aborted) throw new ErrorXCancelado();
  try {
    await d.esperar(ms, senal);
  } catch (error) {
    if (senal?.aborted) throw new ErrorXCancelado();
    throw error;
  }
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
    if (numero > 1 && r.pausaMs > 0) await pausar(l.dependencias, r.pausaMs, p.senal);
    const pagina = await leerUnaPagina(l, r, p, token);
    const { publicaciones, descartadas, erroresParciales, siguienteToken: siguiente } = pagina;
    const repetido = siguiente !== null && vistos.has(siguiente);
    const fin = finDe(siguiente, repetido, numero >= p.topePaginas);
    yield Object.freeze({ publicaciones, descartadas, erroresParciales, siguiente, fin });
    // La página ya se pagó: se entrega antes de cortar el bucle de X.
    if (repetido) throw new ErrorXPaginacionRepetida();
    if (siguiente === null || fin !== "sigue") return;
    vistos.add(siguiente);
    token = siguiente;
  }
}

const cronologia = (id: string, ruta: RutaLectura, conCifras: boolean): Recurso => ({
  id,
  ruta,
  conCifras,
  filtro: {},
  minimoPorPagina: 5,
  maximoPorPagina: 100,
  pausaMs: 0,
});

export function publicacionesPropias(
  l: Lector,
  usuarioId: string,
  o: OpcionesLectura = {},
): AsyncGenerator<PaginaLeida, void> {
  return paginar(l, cronologia(usuarioId, `/2/users/${usuarioId}/tweets`, true), o);
}

export function menciones(l: Lector, usuarioId: string, o: OpcionesLectura = {}): AsyncGenerator<PaginaLeida, void> {
  return paginar(l, cronologia(usuarioId, `/2/users/${usuarioId}/mentions`, false), o);
}

export function conversacion(
  l: Lector,
  id: string,
  alcance: AlcanceConversacion,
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
    pausaMs: completa ? PAUSA_ARCHIVO_COMPLETO_MS : 0,
  };
  return paginar(l, recurso, o);
}
