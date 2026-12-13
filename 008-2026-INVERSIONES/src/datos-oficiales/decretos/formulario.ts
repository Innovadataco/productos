/**
 * El formulario /edicion/decretos → las MISMAS filas que lee el CSV (D1, R1). Cada cuota se arma como una fila de texto
 * en el orden de COLUMNAS y pasa por `interpretarFila` (filas.ts): las reglas son las del archivo, que a su vez
 * espejan los CHECK de la base. Puro: sin base ni Next.
 * - Una fila por cuota; `linea` = renglón del CSV equivalente (el encabezado es el 1, la primera cuota el 2).
 * - El valor se escribe como en la ficha (es-CO: «44», «$ 44», «44,5», «1.234,5»): `leerMontoEs`; lo que no reconoce
 *   (también «44.5») llega vacío y da NUMERO_FORMATO: nunca se adivina. En USD tampoco vale el «$» (es del peso) ni la «M»
 *   (millones de pesos): también NUMERO_FORMATO.
 * - La nota de una cuota anulada es la de ESA cuota (P10: anular exige su nota); las demás llevan la nota del decreto.
 * - El crudo (que se guarda cifrado en fila_fuente) es la fila de 12 columnas, todas como texto.
 * - Los hallazgos llevan línea, columna y código, nunca el valor; `camposDeHallazgos` los traduce a los campos del
 *   formulario («cuota2.fechaEx»).
 */
import { createHash } from "node:crypto";
import type { Crudo } from "../../cifrado/campos";
import type { ErrorCampo } from "../../plan/errores";
import { leerMontoEs } from "../../plan/importar/valores-es";
import type { Hallazgo } from "../registro/hallazgos";
import type { FilaDecreto } from "./csv";
import { COLUMNAS, interpretarFila, type Columna, type TipoDecreto } from "./filas";

export interface CuotaPedido {
  readonly cuota: number;
  readonly valorPorAccion: string;
  readonly fechaEx: string;
  readonly fechaPago: string;
  /** La versión vigente que vio el formulario al cargarse (0 = la cuota no existía). */
  readonly versionBase: number;
  readonly anulada: boolean;
  /** Solo la de una cuota anulada; en las demás, null. */
  readonly nota: string | null;
}

export interface PedidoDecreto {
  readonly especie: string;
  readonly tipo: TipoDecreto;
  readonly fechaAnuncio: string;
  readonly moneda: string;
  readonly referencia: string;
  readonly nota: string | null;
  readonly cuotas: readonly CuotaPedido[];
}

export type LecturaFormulario =
  | { readonly ok: true; readonly filas: readonly FilaDecreto[] }
  | { readonly ok: false; readonly hallazgos: readonly Hallazgo[] };

/** La primera cuota es el renglón 2 del CSV equivalente (el 1 es el encabezado). */
const PRIMERA_LINEA = 2;

function celdasDe(p: PedidoDecreto, c: CuotaPedido): Record<Columna, string> {
  return {
    especie: p.especie, tipo: p.tipo, fecha_anuncio: p.fechaAnuncio, cuota: String(c.cuota),
    valor_por_accion: leerMontoEs(c.valorPorAccion, p.moneda === "USD") ?? "", moneda: p.moneda, forma: "DINERO",
    fecha_ex: c.fechaEx, fecha_pago: c.fechaPago, referencia: p.referencia, anulada: c.anulada ? "SI" : "NO",
    nota: (c.anulada ? c.nota : p.nota) ?? "",
  };
}

/** `hoy`: la fecha de negocio en Bogotá (un anuncio posterior se rechaza). */
export function leerFormulario(pedido: PedidoDecreto, hoy: Date): LecturaFormulario {
  const filas: FilaDecreto[] = [];
  const hallazgos: Hallazgo[] = [];
  pedido.cuotas.forEach((c, i) => {
    const celdas = celdasDe(pedido, c);
    const r = interpretarFila(COLUMNAS.map((k) => celdas[k]), PRIMERA_LINEA + i, hoy);
    if (r.ok) filas.push({ decreto: r.decreto, crudo: celdas as Crudo });
    else hallazgos.push(...r.hallazgos);
  });
  return hallazgos.length > 0 ? { ok: false, hallazgos } : { ok: true, filas };
}

/** El campo del formulario de cada columna del CSV; un `switch` exhaustivo: una columna nueva no compila sin su campo. */
function campoDe(h: Hallazgo, pedido: PedidoDecreto): string {
  const cuota = pedido.cuotas[h.linea - PRIMERA_LINEA];
  const columna = h.columna as Columna | null;
  if (columna === null || cuota === undefined) return "cuerpo";
  switch (columna) {
    case "especie": return "especie";
    case "tipo": return "tipo";
    case "fecha_anuncio": return "fechaAnuncio";
    case "moneda": return "moneda";
    case "referencia": return "referencia";
    case "nota": return cuota.anulada ? `cuota${cuota.cuota}.nota` : "nota";
    case "valor_por_accion": return `cuota${cuota.cuota}.valorPorAccion`;
    case "fecha_ex": return `cuota${cuota.cuota}.fechaEx`;
    case "fecha_pago": return `cuota${cuota.cuota}.fechaPago`;
    case "cuota": return `cuota${cuota.cuota}.cuota`;
    case "forma":
    case "anulada":
      return "cuerpo";
    default: {
      const sinCampo: never = columna;
      throw new Error(`columna sin campo: ${String(sinCampo)}`);
    }
  }
}

/** Lo de todo el decreto se repite en cada cuota: sale una sola vez. */
export function camposDeHallazgos(hallazgos: readonly Hallazgo[], pedido: PedidoDecreto): readonly ErrorCampo[] {
  const vistos = new Set<string>();
  const lista: ErrorCampo[] = [];
  for (const h of hallazgos) {
    const campo = campoDe(h, pedido);
    const clave = `${campo}|${h.codigo}`;
    if (vistos.has(clave)) continue;
    vistos.add(clave);
    lista.push({ campo, codigo: h.codigo });
  }
  return lista.sort((a, b) => ordenDe(a.campo) - ordenDe(b.campo));
}

const ORDEN_CAMPOS = ["especie", "tipo", "fechaAnuncio", "moneda", "referencia", "nota"];
/** El orden del formulario: lo del decreto y después cada cuota, en su número. */
function ordenDe(campo: string): number {
  const i = ORDEN_CAMPOS.indexOf(campo);
  if (i >= 0) return i;
  const cuota = /^cuota(\d+)\./.exec(campo);
  return cuota ? 100 + Number(cuota[1]) : 1000;
}

/** JSON con las claves en orden alfabético, a cualquier profundidad. */
function canonico(valor: unknown): string {
  if (Array.isArray(valor)) return `[${valor.map(canonico).join(",")}]`;
  if (typeof valor === "object" && valor !== null) {
    const claves = Object.keys(valor).sort();
    return `{${claves.map((k) => `${JSON.stringify(k)}:${canonico((valor as Record<string, unknown>)[k])}`).join(",")}}`;
  }
  return JSON.stringify(valor);
}

/** La huella de la carga: sha256 del pedido en JSON canónico (no depende del orden de las claves). */
export const sha256Pedido = (pedido: PedidoDecreto): string => createHash("sha256").update(canonico(pedido)).digest("hex");
