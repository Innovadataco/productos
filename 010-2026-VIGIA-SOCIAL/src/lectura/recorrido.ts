/**
 * Marca, cursor y reanudación de una fuente. X entrega de la más nueva a la más vieja, así que la marca solo
 * avanza cuando el recorrido termina: antes, lo que queda por debajo se perdería.
 */
import { ErrorMostrable } from "@/errores";
import { ErrorXRespuestaInvalida } from "@/x/errores";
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
const MINUTO_MS = 60_000;

export const estadoInicial = (fuente: Fuente): EstadoFuente => ({
  fuente,
  marca: null,
  marcaEn: null,
  recorrido: null,
  vueltas: 0,
  descartadas: 0,
  apartadas: 0,
  posibleHueco: false,
  dudosoHasta: null,
  historiaParcial: false,
});

/** Sin marca ni fecha hasta la que se esté al día: es la primera lectura de la fuente. */
const esPrimera = (e: EstadoFuente): boolean => e.marca === null && e.marcaEn === null;
const esHistoria = (e: EstadoFuente): boolean => e.fuente === "propias" && esPrimera(e);

/** Las menciones viven en una ventana: si hace más que eso que no se está al día, algo pudo quedar fuera. */
const seQuedoAtras = (e: EstadoFuente, ahora: Date, a: AjustesLectura): boolean =>
  e.fuente === "menciones" && e.marcaEn !== null && e.marcaEn < inicioDeVentana(ahora, a);

function desdeDonde(e: EstadoFuente, ahora: Date, a: AjustesRecorrido): Desde {
  if (e.marca !== null && !seQuedoAtras(e, ahora, a)) return { tipo: "id", id: e.marca };
  if (e.fuente === "menciones") return { tipo: "fecha", fecha: inicioDeVentana(ahora, a) };
  // Sin presupuesto para la historia, solo lo nuevo. Desde un minuto antes: X puede rechazar un `start_time`
  // igual a ahora, por no ser anterior al final que pone por omisión (por verificar).
  const sinMarca = e.marcaEn ?? (a.maximoPrimeraLectura === 0 ? new Date(ahora.getTime() - MINUTO_MS) : INICIO_HISTORIA);
  return { tipo: "fecha", fecha: sinMarca };
}

function nuevoRecorrido(e: EstadoFuente, ahora: Date, a: AjustesRecorrido, porPagina: number): Recorrido {
  const desde = desdeDonde(e, ahora, a);
  return { desde, porPagina, cursor: null, candidata: null, recibidas: 0, iniciadoEn: ahora };
}

/**
 * Con cursor se sigue donde iba, con los mismos parámetros. Sin él se arma desde la marca.
 * Si queda sin `recorrido`, no hay que llamar a X.
 */
export function iniciarOReanudar(e: EstadoFuente, ahora: Date, a: AjustesRecorrido): EstadoFuente {
  if (e.recorrido !== null && e.recorrido.cursor !== null) return e;
  // Tras tirar un cursor, páginas grandes: hay que terminar sin depender de otro entre una lectura y otra.
  // La pequeña solo queda guardada tras una página que no se entendió, y se conserva hasta terminar.
  const pequena = e.recorrido?.porPagina === a.porPaginaSondeo;
  const grande = esPrimera(e) || e.vueltas > 0 ? a.porPaginaHistoria : a.porPagina;
  const porPagina = pequena ? a.porPaginaSondeo : grande;
  // Sin cursor solo queda un recorrido en la historia reiniciada: lo ya recibido sigue contando.
  const recibidas = e.recorrido?.recibidas ?? 0;
  if (esHistoria(e) && recibidas >= a.maximoPrimeraLectura) {
    // No queda historia que pagar: desde aquí solo lo nuevo, y se dice que es parcial.
    return { ...e, marcaEn: e.recorrido?.iniciadoEn ?? ahora, recorrido: null, historiaParcial: true };
  }
  return {
    ...e,
    recorrido: { ...nuevoRecorrido(e, ahora, a, porPagina), recibidas },
    posibleHueco: e.posibleHueco || seQuedoAtras(e, ahora, a),
  };
}

/** La petición del sondeo. No se guarda: el recorrido a medias, si lo hay, queda intacto. */
export const iniciarSondeo = (e: EstadoFuente, ahora: Date, a: AjustesRecorrido): Recorrido =>
  nuevoRecorrido(e, ahora, a, a.porPaginaSondeo);

export function opcionesDe({ desde, cursor, porPagina }: Recorrido): OpcionesLectura {
  const corte = desde.tipo === "id" ? { desdeId: desde.id } : { desdeFecha: desde.fecha };
  return { ...corte, porPagina, ...(cursor === null ? {} : { cursor }) };
}

/** Toda página pasa por aquí, también la del sondeo. */
export function resumirPagina(p: PaginaLeida, fuente: Fuente, ahora: Date, a: AjustesLectura): ResumenPagina {
  const { publicaciones, descartadas, masNueva, siguiente, fin } = p;
  const inicio = inicioDeVentana(ahora, a);
  // Por fecha de ahora, que es con la que se filtra; el margen cubre lo que tarda en procesarse.
  const limite = new Date(inicio.getTime() - a.margenVentanaMin * MINUTO_MS);
  const conVentana = fuente === "menciones";
  return {
    recibidas: publicaciones.length + descartadas,
    descartadas,
    masNueva,
    siguiente,
    fin,
    todaFueraDeVentana: conVentana && publicaciones.length > 0 && publicaciones.every((u) => u.creadaEn < inicio),
    algunaFueraDeVentana: conVentana && publicaciones.some((u) => u.creadaEn < limite),
    // Una sola descartada se salta; varias sin ninguna legible apuntan a que se está leyendo mal.
    ilegible: publicaciones.length === 0 && descartadas >= 2,
  };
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

/**
 * Se llama con cada página, en la misma transacción que la guarda. El sondeo no mueve nada.
 * Una ilegible sin cursor no avanza: lanza. Detrás de un cursor avanza y avisa, para no atascar la fuente; quien
 * la guarda debe lanzar después.
 */
export function trasPagina(
  e: EstadoFuente,
  p: ResumenPagina,
  a: AjustesRecorrido,
  modo: Modo = "normal",
): EstadoFuente {
  const sinCursor = (e.recorrido?.cursor ?? null) === null;
  if (p.ilegible && (modo === "sondeo" || sinCursor)) throw new ErrorXRespuestaInvalida();
  if (modo === "sondeo") return e;
  if (e.recorrido === null) throw new ErrorMostrable("No hay un recorrido en curso.");
  const recorrido: Recorrido = {
    ...e.recorrido,
    cursor: p.siguiente,
    // La primera página que la traiga: si la primera llega vacía, es la siguiente.
    candidata: e.recorrido.candidata ?? p.masNueva,
    recibidas: e.recorrido.recibidas + p.recibidas,
  };
  const saltada = p.ilegible && e.fuente === "menciones";
  const avanzado = {
    ...e,
    recorrido,
    descartadas: e.descartadas + p.descartadas,
    posibleHueco: e.posibleHueco || p.algunaFueraDeVentana || saltada,
    // Va detrás de otra ya pedida: nada de lo suyo es posterior al inicio del recorrido.
    dudosoHasta: saltada ? recorrido.iniciadoEn : e.dudosoHasta,
    historiaParcial: e.historiaParcial || (p.ilegible && e.fuente === "propias"),
  };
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
