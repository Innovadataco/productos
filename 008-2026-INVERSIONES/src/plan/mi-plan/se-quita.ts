/**
 * «Mi plan» · lo que un guardado de UNA especie quita. Pura: la usan el servidor (`guardar.ts`, para lo que de verdad deja de
 * escribir) y la pantalla (para el «Se quita: …» del diálogo de confirmación), así la pantalla dice exactamente lo que el
 * servidor hará. Solo se anuncian las prohibiciones y las condicionales de precio que existían y la fila ya no escribe (una
 * nota, un texto «solo si» o el mismo «No» con otro texto no cuentan). Una especie de solo lectura no quita nada.
 */
import type { DatosRegla } from "../validar";
import { esCondicionalDeNivel, esProhibicionLibre, huella, repartirConservadas } from "./conflictos";
import { leerEspecie } from "./propuesta";
import { reglasDeFila } from "./reglas-de-fila";
import type { FilaEspecie } from "./tipos";

export interface CambioDeEspecie<R extends DatosRegla> {
  /** Todo lo de la especie que el guardado reemplaza (lo que la fila lee y lo que reclama de lo conservado). */
  readonly quitadas: R[];
  /** Lo reclamado que no cabe en una fila (no debería ocurrir: una especie así es de solo lectura); si hay algo, no se guarda. */
  readonly fuera: R[];
}

/** El reparto de una especie al guardar `nuevas` (las reglas que escribe su fila) sobre las vigentes. */
export function cambioDeEspecie<R extends DatosRegla>(especieId: string, vigentes: readonly R[], hoy: Date, nuevas: readonly DatosRegla[]): CambioDeEspecie<R> {
  const leida = leerEspecie(especieId, vigentes, hoy);
  const reparto = repartirConservadas(nuevas, leida.reclamadas, leida.conservadas);
  return { quitadas: [...leida.reclamadas, ...reparto.absorbidas], fuera: reparto.fuera };
}

/** Las condicionales y prohibiciones que guardar esta fila elimina (con su texto), en el orden del plan. */
export function reglasQueSeQuitan<R extends DatosRegla>(especieId: string, vigentes: readonly R[], hoy: Date, fila: FilaEspecie): R[] {
  if (leerEspecie(especieId, vigentes, hoy).tecnica) return [];
  const re = reglasDeFila(fila);
  if (!re.ok) return [];
  const escritas = new Set(re.reglas.map(huella));
  const { quitadas } = cambioDeEspecie(especieId, vigentes, hoy, re.reglas);
  return quitadas.filter((r) => (esProhibicionLibre(r) || esCondicionalDeNivel(r)) && !escritas.has(huella(r)));
}

const ACCIONES = ["COMPRAR", "VENDER", "NO_ACTUAR", "NO_COMPRAR", "NO_VENDER", "NO_TOCAR"] as const satisfies readonly DatosRegla["accion"][];
const CONDICIONES = ["NINGUNA", "CIERRE_BAJO", "CIERRE_SOBRE", "MONTO_ORDEN_BAJO", "LIBRE"] as const satisfies readonly DatosRegla["condicion"][];

/**
 * Una regla como viaja a la pantalla (JSON): sin bigint ni fechas y SIN los nombres de la base (la acción y la condición van
 * como posición en una lista fija: el HTML de /mi-plan no lleva enums, lo prueba el e2e).
 */
export interface ReglaSerie {
  readonly instrumentoId: string | null;
  readonly accion: number;
  readonly condicion: number;
  readonly nivel: string | null;
  readonly cantidad: string | null;
  readonly plazoHasta: string | null;
  readonly detalle: string;
}

export const aSerie = (r: DatosRegla): ReglaSerie => ({
  instrumentoId: r.instrumentoId, accion: ACCIONES.indexOf(r.accion), condicion: CONDICIONES.indexOf(r.condicion), nivel: r.nivel,
  cantidad: r.cantidad === null ? null : r.cantidad.toString(), plazoHasta: r.plazoHasta === null ? null : r.plazoHasta.toISOString().slice(0, 10), detalle: r.detalle,
});

export const deSerie = (s: ReglaSerie): DatosRegla => ({
  instrumentoId: s.instrumentoId, accion: ACCIONES[s.accion]!, condicion: CONDICIONES[s.condicion]!, nivel: s.nivel,
  cantidad: s.cantidad === null ? null : BigInt(s.cantidad), plazoHasta: s.plazoHasta === null ? null : new Date(`${s.plazoHasta}T00:00:00Z`), detalle: s.detalle,
});
