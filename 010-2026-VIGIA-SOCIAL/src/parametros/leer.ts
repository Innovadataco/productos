/**
 * Valor vigente de un parámetro (ADR_004): la versión mayor del cliente en la base > variable de entorno > omisión
 * documentada.
 *
 * Un valor guardado que no vale no calla nada: rige lo que su clave declare (`anteUnDanado`) y queda dicho en `danado`.
 * Una variable de entorno mala sí es un error, salvo que la clave declare otra cosa. Una falla de la base no es un valor
 * dañado: sigue siendo error.
 */
import type { Transaccion } from "@/db/con-cliente";
import { ErrorMostrable, motivoMostrable } from "@/errores";
import { definicionDe, type AnteUnDanado, type ClaveParametro, type VigenteDe } from "./catalogo";

export interface Vigente<T> {
  readonly valor: T;
  /** `maximo`: el del catálogo, porque lo guardado o la variable no vale. */
  readonly origen: "base" | "entorno" | "omision" | "maximo";
  /** Versión de la fila de la base que rige; nula si no viene de ella. */
  readonly version: number | null;
  /** Solo si algo no vale: la versión dañada, o nula si es la variable de entorno. */
  readonly danado?: { readonly version: number | null };
}

export interface Fila {
  readonly valor: unknown;
  readonly version: number;
}

type Entorno = Readonly<Record<string, string | undefined>>;

/** Cuántas versiones se miran hacia atrás en busca de una que valga, y de a cuántas: la transacción tiene 5 s. */
export const VERSIONES_MAXIMAS = 500;
const TANDA = 100;

/** Con el motivo solo si lo escribió un validador propio: nunca el valor. */
function validado<T>(validar: (valor: unknown) => T, valor: unknown, clave: string, origen: string): T {
  try {
    return validar(valor);
  } catch (error) {
    const motivo = motivoMostrable(error).replace(/\.$/, "");
    throw new ErrorMostrable(`El parámetro «${clave}» ${origen} no es válido: ${motivo}.`);
  }
}

function vale(clave: ClaveParametro, valor: unknown): boolean {
  try {
    definicionDe(clave).validar(valor);
    return true;
  } catch {
    return false;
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

/** El menor entre esa versión y la variable u omisión. */
function elMenor<K extends ClaveParametro>(
  clave: K,
  deLaBase: Vigente<VigenteDe<K>>,
  entorno: Entorno,
): Vigente<VigenteDe<K>> {
  const piso = sinBase(clave, entorno);
  return Number(piso.valor) < Number(deLaBase.valor) ? piso : deLaBase;
}

const deLaFila = <K extends ClaveParametro>(clave: K, { valor, version }: Fila): Vigente<VigenteDe<K>> => ({
  valor: definicionDe(clave).validar(valor),
  origen: "base",
  version,
});

interface Conducta {
  /** Si mira versiones anteriores. */
  readonly usaLaAnterior: boolean;
  /** Si lo que rige entonces es el valor habitual, y así se puede decir en pantalla. */
  readonly rigeLoHabitual: boolean;
  /** La última versión no vale; `anterior` es la que rige con ella según `usaLaAnterior`, si hay alguna válida. */
  siDanada<K extends ClaveParametro>(clave: K, anterior: Fila | undefined, entorno: Entorno): Vigente<VigenteDe<K>>;
  /** Manda la variable de entorno y no vale. Sin esto, es un error. */
  siVariableMala?<K extends ClaveParametro>(clave: K): Vigente<VigenteDe<K>>;
}

const elMaximo = <K extends ClaveParametro>(clave: K): Vigente<VigenteDe<K>> => ({
  valor: definicionDe(clave).rango!.maximo as VigenteDe<K>,
  origen: "maximo",
  version: null,
});

const CONDUCTAS: Readonly<Record<AnteUnDanado, Conducta>> = {
  ultima_valida: {
    usaLaAnterior: true,
    rigeLoHabitual: true,
    siDanada: (clave, anterior, entorno) => {
      if (!anterior) return sinBase(clave, entorno);
      const deLaBase = deLaFila(clave, anterior);
      return definicionDe(clave).soloAprieta ? elMenor(clave, deLaBase, entorno) : deLaBase;
    },
  },
  menor: {
    usaLaAnterior: true,
    rigeLoHabitual: true,
    siDanada: (clave, anterior, entorno) =>
      anterior ? elMenor(clave, deLaFila(clave, anterior), entorno) : sinBase(clave, entorno),
  },
  maximo: {
    usaLaAnterior: false,
    rigeLoHabitual: false,
    siDanada: (clave) => elMaximo(clave),
    siVariableMala: elMaximo,
  },
};

const conductaDe = (clave: ClaveParametro): Conducta => CONDUCTAS[definicionDe(clave).anteUnDanado];

/** Si con esa clave dañada lo que rige es lo habitual. */
export const rigeLoHabitual = (clave: ClaveParametro): boolean => conductaDe(clave).rigeLoHabitual;

/** Si su variable de entorno mala no es un error, sino que rige otra cosa. */
export const toleraVariableMala = (clave: ClaveParametro): boolean => conductaDe(clave).siVariableMala !== undefined;

/** Sin fila que mande: la variable o la omisión. */
function delEntorno<K extends ClaveParametro>(clave: K, entorno: Entorno): Vigente<VigenteDe<K>> {
  const { siVariableMala } = conductaDe(clave);
  try {
    return sinBase(clave, entorno);
  } catch (error) {
    if (!siVariableMala) throw error;
    return { ...siVariableMala(clave), danado: { version: null } };
  }
}

/** `filas`: las versiones guardadas, de la más nueva a la más vieja (las que hayan hecho falta). */
export function resolverParametro<K extends ClaveParametro>(
  clave: K,
  filas: readonly Fila[],
  entorno: Entorno,
): Vigente<VigenteDe<K>> {
  const definicion = definicionDe(clave);
  const [ultima] = filas;
  // Lo que solo sale del entorno no se toma de la base, venga de quien venga.
  if (!ultima || definicion.soloEntorno) return delEntorno(clave, entorno);
  if (vale(clave, ultima.valor)) {
    const deLaBase = deLaFila(clave, ultima);
    return definicion.soloAprieta ? elMenor(clave, deLaBase, entorno) : deLaBase;
  }
  const anterior = filas.find((f) => vale(clave, f.valor));
  return { ...conductaDe(clave).siDanada(clave, anterior, entorno), danado: { version: ultima.version } };
}

/** La última versión y, si no vale y su clave usa la anterior, las de atrás por tandas hasta dar con una que valga. */
async function filasDe(tx: Transaccion, clave: ClaveParametro): Promise<readonly Fila[]> {
  const consulta = { orderBy: { version: "desc" }, select: { valor: true, version: true } } as const;
  const ultima = await tx.parametro.findFirst({ where: { clave }, ...consulta });
  if (!ultima) return [];
  let filas: readonly Fila[] = [ultima];
  if (vale(clave, ultima.valor) || !conductaDe(clave).usaLaAnterior) return filas;
  let tanda: readonly Fila[] = filas;
  while (!tanda.some((f) => vale(clave, f.valor)) && filas.length < VERSIONES_MAXIMAS) {
    const where = { clave, version: { lt: filas[filas.length - 1]!.version } };
    tanda = await tx.parametro.findMany({ where, ...consulta, take: Math.min(TANDA, VERSIONES_MAXIMAS - filas.length) });
    if (tanda.length === 0) break;
    filas = [...filas, ...tanda];
  }
  return filas;
}

/** Se llama dentro de `conCliente`: la seguridad por fila deja ver solo las filas del cliente fijado. */
export async function leerParametro<K extends ClaveParametro>(
  tx: Transaccion,
  clave: K,
  entorno: Entorno = process.env,
): Promise<Vigente<VigenteDe<K>>> {
  if (definicionDe(clave).soloEntorno) return resolverParametro(clave, [], entorno);
  return resolverParametro(clave, await filasDe(tx, clave), entorno);
}
