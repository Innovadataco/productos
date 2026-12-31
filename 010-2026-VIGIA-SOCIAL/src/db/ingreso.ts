/**
 * La única puerta a las funciones de `vs010_ingreso` (E1-PR1b §5). Quién la importa lo fija el candado de camino único.
 * A la base van huellas, nunca el código de un enlace ni el token de una sesión. Cada función termina en uno de tres
 * desenlaces y no lanza: hecho, rechazo (`V1001`: la base dijo que no) o fallo (no respondió o respondió otra cosa).
 */
import type { PrismaClient } from "@prisma/client";
import { ErrorMostrable, motivoMostrable } from "@/errores";
import { baseDe } from "./prisma";
import { esFecha, filasDe, RespuestaDeSesionInesperada, unaFila } from "./respuesta";

type Base = Pick<PrismaClient, "$queryRaw">;

export type Desenlace<T> = Readonly<
  { estado: "hecho"; valor: T } | { estado: "rechazo" } | { estado: "fallo"; motivo: string }
>;

/**
 * Lo más que se espera cada llamada, con la conexión incluida: una base que no contesta no puede quedarse con su lugar
 * en el cupo. Está por encima de `lock_timeout` del rol (5 s) y por debajo del plazo del cupo (10 s).
 */
export const PLAZO_DE_BASE_MS = 8_000;

/** Lo que Prisma dice de una consulta propia que la base rechazó. */
const CONSULTA_FALLIDA = "P2010";
const RECHAZO_DE_LA_BASE = "V1001";
const LARGO_DE_IDENTIFICADOR = 32;

/**
 * Aquí y solo aquí se reconoce el rechazo: por el código que Prisma deja en la estructura del error, nunca por el texto
 * del mensaje, que puede traer valores. Con otra forma cuenta como fallo.
 */
export function esRechazoDeIngreso(error: unknown): boolean {
  const { code, meta } = (error ?? {}) as { code?: unknown; meta?: { code?: unknown } | null };
  return code === CONSULTA_FALLIDA && meta?.code === RECHAZO_DE_LA_BASE;
}

async function intentar<T>(db: Base | undefined, trabajo: (base: Base) => Promise<T>): Promise<Desenlace<T>> {
  let reloj: ReturnType<typeof setTimeout> | undefined;
  const plazo = new Promise<never>((_, rechazar) => {
    reloj = setTimeout(() => rechazar(new ErrorMostrable("La base no respondió a tiempo.")), PLAZO_DE_BASE_MS);
  });
  try {
    const hacer = async () => trabajo(db ?? (await baseDe("vs010_ingreso")));
    return Object.freeze({ estado: "hecho", valor: await Promise.race([hacer(), plazo]) });
  } catch (error) {
    if (esRechazoDeIngreso(error)) return Object.freeze({ estado: "rechazo" });
    return Object.freeze({ estado: "fallo", motivo: motivoMostrable(error) });
  } finally {
    clearTimeout(reloj);
  }
}

function exigir(condicion: boolean): void {
  if (!condicion) throw new RespuestaDeSesionInesperada();
}

function bytes(valor: unknown, largo?: number): Buffer {
  exigir(valor instanceof Uint8Array && valor.length > 0 && (largo === undefined || valor.length === largo));
  return Buffer.from(valor as Uint8Array);
}

function vencimiento(respuesta: unknown): Date {
  const { vence } = unaFila(respuesta);
  if (!esFecha(vence)) throw new RespuestaDeSesionInesperada();
  return vence;
}

export type EnlaceQueSirve = Readonly<{
  /** El del usuario; nulo si todavía no tiene llave. */
  identificador: Buffer | null;
  excluidas: readonly Buffer[];
}>;

function enlaceDe({ identificador, excluidas }: Record<string, unknown>): EnlaceQueSirve {
  // `array_agg` sin filas da NULL: es la lista vacía.
  const lista = excluidas === null ? [] : excluidas;
  if (!Array.isArray(lista)) throw new RespuestaDeSesionInesperada();
  return Object.freeze({
    identificador: identificador === null ? null : bytes(identificador, LARGO_DE_IDENTIFICADOR),
    excluidas: Object.freeze(lista.map((credencial) => bytes(credencial))),
  });
}

/** `null` si el enlace no sirve. No escribe nada. */
export function mirarEnlaceEnBase(enlace: Buffer, rpId: string, db?: Base): Promise<Desenlace<EnlaceQueSirve | null>> {
  return intentar(db, async (base) => {
    const [fila] = filasDe(
      await base.$queryRaw`SELECT identificador, excluidas FROM public.vs010_enlace_mirar(${enlace}::bytea, ${rpId}::text)`,
    );
    return fila ? enlaceDe(fila) : null;
  });
}

type DatosDeSesion = Readonly<{ sesion: Buffer; vidaMin: number; inactividadMin: number }>;
type DatosDelReto = Readonly<{ reto: Buffer; retoVence: Date; rpId: string }>;

export type DatosDeRegistro = DatosDeSesion &
  DatosDelReto &
  Readonly<{
    enlace: Buffer;
    credencial: Uint8Array;
    clavePublica: Uint8Array;
    algoritmo: number;
    contador: number;
    identificador: Buffer;
    equipo: "celular" | "computador";
    sincronizable: boolean;
  }>;

/** Gasta el enlace y el reto, guarda la llave y abre la sesión, todo o nada. Devuelve cuándo vence la sesión. */
export function completarRegistro(d: DatosDeRegistro, db?: Base): Promise<Desenlace<Date>> {
  return intentar(db, async (base) =>
    vencimiento(
      await base.$queryRaw`SELECT public.vs010_registro_completar(${d.enlace}::bytea, ${d.reto}::bytea, ${d.retoVence}::timestamptz, ${Buffer.from(d.credencial)}::bytea, ${Buffer.from(d.clavePublica)}::bytea, ${d.algoritmo}::integer, ${BigInt(d.contador)}::bigint, ${d.identificador}::bytea, ${d.rpId}::text, ${d.equipo}::text, ${d.sincronizable}::boolean, ${d.sesion}::bytea, ${d.vidaMin}::integer, ${d.inactividadMin}::integer) AS vence`,
    ),
  );
}

export type LlaveLeida = Readonly<{ clavePublica: Buffer; contador: number; identificador: Buffer }>;

/** El contador es `bigint` en la base y número en TypeScript: fuera del rango exacto, falla. */
function llaveDe({ clave_publica, contador, identificador }: Record<string, unknown>): LlaveLeida {
  if (typeof contador !== "bigint" || contador < 0n || contador > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new RespuestaDeSesionInesperada();
  }
  return Object.freeze({
    clavePublica: bytes(clave_publica),
    contador: Number(contador),
    identificador: bytes(identificador, LARGO_DE_IDENTIFICADOR),
  });
}

/** `null` si no hay una llave viva de ese dominio y de un usuario activo. */
export function leerLlave(credencial: Uint8Array, rpId: string, db?: Base): Promise<Desenlace<LlaveLeida | null>> {
  return intentar(db, async (base) => {
    const [fila] = filasDe(
      await base.$queryRaw`SELECT clave_publica, contador, identificador FROM public.vs010_llave_leer(${Buffer.from(credencial)}::bytea, ${rpId}::text)`,
    );
    return fila ? llaveDe(fila) : null;
  });
}

export type DatosDeEntrada = DatosDeSesion & DatosDelReto & Readonly<{ credencial: Uint8Array; contador: number }>;

/** Actualiza la llave, gasta el reto y abre la sesión. Devuelve cuándo vence. */
export function completarEntrada(d: DatosDeEntrada, db?: Base): Promise<Desenlace<Date>> {
  return intentar(db, async (base) =>
    vencimiento(
      await base.$queryRaw`SELECT public.vs010_entrada_completar(${Buffer.from(d.credencial)}::bytea, ${d.rpId}::text, ${d.reto}::bytea, ${d.retoVence}::timestamptz, ${BigInt(d.contador)}::bigint, ${d.sesion}::bytea, ${d.vidaMin}::integer, ${d.inactividadMin}::integer) AS vence`,
    ),
  );
}

/** Suma un fallo a la llave o al enlace; `false` si la base no lo conoce. */
export function anotarIntento(
  operacion: "registro" | "entrada",
  motivo: string,
  conocido: Readonly<{ credencial: Uint8Array } | { enlace: Uint8Array }>,
  db?: Base,
): Promise<Desenlace<boolean>> {
  const credencial = "credencial" in conocido ? Buffer.from(conocido.credencial) : null;
  const enlace = "enlace" in conocido ? Buffer.from(conocido.enlace) : null;
  return intentar(db, async (base) => {
    const { hecho } = unaFila(
      await base.$queryRaw`SELECT public.vs010_intento_anotar(${operacion}::text, ${motivo}::text, ${credencial}::bytea, ${enlace}::bytea) AS hecho`,
    );
    if (typeof hecho !== "boolean") throw new RespuestaDeSesionInesperada();
    return hecho;
  });
}

/** Borra lo vencido hace más del plazo de la base. Devuelve cuántas filas. */
export function purgarCuentas(db?: Base): Promise<Desenlace<number>> {
  return intentar(db, async (base) => {
    const { borradas } = unaFila(await base.$queryRaw`SELECT public.vs010_cuenta_purgar() AS borradas`);
    if (typeof borradas !== "number" || !Number.isSafeInteger(borradas) || borradas < 0) {
      throw new RespuestaDeSesionInesperada();
    }
    return borradas;
  });
}
