/**
 * El pedido de «Mi plan» (POST /api/plan/mi-plan) → los datos de `guardarMiPlan`. Puro. En filas, sin enums de la base:
 * `{versionBase, especie|null, filas, generales}`. Con `especie`, UNA fila y `generales: null`; sin ella, ninguna fila y los
 * generales. Claves exactas, topes y tipos; el nivel y la cantidad como los escribe el dueño (es-CO, la lectura de la ficha).
 * Un campo «por definir» (nulo) pasa el lector y lo rechaza el núcleo (FILA_POR_DEFINIR). Los errores llevan campo y
 * código, nunca el valor.
 */
import { CUERPO_INVALIDO, Errores, cantidad, fechaOpcional, id, nivel, numeroDeVersion, objetoConClaves, texto, booleano, type Lectura } from "../edicion/comun";
import { MAX_TEXTO } from "../validar";
import { PREFIJO_EXCEPCION } from "./textos";
import type { FilaEspecie, Generales, SentidoPrecio, SiNo, SoloSi } from "./tipos";

export const MAX_EXCEPCIONES = 20;
/** «Guardar todo»: las filas de una versión (una por especie); una versión no admite más reglas que `MAX_REGLAS`. */
export const MAX_FILAS_TODO = 100;
/** Las filas máximas (nota y texto del «solo si») más los generales máximos, con 4 bytes por carácter y 4 KB para lo demás. */
export const MAX_CUERPO_MI_PLAN = (MAX_EXCEPCIONES + 2 + MAX_FILAS_TODO * 2) * MAX_TEXTO * 4 + 4096 * 8;

const CLAVES = ["versionBase", "especie", "filas", "generales"] as const;
const CLAVES_FILA = ["comprar", "vender", "soloSi", "hasta", "hastaPorDefinir", "nota"] as const;
const CLAVES_FILA_TODO = ["especie", ...CLAVES_FILA] as const;
const CLAVES_PRECIO = ["tipo", "sentido", "nivel", "cantidad"] as const;
const CLAVES_TEXTO = ["tipo", "texto"] as const;
const CLAVES_GENERALES = ["minimo", "excepciones", "sinTopeDePeso"] as const;

/**
 * Tres formas: una especie (`especie` y UNA fila, sin generales), los generales (sin especie ni filas) y «Guardar todo»
 * (sin `especie`, N filas con su especie y los generales: UNA sola versión).
 */
export interface PedidoMiPlan {
  readonly versionBase: number;
  readonly especie: string | null;
  readonly filas: readonly FilaEspecie[];
  readonly generales: Generales | null;
}

export const esGuardarTodo = (p: PedidoMiPlan): boolean => p.especie === null && p.filas.length > 0;

const sinFalla = <T>(valores: Record<string, T | undefined>): boolean => !Object.values(valores).includes(undefined);

function siNo(e: Errores, campo: string, v: unknown, extra: readonly string[] = []): SiNo | "SOLO_SI" | null | undefined {
  if (v === null) return null;
  return v === "SI" || v === "NO" || extra.includes(v as string) ? (v as SiNo | "SOLO_SI") : e.anotar(campo, "FORMATO_INVALIDO");
}

function leerSoloSi(e: Errores, campo: string, v: unknown): SoloSi | null | undefined {
  if (v === null) return null;
  const tipo = typeof v === "object" && v !== null ? (v as Record<string, unknown>)["tipo"] : undefined;
  if (tipo === "TEXTO") {
    const r = objetoConClaves(v, CLAVES_TEXTO);
    const t = r ? texto(e, `${campo}.texto`, r["texto"]) : e.anotar(campo, "FORMATO_INVALIDO");
    return t === undefined ? undefined : { tipo: "TEXTO", texto: t };
  }
  const r = tipo === "PRECIO" ? objetoConClaves(v, CLAVES_PRECIO) : null;
  if (!r) return e.anotar(campo, "FORMATO_INVALIDO");
  const sentido = r["sentido"] === "BAJO" || r["sentido"] === "SOBRE" ? (r["sentido"] as SentidoPrecio) : e.anotar(`${campo}.sentido`, "FORMATO_INVALIDO");
  const n = nivel(e, `${campo}.nivel`, r["nivel"]);
  if (n === null) e.anotar(`${campo}.nivel`, "NIVEL_FALTA");
  const crudaCantidad = r["cantidad"];
  const c = crudaCantidad === "todas" ? null : cantidad(e, `${campo}.cantidad`, crudaCantidad);
  if (sentido === undefined || n === undefined || n === null || c === undefined) return undefined;
  return { tipo: "PRECIO", sentido, nivel: n, cantidad: c === null ? null : c.toString() };
}

function leerFila(e: Errores, valor: unknown, i: number, especieId: string): FilaEspecie | undefined {
  const c = (campo: string) => `filas[${i}].${campo}`;
  const r = objetoConClaves(valor, CLAVES_FILA);
  if (!r) return e.anotar(`filas[${i}]`, "FORMATO_INVALIDO");
  const hasta = fechaOpcional(e, c("hasta"), r["hasta"]);
  const partes = {
    comprar: siNo(e, c("comprar"), r["comprar"]) as SiNo | null | undefined,
    vender: siNo(e, c("vender"), r["vender"], ["SOLO_SI"]),
    soloSi: leerSoloSi(e, c("soloSi"), r["soloSi"]),
    hasta: hasta === undefined ? undefined : hasta === null ? null : hasta.toISOString().slice(0, 10),
    hastaPorDefinir: booleano(e, c("hastaPorDefinir"), r["hastaPorDefinir"]),
    nota: texto(e, c("nota"), r["nota"]),
  };
  return sinFalla(partes) ? ({ especieId, ...partes } as FilaEspecie) : undefined;
}

/** La fila de una pantalla (`cuerpoDeFila`) como la lee el servidor: nula si no pasa el lector. Así la pantalla y la ruta entienden lo mismo. */
export function leerFilaDePantalla(valor: unknown, especieId: string): FilaEspecie | null {
  const e = new Errores();
  const fila = leerFila(e, valor, 0, especieId);
  return e.hay ? null : (fila ?? null);
}

/** Una excepción: texto, sin vacíos y con el prefijo fijo dentro del tope (la regla que se guarda es prefijo + texto). */
function leerExcepcion(e: Errores, campo: string, valor: unknown): string | undefined {
  const t = texto(e, campo, valor);
  if (t === undefined) return undefined;
  const limpio = t.trim();
  if (limpio === "") return e.anotar(campo, "VACIO");
  return PREFIJO_EXCEPCION.length + limpio.length > MAX_TEXTO ? e.anotar(campo, "DEMASIADO_LARGO") : limpio;
}

function leerGenerales(e: Errores, valor: unknown): Generales | undefined {
  const r = objetoConClaves(valor, CLAVES_GENERALES);
  if (!r) return e.anotar("generales", "FORMATO_INVALIDO");
  const leido = nivel(e, "generales.minimo", r["minimo"]);
  const minimo = typeof leido === "string" && !/[1-9]/.test(leido) ? e.anotar("generales.minimo", "NIVEL_INVALIDO") : leido;
  const crudas = r["excepciones"];
  if (!Array.isArray(crudas)) e.anotar("generales.excepciones", "FORMATO_INVALIDO");
  else if (crudas.length > MAX_EXCEPCIONES) e.anotar("generales.excepciones", "REGLAS_DEMASIADAS");
  const excepciones = Array.isArray(crudas) && crudas.length <= MAX_EXCEPCIONES ? crudas.map((x, i) => leerExcepcion(e, `generales.excepciones[${i}]`, x)) : [undefined];
  const sinTopeDePeso = booleano(e, "generales.sinTopeDePeso", r["sinTopeDePeso"]);
  if (minimo === undefined || sinTopeDePeso === undefined || excepciones.includes(undefined)) return undefined;
  return { minimo, excepciones: excepciones as string[], sinTopeDePeso };
}

/** Una fila de «Guardar todo»: lleva su especie en la clave `especie`; el resto es la fila de siempre. */
function leerFilaTodo(e: Errores, valor: unknown, i: number): FilaEspecie | undefined {
  const r = objetoConClaves(valor, CLAVES_FILA_TODO);
  if (!r) return e.anotar(`filas[${i}]`, "FORMATO_INVALIDO");
  const especie = id(e, `filas[${i}].especie`, r["especie"]);
  const { especie: _omitida, ...resto } = r;
  const fila = leerFila(e, resto, i, especie ?? "");
  return especie === undefined ? undefined : fila;
}

function leerFilasTodo(e: Errores, crudas: readonly unknown[]): (FilaEspecie | undefined)[] {
  if (crudas.length > MAX_FILAS_TODO) {
    e.anotar("filas", "REGLAS_DEMASIADAS");
    return [undefined];
  }
  const filas = crudas.map((f, i) => leerFilaTodo(e, f, i));
  filas.forEach((f, i) => {
    if (f !== undefined && filas.findIndex((x) => x?.especieId === f.especieId) !== i) e.anotar(`filas[${i}].especie`, "ESPECIE_REPETIDA");
  });
  return filas;
}

export function leerPedidoMiPlan(valor: unknown): Lectura<PedidoMiPlan> {
  const v = objetoConClaves(valor, CLAVES);
  if (!v) return CUERPO_INVALIDO;
  const e = new Errores();
  const versionBase = numeroDeVersion(e, "versionBase", v["versionBase"]);
  const especie = v["especie"] === null ? null : id(e, "especie", v["especie"]);
  const crudas = v["filas"];
  const todo = especie === null && Array.isArray(crudas) && crudas.length > 0;
  const filasOk = Array.isArray(crudas) && (especie === null ? true : crudas.length === 1);
  if (especie !== undefined && !filasOk) e.anotar("filas", "FORMATO_INVALIDO");
  const filas = !filasOk || especie === undefined ? [] : todo ? leerFilasTodo(e, crudas as unknown[]) : especie === null ? [] : (crudas as unknown[]).map((f, i) => leerFila(e, f, i, especie));
  const generalesCrudos = v["generales"];
  if (especie !== undefined && especie !== null && generalesCrudos !== null) e.anotar("generales", "FORMATO_INVALIDO");
  const generales = especie === null ? leerGenerales(e, generalesCrudos) : null;
  if (e.hay || versionBase === undefined || especie === undefined || filas.includes(undefined) || (especie === null && generales === undefined)) return { ok: false, errores: e.lista };
  return { ok: true, valor: { versionBase, especie, filas: filas as FilaEspecie[], generales: generales ?? null } };
}
