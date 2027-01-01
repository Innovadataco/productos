/**
 * Una sola revisión de todas las claves de un cliente: cuáles tienen algo que no vale y qué rige entonces. La usan
 * «Ahora» y el registro del agente. No devuelve ningún valor.
 */
import type { Transaccion } from "@/db/con-cliente";
import { ErrorMostrable } from "@/errores";
import { CATALOGO, definicionDe, type ClaveParametro } from "./catalogo";
import { leerParametro, toleraVariableMala, type Vigente } from "./leer";

export interface Ilegible {
  readonly clave: ClaveParametro;
  /** La guardada que no vale; nula si es la variable de entorno. */
  readonly version: number | null;
  /** `nada`: tampoco vale la variable que la reemplazaría, y esa clave da error. */
  readonly rige: "version_anterior" | "entorno" | "omision" | "maximo" | "nada";
}

type Entorno = Readonly<Record<string, string | undefined>>;
interface Ultima {
  readonly clave: string;
  readonly valor: unknown;
  readonly version: number;
}

const RIGE: Readonly<Record<Vigente<unknown>["origen"], Ilegible["rige"]>> = {
  base: "version_anterior",
  entorno: "entorno",
  omision: "omision",
  maximo: "maximo",
};

function vale(clave: ClaveParametro, valor: unknown): boolean {
  try {
    definicionDe(clave).validar(valor);
    return true;
  } catch {
    return false;
  }
}

async function revisar(
  tx: Transaccion,
  clave: ClaveParametro,
  ultima: Ultima | undefined,
  entorno: Entorno,
): Promise<Ilegible | null> {
  if (ultima ? vale(clave, ultima.valor) : !toleraVariableMala(clave)) return null;
  try {
    const { danado, origen } = await leerParametro(tx, clave, entorno);
    return danado ? { clave, version: danado.version, rige: RIGE[origen] } : null;
  } catch (error) {
    // Una falla de la base sale como error; una variable mala no tapa las demás claves.
    if (!(error instanceof ErrorMostrable)) throw error;
    return { clave, version: ultima?.version ?? null, rige: "nada" };
  }
}

/** Se llama dentro de `conCliente`. Con todo en orden cuesta una consulta. */
export async function revisarParametros(tx: Transaccion, entorno: Entorno = process.env): Promise<readonly Ilegible[]> {
  const claves = (Object.keys(CATALOGO) as ClaveParametro[]).filter((clave) => !definicionDe(clave).soloEntorno);
  // Solo las del catálogo: antes de la 0057 se podían guardar claves inventadas, de cualquier tamaño.
  const filas = await tx.$queryRaw<Ultima[]>`
    SELECT DISTINCT ON (clave) clave, valor, version FROM parametro WHERE clave = ANY(${claves}::text[])
    ORDER BY clave, version DESC`;
  const ultimas = new Map(filas.map((f) => [f.clave, f]));
  const ilegibles: Ilegible[] = [];
  for (const clave of claves) {
    const ilegible = await revisar(tx, clave, ultimas.get(clave), entorno);
    if (ilegible) ilegibles.push(ilegible);
  }
  return ilegibles;
}
