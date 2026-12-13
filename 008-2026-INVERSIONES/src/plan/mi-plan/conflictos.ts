/**
 * «Mi plan» · H1 · qué hace la fila con las reglas que dejó sin leer. Pura. El motor (src/operar/decision/plan.ts) levanta la
 * prohibición de un lado si se cumple CUALQUIER condicional de ese lado, así que una regla conservada no puede quedar al lado
 * del «No» ni del «solo si» de la fila. Al guardar, la fila reclama además de lo que lee:
 *   - toda prohibición sin condición de la especie (la fila fija los dos lados: Sí o No, nunca calla);
 *   - las condicionales (VENDER/COMPRAR con CIERRE_BAJO o CIERRE_SOBRE) del lado que la fila prohíbe.
 * Si lo reclamado no cabe en una fila (prohibiciones con plazos distintos, o dos condicionales distintas del mismo lado) no
 * se guarda: CONDICIONAL_FUERA_DE_FILA, y la pantalla muestra esas reglas con su texto.
 */
import type { AccionPlan } from "@prisma/client";
import type { DatosRegla } from "../validar";

export type LadoOrden = "COMPRAR" | "VENDER";

const PROHIBE_COMPRA: ReadonlySet<AccionPlan> = new Set<AccionPlan>(["NO_COMPRAR", "NO_TOCAR"]);
const PROHIBE_VENTA: ReadonlySet<AccionPlan> = new Set<AccionPlan>(["NO_VENDER", "NO_TOCAR"]);

export const esProhibicionLibre = (r: DatosRegla): boolean => r.condicion === "NINGUNA" && (PROHIBE_COMPRA.has(r.accion) || PROHIBE_VENTA.has(r.accion));
export const esCondicionalDeNivel = (r: DatosRegla): boolean => (r.accion === "VENDER" || r.accion === "COMPRAR") && (r.condicion === "CIERRE_BAJO" || r.condicion === "CIERRE_SOBRE") && r.nivel !== null;
const ladoDe = (r: DatosRegla): LadoOrden => (r.accion === "COMPRAR" ? "COMPRAR" : "VENDER");
const prohibeLado = (reglas: readonly DatosRegla[], lado: LadoOrden): boolean => reglas.some((r) => r.condicion === "NINGUNA" && (lado === "COMPRAR" ? PROHIBE_COMPRA : PROHIBE_VENTA).has(r.accion));

/** Lo que una regla hace en el motor, sin su texto: dos con la misma huella son la misma. */
export const huella = (r: DatosRegla): string => [r.accion, r.condicion, r.nivel, r.cantidad?.toString() ?? null, r.plazoHasta?.getTime() ?? null].join("|");
const plazo = (r: DatosRegla): number | null => r.plazoHasta?.getTime() ?? null;
const distintas = (reglas: readonly DatosRegla[]): number => new Set(reglas.map(huella)).size;
const condicionalesDe = (reglas: readonly DatosRegla[], lado: LadoOrden): DatosRegla[] => reglas.filter((r) => esCondicionalDeNivel(r) && ladoDe(r) === lado);

/**
 * Una forma que la fila NO representa fielmente (se decide sobre las reglas como la fila las ve): dos prohibiciones distintas
 * (cada una con su plazo), dos condicionales distintas del mismo lado, o una condicional con un plazo distinto al de la
 * prohibición que cubre su lado. Esa especie es de solo lectura (`EspecieLeida.tecnica`).
 */
export function formaRara(reglas: readonly DatosRegla[]): boolean {
  const prohibiciones = reglas.filter(esProhibicionLibre);
  if (distintas(prohibiciones) > 1) return true;
  if ((["COMPRAR", "VENDER"] as const).some((lado) => distintas(condicionalesDe(reglas, lado)) > 1)) return true;
  return reglas.some((c) => esCondicionalDeNivel(c) && prohibiciones.some((p) => prohibeLado([p], ladoDe(c)) && plazo(p) !== plazo(c)));
}

/** Una regla conservada que tiene efecto en el motor sobre un lado que la fila fija: lo que la pantalla muestra con su texto. */
export function chocaConLaFila(r: DatosRegla): boolean {
  return esProhibicionLibre(r) || esCondicionalDeNivel(r);
}

export interface Reparto<R extends DatosRegla> {
  /** Las conservadas que la fila reclama: se reemplazan por lo que la fila escribe. */
  readonly absorbidas: R[];
  /** Las que no caben en una fila: el guardado se rechaza (CONDICIONAL_FUERA_DE_FILA). */
  readonly fuera: R[];
}

/**
 * `nuevas`: lo que la fila escribe; `reclamadas`: lo que la fila ya lee de la especie; `conservadas`: lo demás de la especie.
 */
export function repartirConservadas<R extends DatosRegla>(nuevas: readonly DatosRegla[], reclamadas: readonly DatosRegla[], conservadas: readonly R[]): Reparto<R> {
  const aReclamar = conservadas.filter((r) => esProhibicionLibre(r) || (esCondicionalDeNivel(r) && prohibeLado(nuevas, ladoDe(r))));
  const prohibiciones = [...reclamadas, ...aReclamar].filter(esProhibicionLibre);
  const plazosDistintos = new Set(prohibiciones.map(plazo)).size > 1;
  const lados: LadoOrden[] = (["COMPRAR", "VENDER"] as const).filter((l) => distintas([...condicionalesDe(reclamadas, l), ...condicionalesDe(aReclamar, l)]) > 1);
  const fuera = aReclamar.filter((r) => (esProhibicionLibre(r) && plazosDistintos) || (esCondicionalDeNivel(r) && lados.includes(ladoDe(r))));
  return fuera.length > 0 ? { absorbidas: [], fuera } : { absorbidas: aReclamar, fuera: [] };
}
