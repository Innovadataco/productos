/**
 * «Mi plan» · los lados en los que guardar la fila EMPIEZA A FRENAR. Pura y gemela de `reglasQueSeQuitan` (misma pantalla,
 * mismo servidor). Un «No tocar» o «Mantener» que dejó el importador es NO_ACTUAR y el motor (`estadoDelPlan`) no lo cuenta;
 * al guardar se vuelve una prohibición real (NO_TOCAR o NO_VENDER) y esa especie pasa de EN_REGLA a PLAN_PROHIBE en ese lado.
 * «Hoy» y «después» se comparan con la noción de efecto del motor: una prohibición vigente, SIN condición, que cubre el lado
 * (NO_COMPRAR → compra, NO_VENDER → venta, NO_TOCAR → las dos). No se compara texto. Una especie de solo lectura no aparece.
 * Solo se anuncia cuando la fila reemplaza un NO_ACTUAR sin condición de la especie (la sorpresa del importador): un «No» que el
 * dueño elige sobre una especie que no tenía «No tocar» ni «Mantener» es un acto suyo y no se anuncia.
 */
import type { DatosRegla } from "../validar";
import { leerEspecie } from "./propuesta";
import { reglasDeFila } from "./reglas-de-fila";
import { cambioDeEspecie } from "./se-quita";
import type { FilaEspecie } from "./tipos";

export type LadoQueFrena = "COMPRA" | "VENTA";

const LADOS_DE: Readonly<Partial<Record<DatosRegla["accion"], readonly LadoQueFrena[]>>> = { NO_COMPRAR: ["COMPRA"], NO_VENDER: ["VENTA"], NO_TOCAR: ["COMPRA", "VENTA"] };
const rigeHoy = (r: DatosRegla, hoy: Date): boolean => r.plazoHasta === null || r.plazoHasta.getTime() >= hoy.getTime();

/** Los lados que una lista de reglas frena hoy en el motor (condición NINGUNA, vigentes). */
const ladosQueFrenan = (reglas: readonly DatosRegla[], hoy: Date): Set<LadoQueFrena> =>
  new Set(reglas.filter((r) => r.condicion === "NINGUNA" && rigeHoy(r, hoy)).flatMap((r) => LADOS_DE[r.accion] ?? []));

/** Los lados (COMPRA, VENTA) que hoy no frenan en el motor y con esta fila guardada sí, en ese orden. */
export function ladosQueEmpiezanAFrenar<R extends DatosRegla>(especieId: string, vigentes: readonly R[], hoy: Date, fila: FilaEspecie): LadoQueFrena[] {
  if (leerEspecie(especieId, vigentes, hoy).tecnica) return [];
  const re = reglasDeFila(fila);
  if (!re.ok) return [];
  const deLaEspecie = vigentes.filter((r) => r.instrumentoId === especieId);
  const quitadas = new Set<DatosRegla>(cambioDeEspecie(especieId, vigentes, hoy, re.reglas).quitadas);
  if (!deLaEspecie.some((r) => r.accion === "NO_ACTUAR" && r.condicion === "NINGUNA" && rigeHoy(r, hoy) && quitadas.has(r))) return [];
  const antes = ladosQueFrenan(deLaEspecie, hoy);
  const despues = ladosQueFrenan([...deLaEspecie.filter((r) => !quitadas.has(r)), ...re.reglas], hoy);
  return (["COMPRA", "VENTA"] as const).filter((lado) => despues.has(lado) && !antes.has(lado));
}
