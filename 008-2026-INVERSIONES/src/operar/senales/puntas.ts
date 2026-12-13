/**
 * Señal 7 · diferencia entre puntas (D-039 §1). La punta de compra y la de venta que el dueño escribe de trii: la diferencia sobre el
 * punto medio es `costoDePunta` (decision/punta.ts). AVISO si pasa del umbral, ESTRICTO: 2,00 % con umbral 2 no avisa. La comparación
 * va sin dividir (diferencia × 100 > umbral × medio, `avisaConUmbral`).
 * SIN fila de umbrales (`umbrales: null`) sale SIN_DATO «SIN_UMBRALES» (GATE #3), sin umbral y sin valor: ese motivo gana sobre los de las puntas.
 * Con fila y sin puntas: SIN_DATO «PUNTAS_NO_ESCRITAS». Si la punta se ignoró al leerla (p. ej. el libro cruzado): SIN_DATO con el motivo de
 * `MOTIVOS_PUNTA`, la copia cerrada de `MotivoPunta` (`pantalla/punta.ts`); si esa lista cambia allá, esta asignación deja de compilar.
 */
import { costoDePunta } from "@/operar/decision/punta";
import type { LecturaPunta } from "@/operar/pantalla/punta";
import { exigirMagnitudDeCantidad, senalConUmbral, senalSinDato, texto, umbralDeFila } from "./construir";
import type { SenalConUmbralDe, SenalPuntas, SenalSinFilaDe, UmbralesSenales } from "./tipos";

export interface EntradaPuntas {
  /** Lo que devuelve `leerPunta`: null o ausente = no escribió puntas. */
  readonly punta?: LecturaPunta | null | undefined;
  readonly cantidad: bigint;
  /** La fila de umbrales (la que sale de `leerUmbralesSenales`; sin valor por omisión); null si no hay fila: SIN_DATO «SIN_UMBRALES». */
  readonly umbrales: UmbralesSenales | null;
}

export function senalPuntas(entrada: EntradaPuntas & { readonly umbrales: UmbralesSenales }): SenalConUmbralDe<"puntas">;
export function senalPuntas(entrada: EntradaPuntas & { readonly umbrales: null }): SenalSinFilaDe<"puntas">;
export function senalPuntas(entrada: EntradaPuntas): SenalPuntas;
export function senalPuntas(entrada: EntradaPuntas): SenalPuntas {
  // Primero la entrada (un defecto de quien llama lanza RangeError, como en la comisión y el dividendo) y después GATE #3: sin fila, SIN_UMBRALES gana sobre «PUNTAS_NO_ESCRITAS» y los motivos de la punta ignorada.
  if (typeof entrada.cantidad !== "bigint" || entrada.cantidad < 0n) throw new RangeError("Señal: la cantidad de las puntas debe ser un entero no negativo.");
  exigirMagnitudDeCantidad(entrada.cantidad);
  if (entrada.umbrales === null) return senalSinDato("puntas", "SIN_UMBRALES", null);
  const deFila = umbralDeFila(entrada.umbrales, "puntas");
  const marca = deFila.marca;
  const lectura = entrada.punta;
  if (lectura === null || lectura === undefined) return senalSinDato("puntas", "PUNTAS_NO_ESCRITAS", marca);
  if (lectura.estado === "IGNORADA") return senalSinDato("puntas", lectura.motivo, marca);
  const { punta } = lectura;
  const costo = costoDePunta(punta, entrada.cantidad);
  const valor = {
    compra: texto(punta.compra),
    venta: texto(punta.venta),
    diferencia: texto(costo.spread),
    medio: texto(costo.medio),
    diferenciaPct: texto(costo.spreadPct),
    hora: punta.hora,
  };
  return senalConUmbral("puntas", valor, deFila, { numerador: costo.spread, denominador: costo.medio });
}
