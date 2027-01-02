/**
 * El ciclo de borrar: primero la purga de avisos, que no es de ningún cliente, y después cada cliente activo, en pausa o
 * no, con permiso o sin él. No espera a X ni al modelo. Cada paso va por su cuenta: el que falla se anota y los demás
 * siguen.
 */
import { anotarSinCaer } from "@/agente/ciclo";
import { porCadaCliente } from "@/agente/por-cliente";
import type { Reloj } from "@/agente/reloj";
import { crearAlmacenQueEncola } from "@/analisis/almacen-que-encola";
import { pasarATotales, vencer } from "@/analisis/barrido";
import { encolar, quitarOlvidadas, type Pasada } from "@/analisis/encolar";
import { crearEsperaUnica, esperandoPoco, type EsperaUnica } from "@/analisis/espera-unica";
import type { Transaccion } from "@/db/con-cliente";
import type { EnTransaccion } from "@/gasto/transaccion";
import { borrarVencido } from "@/lectura/borrar";
import { datosDeError } from "@/lectura/registro-de-error";
import { definicionDe, type VigenteDe } from "@/parametros/catalogo";
import { leerParametro } from "@/parametros/leer";
import type { Registro } from "@/registro/log";

export interface DepsBorrar {
  /** En su transacción: ver `purgarAvisos`. */
  purgarAvisos(): Promise<number>;
  clientes(): Promise<readonly string[]>;
  enCliente(cliente: string): EnTransaccion;
  readonly reloj: Reloj;
  readonly registro: Registro;
  readonly entorno?: Readonly<Record<string, string | undefined>>;
}

/** Cada sentencia tiene que caber en el plazo de una transacción; lo que no alcance queda para el minuto siguiente. */
const POR_LOTE = 500;
const LOTES_POR_PASADA = 20;
const AJUSTES = Object.freeze({ borradoPorLote: POR_LOTE, borradoLotesPorPasada: LOTES_POR_PASADA });

/**
 * Lo que dura su turno. Lo recién leído lo encola la propia lectura al terminar, ya con las publicaciones del cliente
 * guardadas; antes de eso se clasificaría sin su contexto. Aquí solo se recoge lo que una lectura caída dejó.
 */
const LO_QUE_DURA_UNA_LECTURA_MS = 5 * 60_000;

interface Vuelta {
  readonly d: DepsBorrar;
  readonly cliente: string;
  readonly senal: AbortSignal;
  readonly espera: EsperaUnica;
}

/** `nada` si falla. */
async function paso<T>({ d, cliente }: Vuelta, nombre: string, nada: T, fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (error) {
    anotarSinCaer("falló un paso del borrado", () =>
      d.registro.error("falló un paso del borrado", { ciclo: "borrar", cliente, paso: nombre, ...datosDeError(error) }),
    );
    return nada;
  }
}

/** Una transacción por lote, hasta que uno no se llene. Todos piden el candado del análisis. */
async function porLotes(v: Vuelta, fn: (tx: Transaccion) => Promise<number>): Promise<void> {
  const enTransaccion = esperandoPoco(v.d.enCliente(v.cliente));
  for (let lote = 0; lote < LOTES_POR_PASADA && !v.senal.aborted; lote += 1) {
    if ((await enTransaccion(fn)) < POR_LOTE) return;
  }
}

/** Un paso que pide el candado del análisis. Si en esta vuelta ya venció una espera por él, queda para la próxima. */
async function pasoDelAnalisis(v: Vuelta, nombre: string, fn: (tx: Transaccion) => Promise<number>): Promise<void> {
  if (v.espera.vencio()) return;
  await paso(v, nombre, undefined, () =>
    porLotes(v, fn).catch((error: unknown) => {
      v.espera.anotar(error);
      throw error;
    }),
  );
}

/** Cada parámetro en su transacción: que uno esté dañado no se lleva al otro. `undefined` si no se pudo leer. */
const parametro = <K extends "zona_horaria" | "retencion_clasificacion_dias">(v: Vuelta, clave: K) =>
  paso<VigenteDe<K> | undefined>(v, "parametros", undefined, () =>
    v.d.enCliente(v.cliente)(async (tx) => (await leerParametro(tx, clave, v.d.entorno)).valor),
  );

/**
 * Pasar a totales borra el detalle sin vuelta atrás: sin poder leer cuántos días se conserva, se deja para otra vuelta.
 * Un valor dañado no llega aquí como falla: rige el máximo del catálogo (`anteUnDanado`).
 */
async function aTotales(v: Vuelta, pasada: () => Pasada, zona: string, dias: number | undefined): Promise<void> {
  if (dias === undefined) {
    v.d.registro.warn("no se pasa a totales: no se supo cuántos días se conserva", { ciclo: "borrar", cliente: v.cliente });
    return;
  }
  await pasoDelAnalisis(v, "totales", (tx) => pasarATotales(tx, { ...pasada(), zona, dias }));
}

async function atender(v: Vuelta): Promise<void> {
  const { d, cliente } = v;
  // La zona solo redondea horas y agrupa por día: si no se puede leer, con la de omisión se sigue borrando.
  const zona = (await parametro(v, "zona_horaria")) ?? definicionDe("zona_horaria").omision;
  const dias = await parametro(v, "retencion_clasificacion_dias");
  const ahora = () => d.reloj.ahora();
  await paso(v, "publicaciones", undefined, async () => {
    const almacen = crearAlmacenQueEncola({
      clienteId: cliente, enTransaccion: d.enCliente(cliente), ahora, zona, registro: d.registro, espera: v.espera,
    });
    const { quedan } = await borrarVencido(almacen, AJUSTES, v.senal);
    if (quedan && !v.senal.aborted) d.registro.warn("puede quedar algo vencido sin borrar", { ciclo: "borrar", cliente });
  });
  const pasada = () => ({ ahora: ahora(), maximo: POR_LOTE });
  await pasoDelAnalisis(v, "olvidadas", (tx) => quitarOlvidadas(tx, pasada()));
  const leidasHasta = new Date(ahora().getTime() - LO_QUE_DURA_UNA_LECTURA_MS);
  await pasoDelAnalisis(v, "encolar", (tx) => encolar(tx, { ...pasada(), leidasHasta }));
  // Lo que un borrado anterior dejó sin cortar.
  await pasoDelAnalisis(v, "vencidas", async (tx) => (await vencer(tx, { ...pasada(), zona })).cortadas);
  await aTotales(v, pasada, zona, dias);
  if (v.espera.vencio()) {
    d.registro.warn("el análisis está ocupado: lo que falta queda para la otra vuelta", { ciclo: "borrar", cliente });
  }
}

/** Antes de repartir: corre aunque no haya ningún cliente, ni canal, ni clave, o aunque pedirlos falle. */
async function purgarLosAvisos(d: DepsBorrar): Promise<void> {
  try {
    await d.purgarAvisos();
  } catch (error) {
    anotarSinCaer("falló la purga de avisos", () =>
      d.registro.error("falló la purga de avisos", { ciclo: "borrar", ...datosDeError(error) }),
    );
  }
}

export function crearTareaBorrar(d: DepsBorrar): (senal: AbortSignal) => Promise<void> {
  let vueltas = 0;
  return async (senal) => {
    const vuelta = vueltas++;
    const alFallar = (cliente: string, error: unknown): void =>
      d.registro.error("falló un cliente al borrar", { ciclo: "borrar", cliente, ...datosDeError(error) });
    await purgarLosAvisos(d);
    await porCadaCliente(await d.clientes(), { vuelta, aLaVez: 1, senal, alFallar }, (cliente) =>
      atender({ d, cliente, senal, espera: crearEsperaUnica() }),
    );
  };
}
