/** Treinta días de ciclos con la escritura de cifras rota, y lo que se le paga a X por las cifras. */
import type { Almacen } from "@/lectura/almacen";
import { cifraDeHora } from "@/lectura/cifra-de-hora";
import { AJUSTES } from "./ajustes";
import { CON_RELECTURAS, montarCliente } from "./montaje-cliente";
import type { Entrada } from "./x-cronologia";

export const DIAS = 30;
const PASO_MIN = 30;
const DIA_MIN = 24 * 60;
/** Alto, para que las de antes del mes también tengan id positivo. */
const BASE_ID = 10_000_000;

/**
 * Desde qué página de cada intento de la hora falla la escritura. La diaria, de una sola, falla siempre. El
 * primer día falla entera: sin ese atraso nunca habría segunda página.
 */
export type Falla = 1 | 2 | 5;

type Memoria = ReturnType<typeof montarCliente>["memoria"];

export interface OpcionesMes {
  /** La cuenta publica una vez cada tantos minutos. */
  readonly cadaMin: number;
  readonly dueno: boolean;
  readonly falla?: Falla;
  /** Minuto en que se publica la única cuya cifra la base rechaza siempre. */
  readonly mala?: number;
  /** Publicaciones anteriores al mes, a la misma cadencia: las trae la historia inicial. */
  readonly historia?: number;
  /** Llega una mención de un tercero cada tantos minutos; sin dato, ninguna. */
  readonly mencionCadaMin?: number;
  readonly topeMicroUsd?: number;
  /** Sin él, abierto: justo por debajo del tope del ciclo. */
  readonly topePropioMicroUsd?: number;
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

export type Concepto = "cifras" | "propias" | "historia" | "seguidores" | "menciones";

function conceptoDe({ pathname, searchParams: q }: URL): Concepto {
  if (pathname.endsWith("me")) return "seguidores";
  if (pathname.endsWith("mentions")) return "menciones";
  if (q.has("end_time") || q.get("max_results") === "80") return "cifras";
  // Toda la historia se pide desde la fecha más antigua que X admite.
  return q.get("start_time")?.startsWith("2010-11-06") ? "historia" : "propias";
}

const esDeCifras = (u: URL) => conceptoDe(u) === "cifras";

/** Cómo se mostraría cada propia de más de un día, con la misma función que la pantalla. */
async function deLaHora(memoria: Memoria, ahora: Date) {
  const { filas, cifras } = await memoria.volcar();
  const porId = new Map<string, typeof cifras[number][]>();
  for (const c of cifras) porId.set(c.xId, [...(porId.get(c.xId) ?? []), c]);
  const corte = ahora.getTime() - 25 * 3_600_000;
  return filas
    .filter((f) => f.creadaEn.getTime() < corte)
    .map((f) => cifraDeHora({ creadaEn: f.creadaEn, cifras: porId.get(f.xId) ?? [], ahora }, AJUSTES));
}

/** Lo que X cobró por cada cosa en todo el mes; «resto» es lo que no cae en ninguna. */
function repartoDe(m: ReturnType<typeof montarCliente>, tarifa: number) {
  const de = (c: Concepto) =>
    m.x.entregas.filter((e) => conceptoDe(e.url) === c).reduce((total, e) => total + e.recursos, 0) * tarifa;
  // El perfil propio se cobra como un usuario, con cualquier cuenta.
  const seguidores = m.x.peticiones.filter((u) => conceptoDe(u) === "seguidores").length * 10_000;
  const [cifras, propias, historia] = [de("cifras"), de("propias"), de("historia")];
  const total = m.ciclo.apuntes.reduce((suma, a) => suma + (a.estado === "confirmada" ? (a.costo ?? 0) : 0), 0);
  const resto = total - cifras - propias - historia - seguidores;
  return { cifras, propias, historia, seguidores, resto, total };
}

const nueva = (t: number, inicio: number): Entrada => ({
  id: String(BASE_ID + t),
  autorId: "7",
  creadaEn: new Date(inicio + t * 60_000),
  texto: "inventado",
});

/** Ids aparte de los de las propias. */
const mencionEn = (t: number, inicio: number): Entrada => ({
  id: String(2 * BASE_ID + t),
  autorId: "200",
  creadaEn: new Date(inicio + t * 60_000),
  texto: "inventado",
});

/** Cada mención que se guardó alguna vez: a los tres días se borran y al final ya no están. */
const anotandoMenciones = (a: Almacen, vistas: Set<string>): Almacen => ({
  ...a,
  guardarPagina: async (turno, lote) => {
    await a.guardarPagina(turno, lote);
    for (const { fila } of lote.nuevas) if (fila.origen === "mencion") vistas.add(fila.xId);
  },
});

export async function unMes(o: OpcionesMes) {
  const { cadaMin, dueno, falla, mala, historia = 0, topeMicroUsd = 1e9, topePropioMicroUsd = topeMicroUsd - 1, calla = () => false } = o;
  const propias: Entrada[] = [];
  // Con el día de cobro 2 los treinta días caben en un solo ciclo: un solo tope.
  const ajustes = { diaDeCiclo: 2 };
  const menciones: Entrada[] = [];
  const datos = { propias, menciones };
  const m = montarCliente({ lectura: CON_RELECTURAS, dueno, topeMicroUsd, topePropioMicroUsd, ajustes, datos });
  const inicio = m.ciclo.ahora().getTime();
  for (let k = historia; k > 0; k -= 1) propias.push(nueva(-k * cadaMin, inicio));
  const ultimoDia: Partial<Record<Concepto, number>> = {};
  let agotado: number | null = null;
  /** El primer día en que lo propio llegó a su tope. */
  let propioDetenido: number | null = null;
  let contadas = 0;
  const primerDia = () => m.ciclo.ahora().getTime() - inicio < DIA_MIN * 60_000;
  const desde = () => (falla === undefined ? Infinity : primerDia() ? 1 : falla);
  const almacen = sinCifrasDesde(m.memoria.almacen, desde, String(BASE_ID + (mala ?? -1)));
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
  const guardadas = new Set<string>();
  let [vistas, pedidas] = [0, 0];
  for (let minuto = 0; minuto < DIAS * DIA_MIN; minuto += PASO_MIN) {
    for (let t = minuto - PASO_MIN + 1; t <= minuto; t += 1) {
      if (t < 0 || t % cadaMin !== 0 || calla(Math.floor(t / DIA_MIN))) continue;
      propias.push(nueva(t, inicio));
    }
    for (let t = minuto - PASO_MIN + 1; o.mencionCadaMin !== undefined && t <= minuto; t += 1) {
      if (t >= 0 && t % o.mencionCadaMin === 0) menciones.push(mencionEn(t, inicio));
    }
    const leido = await m.leer(anotandoMenciones(almacen, guardadas));
    const dia = Math.floor(minuto / DIA_MIN) + 1;
    if (leido.resultado === "ciclo" && leido.ciclo.resultado === "tope_de_gasto") agotado ??= dia;
    if (leido.resultado === "ciclo" && leido.ciclo.situacion.motivo === "tope_propio") propioDetenido ??= dia;
    for (const u of m.x.peticiones.slice(contadas)) ultimoDia[conceptoDe(u)] = dia;
    contadas = m.x.peticiones.length;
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
  const mostradas = await deLaHora(m.memoria, m.ciclo.ahora());
  const sinCifraDeHora = mostradas.filter((c) => c.estado === "sin_cifra").length;
  const reparto = repartoDe(m, tarifa);
  return { ...m, menciones, guardadas, porDia, mes, mostradas, sinCifraDeHora, reparto, agotado, propioDetenido, ultimoDia };
}
