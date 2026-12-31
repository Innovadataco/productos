/**
 * Marca, cursor y reanudación de una fuente. X entrega de la más nueva a la más vieja, así que la marca solo
 * avanza cuando el recorrido termina: antes, lo que queda por debajo se perdería.
 */
import { ErrorMostrable } from "@/errores";
import type { OpcionesLectura, PaginaLeida } from "@/x/leer";
import type {
  AjustesLectura,
  AjustesRecorrido,
  Desde,
  EstadoFuente,
  Fuente,
  Modo,
  Recorrido,
  ResumenPagina,
} from "./tipos";
import { inicioDeVentana } from "./ventana";

// El `start_time` más antiguo que X admite: desde aquí es «toda la historia».
const INICIO_HISTORIA = new Date("2010-11-06T00:00:00.000Z");

export const estadoInicial = (fuente: Fuente): EstadoFuente => ({
  fuente,
  marca: null,
  marcaEn: null,
  recorrido: null,
  vueltas: 0,
  descartadas: 0,
  posibleHueco: false,
  historiaParcial: false,
});

const esHistoria = (e: EstadoFuente): boolean => e.fuente === "propias" && e.marca === null;

/** Las menciones viven en una ventana: si hace más que eso que no se está al día, algo pudo quedar fuera. */
const seQuedoAtras = (e: EstadoFuente, ahora: Date, a: AjustesLectura): boolean =>
  e.fuente === "menciones" && e.marcaEn !== null && e.marcaEn < inicioDeVentana(ahora, a);

function desdeDonde(e: EstadoFuente, ahora: Date, a: AjustesLectura): Desde {
  if (e.marca !== null && !seQuedoAtras(e, ahora, a)) return { tipo: "id", id: e.marca };
  return { tipo: "fecha", fecha: e.fuente === "menciones" ? inicioDeVentana(ahora, a) : INICIO_HISTORIA };
}

function nuevoRecorrido(e: EstadoFuente, ahora: Date, a: AjustesLectura, porPagina: number): Recorrido {
  const desde = desdeDonde(e, ahora, a);
  return { desde, porPagina, cursor: null, candidata: null, recibidas: 0, iniciadoEn: ahora };
}

/** Con cursor se sigue donde iba, con los mismos parámetros. Sin él se arma desde la marca. */
export function iniciarOReanudar(e: EstadoFuente, ahora: Date, a: AjustesLectura): EstadoFuente {
  if (e.recorrido !== null && e.recorrido.cursor !== null) return e;
  const porPagina = e.marca === null ? a.porPaginaHistoria : a.porPagina;
  // Sin cursor solo queda un recorrido en la historia reiniciada: lo ya recibido sigue contando.
  const recibidas = e.recorrido?.recibidas ?? 0;
  return {
    ...e,
    recorrido: { ...nuevoRecorrido(e, ahora, a, porPagina), recibidas },
    posibleHueco: e.posibleHueco || seQuedoAtras(e, ahora, a),
  };
}

/** La petición del sondeo. No se guarda: el recorrido a medias, si lo hay, queda intacto. */
export const iniciarSondeo = (e: EstadoFuente, ahora: Date, a: AjustesLectura): Recorrido =>
  nuevoRecorrido(e, ahora, a, a.porPaginaSondeo);

export function opcionesDe({ desde, cursor, porPagina }: Recorrido): OpcionesLectura {
  const corte = desde.tipo === "id" ? { desdeId: desde.id } : { desdeFecha: desde.fecha };
  return { ...corte, porPagina, ...(cursor === null ? {} : { cursor }) };
}

export function resumirPagina(
  p: PaginaLeida,
  fuente: Fuente,
  ahora: Date,
  a: AjustesLectura,
): ResumenPagina {
  const { publicaciones, descartadas, masNueva, siguiente, fin } = p;
  const inicio = inicioDeVentana(ahora, a);
  const todaFueraDeVentana =
    fuente === "menciones" && publicaciones.length > 0 && publicaciones.every((u) => u.creadaEn < inicio);
  return { recibidas: publicaciones.length + descartadas, descartadas, masNueva, siguiente, fin, todaFueraDeVentana };
}

/** Los ids de X no caben en un número de JavaScript y como texto se ordenan mal. Nunca retrocede. */
function laMasNueva(marca: string | null, candidata: string | null): string | null {
  if (marca === null || candidata === null) return marca ?? candidata;
  return BigInt(candidata) > BigInt(marca) ? candidata : marca;
}

function terminar(e: EstadoFuente, r: Recorrido, huboCorte: boolean, a: AjustesRecorrido): EstadoFuente {
  return {
    ...e,
    marca: laMasNueva(e.marca, r.candidata),
    marcaEn: r.iniciadoEn,
    recorrido: null,
    vueltas: 0,
    posibleHueco: e.posibleHueco || (e.fuente === "menciones" && r.recibidas >= a.maximoMenciones),
    historiaParcial: e.historiaParcial || huboCorte,
  };
}

/** Se llama con cada página, en la misma transacción que la guarda. El sondeo no mueve nada. */
export function trasPagina(
  e: EstadoFuente,
  p: ResumenPagina,
  a: AjustesRecorrido,
  modo: Modo = "normal",
): EstadoFuente {
  if (modo === "sondeo") return e;
  if (e.recorrido === null) throw new ErrorMostrable("No hay un recorrido en curso.");
  const recorrido: Recorrido = {
    ...e.recorrido,
    cursor: p.siguiente,
    // La primera página que la traiga: si la primera llega vacía, es la siguiente.
    candidata: e.recorrido.candidata ?? p.masNueva,
    recibidas: e.recorrido.recibidas + p.recibidas,
  };
  const avanzado = { ...e, recorrido, descartadas: e.descartadas + p.descartadas };
  const enElMaximo = esHistoria(e) && recorrido.recibidas >= a.maximoPrimeraLectura;
  if (p.fin !== "x_no_da_mas" && !enElMaximo && !p.todaFueraDeVentana) return avanzado;
  return terminar(avanzado, recorrido, enElMaximo && p.siguiente !== null, a);
}

/** El cursor venció o X repitió la página: se tira y se vuelve a la marca. */
export function trasCursorInservible(e: EstadoFuente): EstadoFuente {
  const r = e.recorrido;
  const recorrido = r !== null && esHistoria(e) ? { ...r, cursor: null, candidata: null } : null;
  return { ...e, recorrido, vueltas: e.vueltas + 1 };
}

export const cuentaComoFalla = (e: EstadoFuente, a: AjustesLectura): boolean => e.vueltas >= a.vueltasParaFalla;
