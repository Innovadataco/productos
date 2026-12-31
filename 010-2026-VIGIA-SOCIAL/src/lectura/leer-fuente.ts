/**
 * La lectura de una fuente. Cada página se guarda, con su avance, antes de pedir la siguiente: si el proceso
 * muere, se sigue desde lo guardado y como mucho se vuelve a pagar una página.
 */
import type { ModoLectura } from "@/gasto/ciclo";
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
  readonly turnoId: string;
  readonly sesion: SesionPermiso;
  readonly x: ConexionX;
  readonly ahora: () => Date;
}

function pedir(d: DepsFuente, fuente: Fuente, r: Recorrido, modo: ModoLectura, contador: ContadorGasto) {
  const { token, cuenta } = d.sesion.vigente();
  const { dependencias, ajustes, senal } = d.x;
  // El sondeo es una sola reserva: ni reintentos ni segunda página.
  const sondeo = modo === "sondeo";
  const lector: Lector = {
    token,
    contador,
    dependencias,
    cuentaPropia: cuenta,
    ajustes: sondeo ? { ...ajustes, intentos: 1 } : ajustes,
  };
  const opciones = { ...opcionesDe(r), senal, ...(sondeo ? { topePaginas: 1 } : {}) };
  return (fuente === "menciones" ? menciones : publicacionesPropias)(lector, cuenta.id, opciones);
}

async function guardarPagina(
  d: DepsFuente,
  estado: EstadoFuente,
  pagina: PaginaLeida,
  ahora: Date,
): Promise<void> {
  const contexto = { fuente: estado.fuente, cuentaId: d.sesion.vigente().cuenta.id, ahora };
  const lote = await armarLote(d, contexto, pagina.publicaciones);
  await d.almacen.guardarPagina(d.turnoId, { ...lote, estado });
}

const esCursorInservible = (error: unknown, e: EstadoFuente): boolean =>
  error instanceof ErrorXPaginacionRepetida ||
  (error instanceof ErrorXPeticionRechazada && (e.recorrido?.cursor ?? null) !== null);

async function tirarCursor(d: DepsFuente, e: EstadoFuente, a: AjustesRecorrido): Promise<void> {
  const estado = trasCursorInservible(e);
  await d.almacen.guardarPagina(d.turnoId, { estado, nuevas: [], cifras: [] });
  // La página repetida ya se cobró y X no la marca como falla: hay que hacerlo aquí para llegar a la pausa.
  if (cuentaComoFalla(estado, a)) throw new ErrorXRespuestaInvalida();
}

async function recorrer(d: DepsFuente, fuente: Fuente, modo: ModoLectura, contador: ContadorGasto): Promise<void> {
  const { cuenta } = d.sesion.vigente();
  const maximoPrimeraLectura = maximoDePrimeraLectura(cuenta, d.ajustes, d.x.ajustes);
  const a: AjustesRecorrido = { ...d.ajustes, maximoPrimeraLectura };
  const guardado = await d.almacen.leerEstado(fuente);
  let estado = modo === "sondeo" ? guardado : iniciarOReanudar(guardado, d.ahora(), a);
  const recorrido = modo === "sondeo" ? iniciarSondeo(guardado, d.ahora(), a) : estado.recorrido;
  if (recorrido === null) return d.almacen.guardarPagina(d.turnoId, { estado, nuevas: [], cifras: [] });
  try {
    for await (const pagina of pedir(d, fuente, recorrido, modo, contador)) {
      const ahora = d.ahora();
      estado = trasPagina(estado, resumirPagina(pagina, fuente, ahora, a), a, modo);
      await guardarPagina(d, estado, pagina, ahora);
      // Terminado por el máximo o la ventana, aunque X tenga más: no se pide.
      if (modo === "normal" && estado.recorrido === null) return;
    }
  } catch (error) {
    if (modo === "sondeo" || !esCursorInservible(error, estado)) throw error;
    await tirarCursor(d, estado, a);
  }
}

/** Ante un token rechazado renueva y reintenta una vez; el sondeo no, porque solo tiene una reserva. */
export async function leerFuente(
  d: DepsFuente,
  fuente: Fuente,
  modo: ModoLectura,
  contador: ContadorGasto,
): Promise<void> {
  try {
    await recorrer(d, fuente, modo, contador);
  } catch (error) {
    const renovable = modo === "normal" && error instanceof ErrorXTokenNoAceptado;
    if (!renovable || !(await d.sesion.renovar())) throw error;
    await recorrer(d, fuente, modo, contador);
  }
}
