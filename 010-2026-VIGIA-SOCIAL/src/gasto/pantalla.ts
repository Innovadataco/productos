/**
 * Lo que la web muestra del gasto de X. Solo lee, con la transacción de la web: un ciclo que aún no se ha abierto se
 * calcula sin guardarlo.
 */
import type { Transaccion } from "@/db/con-cliente";
import { PAGINA_DE_CRONOLOGIA, peorCasoDePagina, tarifaDe, type CuentaPropia } from "@/x/contador";
import { resolverAjustes, type AjustesX } from "@/x/parametros";
import { leerAjustesDeContador, leerAjustesDePausa, type AjustesDeContador } from "./ajustes";
import type { Situacion } from "./ciclo";
import { cicloVigente, ErrorDiaDeCicloInvalido, esDiaDeCiclo, primerCiclo } from "./ciclo-cobro";
import { dudosoDe, gastadoPropioDe, hayPrevioRegistradoAntes, ultimoCiclo, type CicloGuardado } from "./consultas";
import { leerEstadoDeLectura } from "./estado";
import { frenado, modoDe, recortar } from "./freno";
import {
  AVISO_SOLO_GASTO_DE_VIGIA,
  MENSAJE_RELOJ_ATRASADO,
  MENSAJE_SIN_GASTO_PREVIO,
  MENSAJE_TOPE_DEL_CICLO,
  MENSAJE_TOPE_PROPIO,
  MENSAJE_TOPE_PROPIO_MAL_PUESTO,
} from "./mensajes";
import type { EstadoPausa } from "./pausa";
import { detenidoLoPropio, topePropioVigente, type DetenidoPropio } from "./tope-propio";

export interface LoPropio {
  readonly topeMicroUsd: number;
  readonly gastadoMicroUsd: number;
  readonly detenido: DetenidoPropio | null;
  readonly mensaje: string | null;
}

/** Por qué no se lee nada, en este orden. */
export type Detenido = "sin_dia_de_ciclo" | "reloj_atrasado" | "sin_gasto_previo" | "tope";

export interface GastoParaPantalla {
  readonly topeMicroUsd: number;
  /** `null`: falta el día de inicio del ciclo. */
  readonly ciclo: CicloGuardado | null;
  readonly propio: LoPropio;
  readonly pausa: EstadoPausa;
  readonly frenoPuesto: boolean;
  /** Si no es `null`, manda sobre `modo`, que sale en «esperar» con este motivo («tope» es «tope_de_gasto»). */
  readonly detenido: Detenido | null;
  readonly mensaje: string | null;
  readonly modo: Pick<Situacion, "modo" | "motivo" | "hasta" | "proximoSondeo">;
  readonly aviso: string | null;
  readonly limite: typeof AVISO_SOLO_GASTO_DE_VIGIA;
}

export interface OpcionesPantalla {
  readonly ahora: Date;
  readonly entorno?: Readonly<Record<string, string | undefined>>;
  /** Sin omisión: de ella sale cuándo lo propio se da por detenido. */
  readonly lecturaPropia: LecturaPropia;
  /**
   * Peor caso de la lectura más pequeña que se puede pedir, de cualquier clase: si no cabe en el total, no se lee
   * nada. Sin omisión.
   */
  readonly lecturaMinimaMicroUsd: number;
}

/** La página de publicaciones propias más pequeña que se pide de verdad. Los tamaños los decide quien lee. */
export interface LecturaPropia {
  readonly porPagina: number;
  /** De ella depende la tarifa; `undefined` es la alta. */
  readonly cuentaPropia: CuentaPropia | undefined;
  readonly ajustes?: Partial<AjustesX>;
  /** Si la página pide los autores: cada uno se paga aparte. */
  readonly conAutor?: boolean;
}

/** El mismo peor caso que reserva el lector de publicaciones propias. */
function peorCasoPropio({ porPagina, cuentaPropia, ajustes, conAutor = false }: LecturaPropia): number {
  const { minimo, maximo } = PAGINA_DE_CRONOLOGIA;
  if (!Number.isInteger(porPagina) || porPagina < minimo || porPagina > maximo) {
    throw new RangeError("El tamaño de la página propia no es válido");
  }
  const a = resolverAjustes(ajustes);
  const tarifa = tarifaDe(`/2/users/${cuentaPropia?.id ?? ""}/tweets`, cuentaPropia, a);
  return peorCasoDePagina(tarifa, porPagina, a, conAutor);
}

async function cicloQueSeVe(tx: Transaccion, ahora: Date, a: AjustesDeContador): Promise<CicloGuardado | null> {
  const dia = a.diaDeCiclo;
  if (!esDiaDeCiclo(dia)) return null;
  const ultimo = await ultimoCiclo(tx);
  const vigente = ultimo ? cicloVigente(ultimo, ahora, dia) : primerCiclo(ahora, dia);
  if (ultimo && vigente.inicio.getTime() === ultimo.inicio.getTime()) return ultimo;
  const previo = (await hayPrevioRegistradoAntes(tx, vigente.inicio)) ? 0 : null;
  const { inicio, fin } = vigente;
  const topePropioMicroUsd = a.topePropioMicroUsd;
  return Object.freeze({ inicio, fin, totalMicroUsd: 0, previoMicroUsd: previo, topePropioMicroUsd });
}

const MENSAJE_DE_LO_PROPIO = {
  tope_propio: MENSAJE_TOPE_PROPIO,
  tope_propio_mal_puesto: MENSAJE_TOPE_PROPIO_MAL_PUESTO,
} as const;

/** «Detenido» es lo mismo que niega el contador: la página propia más pequeña ya no cabe. */
async function loPropio(
  tx: Transaccion,
  a: AjustesDeContador,
  ciclo: CicloGuardado | null,
  peor: number,
): Promise<LoPropio> {
  const topes = {
    configurado: a.topePropioMicroUsd,
    delCiclo: ciclo?.topePropioMicroUsd ?? a.topePropioMicroUsd,
    topeDelCiclo: a.topeMicroUsd,
  };
  const gastado = ciclo ? await gastadoPropioDe(tx, ciclo.inicio) : 0;
  const detenido = detenidoLoPropio(topes, gastado, peor);
  return Object.freeze({
    topeMicroUsd: topePropioVigente(topes),
    gastadoMicroUsd: gastado,
    detenido,
    mensaje: detenido && MENSAJE_DE_LO_PROPIO[detenido],
  });
}

const MENSAJE_DE_DETENIDO = {
  sin_dia_de_ciclo: new ErrorDiaDeCicloInvalido().message,
  reloj_atrasado: MENSAJE_RELOJ_ATRASADO,
  sin_gasto_previo: MENSAJE_SIN_GASTO_PREVIO,
  tope: MENSAJE_TOPE_DEL_CICLO,
} as const;

function exigirMinima(microUsd: number): number {
  if (!Number.isSafeInteger(microUsd) || microUsd <= 0) throw new RangeError("La lectura mínima no es válida");
  return microUsd;
}

/** `peor` es la lectura más pequeña: si no cabe en el total, no se lee. */
function detenidoDe(ciclo: CicloGuardado | null, ahora: Date, tope: number, peor: number): Detenido | null {
  if (!ciclo) return "sin_dia_de_ciclo";
  if (ahora < ciclo.inicio) return "reloj_atrasado";
  if (ciclo.previoMicroUsd === null) return "sin_gasto_previo";
  return ciclo.totalMicroUsd + peor > tope ? "tope" : null;
}

function modoDetenido(detenido: Detenido, finDeCiclo: Date | null): GastoParaPantalla["modo"] {
  const esTope = detenido === "tope";
  const motivo = esTope ? "tope_de_gasto" : detenido;
  return Object.freeze({ modo: "esperar", motivo, hasta: esTope ? finDeCiclo : null, proximoSondeo: null });
}

export async function leerGastoParaPantalla(tx: Transaccion, o: OpcionesPantalla): Promise<GastoParaPantalla> {
  const peor = peorCasoPropio(o.lecturaPropia);
  const minima = exigirMinima(o.lecturaMinimaMicroUsd);
  const entorno = o.entorno ?? process.env;
  const a = await leerAjustesDeContador(tx, entorno);
  const pausa = await leerAjustesDePausa(tx, entorno);
  const ciclo = await cicloQueSeVe(tx, o.ahora, a);
  const propio = await loPropio(tx, a, ciclo, peor);
  // El mismo recorte para la pausa que se enseña y para el modo.
  const estado = recortar(await leerEstadoDeLectura(tx), o.ahora, pausa);
  const dudoso = await dudosoDe(tx, o.ahora);
  const detenido = detenidoDe(ciclo, o.ahora, a.topeMicroUsd, minima);
  const ajustesModo = { pausa, limiteDudosoMicroUsd: a.limiteDudosoMicroUsd };
  return Object.freeze({
    topeMicroUsd: a.topeMicroUsd,
    detenido,
    mensaje: detenido && MENSAJE_DE_DETENIDO[detenido],
    ciclo,
    propio,
    pausa: estado.pausa,
    frenoPuesto: frenado(dudoso, a.limiteDudosoMicroUsd),
    modo: detenido ? modoDetenido(detenido, ciclo?.fin ?? null) : modoDe(estado, dudoso, o.ahora, ajustesModo),
    aviso: ciclo && ciclo.previoMicroUsd === null ? MENSAJE_SIN_GASTO_PREVIO : null,
    limite: AVISO_SOLO_GASTO_DE_VIGIA,
  });
}
