/**
 * Lo que la web muestra del gasto de X. Solo lee, con la transacción de la web: un ciclo que aún no se ha abierto se
 * calcula sin guardarlo.
 */
import type { Transaccion } from "@/db/con-cliente";
import { PAGINA_DE_CRONOLOGIA, peorCasoDePagina, tarifaDe, type CuentaPropia } from "@/x/contador";
import { resolverAjustes, type AjustesX } from "@/x/parametros";
import { leerAjustesDeContador, leerAjustesDePausa, type AjustesDeContador } from "./ajustes";
import { cicloVigente, esDiaDeCiclo, primerCiclo } from "./ciclo-cobro";
import { dudosoDe, gastadoPropioDe, hayPrevioRegistradoAntes, ultimoCiclo, type CicloGuardado } from "./consultas";
import { leerEstadoDeLectura } from "./estado";
import { frenado, modoDe, type Modo } from "./freno";
import {
  AVISO_SOLO_GASTO_DE_VIGIA,
  MENSAJE_SIN_GASTO_PREVIO,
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

export interface GastoParaPantalla {
  readonly topeMicroUsd: number;
  /** `null`: falta el día de inicio del ciclo. */
  readonly ciclo: CicloGuardado | null;
  readonly propio: LoPropio;
  readonly pausa: EstadoPausa;
  readonly frenoPuesto: boolean;
  readonly modo: Modo;
  readonly aviso: string | null;
  readonly limite: typeof AVISO_SOLO_GASTO_DE_VIGIA;
}

export interface OpcionesPantalla {
  readonly ahora: Date;
  readonly entorno?: Readonly<Record<string, string | undefined>>;
  /** Sin omisión: de ella sale cuándo lo propio se da por detenido. */
  readonly lecturaPropia: LecturaPropia;
}

/** La página de publicaciones propias más pequeña que se pide de verdad. Los tamaños los decide quien lee. */
export interface LecturaPropia {
  readonly porPagina: number;
  /** De ella depende la tarifa; `undefined` es la alta. */
  readonly cuentaPropia: CuentaPropia | undefined;
  readonly ajustes?: Partial<AjustesX>;
}

/** El mismo peor caso que reserva el lector de publicaciones propias. */
function peorCasoPropio({ porPagina, cuentaPropia, ajustes }: LecturaPropia): number {
  const { minimo, maximo } = PAGINA_DE_CRONOLOGIA;
  if (!Number.isInteger(porPagina) || porPagina < minimo || porPagina > maximo) {
    throw new RangeError("El tamaño de la página propia no es válido");
  }
  const a = resolverAjustes(ajustes);
  const tarifa = tarifaDe(`/2/users/${cuentaPropia?.id ?? ""}/tweets`, cuentaPropia, a);
  return peorCasoDePagina(tarifa, porPagina, a, false);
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

export async function leerGastoParaPantalla(tx: Transaccion, o: OpcionesPantalla): Promise<GastoParaPantalla> {
  const peor = peorCasoPropio(o.lecturaPropia);
  const entorno = o.entorno ?? process.env;
  const a = await leerAjustesDeContador(tx, entorno);
  const pausa = await leerAjustesDePausa(tx, entorno);
  const ciclo = await cicloQueSeVe(tx, o.ahora, a);
  const propio = await loPropio(tx, a, ciclo, peor);
  const estado = await leerEstadoDeLectura(tx);
  const dudoso = await dudosoDe(tx, o.ahora);
  return Object.freeze({
    topeMicroUsd: a.topeMicroUsd,
    ciclo,
    propio,
    pausa: estado.pausa,
    frenoPuesto: frenado(dudoso, a.limiteDudosoMicroUsd),
    modo: modoDe(estado, dudoso, o.ahora, { pausa, limiteDudosoMicroUsd: a.limiteDudosoMicroUsd }),
    aviso: ciclo && ciclo.previoMicroUsd === null ? MENSAJE_SIN_GASTO_PREVIO : null,
    limite: AVISO_SOLO_GASTO_DE_VIGIA,
  });
}
