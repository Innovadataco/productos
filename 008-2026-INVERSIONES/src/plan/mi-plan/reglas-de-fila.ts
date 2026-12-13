/**
 * «Mi plan» · fila → reglas del plan. Pura. Las formas canónicas (diseño del planner, a):
 *   Comprar No · Vender Sí            → NO_COMPRAR
 *   Comprar Sí · Vender No [hasta F]  → NO_VENDER · plazoHasta
 *   Comprar No · Vender No [hasta F]  → NO_TOCAR · plazoHasta
 *   Vender solo si el precio de su orden … $ X [N] [hasta F] → NO_VENDER (NO_TOCAR si Comprar = No) + VENDER·CIERRE_BAJO/SOBRE, mismo plazo
 *   Vender «solo si» con texto        → (NO_COMPRAR si Comprar = No) + VENDER·LIBRE «Solo si: …» (sin efecto: el sistema no lo evalúa)
 *   Nota corta                        → NO_ACTUAR·LIBRE con el texto de la nota
 *   Sí · Sí sin nivel ni nota         → ninguna regla
 * Una fila con campos «por definir» no se traduce. Los errores llevan campo y código, nunca el valor.
 */
import type { ErrorCampo } from "../errores";
import { esFechaDeNegocio } from "../fechas";
import { MAX_CANTIDAD } from "../edicion/comun";
import { MAX_TEXTO, type DatosRegla } from "../validar";
import { DETALLE_NO_COMPRAR, DETALLE_NO_TOCAR, DETALLE_NO_VENDER, PREFIJO_SOLO_SI, detalleCondicional } from "./textos";
import { camposPorDefinir, type FilaEspecie, type SoloSi } from "./tipos";

export type ResultadoFila = { readonly ok: true; readonly reglas: readonly DatosRegla[] } | { readonly ok: false; readonly errores: readonly ErrorCampo[] };

const NIVEL = /^\d{1,14}(\.\d{1,6})?$/;
const CANTIDAD = /^[1-9]\d{0,18}$/;
const FECHA = /^\d{4}-\d{2}-\d{2}$/;

export const fechaDeIso = (iso: string): Date | null => {
  if (!FECHA.test(iso)) return null;
  const f = new Date(`${iso}T00:00:00Z`);
  return esFechaDeNegocio(f) && f.toISOString().slice(0, 10) === iso ? f : null;
};

function revisarSoloSi(s: SoloSi): ErrorCampo[] {
  if (s.tipo === "TEXTO") {
    if (s.texto.trim() === "") return [{ campo: "soloSi.texto", codigo: "VACIO" }];
    return PREFIJO_SOLO_SI.length + s.texto.trim().length > MAX_TEXTO ? [{ campo: "soloSi.texto", codigo: "DEMASIADO_LARGO" }] : [];
  }
  return [
    ...(NIVEL.test(s.nivel) && /[1-9]/.test(s.nivel) ? [] : [{ campo: "soloSi.nivel", codigo: "NIVEL_INVALIDO" }]),
    ...(s.cantidad === null || (CANTIDAD.test(s.cantidad) && BigInt(s.cantidad) <= MAX_CANTIDAD) ? [] : [{ campo: "soloSi.cantidad", codigo: "CANTIDAD_INVALIDA" }]),
  ];
}

export function revisarFila(f: FilaEspecie): ErrorCampo[] {
  return [
    ...camposPorDefinir(f).map((c) => ({ campo: c === "COMPRAR" ? "comprar" : c === "VENDER" ? "vender" : "hasta", codigo: "FILA_POR_DEFINIR" })),
    ...(f.vender === "SOLO_SI" && f.soloSi === null ? [{ campo: "soloSi", codigo: "VACIO" }] : []),
    ...(f.vender !== "SOLO_SI" && f.soloSi !== null ? [{ campo: "soloSi", codigo: "FORMATO_INVALIDO" }] : []),
    ...(f.vender === "SOLO_SI" && f.soloSi !== null ? revisarSoloSi(f.soloSi) : []),
    ...(f.hasta !== null && fechaDeIso(f.hasta) === null ? [{ campo: "hasta", codigo: "FECHA_INVALIDA" }] : []),
    ...(f.nota.length > MAX_TEXTO ? [{ campo: "nota", codigo: "DEMASIADO_LARGO" }] : []),
  ];
}

const regla = (f: FilaEspecie, r: Partial<DatosRegla> & Pick<DatosRegla, "accion" | "detalle">): DatosRegla => ({
  instrumentoId: f.especieId,
  condicion: "NINGUNA",
  nivel: null,
  cantidad: null,
  plazoHasta: null,
  ...r,
});

/** La regla «por lado» que sostiene la fila: la que rige siempre, sin condición. */
function prohibicion(f: FilaEspecie, plazoHasta: Date | null): DatosRegla[] {
  const noComprar = f.comprar === "NO";
  const noVender = f.vender === "NO" || (f.vender === "SOLO_SI" && f.soloSi?.tipo === "PRECIO");
  if (noComprar && noVender) return [regla(f, { accion: "NO_TOCAR", detalle: DETALLE_NO_TOCAR, plazoHasta })];
  if (noComprar) return [regla(f, { accion: "NO_COMPRAR", detalle: DETALLE_NO_COMPRAR, plazoHasta })];
  if (noVender) return [regla(f, { accion: "NO_VENDER", detalle: DETALLE_NO_VENDER, plazoHasta })];
  return [];
}

function condicional(f: FilaEspecie, plazoHasta: Date | null): DatosRegla[] {
  const s = f.soloSi;
  if (f.vender !== "SOLO_SI" || s === null) return [];
  if (s.tipo === "TEXTO") return [regla(f, { accion: "VENDER", condicion: "LIBRE", detalle: `${PREFIJO_SOLO_SI}${s.texto.trim()}`, plazoHasta })];
  return [regla(f, { accion: "VENDER", condicion: s.sentido === "BAJO" ? "CIERRE_BAJO" : "CIERRE_SOBRE", nivel: s.nivel, cantidad: s.cantidad === null ? null : BigInt(s.cantidad), detalle: detalleCondicional(s.sentido, s.nivel, s.cantidad), plazoHasta })];
}

export function reglasDeFila(f: FilaEspecie): ResultadoFila {
  const errores = revisarFila(f);
  if (errores.length > 0) return { ok: false, errores };
  const plazoHasta = f.hasta === null ? null : fechaDeIso(f.hasta);
  const nota = f.nota.trim() === "" ? [] : [regla(f, { accion: "NO_ACTUAR", condicion: "LIBRE", detalle: f.nota.trim() })];
  return { ok: true, reglas: [...prohibicion(f, plazoHasta), ...condicional(f, plazoHasta), ...nota] };
}
