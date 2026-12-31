/**
 * Valor vigente de un parámetro (ADR_004): la versión mayor del cliente en la base > variable de entorno > omisión
 * documentada. El que manda se valida; si no vale, hay error: nunca se pasa al siguiente en silencio.
 */
import type { Transaccion } from "@/db/con-cliente";
import { definicionDe, type ClaveParametro, type VigenteDe } from "./catalogo";

export interface Vigente<T> {
  readonly valor: T;
  readonly origen: "base" | "entorno" | "omision";
  /** Versión de la fila de la base; nula si no viene de ella. */
  readonly version: number | null;
}

type Entorno = Readonly<Record<string, string | undefined>>;
type Fila = { readonly valor: unknown; readonly version: number };

function validado<T>(validar: (valor: unknown) => T, valor: unknown, clave: string, origen: string): T {
  try {
    return validar(valor);
  } catch (error) {
    throw new Error(`El parámetro «${clave}» ${origen} no es válido: ${(error as Error).message}.`);
  }
}

/** Sin la base: la variable de entorno o, si no está, la omisión. */
function sinBase<K extends ClaveParametro>(clave: K, entorno: Entorno): Vigente<VigenteDe<K>> {
  const definicion = definicionDe(clave);
  const texto = entorno[definicion.variable];
  if (texto) {
    const origen = `de la variable ${definicion.variable}`;
    const valor = validado(definicion.validar, definicion.desdeTexto(texto), clave, origen);
    return { valor, origen: "entorno", version: null };
  }
  return { valor: definicion.omision, origen: "omision", version: null };
}

export function resolverParametro<K extends ClaveParametro>(
  clave: K,
  fila: Fila | null,
  entorno: Entorno,
): Vigente<VigenteDe<K>> {
  const definicion = definicionDe(clave);
  // La base también se lo niega a la web; aquí no se toma venga de quien venga.
  if (!fila || definicion.soloEntorno) return sinBase(clave, entorno);
  const valor = validado(definicion.validar, fila.valor, clave, `de la base (versión ${fila.version})`);
  const deLaBase = { valor, origen: "base", version: fila.version } as const;
  if (!definicion.soloAprieta) return deLaBase;
  const piso = sinBase(clave, entorno);
  return Number(piso.valor) < Number(valor) ? piso : deLaBase;
}

/** Se llama dentro de `conCliente`: la seguridad por fila deja ver solo las filas del cliente fijado. */
export async function leerParametro<K extends ClaveParametro>(
  tx: Transaccion,
  clave: K,
  entorno: Entorno = process.env,
): Promise<Vigente<VigenteDe<K>>> {
  if (definicionDe(clave).soloEntorno) return resolverParametro(clave, null, entorno);
  const fila = await tx.parametro.findFirst({
    where: { clave },
    orderBy: { version: "desc" },
    select: { valor: true, version: true },
  });
  return resolverParametro(clave, fila, entorno);
}
