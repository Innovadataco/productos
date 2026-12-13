/**
 * D-039 fase 2 (E1) · módulo PURO del comparador de claves profundas: sin importaciones de `app/` ni de textos, para que lo use también el escritor de la fila (`fila.ts`, dominio puro).
 * `clavesSobrantes(valor, esquema, obligatorias?)` devuelve las rutas de `valor` que sobran frente al `esquema` (un árbol de claves). Los topes y los ayudantes de forma (objeto plano,
 * `toJSON`, accesores propios, Proxy) viven aquí y los reutiliza el detector del portafolio (`claves-del-portafolio.ts`, que re-exporta la API).
 */
import { types } from "node:util";

/** El esquema de claves profundas: `true` es una hoja (texto, número, booleano o null), `[e]` un arreglo de elementos `e`, y un objeto es un nodo `{ clave: esquema }`. */
export type Esquema = true | readonly [Esquema] | { readonly [clave: string]: Esquema };

export const MAX_ELEMENTOS = 500;
export const MAX_NODOS = 20_000;
export const MAX_PROFUNDIDAD = 12;


/** Tiene `toJSON` (función o accesor): propio, enumerable o no, o heredado. Se recorre la cadena de prototipos con descriptores, sin invocar nada. */
export function tieneToJSON(v: unknown): boolean {
  if (typeof v !== "object" || v === null) return false;
  if (types.isProxy(v)) return true; // un Proxy no se inspecciona (sus trampas correrían código ajeno): se trata como no confiable
  for (let o: object | null = v; o !== null; o = Object.getPrototypeOf(o) as object | null) {
    const d = Object.getOwnPropertyDescriptor(o, "toJSON");
    if (d !== undefined && (typeof d.value === "function" || d.get !== undefined || d.set !== undefined)) return true;
  }
  return false;
}
/** Tiene algún accesor (get o set) PROPIO: leerlo lo invocaría. Con más de MAX_ELEMENTOS claves no se mira (el tope lanza después). */
export function tieneAccesorPropio(v: object): boolean {
  const nombres = Reflect.ownKeys(v);
  if (nombres.length > MAX_ELEMENTOS) return false;
  return nombres.some((k) => {
    const d = Object.getOwnPropertyDescriptor(v, k);
    return d !== undefined && (d.get !== undefined || d.set !== undefined);
  });
}
/** Objeto plano: prototipo `Object.prototype` o null, sin `toJSON` y sin accesores propios. Un Map, una clase o una fecha no lo son; nunca se invocan sus getters. */
export const esPlano = (v: unknown): v is Record<string, unknown> => {
  if (typeof v !== "object" || v === null || Array.isArray(v) || types.isProxy(v)) return false;
  const proto = Object.getPrototypeOf(v) as unknown;
  return (proto === Object.prototype || proto === null) && !tieneToJSON(v) && !tieneAccesorPropio(v);
};
/** Un elemento de arreglo leído por descriptor: si es un accesor NO se invoca (`accesor: true`, `valor: undefined`). Un hueco vale undefined. */
export interface ElementoLeido {
  readonly valor: unknown;
  readonly accesor: boolean;
}
/** Los elementos de `v` (ya acotado por `topeDeArreglo`) sin invocar getters. */
export function elementosDe(v: readonly unknown[]): readonly ElementoLeido[] {
  return Array.from({ length: v.length }, (_, i) => {
    const d = Object.getOwnPropertyDescriptor(v, String(i));
    if (d === undefined) return { valor: undefined, accesor: false };
    if (d.get !== undefined || d.set !== undefined) return { valor: undefined, accesor: true };
    return { valor: d.value as unknown, accesor: false };
  });
}
export const junta = (ruta: string, clave: string): string => (ruta === "" ? clave : `${ruta}.${clave}`);

export function exigirPlano(v: unknown, donde: string): Record<string, unknown> {
  if (!esPlano(v)) throw new TypeError(`Forma desconocida: se esperaba un objeto plano en ${donde}.`);
  if (Object.keys(v).length > MAX_ELEMENTOS) throw new RangeError(`Demasiadas claves en ${donde}.`);
  return v;
}
/** El tope se mide por `length`, sin recorrer: un arreglo disperso enorme no cuelga la prueba. */
export function topeDeArreglo(v: readonly unknown[], donde: string): readonly unknown[] {
  if (v.length > MAX_ELEMENTOS) throw new RangeError(`Demasiados elementos en ${donde}.`);
  return v;
}
export function tocarNodo(estado: { nodos: number }, profundidad: number, donde: string): void {
  if (++estado.nodos > MAX_NODOS || profundidad > MAX_PROFUNDIDAD) throw new RangeError(`Se pasó el tope de tamaño en ${donde}.`);
}
/** Escalar: texto, número, booleano, null y bigint (la columna `cantidad` de la fila es un bigint; en una respuesta JSON no puede venir). */
export const esEscalar = (v: unknown): boolean => v === null || v === undefined || typeof v === "string" || typeof v === "number" || typeof v === "boolean" || typeof v === "bigint";

function comparar(v: unknown, e: Esquema, ruta: string, profundidad: number, estado: { nodos: number }, sobran: string[]): void {
  tocarNodo(estado, profundidad, ruta);
  if (v === null || v === undefined) return;
  if (e === true) {
    if (!esEscalar(v)) sobran.push(ruta);
    return;
  }
  if (Array.isArray(e)) {
    if (!Array.isArray(v) || tieneToJSON(v)) return void sobran.push(ruta);
    elementosDe(topeDeArreglo(v, ruta)).forEach((x, i) => {
      if (x.accesor) sobran.push(`${ruta}[${i}]`);
      else comparar(x.valor, (e as readonly [Esquema])[0], `${ruta}[${i}]`, profundidad + 1, estado, sobran);
    });
    return;
  }
  if (!esPlano(v)) return void sobran.push(ruta);
  const nodo = e as { readonly [clave: string]: Esquema };
  for (const k of Object.keys(exigirPlano(v, ruta))) {
    if (!Object.hasOwn(nodo, k)) sobran.push(junta(ruta, k));
    else comparar(v[k], nodo[k] as Esquema, junta(ruta, k), profundidad + 1, estado, sobran);
  }
}

/**
 * Las rutas de `valor` que sobran frente al `esquema`. `obligatorias` son claves de la raíz que deben estar y no ser null: si faltan, lanza TypeError. La raíz debe ser un objeto plano
 * (TypeError si no). Lanza RangeError pasados los topes.
 */
export function clavesSobrantes(valor: unknown, esquema: Esquema, obligatorias: readonly string[] = []): readonly string[] {
  const raiz = exigirPlano(valor, "la raíz");
  for (const k of obligatorias) if (!Object.hasOwn(raiz, k) || raiz[k] === null || raiz[k] === undefined) throw new TypeError(`Forma desconocida: falta la clave obligatoria «${k}».`);
  const sobran: string[] = [];
  comparar(raiz, esquema, "", 0, { nodos: 0 }, sobran);
  return sobran;
}
