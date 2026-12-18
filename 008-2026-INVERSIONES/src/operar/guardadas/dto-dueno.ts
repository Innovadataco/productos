/**
 * D-039 fase 2 (orden del Líder, 17:11) · el DTO CERRADO del dueño: la respuesta y la fila del dueño se ARMAN campo por campo, también en lo anidado.
 * Se copia solo lo permitido; no se filtra lo que sobra de una forma más grande. Si un dato no está aquí, no puede salir, aunque el origen lo traiga (una decisión con
 * `cajaDespues`, una fila con `saldo`, un elemento de `degradadas` con otro campo). Puro.
 * - `copiarVistaDueno` y `copiarDecision`: la vista (`vista` de la respuesta y `resultado.tecnica` de la fila).
 * - `copiarEntradasDueno`, `copiarPrecioDueno`, `copiarVersionesDueno` y `copiarResultadoDueno`: lo que lleva la fila. Sus productos llevan una MARCA de tipo (`unique symbol`): un literal,
 *   un spread o un valor de la familia no compilan donde se pide `PartesDeLaFilaDueno` (`armarFilaDueno`); la única forma de obtenerlos es copiar. Ronda 2 de E1 (type-design H1).
 * - Los esquemas (`ESQUEMA_*_DUENO`) son el árbol de claves profundas (un arreglo lleva el esquema de su elemento) y del tipo `Esquema` de esquema-claves.ts. El compilador exige que cada uno coincida
 *   con su tipo en los dos sentidos (ni una clave de más ni una de menos): `EsquemaDe<T>` y `Exacto`, también para `recibidas`, la respuesta HTTP y la fila completa (`FilaDueno`).
 *   El escritor (`armarFila`, con la caja NO_APLICA) los usa para fallar cerrado, y el detector de claves-del-portafolio.ts es la segunda capa.
 */
import type { BloquePunta, CifraDecision, DecisionRespuesta, FilaDecision, SeccionDecision, VistaDecision } from "@/app/operar/decision/vista";
import type { EspecieDeLaOrden, RespuestaDueno, VistaDueno } from "@/app/operar/tipos-simulador";
import { CLAVES_PUNTA, CLAVES_SIMULACION, CLAVES_YAHOO } from "@/operar/pantalla/entrada";
import { CLAVES_PRECIO_ESCRITO, CLAVE_PRECIO_ESCRITO, VALOR_PRECIO_ESCRITO } from "@/operar/pantalla/marca-precio-escrito";
import { ORDEN_SENALES_VIGENTE, ordenDeSenales, type ClaveOrdenSenalV1, type ClaveOrdenSenalV2, type ClaveOrdenSenalV3 } from "@/operar/senales/orden-senales";
import { esEstadoConUmbral, MOTIVOS_SIN_DATO, type ClaveConUmbral, type EstadoSenal, type MotivoSinDatoDe, type Senal, type SenalAviso, type UnidadDe, type ValorConUmbral, type ValorInformativo, type ValorPuntas } from "@/operar/senales/tipos";
import { esFilaDeUmbrales, type RefUmbralesSenales, type UmbralesSenales } from "@/operar/senales/umbrales";
import { VERSION_SENALES, VERSION_SENALES_V1, VERSION_SENALES_V2, VERSION_SENALES_V3 } from "@/operar/senales/version";
import { elementosDe, esPlano, tieneToJSON, type Esquema } from "./esquema-claves";
import { tieneUmbral, umbralCumple, valorCumpleForma, type VersionForma } from "./formas-valor";
import type { DecisionOmitida, EntradasGuardadas, FilaSimulacion, ParteDegradada, PrecioUsado, PuntaGuardada, VersionesGuardadas } from "./tipos";

// ---- la comprobación de tipos de los esquemas
type Hoja = true;
type Claves<T> = T extends unknown ? Exclude<keyof T, symbol> : never;
type De<T, K extends PropertyKey> = T extends unknown ? (K extends keyof T ? T[K] : never) : never;
type Primitivo = string | number | boolean | bigint | null | undefined;
/** El árbol de claves de `T`: `true` en las hojas, `[esquema del elemento]` en los arreglos, y un objeto con TODAS las claves (también las opcionales; sin la marca) en los objetos; una unión de objetos junta las claves de todas sus ramas. */
export type EsquemaDe<T> = [T] extends [Primitivo]
  ? Hoja
  : [NonNullable<T>] extends [readonly (infer U)[]]
    ? readonly [EsquemaDe<U>]
    : { readonly [K in Claves<NonNullable<T>>]-?: EsquemaDe<De<NonNullable<T>, K>> };
/** Verdadero solo si A y B son el mismo tipo. */
export type Exacto<A, B> = (<X>() => X extends A ? 1 : 2) extends <X>() => X extends B ? 1 : 2 ? true : false;
/** Falla al compilar si el esquema no es EXACTAMENTE el del tipo. */
type Comprobar<T extends true> = T;

// ---- la marca: solo `copiar*` produce estos tipos
declare const MARCA_DUENO: unique symbol;
type Marca<N extends string> = { readonly [MARCA_DUENO]: N };
/** Los objetos que salieron de un `copiar*`, por identidad. Privado del módulo: nada de fuera puede agregar a él, y un spread o una copia no queda registrado. */
const DE_COPIAR = new WeakSet<object>();
/** Pone la marca (de tipo) y registra el objeto (de ejecución). Único lugar del módulo donde se afirma el tipo marcado: lo usan solo los `copiar*`, que acaban de construir cada campo. */
const marcar = <T extends Marca<string>>(valor: Omit<T, typeof MARCA_DUENO>): T => {
  DE_COPIAR.add(valor);
  return valor as T;
};
/** Verdadero solo si `x` es EL objeto que devolvió un `copiar*` (entradas, precio, versiones o resultado). Un spread, un literal o un `as` dan falso: la marca vale también en ejecución. */
export const salioDeCopiar = (x: unknown): boolean => typeof x === "object" && x !== null && DE_COPIAR.has(x);

// ---- `recibidas`: las claves del pedido
/** Las claves que puede traer `entradas.recibidas`: las del pedido (siete, la punta, el instante de Yahoo y la marca «escrito por Jelk» de E3b). */
export const CLAVES_RECIBIDAS = [...CLAVES_SIMULACION, ...CLAVES_PUNTA, ...CLAVES_YAHOO, ...CLAVES_PRECIO_ESCRITO] as const;
export type ClaveRecibida = (typeof CLAVES_RECIBIDAS)[number];
export type RecibidasDueno = { readonly [K in ClaveRecibida]?: string };
/** Verdadero si `k` es una clave del pedido (por su nombre exacto). */
export const esClaveRecibida = (k: unknown): k is ClaveRecibida => typeof k === "string" && (CLAVES_RECIBIDAS as readonly string[]).includes(k);

// ---- los tipos de la fila del dueño
/**
 * E3b (a) · D9 · lo de la banda de las puntas que guardan las entradas de una fila v7: el precio de trii CON su marca «escrito por Jelk» (null si no cuenta: el dueño no lo escribió, o no hay precio actual),
 * la banda y la tolerancia de la fila de umbrales usada (null si no hubo fila). Con esto la línea «sin precio de trii» y los límites de la banda se pueden explicar desde la fila. La v6 no lo lleva.
 */
export interface BandaGuardada {
  readonly precioTrii: { readonly precio: string; readonly escritoPorJelk: true } | null;
  readonly bandaPct: string | null;
  readonly toleranciaPct: string | null;
}
export type EntradasDueno = Omit<EntradasGuardadas, "saldo" | "recibidas" | "recortadas"> &
  Marca<"entradas"> & { readonly saldo: null; readonly recibidas: RecibidasDueno; readonly recortadas?: readonly ClaveRecibida[]; /** Solo de la v7: en las filas v5 y v6 que se leen no existe (fila.ts). */ readonly banda: BandaGuardada };
export type PrecioDueno = PrecioUsado & Marca<"precio">;
/** Las versiones de una fila del dueño, sin lo que cambia por versión de las señales (la caja siempre NO_APLICA, el plan siempre null). */
type VersionesDuenoBase = Omit<Extract<VersionesGuardadas, { readonly fuenteCaja: "NO_APLICA" }>, "plan"> & Marca<"versiones"> & { readonly plan: null };
/**
 * E2' · `senales` es la versión del cálculo de las señales (senales/version.ts): va siempre en la fila, también con la parte SENALES degradada. E3' T5a · `umbrales` es la fila de umbrales usada ({id, version}), o null sin fila.
 * E3b (a) · ALTO-2 · por versión: la v1 (filas v5) no trae `umbrales`; la v2 (filas v6, solo lectura) y la v3 (filas v7, la vigente) sí. El tipo de `senales` de cada una es su literal.
 */
export type VersionesDuenoSenalesV1 = VersionesDuenoBase & { readonly senales: typeof VERSION_SENALES_V1 };
export type VersionesDuenoSenalesV2 = VersionesDuenoBase & { readonly senales: typeof VERSION_SENALES_V2; readonly umbrales: RefUmbralesSenales | null };
export type VersionesDuenoSenalesV3 = VersionesDuenoBase & { readonly senales: typeof VERSION_SENALES_V3; readonly umbrales: RefUmbralesSenales | null };
export type VersionesDueno = VersionesDuenoSenalesV1 | VersionesDuenoSenalesV2 | VersionesDuenoSenalesV3;
/** Las versiones de la fila que se ESCRIBE (la vigente: veredicto-v7 con senales-v3). */
export type VersionesDuenoVigente = Extract<VersionesDueno, { readonly senales: typeof VERSION_SENALES }>;
/** E3' · las versiones CON la fila de umbrales: lo que devuelve `copiarVersionesDueno` cuando se le da el {id, version} (las líneas con umbral la citan). Sin fila, `VersionesDuenoVigente` con `umbrales` null. */
export type VersionesDuenoV6 = VersionesDueno & { readonly umbrales: RefUmbralesSenales };
/** El resultado de la fila del dueño: sin vista práctica (`practica` siempre null). */
export interface ResultadoDueno extends Marca<"resultado"> {
  readonly practica: null;
  readonly tecnica: VistaDueno;
  readonly decisionEnviada: boolean;
  readonly decisionNoEnviada: DecisionRespuesta | DecisionOmitida | null;
  readonly degradadas: readonly ParteDegradada[];
  /** E2' · las señales; null si y solo si `degradadas` trae SENALES (contrato §3). Lo que se escribe es la v3; la v1 y la v2 solo se leen. */
  readonly senales: SenalesDueno | null;
}
/** Lo único que acepta `armarFilaDueno`. */
export interface PartesDeLaFilaDueno {
  readonly entradas: EntradasDueno;
  readonly precio: PrecioDueno;
  readonly versiones: VersionesDueno;
  readonly resultado: ResultadoDueno;
}
/** La fila COMPLETA del dueño tal como se lee de la base: las tres columnas de la base, el usuario, las planas y los cuatro jsonb del DTO. */
export interface FilaDueno extends Omit<FilaSimulacion, "entradas" | "precio" | "versiones" | "resultado"> {
  readonly id: string;
  readonly numero: string;
  readonly creadaEn: string;
  readonly usuarioId: string;
  readonly entradas: EntradasDueno;
  readonly precio: PrecioDueno;
  readonly versiones: VersionesDueno;
  readonly resultado: ResultadoDueno;
}

// ---- las señales del dueño (E2', contrato §4; E3b: unión por versión)
/** Las claves de las señales de la lista VIGENTE (la v3): las 6 de E2', la 5 (`historia`) y, al final, la 8 (`escenarios`, E3b (b) · B4). */
export type ClaveSenalDueno = ClaveOrdenSenalV3;
/** El orden de la lista VIGENTE: el de la spec, de UNA sola fuente (`senales/orden-senales.ts`, módulo hoja de la pantalla); aquí solo se re-exporta. El de cada versión: `ordenDeSenales(version)`. */
export const ORDEN_SENALES_DUENO: readonly ClaveSenalDueno[] = ORDEN_SENALES_VIGENTE;
/** E3' · el umbral de una línea con umbral, en lo que se guarda: su valor en texto decimal y su unidad (días para el dividendo, % para las demás). Sin la marca de tipo de `UmbralSenal`. */
export interface UmbralGuardado<C extends ClaveConUmbral = ClaveConUmbral> {
  readonly valor: string;
  readonly unidad: UnidadDe<C>;
}
/**
 * Los motivos de SIN_DATO de una señal que ya existía en la v1 y la v2 y que nacieron en la v3 (nunca en las filas v5 ni v6): el de la banda de las puntas. B6a · T4 · no están aquí «OCUPADO» ni «NO_CALCULADA» (los de la 8): la garantía de que
 * existen solo en la v3 la da el ORDEN, no esta lista: la 8 no está en `ORDEN_SENALES_V1` ni en `ORDEN_SENALES_V2`, así que `motivosSinDatoDe` no le da ningún motivo en esas versiones (devuelve [] antes de filtrar). Lo mismo con las señales
 * enteras de la v3 (`historia` y `escenarios`): sus motivos van con ellas, por el orden. Esta lista solo pesa para las señales que están en el orden de la v1 y la v2.
 */
const MOTIVOS_SOLO_V3 = ["LIMITES_DE_BANDA"] as const satisfies readonly MotivoSinDatoDe<ClaveSenalDueno>[];
type MotivoSoloV3 = (typeof MOTIVOS_SOLO_V3)[number];
/** Los motivos de la señal C en la v2 (solo lectura): los de siempre con SIN_UMBRALES, sin los de la v3. */
type MotivoDeV2<C extends ClaveSenalDueno> = Exclude<MotivoSinDatoDe<C>, MotivoSoloV3>;
/** Los motivos de la señal C en la v1 (filas v5): nunca SIN_UMBRALES (una v5 guardada no lo trae) ni los de la v3. */
type MotivoDeV1<C extends ClaveSenalDueno> = Exclude<MotivoDeV2<C>, "SIN_UMBRALES">;

/**
 * Las variantes de una señal con umbral (las señales «muestran siempre su umbral, lo pasen o no»): AVISO (su literal viene de `SenalAviso`: el candado lo deja solo en tipos.ts y construir.ts), SIN_AVISO y SIN_DATO CON fila
 * (con su umbral y un motivo distinto de SIN_UMBRALES), y SIN_DATO sin fila: SIN_UMBRALES, con umbral null. El invariante «umbral null <=> SIN_UMBRALES» vale en el dominio, aquí y en la fila (fila.ts).
 * `V` es el valor de la señal en esa versión y `M` sus motivos.
 */
type LineaConUmbral<C extends ClaveConUmbral, V, M extends string> =
  | { readonly clave: C; readonly estado: SenalAviso<C>["estado"]; readonly valor: V; readonly umbral: UmbralGuardado<C>; readonly motivoSinDato: null }
  | { readonly clave: C; readonly estado: "SIN_AVISO"; readonly valor: V; readonly umbral: UmbralGuardado<C>; readonly motivoSinDato: null }
  | { readonly clave: C; readonly estado: "SIN_DATO"; readonly valor: null; readonly umbral: UmbralGuardado<C>; readonly motivoSinDato: Exclude<M, "SIN_UMBRALES"> }
  | { readonly clave: C; readonly estado: "SIN_DATO"; readonly valor: null; readonly umbral: null; readonly motivoSinDato: Extract<M, "SIN_UMBRALES"> };
/** Una señal sin umbral (o con umbral en una versión que no lo trae) en lo que se guarda: INFORMATIVA con su valor, o SIN_DATO con su motivo; sin `color` (se deriva al leer) y con umbral siempre null. */
type LineaSinUmbral<C extends ClaveSenalDueno, M extends string> =
  | { readonly clave: C; readonly estado: "INFORMATIVA"; readonly valor: ValorInformativo[C]; readonly umbral: null; readonly motivoSinDato: null }
  | { readonly clave: C; readonly estado: "SIN_DATO"; readonly valor: null; readonly umbral: null; readonly motivoSinDato: M };

/**
 * Los valores con umbral de la v2 (solo lectura): las puntas SIN el estado de la banda. `banda?: never` hace disjuntas las dos formas de las puntas (la de la v3 no es un caso particular de la de la v2: si lo fuera,
 * TypeScript podría reducir la unión y perder la clave) y rechaza una `banda` colada en una línea v2.
 */
interface ValorConUmbralV2 {
  readonly dividendo: ValorConUmbral["dividendo"];
  readonly comision: ValorConUmbral["comision"];
  readonly puntas: Omit<ValorPuntas, "banda"> & { readonly banda?: never };
}
type ClaveConUmbralV2 = keyof ValorConUmbralV2;

/** La línea de la v1 (filas v5; solo lectura): INFORMATIVA o SIN_DATO, con umbral null, para las 6 señales de entonces. */
export type LineaSenalDuenoV5 = { [C in ClaveOrdenSenalV1]: LineaSinUmbral<C, MotivoDeV1<C>> }[ClaveOrdenSenalV1];
/** La línea de la v2 (filas v6; solo lectura): las 6 señales; la 1, la 2 y la 7 con umbral (las puntas sin `banda`), las demás INFORMATIVA o SIN_DATO. Sin LIMITES_DE_BANDA. */
export type LineaSenalDuenoV6 = {
  [C in ClaveOrdenSenalV2]: C extends ClaveConUmbralV2 ? LineaConUmbral<C, ValorConUmbralV2[C], MotivoDeV2<C>> : LineaSinUmbral<C, MotivoDeV2<C>>;
}[ClaveOrdenSenalV2];
/** La línea de la v3 (filas v7, la vigente): las 8 señales; la 1, la 2, la 5 y la 7 con umbral (las puntas con el estado de la banda), las demás INFORMATIVA o SIN_DATO (la 8, `escenarios`, con la forma D3 de `ValorEscenariosV3`). */
export type LineaSenalDuenoV7 = { [C in ClaveSenalDueno]: C extends ClaveConUmbral ? LineaConUmbral<C, ValorConUmbral[C], MotivoSinDatoDe<C>> : LineaSinUmbral<C, MotivoSinDatoDe<C>> }[ClaveSenalDueno];
/** La línea de cualquier versión: la unión de las tres. Quien necesite la forma exacta usa `SenalesDueno` discriminada por `version`. */
export type LineaSenalDueno = LineaSenalDuenoV5 | LineaSenalDuenoV6 | LineaSenalDuenoV7;

/** La historia que usó la tendencia (cierres usados y no verificados). Nada que ver con la línea `historia` de la señal 5. */
interface HistoriaUsada {
  readonly usados: number;
  readonly noVerificados: number;
}
/**
 * E3b (a) · ALTO-2 · las señales del dueño son una UNIÓN discriminada por `version`: la lista de cada versión solo admite las líneas de esa versión
 * (la v1, las de la v5; la v2, las 6 de la v6; la v3, las 8 de la v7, con `historia`, las puntas con el estado de la banda y, al final, `escenarios`). «senales-v3» es lo que se escribe; «senales-v1» y «senales-v2» solo se LEEN.
 */
export type SenalesDuenoV1 = Marca<"senales"> & { readonly version: typeof VERSION_SENALES_V1; readonly lista: readonly LineaSenalDuenoV5[]; readonly historia: HistoriaUsada };
export type SenalesDuenoV2 = Marca<"senales"> & { readonly version: typeof VERSION_SENALES_V2; readonly lista: readonly LineaSenalDuenoV6[]; readonly historia: HistoriaUsada };
export type SenalesDuenoV3 = Marca<"senales"> & { readonly version: typeof VERSION_SENALES_V3; readonly lista: readonly LineaSenalDuenoV7[]; readonly historia: HistoriaUsada };
export type SenalesDueno = SenalesDuenoV1 | SenalesDuenoV2 | SenalesDuenoV3;
/** Lo que entrega el ensamblador de A: las señales ya validadas (con `color`) y los cierres de la historia que usó la tendencia. */
export interface OrigenSenalesDueno {
  readonly lista: readonly Senal[];
  readonly historia: { readonly usados: number; readonly noVerificados: number };
}

const FIJO = "Señales del dueño: el origen no cumple la forma de E2'.";
const fallaSenales = (): never => {
  throw new RangeError(FIJO);
};
/** Topes de lo que se copia de un valor de señal: el más grande de E2' trae 9 claves y ningún arreglo; el tope es holgado y corta antes de recorrer lo que alguien armó enorme. */
const MAX_CLAVES_VALOR = 16;
const MAX_ELEMENTOS_VALOR = 16;
/**
 * Copia en profundidad de un valor de señal: solo texto, número finito, booleano, null, arreglos y objetos planos (nada de Decimal, Date, bigint ni funciones).
 * El plano es el de esquema-claves.ts: sin getters propios, sin Proxy y sin `toJSON`; nada de lo recibido ejecuta código, y se lee por descriptor.
 */
function copiarValorJson(v: unknown, profundidad = 0): unknown {
  if (profundidad > 6) return fallaSenales();
  if (v === null || typeof v === "string" || typeof v === "boolean") return v;
  if (typeof v === "number") return Number.isFinite(v) ? v : fallaSenales();
  if (Array.isArray(v)) {
    if (tieneToJSON(v) || v.length > MAX_ELEMENTOS_VALOR) return fallaSenales();
    return elementosDe(v).map((x) => (x.accesor ? fallaSenales() : copiarValorJson(x.valor, profundidad + 1)));
  }
  if (!esPlano(v)) return fallaSenales();
  const claves = Object.keys(v);
  if (claves.length > MAX_CLAVES_VALOR) return fallaSenales();
  return Object.fromEntries(claves.map((k) => [k, copiarValorJson(v[k], profundidad + 1)]));
}
const esContador = (n: unknown): n is number => typeof n === "number" && Number.isSafeInteger(n) && n >= 0;

/** #6 · congela el valor y todo lo que cuelga de él. */
function congelarAFondo<T>(v: T): T {
  if (typeof v === "object" && v !== null) {
    for (const x of Object.values(v)) congelarAFondo(x);
    Object.freeze(v);
  }
  return v;
}

/**
 * Los motivos de SIN_DATO válidos de la clave según la versión de las señales. UNA tabla para ESCRIBIR (`copiarLineaSenal`) y para LEER (`validarSenales`, fila.ts).
 * - v1 («senales-v1», filas v5): nunca SIN_UMBRALES (una v5 guardada que lo cite no se acepta) ni los de la v3.
 * - v2 («senales-v2», filas v6, solo lectura): todos los de siempre, sin LIMITES_DE_BANDA ni la señal `historia` (no es una señal de la v2).
 * - v3 («senales-v3», la vigente): todos, también LIMITES_DE_BANDA (puntas), los de `historia` y los de `escenarios` (la 8, con OCUPADO y NO_CALCULADA, que solo existen aquí).
 * Una clave que no es señal de esa versión, o una versión que no existe, no tiene motivos (cierra).
 */
export function motivosSinDatoDe(clave: string, version: unknown): readonly string[] {
  const orden: readonly string[] | undefined = ordenDeSenales(version);
  if (orden === undefined || !orden.includes(clave) || !Object.hasOwn(MOTIVOS_SIN_DATO, clave)) return [];
  const todos: readonly string[] = MOTIVOS_SIN_DATO[clave as ClaveSenalDueno];
  if (version === VERSION_SENALES_V3) return todos;
  const sinLosDeLaV3 = todos.filter((m) => !(MOTIVOS_SOLO_V3 as readonly string[]).includes(m));
  return version === VERSION_SENALES_V1 ? sinLosDeLaV3.filter((m) => m !== "SIN_UMBRALES") : sinLosDeLaV3;
}

/** El umbral de una línea con umbral copiado campo por campo: solo `valor` y `unidad` (la `clave` que trae el umbral de la señal, si viene, debe ser la de la línea). */
function copiarUmbral(u: unknown, clave: ClaveSenalDueno, version: VersionForma): UmbralGuardado {
  if (!esPlano(u)) return fallaSenales();
  if (Object.keys(u).some((k) => k !== "valor" && k !== "unidad" && k !== "clave") || (Object.hasOwn(u, "clave") && u.clave !== clave)) return fallaSenales();
  const copia = { valor: u.valor, unidad: u.unidad } as { readonly valor: string; readonly unidad: UmbralGuardado["unidad"] };
  if (!umbralCumple(clave, copia, version)) return fallaSenales();
  return Object.freeze(copia);
}

/** AVISO o SIN_AVISO: solo en las señales con umbral, con el valor de forma con umbral (la de la versión) y el umbral {valor, unidad}. */
function copiarConUmbral(s: Record<string, unknown>, clave: ClaveSenalDueno, estado: string, version: VersionForma): LineaSenalDuenoV7 {
  if (!tieneUmbral(clave, version) || s.valor === null || s.valor === undefined || s.motivoSinDato !== null) return fallaSenales();
  const valor = copiarValorJson(s.valor);
  if (!valorCumpleForma(clave, valor, true, version)) return fallaSenales();
  return Object.freeze({ clave, estado, valor: congelarAFondo(valor), umbral: copiarUmbral(s.umbral, clave, version), motivoSinDato: null }) as LineaSenalDuenoV7;
}

/** INFORMATIVA: solo las señales SIN umbral (en las que lo tienen, el dominio ya no la emite: GATE #3), con su valor y umbral null. */
function copiarInformativa(s: Record<string, unknown>, clave: ClaveSenalDueno, version: VersionForma): LineaSenalDuenoV7 {
  if (tieneUmbral(clave, version) || s.umbral !== null || s.valor === null || s.valor === undefined || s.motivoSinDato !== null) return fallaSenales();
  const valor = copiarValorJson(s.valor);
  // #3 · la MISMA tabla de formas que usa la lectura (formas-valor.ts): ni una clave de más o de menos, ni una hoja de otro tipo.
  if (!valorCumpleForma(clave, valor)) return fallaSenales();
  return Object.freeze({ clave, estado: "INFORMATIVA", valor: congelarAFondo(valor), umbral: null, motivoSinDato: null }) as LineaSenalDuenoV7;
}

/** SIN_DATO: en las señales con umbral, «SIN_UMBRALES» va con umbral null y cualquier otro motivo (hay fila) con su umbral; en las demás, umbral null. */
function copiarSinDato(s: Record<string, unknown>, clave: ClaveSenalDueno, version: VersionForma): LineaSenalDuenoV7 {
  const motivo = s.motivoSinDato;
  if (s.valor !== null || typeof motivo !== "string" || !motivosSinDatoDe(clave, version).includes(motivo)) return fallaSenales();
  if (!tieneUmbral(clave, version)) return s.umbral === null ? (Object.freeze({ clave, estado: "SIN_DATO", valor: null, umbral: null, motivoSinDato: motivo }) as LineaSenalDuenoV7) : fallaSenales();
  if (motivo === "SIN_UMBRALES") return s.umbral === null ? (Object.freeze({ clave, estado: "SIN_DATO", valor: null, umbral: null, motivoSinDato: motivo }) as LineaSenalDuenoV7) : fallaSenales();
  return Object.freeze({ clave, estado: "SIN_DATO", valor: null, umbral: copiarUmbral(s.umbral, clave, version), motivoSinDato: motivo }) as LineaSenalDuenoV7;
}

function copiarLineaSenal(s: unknown, clave: ClaveSenalDueno, version: VersionForma): LineaSenalDuenoV7 {
  if (!esPlano(s) || s.clave !== clave || typeof s.estado !== "string") return fallaSenales();
  if (esEstadoConUmbral(s.estado as EstadoSenal)) return copiarConUmbral(s, clave, s.estado, version);
  if (s.estado === "INFORMATIVA") return copiarInformativa(s, clave, version);
  if (s.estado === "SIN_DATO") return copiarSinDato(s, clave, version);
  return fallaSenales();
}

/**
 * Las señales del dueño copiadas campo por campo: sin `color` (se deriva al leer), con el valor copiado en profundidad y solo las 8 de la v3 en su orden (la 5, `historia`, entre la ganancia real y la tendencia; la 8, `escenarios`, al final), siempre con la versión vigente («senales-v3»).
 * Las señales con umbral (`tieneUmbral`) traen SIEMPRE su umbral: AVISO, SIN_AVISO y SIN_DATO con fila lo llevan; SIN_UMBRALES (sin fila) lo lleva null; INFORMATIVA no existe en ellas.
 * Las demás: INFORMATIVA o SIN_DATO con umbral null. Cualquier otra cosa (un umbral que falta o que sobra, otra clave, otro orden, una historia que no cuadra) lanza RangeError de mensaje fijo, sin citar lo recibido.
 */
export function copiarSenalesDueno(origen: OrigenSenalesDueno): SenalesDuenoV3 {
  const o: unknown = origen;
  if (!esPlano(o)) return fallaSenales();
  const lista = o.lista;
  const historia = o.historia;
  if (!Array.isArray(lista) || tieneToJSON(lista) || lista.length !== ORDEN_SENALES_DUENO.length) return fallaSenales();
  const elementos = elementosDe(lista);
  if (elementos.some((e) => e.accesor)) return fallaSenales();
  if (!esPlano(historia)) return fallaSenales();
  const h = historia;
  if (!esContador(h.usados) || !esContador(h.noVerificados) || h.noVerificados > h.usados) return fallaSenales();
  // #6 · la copia sale congelada a fondo: el objeto, la lista, cada línea con su valor y la historia.
  return Object.freeze(
    marcar<SenalesDuenoV3>({
      version: VERSION_SENALES,
      lista: Object.freeze(ORDEN_SENALES_DUENO.map((clave, i) => copiarLineaSenal(elementos[i]!.valor, clave, VERSION_SENALES))),
      historia: Object.freeze({ usados: h.usados, noVerificados: h.noVerificados }),
    }),
  );
}

// ---- la decisión
const copiarFila = (f: FilaDecision): FilaDecision => ({ rotulo: f.rotulo, texto: f.texto });
const copiarCifra = (c: CifraDecision): CifraDecision => ({ clave: c.clave, texto: c.texto, ...(c.grande === true ? { grande: true as const } : {}) });
/** LEGADO (D5): la punta ya no se produce, pero las filas v4 la pudieron traer y el tipo la conserva: se copia si viene. */
const copiarPunta = (p: BloquePunta): BloquePunta => ({ titulo: p.titulo, filas: p.filas.map(copiarFila) });
const copiarSeccion = (s: SeccionDecision): SeccionDecision => ({ clave: s.clave, titulo: s.titulo, filas: s.filas.map(copiarFila) });

/** La decisión del dueño copiada campo por campo: la vista (cifras, secciones, tick y la punta, que es LEGADO de D5) o solo el motivo por el que no hay cifras. */
export function copiarDecision(d: DecisionRespuesta): DecisionRespuesta {
  if ("sinCifras" in d) return { sinCifras: d.sinCifras };
  const v: VistaDecision = d;
  return {
    cifras: v.cifras.map(copiarCifra),
    secciones: v.secciones.map(copiarSeccion),
    tick: v.tick === null ? null : { rotulo: v.tick.rotulo, enBorde: v.tick.enBorde },
    ...(v.punta === undefined ? {} : { punta: copiarPunta(v.punta) }),
  };
}

// ---- la vista
const copiarEspecie = (e: EspecieDeLaOrden): EspecieDeLaOrden => ({ nemotecnico: e.nemotecnico, cantidadAntes: e.cantidadAntes, cantidadDespues: e.cantidadDespues });

/** La vista del dueño copiada campo por campo. */
export function copiarVistaDueno(v: VistaDueno): VistaDueno {
  return {
    tipo: "DUENO",
    especies: v.especies.map(copiarEspecie),
    valorOrden: v.valorOrden,
    comision: { fuente: v.comision.fuente, valor: v.comision.valor, texto: v.comision.texto },
    notas: [...v.notas],
    decision: copiarDecision(v.decision),
    ...(v.avisoPunta === undefined ? {} : { avisoPunta: v.avisoPunta }),
    condiciones: v.condiciones,
  };
}

// ---- la fila
function copiarPuntaGuardada(p: PuntaGuardada | null): PuntaGuardada | null {
  if (p === null) return null;
  return p.estado === "OK" ? { estado: "OK", compra: p.compra, venta: p.venta, hora: p.hora } : { estado: "IGNORADA", motivo: p.motivo };
}

/** Solo las claves del pedido; un `saldoComisionista` de solo espacios se guarda vacío (el dueño ya no tiene saldo: nada que citar). */
function copiarRecibidas(origen: Readonly<Record<string, string>>): RecibidasDueno {
  const salida: { -readonly [K in ClaveRecibida]?: string } = {};
  for (const clave of CLAVES_RECIBIDAS) {
    if (!Object.hasOwn(origen, clave)) continue;
    const valor = origen[clave];
    if (valor !== undefined) salida[clave] = clave === "saldoComisionista" && valor.trim() === "" ? "" : valor;
  }
  return salida;
}

/** Las claves marcadas como recortadas que SIGUEN en `recibidas`, sin repetir; sin ninguna, `undefined` (la clave no existe). */
function recortadasDe(origen: readonly string[] | undefined, recibidas: RecibidasDueno): readonly ClaveRecibida[] | undefined {
  const quedan = [...new Set((origen ?? []).filter(esClaveRecibida))].filter((k) => Object.hasOwn(recibidas, k));
  return quedan.length === 0 ? undefined : quedan;
}

/**
 * E3b (a) · D1 y D9 · lo de la banda que guarda la fila v7. La marca «escrito por Jelk» la DECIDE EL SERVIDOR en UN solo sitio (`leerPedidoSimulacion`: valor exacto, precio actual escrito y sin `instanteYahoo`); `recibidasDe` solo escribe la clave de la marca cuando esa decisión es true,
 * así que aquí la clave de `recibidas` es «SI» o no existe (nunca un valor limpiado que decida) y cuenta con un precio actual escrito;
 * sin la clave (o con otro valor, o sin precio actual) `precioTrii` es null: la banda dice «sin precio de trii» y nunca se revisa. La regla «hay precio y no hay instante de Yahoo» no es respaldo.
 * La banda y la tolerancia salen de la fila de umbrales usada (marcada por el lector); null si no hubo fila.
 */
export function bandaDeLaOrden(recibidas: RecibidasDueno, precioActual: string | null, umbrales: UmbralesSenales | null): BandaGuardada {
  if (umbrales !== null && !esFilaDeUmbrales(umbrales)) throw new RangeError("Banda del dueño: umbrales no salió del lector de umbrales (o falta el argumento).");
  const escrito = precioActual !== null && recibidas[CLAVE_PRECIO_ESCRITO] === VALOR_PRECIO_ESCRITO;
  return {
    precioTrii: escrito ? { precio: precioActual, escritoPorJelk: true } : null,
    bandaPct: umbrales === null ? null : String(umbrales.puntasBandaPct),
    toleranciaPct: umbrales === null ? null : String(umbrales.puntasBandaToleranciaPct),
  };
}

/**
 * Las entradas de la fila del dueño: `saldo` siempre null, `recibidas` con las claves del pedido y `recortadas` solo si queda alguna. E3b · `banda` (solo de la v7): lo de la banda de las puntas (`bandaDeLaOrden`);
 * `umbrales` es OBLIGATORIO, la MISMA fila marcada que cita `copiarVersionesDueno` (o null sin fila): sin valor por omisión, para que la banda y la fila de umbrales nunca se separen.
 */
export function copiarEntradasDueno(e: EntradasGuardadas, umbrales: UmbralesSenales | null): EntradasDueno {
  const recibidas = copiarRecibidas(e.recibidas);
  const recortadas = recortadasDe(e.recortadas, recibidas);
  return marcar<EntradasDueno>({
    instrumentoId: e.instrumentoId,
    nemotecnico: e.nemotecnico,
    lado: e.lado,
    cantidad: e.cantidad,
    precioLimite: e.precioLimite,
    comisionista: e.comisionista,
    saldo: null,
    precioActual: e.precioActual,
    punta: copiarPuntaGuardada(e.punta),
    recibidas,
    ...(recortadas === undefined ? {} : { recortadas }),
    banda: bandaDeLaOrden(recibidas, e.precioActual, umbrales),
  });
}

/** El precio usado de la fila del dueño, campo por campo. */
export function copiarPrecioDueno(p: PrecioUsado): PrecioDueno {
  return marcar<PrecioDueno>({ fuente: p.fuente, precio: p.precio, instanteBarra: p.instanteBarra, fechaCierre: p.fechaCierre, traidoEn: p.traidoEn, origenYahoo: p.origenYahoo, avisoYahoo: p.avisoYahoo });
}

const copiarTarifa = (x: VersionesGuardadas["tarifaCompra"]) => (x === null ? null : { version: x.version, comisionista: x.comisionista, vigenteDesde: x.vigenteDesde });

/** Las versiones de la fila del dueño: `fuenteCaja` «NO_APLICA», sin `certificacionId` ni `fechaCorte`, y `plan` null. E3' T5b · `umbrales` es OBLIGATORIO: la fila MARCADA que entregó `leerUmbralesSenales` (se guarda solo su {id, version}) o null sin fila. Un literal, un spread, una copia por JSON o `undefined` lanzan. E3b · siempre la versión vigente de las señales («senales-v3»). */
export function copiarVersionesDueno(v: VersionesGuardadas, umbrales: UmbralesSenales): VersionesDuenoVigente & { readonly umbrales: RefUmbralesSenales };
export function copiarVersionesDueno(v: VersionesGuardadas, umbrales: null): VersionesDuenoVigente;
export function copiarVersionesDueno(v: VersionesGuardadas, umbrales: UmbralesSenales | null): VersionesDuenoVigente;
export function copiarVersionesDueno(v: VersionesGuardadas, umbrales: UmbralesSenales | null): VersionesDuenoVigente {
  if (umbrales !== null && !esFilaDeUmbrales(umbrales)) throw new RangeError("Versiones del dueño: umbrales no salió del lector de umbrales (o falta el argumento).");
  return marcar<VersionesDuenoVigente>({
    instanteCalculo: v.instanteCalculo,
    hoy: v.hoy,
    cierre: v.cierre === null ? null : { fecha: v.cierre.fecha, fuente: v.cierre.fuente, traidoEn: v.cierre.traidoEn },
    tarifaCompra: copiarTarifa(v.tarifaCompra),
    tarifaVenta: copiarTarifa(v.tarifaVenta),
    plan: null,
    veredicto: v.veredicto,
    puntos: v.puntos,
    motor: v.motor,
    reproduccion: { semilla: v.reproduccion.semilla, trayectorias: v.reproduccion.trayectorias },
    fuenteCaja: "NO_APLICA",
    senales: VERSION_SENALES,
    umbrales: umbrales === null ? null : { id: umbrales.id, version: umbrales.version },
  });
}

export interface PartesDelResultadoDueno {
  readonly tecnica: VistaDueno;
  readonly decisionEnviada: boolean;
  readonly decisionNoEnviada: DecisionRespuesta | DecisionOmitida | null;
  readonly degradadas: readonly ParteDegradada[];
  /** E2' · las señales copiadas (`copiarSenalesDueno`), o null si la parte SENALES se degradó. */
  readonly senales: SenalesDueno | null;
}

/** Lo guardado de la decisión que no se envió: la decisión copiada, o el marcador de tamaño (`omitida`, `bytes`). */
function copiarNoEnviada(d: DecisionRespuesta | DecisionOmitida | null): DecisionRespuesta | DecisionOmitida | null {
  if (d === null) return null;
  if ("omitida" in d) return { omitida: d.omitida, bytes: d.bytes };
  return copiarDecision(d);
}

/** Las señales del resultado: null, o EL objeto que devolvió `copiarSenalesDueno` (un spread o un literal lanza RangeError). */
function copiarSenalesYaCopiadas(s: SenalesDueno | null): SenalesDueno | null {
  if (s === null) return null;
  if (!salioDeCopiar(s)) return fallaSenales();
  return s;
}

/** El resultado de la fila del dueño armado campo por campo: el ÚNICO productor de `ResultadoDueno`. */
export function copiarResultadoDueno(p: PartesDelResultadoDueno): ResultadoDueno {
  return marcar<ResultadoDueno>({
    practica: null,
    tecnica: copiarVistaDueno(p.tecnica),
    decisionEnviada: p.decisionEnviada,
    decisionNoEnviada: copiarNoEnviada(p.decisionNoEnviada),
    degradadas: p.degradadas.map((x) => ({ parte: x.parte, error: x.error })),
    senales: copiarSenalesYaCopiadas(p.senales),
  });
}

// ---- los esquemas
const H: Hoja = true;
const FILA_DECISION = { rotulo: H, texto: H } as const;

/** El árbol de claves de la vista del dueño (`vista` de la respuesta y `resultado.tecnica`). */
export const ESQUEMA_DTO_DUENO = {
  tipo: H,
  especies: [{ nemotecnico: H, cantidadAntes: H, cantidadDespues: H }],
  valorOrden: H,
  comision: { fuente: H, valor: H, texto: H },
  notas: [H],
  decision: {
    cifras: [{ clave: H, texto: H, grande: H }],
    secciones: [{ clave: H, titulo: H, filas: [FILA_DECISION] }],
    tick: { rotulo: H, enBorde: H },
    punta: { titulo: H, filas: [FILA_DECISION] },
    sinCifras: H,
  },
  avisoPunta: H,
  condiciones: H,
} as const satisfies Esquema;
type _VistaExacta = Comprobar<Exacto<typeof ESQUEMA_DTO_DUENO, EsquemaDe<VistaDueno>>>;

const ESQUEMA_PUNTA_GUARDADA = { estado: H, compra: H, venta: H, hora: H, motivo: H } as const;
const ESQUEMA_TARIFA = { version: H, comisionista: H, vigenteDesde: H } as const;
/** El esquema de `recibidas` sale de la MISMA constante que su tipo (`CLAVES_RECIBIDAS`); el `as` solo le da la forma mapeada que `Object.fromEntries` no infiere. */
const ESQUEMA_RECIBIDAS = Object.fromEntries(CLAVES_RECIBIDAS.map((c) => [c, H] as const)) as { readonly [K in ClaveRecibida]: Hoja };

/** El árbol de claves de `entradas` en la fila del dueño. */
export const ESQUEMA_ENTRADAS_DUENO = {
  instrumentoId: H,
  nemotecnico: H,
  lado: H,
  cantidad: H,
  precioLimite: H,
  comisionista: H,
  saldo: H,
  precioActual: H,
  punta: ESQUEMA_PUNTA_GUARDADA,
  recibidas: ESQUEMA_RECIBIDAS,
  recortadas: [H],
  /** E3b · solo la v7 (la v5 y la v6 que se leen no la traen: la forma de cada versión la exige `validarEntradas`, fila.ts). */
  banda: { precioTrii: { precio: H, escritoPorJelk: H }, bandaPct: H, toleranciaPct: H },
} as const satisfies Esquema;
type _EntradasExactas = Comprobar<Exacto<typeof ESQUEMA_ENTRADAS_DUENO, EsquemaDe<EntradasDueno>>>;

/** El árbol de claves de las señales del dueño (`resultado.senales` y `senales` de la respuesta): el `valor` junta las claves de los valores posibles de las 8 señales (de las tres versiones). */
export const ESQUEMA_SENALES_DUENO = {
  version: H,
  lista: [
    {
      clave: H,
      estado: H,
      valor: {
        fechaEx: H, dias: H, fechaPago: H, valorPorAccion: H, total: H, acciones: H, antesDeLaEx: H, moneda: H, cobra: H,
        pct: H, precio: H, distanciaPct: H, aplica: H, recibeNeto: H, costoPromedio: H, costoDeLoVendido: H, ganancia: H, nota: H,
        tendencia: H, media50: H, media200: H, diferenciaPct: H, volatilidadMensualPct: H, compra: H, venta: H, diferencia: H,
        medio: H, hora: H, cantidadDesde: { tipo: H, cantidad: H },
        // E3b · la señal 5 (`ValorHistoria`) y el estado de la banda de las puntas.
        cierresEnVentana: H, maximo52: { precio: H, dia: H }, minimo52: { precio: H, dia: H }, distanciaMaximoPct: H, distanciaMinimoPct: H, distanciaMedia50Pct: H, distanciaMedia200Pct: H,
        extremoCercano: H, distanciaCercanaPct: H, fueraDelRango: H, banda: H,
        // E3b (b) · B4 · la 8 (`ValorEscenariosV3`): el lado, la referencia y los 4 plazos (OK con la probabilidad y el peor 5 %; INSUFICIENTE con su motivo y sus cierres). Sin p50 ni p95 (D3).
        lado: H, referencia: H, plazos: [{ meses: H, estado: H, probabilidadPct: H, p5: H, motivo: H, cierres: H, minimo: H }],
      },
      umbral: { valor: H, unidad: H },
      motivoSinDato: H,
    },
  ],
  historia: { usados: H, noVerificados: H },
} as const satisfies Esquema;
type _SenalesExactas = Comprobar<Exacto<typeof ESQUEMA_SENALES_DUENO, EsquemaDe<SenalesDueno>>>;

/** El árbol de claves de `precio` (el precio usado) en la fila del dueño. */
export const ESQUEMA_PRECIO_DUENO = { fuente: H, precio: H, instanteBarra: H, fechaCierre: H, traidoEn: H, origenYahoo: H, avisoYahoo: H } as const satisfies Esquema;
type _PrecioExacto = Comprobar<Exacto<typeof ESQUEMA_PRECIO_DUENO, EsquemaDe<PrecioDueno>>>;

/** El árbol de claves de `versiones` en la fila del dueño (sin `certificacionId` ni `fechaCorte`). */
export const ESQUEMA_VERSIONES_DUENO = {
  instanteCalculo: H,
  hoy: H,
  cierre: { fecha: H, fuente: H, traidoEn: H },
  tarifaCompra: ESQUEMA_TARIFA,
  tarifaVenta: ESQUEMA_TARIFA,
  /** Siempre null en la fila del dueño (no cita el plan). */
  plan: H,
  veredicto: H,
  puntos: H,
  motor: H,
  reproduccion: { semilla: H, trayectorias: H },
  fuenteCaja: H,
  senales: H,
  umbrales: { id: H, version: H },
} as const satisfies Esquema;
type _VersionesExactas = Comprobar<Exacto<typeof ESQUEMA_VERSIONES_DUENO, EsquemaDe<VersionesDueno>>>;

/** El árbol de claves de `resultado` en la fila del dueño. */
export const ESQUEMA_RESULTADO_DUENO = {
  practica: H,
  tecnica: ESQUEMA_DTO_DUENO,
  decisionEnviada: H,
  decisionNoEnviada: { ...ESQUEMA_DTO_DUENO.decision, omitida: H, bytes: H },
  degradadas: [{ parte: H, error: H }],
  senales: ESQUEMA_SENALES_DUENO,
} as const satisfies Esquema;
type _ResultadoExacto = Comprobar<Exacto<typeof ESQUEMA_RESULTADO_DUENO, EsquemaDe<ResultadoDueno>>>;

/** La fila COMPLETA del dueño: las columnas planas, el usuario, las tres de la base y los cuatro jsonb. */
export const ESQUEMA_FILA_DUENO = {
  /** Las tres que pone la base (`id`, `numero`, `creadaEn`): están para cubrir la fila leída de la base completa. */
  id: H,
  numero: H,
  creadaEn: H,
  usuarioId: H,
  instrumentoId: H,
  nemotecnico: H,
  lado: H,
  cantidad: H,
  precioLimite: H,
  comisionista: H,
  saldo: H,
  fuentePrecio: H,
  precioUsado: H,
  semilla: H,
  trayectorias: H,
  huella: H,
  formato: H,
  entradas: ESQUEMA_ENTRADAS_DUENO,
  precio: ESQUEMA_PRECIO_DUENO,
  versiones: ESQUEMA_VERSIONES_DUENO,
  resultado: ESQUEMA_RESULTADO_DUENO,
} as const satisfies Esquema;
type _FilaExacta = Comprobar<Exacto<typeof ESQUEMA_FILA_DUENO, EsquemaDe<FilaDueno>>>;

/** El sobre HTTP del dueño: la vista y el número guardado, o los errores del formulario. */
export const ESQUEMA_RESPUESTA_DUENO = {
  ok: H,
  vista: ESQUEMA_DTO_DUENO,
  senales: ESQUEMA_SENALES_DUENO,
  guardada: { numero: H, fecha: H, fechaHora: H },
  errores: [H],
} as const satisfies Esquema;
type _RespuestaExacta = Comprobar<Exacto<typeof ESQUEMA_RESPUESTA_DUENO, EsquemaDe<RespuestaDueno>>>;

export type { _SenalesExactas, _FilaExacta, _PrecioExacto, _RespuestaExacta, _VistaExacta, _EntradasExactas, _VersionesExactas, _ResultadoExacto };
