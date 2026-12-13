import "server-only";
/**
 * El ensamblador de las señales del dueño (E2', D10): en UNA sola llamada emite las 6 señales (1, 2, 3, 4, 6 y 7) con la fila de umbrales vigente que lee de la tabla (`leerUmbralesSenales`; sin fila, las señales 1, 2 y 7 salen SIN_DATO «SIN_UMBRALES»), corre `validarSenal`
 * sobre cada una y las copia con `copiarSenalesDueno`. Lo que devuelve es la única copia: de ahí salen el `senales` del HTTP y el `resultado.senales` de la fila. La emisión, la validación y la
 * copia corren juntas, en este módulo `server-only`, dentro de la misma llamada.
 * Lee solo lo suyo: la fila de umbrales, los decretos de ESTA especie (`proximosPorMonedaDeEspecieEnFoto`: con la tenencia que sea, también 0; ninguna fuente de Yahoo para dividendos) y los cierres del lector de historia.
 * Si algo falla (el lector, un decreto inválido, la frontera o el tope de bytes) LANZA: quien llama pone `senales: null` y la degradada SENALES, y la simulación y la fila siguen.
 */
import type { LadoOrden, Prisma } from "@prisma/client";
import { proximosPorMonedaDeEspecieEnFoto } from "@/datos-oficiales/decretos/leer";
import { copiarSenalesDueno, type SenalesDueno } from "@/operar/guardadas/dto-dueno";
import type { LecturaPunta } from "@/operar/pantalla/punta";
import { validarSenal } from "@/operar/senales/construir";
import { senalComision } from "@/operar/senales/comision";
import type { CostoDeLaPosicion } from "@/operar/senales/costo";
import { senalDividendo } from "@/operar/senales/dividendo";
import { senalGananciaReal } from "@/operar/senales/ganancia-real";
import { senalNoPerder } from "@/operar/senales/no-perder";
import { senalPuntas } from "@/operar/senales/puntas";
import { senalTendencia } from "@/operar/senales/tendencia";
import type { Senal } from "@/operar/senales/tipos";
import { leerUmbralesSenales, type UmbralesSenales } from "@/operar/senales/umbrales";
import type { TarifasVigentes } from "@/operar/simulador/tipos";
import type { CalendarioBvc } from "@/precios/negociacion";
import { leerCierresDeSenales } from "./leer-historia";

/** El tope del bloque de señales (JSON en octetos): como el de la decisión, se rechaza al llegar o pasar (`>=`). */
export const TOPE_BYTES_SENALES = 4 * 1024;

export interface EntradaSenalesDueno {
  readonly instrumentoId: string;
  /** El nemotécnico de la especie operada (los decretos se cruzan por él). */
  readonly nemotecnico: string;
  readonly lado: LadoOrden;
  readonly cantidad: bigint;
  /** El precio de la orden (el que escribió el dueño, a lo más 6 decimales). */
  readonly precio: Prisma.Decimal;
  /** Acciones que tiene hoy de la especie (0 si no tiene posición). */
  readonly tenencia: bigint;
  /** El día de Colombia de la simulación (medianoche UTC): el mismo `hoy` del lector y de los decretos. */
  readonly hoy: Date;
  readonly tarifas: TarifasVigentes;
  readonly calendario: CalendarioBvc;
  /** Lo que tiene vivo de la especie con la comisión de compra; null sin posición. */
  readonly costo: CostoDeLaPosicion | null;
  /** Las puntas que escribió Jelk, ya leídas; null o ausente si no escribió ninguna. */
  readonly punta: LecturaPunta | null | undefined;
}

/** Rechaza el bloque que llega o pasa del tope (RangeError de mensaje fijo, sin cifras). */
export function exigirTopeDeBytes(senales: SenalesDueno, tope: number = TOPE_BYTES_SENALES): void {
  if (Buffer.byteLength(JSON.stringify(senales), "utf8") >= tope) throw new RangeError("Señales: el bloque pasa del tope de bytes.");
}

/** Con qué fila de umbrales (la marcada del lector, o null sin fila) se calculó cada copia de señales: la fila guardada cita su {id, version}. Privado: solo se lee por `umbralesDeSenales`. */
const UMBRALES_DE_LA_COPIA = new WeakMap<SenalesDueno, UmbralesSenales | null>();

/** La fila de umbrales marcada con la que el ensamblador calculó ESTAS señales; null si fue sin fila o si las señales no salieron del ensamblador (nunca una fila inventada). */
export function umbralesDeSenales(senales: SenalesDueno): UmbralesSenales | null {
  return UMBRALES_DE_LA_COPIA.get(senales) ?? null;
}

export async function senalesDelDueno(tx: Prisma.TransactionClient, entrada: EntradaSenalesDueno): Promise<SenalesDueno> {
  const { instrumentoId, nemotecnico, cantidad, precio, tenencia, hoy, tarifas, calendario, costo, punta } = entrada;
  const lado = entrada.lado;
  // H6 · en secuencia: las tres lecturas comparten el mismo cliente de transacción (el savepoint de `opcional`); no se lanzan a la vez.
  // Si la de umbrales falla, el error sube tal cual (quien llama pone `senales: null` y degrada SENALES).
  const umbrales = await leerUmbralesSenales(tx);
  const { pesos, usd } = await proximosPorMonedaDeEspecieEnFoto(tx, hoy, instrumentoId);
  const historia = await leerCierresDeSenales(tx, instrumentoId, hoy);
  const orden = lado === "COMPRA" ? ({ lado, cantidad, precio, tarifas } as const) : ({ lado, cantidad, precio, tarifas, costo } as const);
  const lista: Senal[] = [
    senalDividendo({ proximos: pesos, proximosUsd: usd, especie: nemotecnico, lado, cantidad, hoy, tenenciaActual: tenencia, calendario, umbrales }),
    senalComision({ lado, cantidad, precio, tarifas, umbrales }),
    senalNoPerder(orden),
    senalGananciaReal(orden),
    senalTendencia({ cierres: historia.cierres }),
    senalPuntas({ punta, cantidad, umbrales }),
  ];
  // La frontera (D10): nada que no haya salido de un constructor pasa a la copia.
  for (const senal of lista) validarSenal(senal);
  const copia = copiarSenalesDueno({ lista, historia: { usados: historia.cierres.length, noVerificados: historia.noVerificados } });
  exigirTopeDeBytes(copia);
  UMBRALES_DE_LA_COPIA.set(copia, umbrales);
  return copia;
}
