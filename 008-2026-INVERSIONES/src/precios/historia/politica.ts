/**
 * Política de ritmo de la descarga de la historia (E2b-Y, plan §3). Uso personal y moderado del endpoint no oficial de
 * Yahoo: pausa fija (sin azar ni rotación de User-Agent), una corrida de a lo sumo 40 especies y cortes que paran todo
 * en vez de insistir ni evadir.
 * - Red o 5xx: 2 reintentos, a los 30 y a los 60 s. Después, la especie queda con ese código y sigue la siguiente.
 * - 429: espera 5 min y reintenta una vez. El segundo 429 seguido de una misma especie corta, y el tercero de la corrida también.
 * - 401, 403 y 999 cortan al primero. También cortan el tope diario y un contador que no se puede escribir.
 * - Después de un corte no se pide nada más (lo garantiza quien llama: `corte` no nulo).
 * El contador del día (obligatorio) cuenta cada pedido real (tope de 160) en un archivo 600 que falla cerrado, y un corte deja en él
 * la marca `AAAA-MM-DD CORTE`: con esa marca no se pide nada más hasta el día siguiente. Se escribe de forma atómica (temporal + rename).
 */
import { randomBytes } from "node:crypto";
import { closeSync, constants, lstatSync, openSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs";

/** Abre sin seguir enlaces, hace `trabajo` con el descriptor y lo cierra siempre. */
function conArchivo<T>(ruta: string, banderas: number, trabajo: (fd: number) => T): T {
  const fd = openSync(ruta, banderas | constants.O_NOFOLLOW, MODO_PRIVADO);
  try {
    return trabajo(fd);
  } finally {
    closeSync(fd);
  }
}

export const PAUSA_FIJA_MS = 10_000;
export const MAX_ESPECIES_CORRIDA = 40;
export const ESPERAS_REINTENTO_MS: readonly number[] = [30_000, 60_000];
export const ESPERA_429_MS = 300_000;
export const TOPE_PEDIDOS_DIA = 160;
/** Al tercer 429 de la corrida (aunque cada especie se haya recuperado), corte. */
export const MAX_429_CORRIDA = 3;
/** Salida del CLI cuando la política corta la corrida (bloqueo o tope diario). */
export const SALIDA_CORTE = 7;

const CODIGO_429 = "YAHOO_HTTP_429";
const CORTES_AL_PRIMERO: ReadonlySet<string> = new Set(["YAHOO_HTTP_401", "YAHOO_HTTP_403", "YAHOO_HTTP_999", "TOPE_DIARIO", "CONTADOR_ERROR"]);
const ES_5XX = /^YAHOO_HTTP_5[0-9]{2}$/;

export type RespuestaPolitica = { readonly ok: true } | { readonly ok: false; readonly codigo: string };

export interface IntentoPolitica<R extends RespuestaPolitica> {
  readonly resultado: R;
  /** Veces que se llamó a `pedir` (el primero y los reintentos). */
  readonly pedidos: number;
  /** El código que cortó la corrida, o null. Después de un corte no se pide nada más. */
  readonly corte: string | null;
  /** Cuántos 429 vio esta especie (para sumarlos a la cuenta de la corrida). */
  readonly n429: number;
}

const esDeRed = (codigo: string): boolean => codigo === "YAHOO_RED" || ES_5XX.test(codigo);

/**
 * Pide una especie con la política de reintentos y cortes. `pedir` no lanza: los fallos vuelven como código.
 * `previos429` son los 429 que ya vio la corrida antes de esta especie: el tercero de la corrida corta sin esperar.
 */
export async function pedirConPolitica<R extends RespuestaPolitica>(
  pedir: () => Promise<R>,
  esperar: (ms: number) => Promise<void>,
  previos429: number = 0,
): Promise<IntentoPolitica<R>> {
  let pedidos = 0;
  let n429 = 0;
  let reintentosDeRed = 0;
  let hubo429 = false;
  for (;;) {
    const resultado = await pedir();
    pedidos += 1;
    if (resultado.ok) return { resultado, pedidos, corte: null, n429 };
    const codigo = resultado.codigo;
    if (CORTES_AL_PRIMERO.has(codigo)) return { resultado, pedidos, corte: codigo, n429 };
    if (codigo === CODIGO_429) {
      n429 += 1;
      if (hubo429 || previos429 + n429 >= MAX_429_CORRIDA) return { resultado, pedidos, corte: codigo, n429 };
      hubo429 = true;
      await esperar(ESPERA_429_MS);
      continue;
    }
    hubo429 = false;
    const espera = esDeRed(codigo) ? ESPERAS_REINTENTO_MS[reintentosDeRed] : undefined;
    if (espera === undefined) return { resultado, pedidos, corte: null, n429 };
    reintentosDeRed += 1;
    await esperar(espera);
  }
}

export interface ContadorDia {
  readonly pedidosHoy: number;
  /** ¿Hay una marca de corte de hoy en el contador? */
  readonly corteHoy: boolean;
  /** Falso con la marca de corte de hoy o con el tope alcanzado. */
  puedePedir(): boolean;
  /** Cuenta un pedido y lo escribe en el archivo; lanza si no puede escribirlo (falla cerrado). */
  registrar(): void;
  /** Deja `AAAA-MM-DD CORTE` en el archivo: no se vuelve a pedir hasta el día siguiente. Lanza si no puede escribirlo. */
  cortar(): void;
}

export type CodigoContador = "CONTADOR_PERMISOS" | "CONTADOR_NO_REGULAR" | "CONTADOR_INVALIDO" | "CONTADOR_ESCRITURA";

export type ResultadoContador = { readonly ok: true; readonly contador: ContadorDia } | { readonly ok: false; readonly codigo: CodigoContador };

/** `AAAA-MM-DD N` o `AAAA-MM-DD CORTE` y un salto de línea; N sin ceros a la izquierda y de hasta 6 dígitos. */
const LINEA_CONTADOR = /^([0-9]{4}-[0-9]{2}-[0-9]{2}) (0|[1-9][0-9]{0,5}|CORTE)\n$/;
const MARCA_CORTE = "CORTE";
const MODO_PRIVADO = 0o600;

type Lectura = { readonly ok: true; readonly pedidos: number; readonly corte: boolean } | { readonly ok: false; readonly codigo: CodigoContador };

/** El archivo existente, mirado sin seguir enlaces: regular, del usuario, 600 y con la forma exacta. */
function leerContador(ruta: string, hoy: string): Lectura {
  const s = lstatSync(ruta);
  if (!s.isFile()) return { ok: false, codigo: "CONTADOR_NO_REGULAR" };
  if ((s.mode & 0o777) !== MODO_PRIVADO || s.uid !== process.getuid?.()) return { ok: false, codigo: "CONTADOR_PERMISOS" };
  let texto: string;
  try {
    texto = conArchivo(ruta, constants.O_RDONLY, (fd) => readFileSync(fd, "utf8"));
  } catch {
    return { ok: false, codigo: "CONTADOR_INVALIDO" };
  }
  const m = LINEA_CONTADOR.exec(texto);
  if (!m) return { ok: false, codigo: "CONTADOR_INVALIDO" };
  const deHoy = m[1] === hoy;
  return { ok: true, pedidos: deHoy && m[2] !== MARCA_CORTE ? Number(m[2]) : 0, corte: deHoy && m[2] === MARCA_CORTE };
}

function crearContador(ruta: string, hoy: string): Lectura {
  try {
    conArchivo(ruta, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL, (fd) => writeFileSync(fd, `${hoy} 0\n`));
    return { ok: true, pedidos: 0, corte: false };
  } catch {
    return { ok: false, codigo: "CONTADOR_ESCRITURA" };
  }
}

/** Escribe el contador de forma atómica: un temporal 600 (O_EXCL, sin seguir enlaces) en la misma carpeta y `rename`. */
function escribirAtomico(ruta: string, texto: string): void {
  const temporal = `${ruta}.${process.pid}.${randomBytes(6).toString("hex")}.tmp`;
  try {
    conArchivo(temporal, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL, (fd) => writeFileSync(fd, texto));
    renameSync(temporal, ruta);
  } catch (e) {
    try {
      unlinkSync(temporal);
    } catch {
      // el temporal puede no haberse creado
    }
    throw e;
  }
}

function existe(ruta: string): boolean {
  try {
    lstatSync(ruta);
    return true;
  } catch {
    return false;
  }
}

/** Abre (o crea 600) el contador del día. Cualquier duda es un código y no se pide nada: falla cerrado. */
export function abrirContadorDia(ruta: string, hoy: string, tope: number = TOPE_PEDIDOS_DIA): ResultadoContador {
  const lectura = existe(ruta) ? leerContador(ruta, hoy) : crearContador(ruta, hoy);
  if (!lectura.ok) return lectura;
  let pedidos = lectura.pedidos;
  let corte = lectura.corte;
  const contador: ContadorDia = {
    get pedidosHoy() {
      return pedidos;
    },
    get corteHoy() {
      return corte;
    },
    puedePedir: () => !corte && pedidos < tope,
    registrar: () => {
      escribirAtomico(ruta, `${hoy} ${pedidos + 1}\n`);
      pedidos += 1;
    },
    cortar: () => {
      escribirAtomico(ruta, `${hoy} ${MARCA_CORTE}\n`);
      corte = true;
    },
  };
  return { ok: true, contador };
}
