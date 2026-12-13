/**
 * «Mi plan» · reglas del plan → fila (la inversa de `reglasDeFila`). Pura. Reconoce solo las formas canónicas; todo lo
 * demás de la especie queda en `conservadas` (el servidor lo copia tal cual: nada se pierde). `reclamadas` son las reglas
 * que la fila reemplaza al guardar.
 */
import type { AccionPlan } from "@prisma/client";
import type { DatosRegla } from "../validar";
import { huella } from "./conflictos";
import { PREFIJO_SOLO_SI } from "./textos";
import type { FilaEspecie, SoloSi } from "./tipos";

export interface FilaLeida<R extends DatosRegla> {
  readonly fila: FilaEspecie;
  readonly reclamadas: R[];
  readonly conservadas: R[];
}

const dia = (d: Date | null): string | null => (d === null ? null : d.toISOString().slice(0, 10));
const mismoPlazo = (a: DatosRegla, b: DatosRegla): boolean => (a.plazoHasta?.getTime() ?? null) === (b.plazoHasta?.getTime() ?? null);
const POR_LADO: ReadonlySet<AccionPlan> = new Set<AccionPlan>(["NO_COMPRAR", "NO_VENDER", "NO_TOCAR"]);
const FRENA_VENTA: ReadonlySet<AccionPlan> = new Set<AccionPlan>(["NO_VENDER", "NO_TOCAR"]);
const FRENA_COMPRA: ReadonlySet<AccionPlan> = new Set<AccionPlan>(["NO_COMPRAR", "NO_TOCAR"]);

function soloSiDePrecio(r: DatosRegla): SoloSi {
  return { tipo: "PRECIO", sentido: r.condicion === "CIERRE_BAJO" ? "BAJO" : "SOBRE", nivel: r.nivel as string, cantidad: r.cantidad === null ? null : r.cantidad.toString() };
}

export function filaDeReglas<R extends DatosRegla>(especieId: string, reglas: readonly R[]): FilaLeida<R> {
  const propias = reglas.filter((r) => r.instrumentoId === especieId);
  const prohibe = propias.find((r) => POR_LADO.has(r.accion) && r.condicion === "NINGUNA" && r.nivel === null);
  const sinConsumir = () => propias.filter((r) => r !== prohibe);
  const cond = prohibe && FRENA_VENTA.has(prohibe.accion)
    ? sinConsumir().find((r) => r.accion === "VENDER" && (r.condicion === "CIERRE_BAJO" || r.condicion === "CIERRE_SOBRE") && r.nivel !== null && mismoPlazo(r, prohibe))
    : undefined;
  const texto = cond || (prohibe && FRENA_VENTA.has(prohibe.accion))
    ? undefined
    : sinConsumir().find((r) => r.accion === "VENDER" && r.condicion === "LIBRE" && r.nivel === null && r.detalle.startsWith(PREFIJO_SOLO_SI) && (prohibe === undefined || mismoPlazo(r, prohibe)));
  const nota = propias.find((r) => r.accion === "NO_ACTUAR" && r.condicion === "LIBRE");
  const iguales = (r: R | undefined): R[] => (r === undefined ? [] : propias.filter((x) => x !== r && huella(x) === huella(r)));
  const reclamadas = [prohibe, cond, texto, nota].filter((r): r is R => r !== undefined);
  const duplicadas = [...iguales(prohibe), ...iguales(cond)].filter((r) => !reclamadas.includes(r));
  const soloSi: SoloSi | null = cond ? soloSiDePrecio(cond) : texto ? { tipo: "TEXTO", texto: texto.detalle.slice(PREFIJO_SOLO_SI.length) } : null;
  const fila: FilaEspecie = {
    especieId,
    comprar: prohibe && FRENA_COMPRA.has(prohibe.accion) ? "NO" : "SI",
    vender: soloSi ? "SOLO_SI" : prohibe && FRENA_VENTA.has(prohibe.accion) ? "NO" : "SI",
    soloSi,
    hasta: dia((prohibe ?? texto)?.plazoHasta ?? null),
    hastaPorDefinir: false,
    nota: nota?.detalle ?? "",
  };
  const todas = [...reclamadas, ...duplicadas];
  return { fila, reclamadas: todas, conservadas: propias.filter((r) => !todas.includes(r)) };
}
