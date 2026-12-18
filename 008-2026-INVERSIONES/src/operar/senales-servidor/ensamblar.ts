import "server-only";
/**
 * El ensamblador de las señales del dueño (E2', D10; E3b (a)): en UNA sola llamada emite las 7 señales de la v3 (1, 2, 3, 4, 5, 6 y 7, en `ORDEN_SENALES_V3`) con la fila de umbrales vigente que lee de la tabla (`leerUmbralesSenales`; sin fila, las señales 1, 2, 5 y 7 salen SIN_DATO «SIN_UMBRALES»), corre `validarSenal`
 * sobre cada una y las copia con `copiarSenalesDueno`. Lo que devuelve es la única copia: de ahí salen el `senales` del HTTP y el `resultado.senales` de la fila. La emisión, la validación y la
 * copia corren juntas, en este módulo `server-only`, dentro de la misma llamada.
 * Lee solo lo suyo: la fila de umbrales, los decretos de ESTA especie (`proximosPorMonedaDeEspecieEnFoto`: con la tenencia que sea, también 0; ninguna fuente de Yahoo para dividendos), los cierres del lector de historia (los 250 más nuevos: la 6) y, aparte,
 * los de la VENTANA de 365 días (`leerCierresDeLaVentana`: el lector propio de la 5, también con tenencia 0). Las cuatro lecturas van en secuencia y las dos de cierres reciben el MISMO `hoy` que la señal 5 (que lo pasa como día «AAAA-MM-DD»).
 * La banda de la 7 (T4): el `precioTrii` marcado «escrito por Jelk» llega de quien llama (`EntradaSenalesDueno.precioTrii`); sin marca, la banda no se revisa.
 * E3b (b) · B3 · la SEÑAL 8 (escenarios): se arma aquí, con la corrida del motor que quien llama ya hizo (`EntradaSenalesDueno.corrida`: una sola por simulación, la misma de la decisión) y, en compra, con la MISMA señal 3 que va a la lista
 * (la misma instancia: no se recalcula). NO va en la lista ni en el DTO (son de B4): se entrega a B4 por `escenariosDeSenales(copia)`, el patrón de los umbrales, y B4 lo borra al meter la 8 en `ORDEN_SENALES_V3`.
 * Si la 8 recibe un defecto (orden mal formada, una señal 3 que no es la de la orden, trayectorias que faltan) LANZA, y con ella cae el bloque entero de señales (SENALES): un defecto no es un dato que falta (D10).
 * Si algo falla (el lector, un decreto inválido, la frontera o el tope de bytes) LANZA: quien llama pone `senales: null` y la degradada SENALES, y la simulación y la fila siguen.
 */
import type { LadoOrden, Prisma } from "@prisma/client";
import { proximosPorMonedaDeEspecieEnFoto } from "@/datos-oficiales/decretos/leer";
import { copiarSenalesDueno, type SenalesDueno } from "@/operar/guardadas/dto-dueno";
import type { LecturaPunta } from "@/operar/pantalla/punta";
import { validarSenal } from "@/operar/senales/construir";
import { senalComision } from "@/operar/senales/comision";
import { senalEscenarios, type CorridaEscenarios, type SenalEscenariosV3 } from "@/operar/senales/escenarios";
import type { CostoDeLaPosicion } from "@/operar/senales/costo";
import { senalDividendo } from "@/operar/senales/dividendo";
import { senalGananciaReal } from "@/operar/senales/ganancia-real";
import { senalHistoria } from "@/operar/senales/historia";
import { senalNoPerder } from "@/operar/senales/no-perder";
import { senalPuntas, type PrecioTriiEscrito } from "@/operar/senales/puntas";
import { senalTendencia } from "@/operar/senales/tendencia";
import type { Senal } from "@/operar/senales/tipos";
import { leerUmbralesSenales, type UmbralesSenales } from "@/operar/senales/umbrales";
import type { TarifasVigentes } from "@/operar/simulador/tipos";
import type { CalendarioBvc } from "@/precios/negociacion";
import { leerCierresDeSenales } from "./leer-historia";
import { leerCierresDeLaVentana } from "./leer-ventana-historia";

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
  /** E3b (a) · D1 · el precio de trii que escribió el dueño, CON su marca (`escritoPorJelk: true`); null o ausente si no lo escribió (el de Yahoo o el prellenado no cuenta): la banda de las puntas no se revisa. La decisión de la marca es de quien llama. */
  readonly precioTrii?: PrecioTriiEscrito | null | undefined;
  /** B3 · lo que pasó con la UNA corrida del motor de esta simulación (`correrEscenarios`): la señal 8 sale de ella (CORRIDA con cifras, OCUPADO o FALLO sin ellas). */
  readonly corrida: CorridaEscenarios;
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

/** B3 → B4 (D-B3-3) · la señal 8 de cada copia, por el patrón de los umbrales. Privado: solo se lee por `escenariosDeSenales`. B4 lo BORRA al meter la 8 en la lista (una prueba falla si queda). */
const ESCENARIOS_DE_LA_COPIA = new WeakMap<SenalesDueno, SenalEscenariosV3>();

/** La señal 8 que el ensamblador armó para ESTAS señales; null si no salieron del ensamblador. Puente de B3 a B4. */
export function escenariosDeSenales(senales: SenalesDueno): SenalEscenariosV3 | null {
  return ESCENARIOS_DE_LA_COPIA.get(senales) ?? null;
}

export async function senalesDelDueno(tx: Prisma.TransactionClient, entrada: EntradaSenalesDueno): Promise<SenalesDueno> {
  const { instrumentoId, nemotecnico, cantidad, precio, tenencia, hoy, tarifas, calendario, costo, punta, precioTrii, corrida } = entrada;
  const lado = entrada.lado;
  // H6 · en secuencia: las cuatro lecturas comparten el mismo cliente de transacción (el savepoint de `opcional`); no se lanzan a la vez.
  // Si la de umbrales falla, el error sube tal cual (quien llama pone `senales: null` y degrada SENALES).
  const umbrales = await leerUmbralesSenales(tx);
  const { pesos, usd } = await proximosPorMonedaDeEspecieEnFoto(tx, hoy, instrumentoId);
  const historia = await leerCierresDeSenales(tx, instrumentoId, hoy);
  // E3b (a) · la señal 5 lee SU ventana (se tenga o no la especie); el `hoy` es el mismo Date del lector y de la señal (el día, «AAAA-MM-DD», sale de él).
  const ventana = await leerCierresDeLaVentana(tx, instrumentoId, hoy);
  const orden = lado === "COMPRA" ? ({ lado, cantidad, precio, tarifas } as const) : ({ lado, cantidad, precio, tarifas, costo } as const);
  // La señal 3 primero: la MISMA instancia va a la lista y a la 8 (en compra, su precio es la referencia).
  const noPerder = senalNoPerder(orden);
  const lista: Senal[] = [
    senalDividendo({ proximos: pesos, proximosUsd: usd, especie: nemotecnico, lado, cantidad, hoy, tenenciaActual: tenencia, calendario, umbrales }),
    senalComision({ lado, cantidad, precio, tarifas, umbrales }),
    noPerder,
    senalGananciaReal(orden),
    senalHistoria({ cierres: ventana, hoy: hoy.toISOString().slice(0, 10), precio, umbrales }),
    senalTendencia({ cierres: historia.cierres }),
    senalPuntas({ punta, cantidad, umbrales, precioTrii }),
  ];
  // La frontera (D10): nada que no haya salido de un constructor pasa a la copia.
  for (const senal of lista) validarSenal(senal);
  // La 8 va DESPUÉS de validar las 7: compra, contra el precio para no perder (la señal 3 ya calculada); venta, contra lo que recibe hoy.
  const escenarios = senalEscenarios({ corrida, orden: lado === "COMPRA" ? { lado, cantidad, precio, tarifas, noPerder } : { lado, cantidad, precio, tarifas } });
  const copia = copiarSenalesDueno({ lista, historia: { usados: historia.cierres.length, noVerificados: historia.noVerificados } });
  exigirTopeDeBytes(copia);
  UMBRALES_DE_LA_COPIA.set(copia, umbrales);
  ESCENARIOS_DE_LA_COPIA.set(copia, escenarios);
  return copia;
}
