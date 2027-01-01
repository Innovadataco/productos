/**
 * Qué versiones de la clave maestra puede usar el agente: las que abren su comprobación guardada. El llavero que
 * entrega cambia con el tiempo, así que se pide en cada uso. Escribe además la línea que lee el vigía externo.
 */
import { anotarSinCaer } from "@/agente/ciclo";
import type { Reloj } from "@/agente/reloj";
import { abreComprobacion } from "@/cifrado/comprobacion";
import type { Llavero } from "@/cifrado/llavero";
import { motivoMostrable } from "@/errores";
import type { Registro } from "@/registro/log";

export type MotivoSinComprobar = "falta_comprobacion" | "no_abre" | "falta_clave" | "falla_la_base";

/** Solo las versiones comprobadas. `tandas` cambia cada vez que una vuelve a estarlo: lo contado antes no vale. */
export type LlaveroVigente = Llavero & { readonly tandas: ReadonlyMap<string, number> };

export interface DepsVigilante {
  /** El del entorno; vacío si falta o no sirve. */
  readonly llavero: Llavero;
  leer(): Promise<ReadonlyArray<{ readonly version: string; readonly sobre: unknown }>>;
  readonly reloj: Reloj;
  readonly registro: Registro;
}

export interface VigilanteDeClave {
  llavero(): LlaveroVigente;
  /** Mira lo que toque: todo cada hora, y si no, solo lo que falta. Nunca rechaza. */
  mirar(): Promise<void>;
}

/** Una base que no contesta no puede colgar el arranque ni el ciclo. */
export const PLAZO_DE_MIRADA_MS = 10_000;
const ENTRE_LINEAS_MS = 3_600_000;

/** Nulo: comprobada. */
type Estado = ReadonlyMap<string, MotivoSinComprobar | null>;
type Filas = Awaited<ReturnType<DepsVigilante["leer"]>>;

/** `causa` dice por qué no hay filas, sin datos ni direcciones: va a la línea del vigía. */
type Lectura = { readonly filas: Filas; readonly causa?: undefined } | { readonly filas: null; readonly causa: string };

const VENCIDA: Lectura = { filas: null, causa: `sin respuesta en ${PLAZO_DE_MIRADA_MS / 1000} s` };

async function leerConPlazo({ leer, reloj }: DepsVigilante): Promise<Lectura> {
  const plazo = new AbortController();
  const vencido = reloj.esperar(PLAZO_DE_MIRADA_MS, plazo.signal).then(() => VENCIDA);
  try {
    return await Promise.race([leer().then((filas) => ({ filas })), vencido]);
  } catch (error) {
    return { filas: null, causa: motivoMostrable(error) };
  } finally {
    plazo.abort();
  }
}

function evaluar(version: string, filas: Filas, llavero: Llavero): MotivoSinComprobar | null {
  const fila = filas.find((f) => f.version === version);
  if (!llavero.claves.has(version)) return "falta_clave";
  if (!fila) return "falta_comprobacion";
  return abreComprobacion(version, fila.sobre, llavero) ? null : "no_abre";
}

/** `todas`: se vuelven a abrir también las comprobadas. */
function mirado(antes: Estado, filas: Filas | null, llavero: Llavero, todas: boolean): Estado {
  const versiones = [...new Set([...llavero.claves.keys(), ...(filas ?? []).map((f) => f.version), ...antes.keys()])];
  return new Map(
    versiones.sort().flatMap((version): Array<[string, MotivoSinComprobar | null]> => {
      if (!todas && antes.get(version) === null) return [[version, null]];
      if (!filas) return [[version, "falla_la_base"]];
      // La que ya no está cargada ni guardada deja de existir.
      const existe = llavero.claves.has(version) || filas.some((f) => f.version === version);
      return existe ? [[version, evaluar(version, filas, llavero)]] : [];
    }),
  );
}

const resumen = (estado: Estado) => {
  const comprobadas = [...estado].filter(([, motivo]) => motivo === null).map(([version]) => version);
  const sinComprobar = [...estado]
    .filter(([, motivo]) => motivo !== null)
    .map(([version, motivo]) => ({ version: version as string | null, motivo }));
  // Sin ninguna versión de la que hablar no hay clave cargada: también se anuncia.
  if (estado.size === 0) sinComprobar.push({ version: null, motivo: "falta_clave" });
  return { comprobadas, sinComprobar };
};

type Linea = ReturnType<typeof resumen> & { readonly causa?: string };

function anotarLinea(registro: Registro, datos: Linea): void {
  const nivel = datos.sinComprobar.length === 0 ? "info" : "error";
  anotarSinCaer("estado de la clave maestra", () => registro[nivel]("estado de la clave maestra", datos));
}

export function crearVigilanteDeClave(d: DepsVigilante): VigilanteDeClave {
  let estado: Estado = new Map();
  let tandas: ReadonlyMap<string, number> = new Map();
  let tanda = 0;
  let ultimaCompleta: number | undefined;
  let dicho = "";

  const vigente = (): LlaveroVigente => ({
    activa: d.llavero.activa,
    claves: new Map([...d.llavero.claves].filter(([version]) => estado.get(version) === null)),
    tandas,
  });
  let entregado = vigente();

  const aplicar = (nuevo: Estado): void => {
    const vuelven = [...nuevo].filter(([version, motivo]) => motivo === null && estado.get(version) !== null);
    tandas = new Map([...tandas, ...vuelven.map(([version]) => [version, ++tanda] as const)]);
    estado = nuevo;
    entregado = vigente();
  };

  /** Toca todo la primera vez, cada hora y si el reloj retrocedió. */
  const tocaCompleta = (ahora: number): boolean =>
    ultimaCompleta === undefined || ahora < ultimaCompleta || ahora - ultimaCompleta >= ENTRE_LINEAS_MS;

  const mirar = async (): Promise<void> => {
    const ahora = d.reloj.ahora().getTime();
    const completa = tocaCompleta(ahora);
    const falta = [...estado.values()].some((motivo) => motivo !== null) || estado.size === 0;
    if (!completa && !falta) return;
    const { filas, causa } = await leerConPlazo(d);
    aplicar(mirado(estado, filas, d.llavero, completa));
    const datos: Linea = { ...resumen(estado), ...(causa ? { causa } : {}) };
    const texto = JSON.stringify(datos);
    if (completa) ultimaCompleta = ahora;
    if (completa || texto !== dicho) anotarLinea(d.registro, datos);
    dicho = texto;
  };

  return Object.freeze({ llavero: () => entregado, mirar });
}
