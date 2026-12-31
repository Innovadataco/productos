/** Treinta días de ciclos con la escritura de cifras rota, y lo que se le paga a X por las cifras. */
import type { Almacen } from "@/lectura/almacen";
import { CON_RELECTURAS, montarCliente } from "./montaje-cliente";
import type { Entrada } from "./x-cronologia";

export const DIAS = 30;
const PASO_MIN = 30;
const DIA_MIN = 24 * 60;

/**
 * Desde qué página de cada intento de la hora falla la escritura. La diaria, de una sola, falla siempre. El
 * primer día falla entera: sin ese atraso nunca habría segunda página.
 */
export type Falla = 1 | 2 | 5;

export interface OpcionesMes {
  /** La cuenta publica una vez cada tantos minutos. */
  readonly cadaMin: number;
  readonly dueno: boolean;
  readonly falla?: Falla;
  /** Minuto en que se publica la única cuya cifra la base rechaza siempre. */
  readonly mala?: number;
  /** Los días en que la cuenta calla. */
  readonly calla?: (dia: number) => boolean;
}

export interface Gasto {
  readonly peticiones: number;
  readonly publicaciones: number;
  readonly microUsd: number;
}

function sinCifrasDesde(a: Almacen, falla: () => number, mala: string): Almacen {
  let pagina = 0;
  let diaria = false;
  return {
    ...a,
    guardarRelectura: async (turno, lote) => {
      if (lote.horaDia !== undefined) [diaria, pagina] = [false, 0];
      if (lote.dia !== undefined) diaria = true;
      const rota = lote.cifras !== undefined && (++pagina >= falla() || (diaria && falla() !== Infinity));
      if (rota || lote.cifras?.some((c) => c.xId === mala)) throw new Error("no entra");
      return a.guardarRelectura(turno, lote);
    },
  };
}

const esDeCifras = (u: URL) => u.searchParams.has("end_time") || u.searchParams.get("max_results") === "80";

/** Las que se quedaron sin cifra tomada con una hora o más; las del último día aún pueden tenerla. */
async function sinCifraDeHora(memoria: ReturnType<typeof montarCliente>["memoria"], inicio: number): Promise<number> {
  const { filas, cifras } = await memoria.volcar();
  const creadas = new Map(filas.map((f) => [f.xId, f.creadaEn.getTime()]));
  const hechas = new Set(
    cifras.filter((c) => c.leidaEn.getTime() - creadas.get(c.xId)! >= 3_600_000).map((c) => c.xId),
  );
  const corte = inicio + (DIAS - 1) * DIA_MIN * 60_000;
  return filas.filter((f) => f.creadaEn.getTime() < corte && !hechas.has(f.xId)).length;
}

export async function unMes({ cadaMin, dueno, falla, mala, calla = () => false }: OpcionesMes) {
  const propias: Entrada[] = [];
  const m = montarCliente({ lectura: CON_RELECTURAS, dueno, topeMicroUsd: 1e9, datos: { propias, menciones: [] } });
  const inicio = m.ciclo.ahora().getTime();
  const primerDia = () => m.ciclo.ahora().getTime() - inicio < DIA_MIN * 60_000;
  const desde = () => (falla === undefined ? Infinity : primerDia() ? 1 : falla);
  const almacen = sinCifrasDesde(m.memoria.almacen, desde, String(10_000 + (mala ?? -1)));
  const tarifa = dueno ? 1_000 : 5_000;
  const gasto = (desde: number): Gasto => {
    const publicaciones = m.x.entregas
      .slice(desde)
      .filter((e) => esDeCifras(e.url))
      .reduce((total, e) => total + e.recursos, 0);
    const peticiones = m.x.peticiones.filter(esDeCifras).length;
    return { peticiones, publicaciones, microUsd: publicaciones * tarifa };
  };
  const porDia: Gasto[] = [];
  let [vistas, pedidas] = [0, 0];
  for (let minuto = 0; minuto < DIAS * DIA_MIN; minuto += PASO_MIN) {
    for (let t = minuto - PASO_MIN + 1; t <= minuto; t += 1) {
      if (t < 0 || t % cadaMin !== 0 || calla(Math.floor(t / DIA_MIN))) continue;
      const creadaEn = new Date(inicio + t * 60_000);
      propias.push({ id: String(10_000 + t), autorId: "7", creadaEn, texto: "inventado" });
    }
    await m.leer(almacen);
    m.ciclo.avanzar(PASO_MIN);
    if ((minuto + PASO_MIN) % DIA_MIN === 0) {
      // Sin ceder, un mes entero deja sin respuesta al ejecutor de pruebas.
      await new Promise((seguir) => setImmediate(seguir));
      const hoy = gasto(vistas);
      porDia.push({ ...hoy, peticiones: hoy.peticiones - pedidas });
      [vistas, pedidas] = [m.x.entregas.length, hoy.peticiones];
    }
  }
  const mes = gasto(0);
  return { ...m, porDia, mes, sinCifraDeHora: await sinCifraDeHora(m.memoria, inicio) };
}
