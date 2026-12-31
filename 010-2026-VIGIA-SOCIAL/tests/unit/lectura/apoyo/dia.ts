/** Un día entero de ciclos cada 5 minutos, con la cuenta publicando, y lo que se mide de él. */
import type { Almacen } from "@/lectura/almacen";
import type { Desvio, Entrada } from "./x-cronologia";
import { CON_RELECTURAS, entradas, montarCliente, type Opciones } from "./montaje-cliente";

export const PASO_MIN = 5;
const INICIO = new Date("2030-01-02T00:00:00.000Z");
const HORA_MS = 3_600_000;

/** Solo la relectura a la hora pide hasta una fecha. */
export const esALaHora = (u: URL) => u.searchParams.has("end_time");
const esMencion = (u: URL) => u.pathname.endsWith("mentions");

export interface OpcionesDia extends Opciones {
  /** La cuenta publica una vez cada tantos minutos. */
  readonly cadaMin: number;
  readonly desvio?: Desvio;
  readonly envolver?: (a: Almacen) => Almacen;
}

export async function unDia({ cadaMin, desvio, envolver, ...o }: OpcionesDia) {
  // Recién publicada: `entradas` fecha una hora antes de lo que se le pide.
  const publicar = (desde: number, en: Date): Entrada[] => entradas(1, desde, new Date(en.getTime() + HORA_MS), "7");
  const propias = publicar(2_000, INICIO);
  const m = montarCliente({ lectura: CON_RELECTURAS, ...o, datos: { propias, menciones: [] } });
  if (desvio) m.x.desviar(desvio);
  const almacen = envolver ? envolver(m.memoria.almacen) : m.memoria.almacen;
  const minutos: number[] = [];
  let mayorDudoso = 0;
  for (let minuto = 0; minuto < 24 * 60; minuto += PASO_MIN) {
    if (minuto > 0 && minuto % cadaMin === 0) propias.push(...publicar(3_000 + minuto, m.ciclo.ahora()));
    const antes = m.x.peticiones.filter(esMencion).length;
    await m.leer(almacen);
    if (m.x.peticiones.filter(esMencion).length > antes) minutos.push(minuto);
    mayorDudoso = Math.max(mayorDudoso, m.ciclo.dudoso());
    m.ciclo.avanzar(PASO_MIN);
  }
  return {
    ...m,
    lecturasDeMenciones: minutos.length,
    mayorHueco: Math.max(...minutos.slice(1).map((t, i) => t - minutos[i]!)),
    mayorDudoso,
    /** Las que cumplieron su hora antes de la última pasada del día. */
    cumplidas: propias.filter((p) => p.creadaEn.getTime() + HORA_MS <= m.ciclo.ahora().getTime() - PASO_MIN * 60_000)
      .length,
    pagadasALaHora: m.x.entregas.filter((e) => esALaHora(e.url)).reduce((total, e) => total + e.recursos, 0),
  };
}
