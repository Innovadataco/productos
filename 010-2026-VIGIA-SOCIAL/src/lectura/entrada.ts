/** Lo que se comprueba al entrar: un solo cliente antes de tocar la base; ajustes y turno, antes de leer. */
import { ErrorMostrable } from "@/errores";
import { PAGINA_DE_CRONOLOGIA } from "@/x/contador";
import { resolverAjustes, type AjustesX } from "@/x/parametros";
import type { AjustesLectura } from "./tipos";

export class ErrorDeEntrada extends ErrorMostrable {
  constructor(mensaje: string) {
    super(mensaje);
    this.name = "ErrorDeEntrada";
  }
}

export interface DeUnCliente {
  readonly clienteId: string;
}

export interface PiezasDeEntrada {
  readonly almacen: DeUnCliente & { readonly turnoMs: number };
  readonly cifrador: DeUnCliente;
  readonly permiso: DeUnCliente;
  readonly ciclo: { readonly contador: DeUnCliente };
  readonly ajustes: AjustesLectura;
  readonly x: { readonly ajustes?: Partial<AjustesX> };
}

type Rango = readonly [minimo: number, maximo: number];

const SIN_TOPE = Number.MAX_SAFE_INTEGER;
const PAGINA: Rango = [PAGINA_DE_CRONOLOGIA.minimo, PAGINA_DE_CRONOLOGIA.maximo];
const DESDE_CERO: Rango = [0, SIN_TOPE];
const DESDE_UNO: Rango = [1, SIN_TOPE];

const RANGOS = {
  // La huella de una mención dura un día más que la ventana: con más de 7 se volvería a guardar lo olvidado.
  ventanaMencionesDias: [1, 7],
  margenVentanaMin: DESDE_CERO,
  // 30 días: el mismo tope que el catálogo y que el CHECK de la base.
  retencionTextoHoras: [1, 30 * 24],
  porPagina: PAGINA,
  porPaginaHistoria: PAGINA,
  porPaginaSondeo: PAGINA,
  maximoMenciones: DESDE_UNO,
  vueltasParaFalla: DESDE_UNO,
  primeraLecturaMaxPropias: DESDE_CERO,
  primeraLecturaTopeMicroUsd: DESDE_CERO,
  relecturaPropiasDias: DESDE_CERO,
  relecturaHoraMin: DESDE_CERO,
  relecturaHoraAtrasMaxHoras: DESDE_CERO,
  porPaginaRelecturaHora: PAGINA,
  relecturaHoraEsperaMin: DESDE_CERO,
  relecturaHoraMargenMin: DESDE_CERO,
  porPaginaRelecturaDia: PAGINA,
  borradoPorLote: DESDE_UNO,
  borradoLotesPorPasada: DESDE_UNO,
} as const satisfies Record<keyof AjustesLectura, Rango>;

function exigirAjustes(a: AjustesLectura): void {
  for (const [clave, [minimo, maximo]] of Object.entries(RANGOS)) {
    const valor = a[clave as keyof AjustesLectura];
    if (!Number.isSafeInteger(valor) || valor < minimo || valor > maximo) {
      throw new ErrorDeEntrada(`El ajuste de lectura «${clave}» no es válido.`);
    }
  }
}

/** Antes que nada: con piezas de dos clientes no se toca la base, ni para borrar. */
export function exigirUnCliente({ almacen, cifrador, permiso, ciclo }: PiezasDeEntrada): void {
  const ids = [almacen, cifrador, permiso, ciclo.contador].map((pieza) => pieza.clienteId);
  if (!ids[0] || ids.some((id) => id !== ids[0])) {
    throw new ErrorDeEntrada("Las piezas de la lectura no son del mismo cliente.");
  }
}

/** Una llamada con todos sus intentos y esperas: si no cabe en el turno, otro podría tomarlo a mitad. */
function exigirTurnoSuficiente({ almacen, x }: PiezasDeEntrada): void {
  const { intentos, plazoMs, esperaMaximaMs } = resolverAjustes(x.ajustes);
  if (!(intentos * plazoMs + (intentos - 1) * esperaMaximaMs < almacen.turnoMs)) {
    throw new ErrorDeEntrada("El turno de lectura no alcanza para una llamada a X con sus reintentos.");
  }
}

/** Lo que hace falta para leer. Se exige después de borrar lo vencido: un ajuste inválido no debe detenerlo. */
export function exigirAjustesYTurno(piezas: PiezasDeEntrada): void {
  exigirAjustes(piezas.ajustes);
  exigirTurnoSuficiente(piezas);
}
