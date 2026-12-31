/** Los parámetros del gasto, leídos dentro de la transacción: apretarlos rige desde la siguiente reserva. */
import type { Transaccion } from "@/db/con-cliente";
import { leerParametro } from "@/parametros/leer";
import type { AjustesPausa } from "./pausa";

type Entorno = Readonly<Record<string, string | undefined>>;

export interface AjustesDeContador {
  readonly topeMicroUsd: number;
  /** El de lo propio, tal como está configurado. */
  readonly topePropioMicroUsd: number;
  readonly limiteDudosoMicroUsd: number;
  /** `undefined`: sin configurar, y no se lee. */
  readonly diaDeCiclo: number | undefined;
}

export async function leerAjustesDeContador(tx: Transaccion, entorno: Entorno = process.env): Promise<AjustesDeContador> {
  const tope = await leerParametro(tx, "tope_x_ciclo_microusd", entorno);
  const propio = await leerParametro(tx, "tope_x_propio_microusd", entorno);
  const limite = await leerParametro(tx, "dudoso_x_dia_microusd", entorno);
  const dia = await leerParametro(tx, "ciclo_x_dia", entorno);
  return Object.freeze({
    topeMicroUsd: tope.valor,
    topePropioMicroUsd: propio.valor,
    limiteDudosoMicroUsd: limite.valor,
    diaDeCiclo: dia.valor,
  });
}

export async function leerAjustesDePausa(tx: Transaccion, entorno: Entorno = process.env): Promise<AjustesPausa> {
  const fallas = await leerParametro(tx, "pausa_x_fallas", entorno);
  const inicial = await leerParametro(tx, "pausa_x_inicial_min", entorno);
  const maxima = await leerParametro(tx, "pausa_x_maxima_min", entorno);
  return Object.freeze({ fallas: fallas.valor, inicialMin: inicial.valor, maximaMin: maxima.valor });
}
