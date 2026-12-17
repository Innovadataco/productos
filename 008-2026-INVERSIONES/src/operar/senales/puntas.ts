/**
 * Señal 7 · diferencia entre puntas (D-039 §1). La punta de compra y la de venta que el dueño escribe de trii: la diferencia sobre el
 * punto medio es `costoDePunta` (decision/punta.ts). AVISO si pasa del umbral, ESTRICTO: 2,00 % con umbral 2 no avisa. La comparación
 * va sin dividir (diferencia × 100 > umbral × medio, `avisaConUmbral`).
 * SIN fila de umbrales (`umbrales: null`) sale SIN_DATO «SIN_UMBRALES» (GATE #3), sin umbral y sin valor: ese motivo gana sobre los de las puntas.
 * Con fila y sin puntas: SIN_DATO «PUNTAS_NO_ESCRITAS». Si la punta se ignoró al leerla (p. ej. el libro cruzado): SIN_DATO con el motivo de
 * `MOTIVOS_PUNTA`, la copia cerrada de `MotivoPunta` (`pantalla/punta.ts`); si esa lista cambia allá, esta asignación deja de compilar.
 *
 * E3b (a) · T4 · la banda del precio de trii (ESPECIFICACION-SENALES-SIMULADOR-D039, «Reglas de la banda en T4»). Solo cuenta el precio de trii con la marca POSITIVA
 * «escrito por Jelk» (`escritoPorJelk === true`): un precio sin ella (el de Yahoo, el prellenado) nunca cuenta. Con precio marcado, los límites son precio × (1 ± banda) y una punta
 * coincide con un límite si |punta − límite| ≤ límite × tolerancia / 100 (tolerancia 0: solo la igualdad exacta); cada punta se compara con los DOS límites. Orden: libro cruzado
 * (IGNORADA, la regla de siempre) → alguna coincidencia: SIN_DATO «LIMITES_DE_BANDA» (sin valor) → AVISO o SIN_AVISO con `banda: "REVISADA"`. Sin precio marcado, el veredicto es el de
 * siempre (AVISO o SIN_AVISO según la diferencia) con `banda: "SIN_PRECIO_TRII"` (D3): el texto «sin precio de trii: no se revisó la banda» lo pone la pantalla.
 * La banda y la tolerancia salen de la fila de umbrales (`puntasBandaPct`, `puntasBandaToleranciaPct`), nunca de una constante. Todo en Decimal (80 cifras, exacto), sin flotantes.
 */
import { Prisma } from "@prisma/client";
import { costoDePunta } from "@/operar/decision/punta";
import type { LecturaPunta } from "@/operar/pantalla/punta";
import { CIEN, exigirMagnitudDeCantidad, exigirUmbral, senalConUmbral, senalSinDato, texto, umbralDeFila } from "./construir";
import type { EstadoBanda, SenalConUmbralDe, SenalPuntas, SenalSinFilaDe, UmbralesSenales } from "./tipos";

/** Para los límites y la comparación de la banda: 80 cifras (precio ≤ 20 cifras × factor de la banda con hasta 17 cifras, y su diferencia con la punta, caben exactos). */
const Decimal80 = Prisma.Decimal.clone({ precision: 80 });

/** El precio de trii que escribió el dueño: la marca es positiva y literal (`true`); un precio sin ella no es de esta forma y no cuenta. */
export interface PrecioTriiEscrito {
  readonly precio: Prisma.Decimal;
  readonly escritoPorJelk: true;
}

export interface EntradaPuntas {
  /** Lo que devuelve `leerPunta`: null o ausente = no escribió puntas. */
  readonly punta?: LecturaPunta | null | undefined;
  readonly cantidad: bigint;
  /** La fila de umbrales (la que sale de `leerUmbralesSenales`; sin valor por omisión); null si no hay fila: SIN_DATO «SIN_UMBRALES». */
  readonly umbrales: UmbralesSenales | null;
  /** El precio de trii escrito por el dueño, con la marca; null o ausente = no hay (o no es del dueño): la banda no se revisa y sale `SIN_PRECIO_TRII`. */
  readonly precioTrii?: PrecioTriiEscrito | null | undefined;
}

/** ¿Hay precio de trii con la marca positiva? Solo `escritoPorJelk === true` (estricto: «true», 1 o un objeto sin marca no cuentan). Un precio marcado que no sea Decimal finito mayor que cero es un defecto de quien llama. */
function precioMarcado(precioTrii: EntradaPuntas["precioTrii"]): Prisma.Decimal | null {
  if (precioTrii === null || precioTrii === undefined || precioTrii.escritoPorJelk !== true) return null;
  const { precio } = precioTrii;
  if (!(precio instanceof Prisma.Decimal) || !precio.isFinite() || !precio.gt(0)) throw new RangeError("Señal: el precio de trii escrito por el dueño debe ser un Decimal mayor que cero.");
  return precio;
}

/** ¿Alguna punta coincide con alguno de los dos límites de la banda? |punta − límite| × 100 ≤ límite × tolerancia (sin dividir; con tolerancia 0, solo la igualdad exacta). */
function algunaPuntaEnUnLimite(puntas: readonly Prisma.Decimal[], precio: Prisma.Decimal, bandaPct: number, toleranciaPct: number): boolean {
  const banda = exigirUmbral(bandaPct, "puntasBandaPct");
  if (!banda.gt(0) || !banda.lt(CIEN)) throw new RangeError("Señal: el umbral puntasBandaPct debe ser mayor que 0 y menor que 100.");
  const tolerancia = new Decimal80(exigirUmbral(toleranciaPct, "puntasBandaToleranciaPct"));
  const factor = new Decimal80(banda).div(CIEN);
  const base = new Decimal80(precio);
  const limites = [base.mul(new Decimal80(1).minus(factor)), base.mul(new Decimal80(1).plus(factor))];
  return puntas.some((punta) => limites.some((limite) => new Decimal80(punta).minus(limite).abs().mul(CIEN).lte(limite.mul(tolerancia))));
}

export function senalPuntas(entrada: EntradaPuntas & { readonly umbrales: UmbralesSenales }): SenalConUmbralDe<"puntas">;
export function senalPuntas(entrada: EntradaPuntas & { readonly umbrales: null }): SenalSinFilaDe<"puntas">;
export function senalPuntas(entrada: EntradaPuntas): SenalPuntas;
export function senalPuntas(entrada: EntradaPuntas): SenalPuntas {
  // Primero la entrada (un defecto de quien llama lanza RangeError, como en la comisión y el dividendo) y después GATE #3: sin fila, SIN_UMBRALES gana sobre «PUNTAS_NO_ESCRITAS» y los motivos de la punta ignorada.
  if (typeof entrada.cantidad !== "bigint" || entrada.cantidad < 0n) throw new RangeError("Señal: la cantidad de las puntas debe ser un entero no negativo.");
  exigirMagnitudDeCantidad(entrada.cantidad);
  const precioDeTrii = precioMarcado(entrada.precioTrii);
  if (entrada.umbrales === null) return senalSinDato("puntas", "SIN_UMBRALES", null);
  const deFila = umbralDeFila(entrada.umbrales, "puntas");
  const marca = deFila.marca;
  const lectura = entrada.punta;
  if (lectura === null || lectura === undefined) return senalSinDato("puntas", "PUNTAS_NO_ESCRITAS", marca);
  if (lectura.estado === "IGNORADA") return senalSinDato("puntas", lectura.motivo, marca);
  const { punta } = lectura;
  // El libro cruzado ya salió arriba (IGNORADA gana siempre); la banda va después y antes del aviso. Sin precio marcado no se mira.
  if (precioDeTrii !== null && algunaPuntaEnUnLimite([punta.compra, punta.venta], precioDeTrii, entrada.umbrales.puntasBandaPct, entrada.umbrales.puntasBandaToleranciaPct)) {
    return senalSinDato("puntas", "LIMITES_DE_BANDA", marca);
  }
  const banda: EstadoBanda = precioDeTrii === null ? "SIN_PRECIO_TRII" : "REVISADA";
  const costo = costoDePunta(punta, entrada.cantidad);
  const valor = {
    compra: texto(punta.compra),
    venta: texto(punta.venta),
    diferencia: texto(costo.spread),
    medio: texto(costo.medio),
    diferenciaPct: texto(costo.spreadPct),
    hora: punta.hora,
    banda,
  };
  return senalConUmbral("puntas", valor, deFila, { numerador: costo.spread, denominador: costo.medio });
}
