/**
 * El pedido de /edicion/decretos: lo que manda el formulario, leído con EXACTAMENTE sus claves (ni una de más: el autor
 * sale de la sesión, nunca del cuerpo) y convertido a `PedidoDecreto`. Aquí solo se lee la FORMA: tipos, topes, de 1 a 12
 * cuotas y sin números repetidos; las reglas del dominio (valor, fechas, referencia, nota) las aplica
 * `leerFormulario`, que es el espejo del CSV. Los errores llevan solo campo y código, nunca el valor. Puro.
 */
import type { CuotaPedido, PedidoDecreto } from "@/datos-oficiales/decretos/formulario";
import { CUOTA_MAX } from "@/datos-oficiales/decretos/filas";
import { Errores, numeroDeVersion, objetoConClaves, texto } from "@/plan/edicion/comun";
import type { ErrorCampo } from "@/plan/errores";
import { MAX_TEXTO } from "@/plan/validar";

export type LecturaPedidoDecretos =
  | { readonly ok: true; readonly pedido: PedidoDecreto }
  | { readonly ok: false; readonly errores: readonly ErrorCampo[] };

const CLAVES = ["especie", "tipo", "fechaAnuncio", "moneda", "referencia", "nota", "cuotas"] as const;
const CLAVES_CUOTA = ["cuota", "valorPorAccion", "fechaEx", "fechaPago", "versionBase", "anulada", "nota"] as const;
/** Un valor, una fecha o un número escritos a mano: nunca pasan de esto. */
const MAX_CORTO = 64;
const MAX_CHAR = 4;
/** Los tres textos libres (referencia, nota y la nota de cada cuota) a su tope de caracteres, 4 bytes cada uno. */
const BYTES_TEXTOS = MAX_TEXTO * MAX_CHAR * (2 + CUOTA_MAX);
/** Lo demás de cada cuota (claves, número, tres textos cortos, versión) y del decreto cabe de sobra en 1 KB. */
const BYTES_SIN_TEXTOS = 1024;
export const MAX_CUERPO_DECRETOS = BYTES_TEXTOS + (CUOTA_MAX + 1) * BYTES_SIN_TEXTOS;

const NULO = "\u0000";

function corto(e: Errores, campo: string, v: unknown): string | undefined {
  if (typeof v !== "string" || v.includes(NULO)) return e.anotar(campo, "FORMATO_INVALIDO");
  return v.length > MAX_CORTO ? e.anotar(campo, "DEMASIADO_LARGO") : v;
}

/** La nota del decreto: texto o nulo; el vacío es «sin nota». */
function notaOpcional(e: Errores, campo: string, v: unknown): string | null | undefined {
  if (v === null) return null;
  const t = texto(e, campo, v);
  return t === undefined ? undefined : t.trim() === "" ? null : t;
}

const nombreDeCuota = (i: number, numero: unknown): string => (typeof numero === "number" && Number.isInteger(numero) ? `cuota${numero}` : `cuotas[${i}]`);

function leerCuota(e: Errores, v: unknown, i: number): CuotaPedido | undefined {
  const r = objetoConClaves(v, CLAVES_CUOTA);
  if (r === null) return e.anotar(`cuotas[${i}]`, "FORMATO_INVALIDO");
  const n = nombreDeCuota(i, r["cuota"]);
  const numero = typeof r["cuota"] === "number" && Number.isInteger(r["cuota"]) ? r["cuota"] : e.anotar(`${n}.cuota`, "FORMATO_INVALIDO");
  const valorPorAccion = corto(e, `${n}.valorPorAccion`, r["valorPorAccion"]);
  const fechaEx = corto(e, `${n}.fechaEx`, r["fechaEx"]);
  const fechaPago = corto(e, `${n}.fechaPago`, r["fechaPago"]);
  const versionBase = numeroDeVersion(e, `${n}.versionBase`, r["versionBase"]);
  const anulada = typeof r["anulada"] === "boolean" ? r["anulada"] : e.anotar(`${n}.anulada`, "FORMATO_INVALIDO");
  const nota = notaOpcional(e, `${n}.nota`, r["nota"]);
  if (anulada === false && typeof nota === "string") e.anotar(`${n}.nota`, "NOTA_SOLO_ANULADA");
  if (numero === undefined || valorPorAccion === undefined || fechaEx === undefined || fechaPago === undefined) return undefined;
  if (versionBase === undefined || anulada === undefined || nota === undefined) return undefined;
  return { cuota: numero, valorPorAccion, fechaEx, fechaPago, versionBase, anulada, nota };
}

function leerCuotas(e: Errores, v: unknown): readonly CuotaPedido[] | undefined {
  if (!Array.isArray(v)) return e.anotar("cuotas", "FORMATO_INVALIDO");
  if (v.length === 0) return e.anotar("cuotas", "CUOTAS_VACIAS");
  if (v.length > CUOTA_MAX) return e.anotar("cuotas", "CUOTAS_DEMASIADAS");
  const cuotas = v.map((x, i) => leerCuota(e, x, i));
  const vistas = new Set<number>();
  for (const c of cuotas) {
    if (c === undefined) continue;
    if (vistas.has(c.cuota)) e.anotar(`cuota${c.cuota}.cuota`, "DECRETO_REPETIDO");
    vistas.add(c.cuota);
  }
  return cuotas.every((c): c is CuotaPedido => c !== undefined) ? cuotas : undefined;
}

export function leerPedidoDecretos(valor: unknown): LecturaPedidoDecretos {
  const r = objetoConClaves(valor, CLAVES);
  if (r === null) return { ok: false, errores: [{ campo: "cuerpo", codigo: "FORMATO_INVALIDO" }] };
  const e = new Errores();
  const especie = texto(e, "especie", r["especie"]);
  const tipo = r["tipo"] === "ORDINARIO" || r["tipo"] === "EXTRAORDINARIO" ? r["tipo"] : typeof r["tipo"] === "string" ? e.anotar("tipo", "TIPO_DESCONOCIDO") : e.anotar("tipo", "FORMATO_INVALIDO");
  const fechaAnuncio = corto(e, "fechaAnuncio", r["fechaAnuncio"]);
  const moneda = corto(e, "moneda", r["moneda"]);
  const referencia = texto(e, "referencia", r["referencia"]);
  const nota = notaOpcional(e, "nota", r["nota"]);
  const cuotas = leerCuotas(e, r["cuotas"]);
  if (e.hay || especie === undefined || tipo === undefined || fechaAnuncio === undefined || moneda === undefined) return { ok: false, errores: e.lista };
  if (referencia === undefined || nota === undefined || cuotas === undefined) return { ok: false, errores: e.lista };
  return { ok: true, pedido: { especie, tipo, fechaAnuncio, moneda, referencia, nota, cuotas } };
}
