/**
 * La lectura de una fuente. Cada página se guarda, con su avance, antes de pedir la siguiente: si el proceso
 * muere, se sigue desde lo guardado y se vuelve a pagar la página que no se alcanzó a guardar. Un cursor que X
 * deja de aceptar obliga a volver a la marca y pagar otra vez desde ahí.
 */
import type { DepsCiclo, ModoLectura } from "@/gasto/ciclo";
import type { ContadorGasto } from "@/x/contador";
import {
  ErrorXPaginacionRepetida,
  ErrorXPeticionRechazada,
  ErrorXRespuestaInvalida,
  ErrorXTokenNoAceptado,
} from "@/x/errores";
import { menciones, publicacionesPropias, type PaginaLeida } from "@/x/leer";
import type { Lector } from "@/x/lectura";
import type { AjustesX } from "@/x/parametros";
import type { DependenciasX } from "@/x/transporte";
import { armarLote, type DepsLote } from "./armar-lote";
import type { PermisoVigente, PiezaPermiso } from "./permiso";
import { maximoDePrimeraLectura } from "./presupuesto";
import {
  cuentaComoFalla,
  iniciarOReanudar,
  iniciarSondeo,
  opcionesDe,
  resumirPagina,
  trasCursorInservible,
  trasPagina,
} from "./recorrido";
import type { AjustesRecorrido, EstadoFuente, Fuente, Recorrido } from "./tipos";
import { vigilarVacias } from "./vacia-dudosa";

export interface ConexionX {
  readonly dependencias: DependenciasX;
  readonly ajustes?: Partial<AjustesX>;
  readonly senal?: AbortSignal;
}

/** El permiso durante un ciclo: se renueva como mucho una vez. */
export interface SesionPermiso {
  vigente(): PermisoVigente;
  renovar(): Promise<boolean>;
}

export function crearSesion(pieza: PiezaPermiso, inicial: PermisoVigente, senal?: AbortSignal): SesionPermiso {
  let actual = inicial;
  let renovada = false;
  return {
    vigente: () => actual,
    async renovar() {
      if (renovada) return false;
      renovada = true;
      const nuevo = await pieza.renovar(actual.version, senal);
      actual = nuevo ?? actual;
      return nuevo !== null;
    },
  };
}

export interface DepsFuente extends DepsLote {
  readonly registro: DepsCiclo["registro"];
  readonly turnoId: string;
  readonly sesion: SesionPermiso;
  readonly x: ConexionX;
  readonly ahora: () => Date;
}

/** Las que hacen falta para terminar en esta llamada, con holgura por las páginas incompletas. */
function paginasParaTerminar(e: EstadoFuente, r: Recorrido, a: AjustesRecorrido): number {
  const historia = e.fuente === "propias" && e.marca === null;
  const quedan = e.fuente === "menciones" ? a.maximoMenciones : a.maximoPrimeraLectura - (historia ? r.recibidas : 0);
  return Math.ceil(Math.max(quedan, 0) / r.porPagina) + 2;
}

interface Pedido {
  readonly fuente: Fuente;
  readonly recorrido: Recorrido;
  readonly modo: ModoLectura;
  readonly contador: ContadorGasto;
  readonly topePaginas?: number;
}

/** Con el permiso vigente; `cambios` pisa los ajustes del conector en esta lectura. */
export function crearLector(d: DepsFuente, contador: ContadorGasto, cambios: Partial<AjustesX> = {}): Lector {
  const { token, cuenta } = d.sesion.vigente();
  const { dependencias, ajustes } = d.x;
  return { token, contador, dependencias, registro: d.registro, cuentaPropia: cuenta, ajustes: { ...ajustes, ...cambios } };
}

/** Ante un token rechazado renueva y repite `accion` una vez. */
export async function conRenovacion<T>(sesion: SesionPermiso, accion: () => Promise<T>): Promise<T> {
  try {
    return await accion();
  } catch (error) {
    if (!(error instanceof ErrorXTokenNoAceptado) || !(await sesion.renovar())) throw error;
    return accion();
  }
}

function pedir(d: DepsFuente, { fuente, recorrido: r, modo, contador, topePaginas }: Pedido) {
  // El sondeo es una sola reserva: ni reintentos ni segunda página.
  const sondeo = modo === "sondeo";
  const lector = crearLector(d, contador, sondeo ? { intentos: 1 } : {});
  const opciones = { ...opcionesDe(r), senal: d.x.senal, topePaginas: sondeo ? 1 : topePaginas };
  return (fuente === "menciones" ? menciones : publicacionesPropias)(lector, d.sesion.vigente().cuenta.id, opciones);
}

/** Guarda la página con su avance y, en la misma transacción, cuántas se apartaron. */
async function guardarPagina(
  d: DepsFuente,
  estado: EstadoFuente,
  pagina: PaginaLeida,
  ahora: Date,
  modo: ModoLectura,
): Promise<EstadoFuente> {
  const contexto = { fuente: estado.fuente, cuentaId: d.sesion.vigente().cuenta.id, ahora };
  const { apartadas, ...lote } = await armarLote(d, contexto, pagina.publicaciones);
  // El sondeo no avanza: la lectura normal las vuelve a ver y ahí se cuentan.
  const cuantas = modo === "normal" ? apartadas.length : 0;
  const final = { ...estado, apartadas: estado.apartadas + cuantas };
  await d.almacen.guardarPagina(d.turnoId, { ...lote, estado: final });
  if (cuantas > 0) d.registro.error("publicaciones apartadas", { fuente: estado.fuente, motivo: [...new Set(apartadas)].join(","), cuantas });
  return final;
}

/** El id no se anota: es de una publicación ajena y no hace falta para revisar. */
function anotarIdsFuturos(d: DepsFuente, fuente: Fuente, cuantas: number): void {
  if (cuantas > 0) d.registro.error("ids con fecha futura", { fuente, motivo: "id_futuro", cuantas });
}

const esCursorInservible = (error: unknown, e: EstadoFuente): boolean =>
  error instanceof ErrorXPaginacionRepetida ||
  (error instanceof ErrorXPeticionRechazada && (e.recorrido?.cursor ?? null) !== null);

/** `false`: no se llegó a leer; queda para la vuelta siguiente. */
async function tirarCursor(d: DepsFuente, e: EstadoFuente, a: AjustesRecorrido): Promise<boolean> {
  const estado = trasCursorInservible(e);
  await d.almacen.guardarPagina(d.turnoId, { estado, nuevas: [], cifras: [] });
  // La página repetida ya se cobró y X no la marca como falla: hay que hacerlo aquí para llegar a la pausa.
  if (cuentaComoFalla(estado, a)) throw new ErrorXRespuestaInvalida();
  return false;
}

/** Ya en la página pequeña, otra que no se entiende tras el mismo recorrido deja la fuente sin salida. */
const sinSalida = (e: EstadoFuente, pedido: Recorrido, a: AjustesRecorrido): boolean =>
  pedido.porPagina === a.porPaginaSondeo && (e.recorrido?.cursor ?? null) !== null;

/** Se tira el cursor y se avisa del posible hueco. Quien llama relanza: la página se pagó y cuenta como falla. */
async function abandonarCursor(d: DepsFuente, e: EstadoFuente): Promise<void> {
  const estado = { ...trasCursorInservible(e), posibleHueco: true, dudosoHasta: e.recorrido?.iniciadoEn ?? e.dudosoHasta };
  await d.almacen.guardarPagina(d.turnoId, { estado, nuevas: [], cifras: [] });
}

/**
 * Lo que no se entiende se da por gastado entero, contra el freno del día. Volver a pedirlo del mismo tamaño lo
 * gastaría otra vez cada día: el recorrido sigue con la página más pequeña.
 */
async function achicar(d: DepsFuente, e: EstadoFuente): Promise<void> {
  if (e.recorrido === null) return;
  const estado = { ...e, recorrido: { ...e.recorrido, porPagina: d.ajustes.porPaginaSondeo } };
  await d.almacen.guardarPagina(d.turnoId, { estado, nuevas: [], cifras: [] });
}

async function recorrer(d: DepsFuente, fuente: Fuente, modo: ModoLectura, contador: ContadorGasto): Promise<boolean> {
  const { cuenta } = d.sesion.vigente();
  const maximoPrimeraLectura = maximoDePrimeraLectura(cuenta, d.ajustes, d.x.ajustes);
  const a: AjustesRecorrido = { ...d.ajustes, maximoPrimeraLectura };
  const guardado = await d.almacen.leerEstado(fuente);
  let estado = modo === "sondeo" ? guardado : iniciarOReanudar(guardado, d.ahora(), a);
  const recorrido = modo === "sondeo" ? iniciarSondeo(guardado, d.ahora(), a) : estado.recorrido;
  if (recorrido === null) {
    await d.almacen.guardarPagina(d.turnoId, { estado, nuevas: [], cifras: [] });
    return true;
  }
  // Con un cursor ya tirado, se intenta terminar ahora en vez de repartirlo entre lecturas.
  const topePaginas = estado.vueltas > 0 ? paginasParaTerminar(estado, recorrido, a) : undefined;
  // Lo que se lanza por una página ya guardada no es por no haberla entendido.
  let guardada = false;
  const vacias = vigilarVacias(contador);
  try {
    for await (const pagina of pedir(d, { fuente, recorrido, modo, contador: vacias.contador, topePaginas })) {
      anotarIdsFuturos(d, fuente, pagina.idsFuturos);
      vacias.exigirEntendida(pagina);
      const ahora = d.ahora();
      const resumen = resumirPagina(pagina, fuente, ahora, a);
      estado = trasPagina(estado, resumen, a, modo);
      estado = await guardarPagina(d, estado, pagina, ahora, modo);
      guardada = resumen.ilegible;
      // Ya guardado el avance, cuenta como falla: se pagó por algo que no se pudo leer.
      if (resumen.ilegible) throw new ErrorXRespuestaInvalida();
      // Terminado por el máximo o la ventana, aunque X tenga más: no se pide.
      if (modo === "normal" && estado.recorrido === null) return true;
    }
  } catch (error) {
    if (modo === "normal" && !guardada && error instanceof ErrorXRespuestaInvalida) {
      await (sinSalida(estado, recorrido, a) ? abandonarCursor(d, estado) : achicar(d, estado));
    }
    if (modo === "sondeo" || !esCursorInservible(error, estado)) throw error;
    return tirarCursor(d, estado, a);
  }
  // Varias vueltas y sigue sin terminar: las fallas tienen que ser seguidas para que llegue la pausa.
  if (modo === "normal" && estado.recorrido !== null && cuentaComoFalla(estado, a)) {
    throw new ErrorXRespuestaInvalida();
  }
  return true;
}

/**
 * Ante un token rechazado renueva y reintenta una vez. El sondeo renueva pero no reintenta, porque solo tiene
 * una reserva: el siguiente ciclo ya usa el permiso nuevo.
 */
export async function leerFuente(
  d: DepsFuente,
  fuente: Fuente,
  modo: ModoLectura,
  contador: ContadorGasto,
): Promise<boolean> {
  try {
    return await recorrer(d, fuente, modo, contador);
  } catch (error) {
    if (!(error instanceof ErrorXTokenNoAceptado)) throw error;
    const renovado = await d.sesion.renovar();
    if (modo === "sondeo" || !renovado) throw error;
    return recorrer(d, fuente, modo, contador);
  }
}
