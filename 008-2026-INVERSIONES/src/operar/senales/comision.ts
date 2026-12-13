/**
 * Señal 2 · peso de la comisión (D-039 §1). Solo con la tarifa REAL del lado (`desgloseConTarifa`); sin ella, SIN_DATO «TARIFA»
 * (nunca la estimación con la historia). pct = total / (cantidad × precio) × 100. SIN fila de umbrales (`umbrales: null`) sale SIN_DATO «SIN_UMBRALES»
 * (GATE #3), sin umbral y sin valor: ese motivo gana sobre «TARIFA». CON fila: AVISO si pct > umbral,
 * ESTRICTO: la igualdad exacta no avisa. La comparación va por multiplicación (total × 100 > umbral × valor), sin dividir y con 40 cifras (`avisaConUmbral`).
 *
 * `cantidadDesde` es el menor q con pct(q) ≤ umbral. La comisión es el máximo de rectas (pendiente × V + constante), las ramas de
 * `equilibrio.ts`; en cada rama q ≥ constante / ((umbral/100 − pendiente) × precio). Se toma el mayor de las ramas y se ajusta
 * con el oráculo (la comisión real, redondeada a 4 decimales), igual que `menorQueCubre` en el equilibrio. «Nunca baja» solo cuando una
 * rama tiene pendiente mayor que el umbral, o igual con constante positiva: el porcentaje se queda por encima con cualquier cantidad.
 * Si el ajuste con el oráculo agota TOPE_AJUSTE pasos (en cualquier sentido), es un defecto: RangeError, no una afirmación de dominio.
 */
import type { LadoOrden, Prisma } from "@prisma/client";
import { ramasDeTarifa } from "@/operar/decision/equilibrio";
import { desgloseConTarifa } from "@/operar/simulador/tarifa";
import type { TarifaSimulada, TarifasVigentes } from "@/operar/simulador/tipos";
import { aDecimal, avisaConUmbral, CIEN, exigirOrden, porcentajeDe, senalConUmbral, senalSinDato, TOPE_AJUSTE, texto, umbralDeFila, valorDeLaOrden } from "./construir";
import type { CantidadDesde, SenalComision, SenalConUmbralDe, SenalSinFilaDe, UmbralesSenales } from "./tipos";

type Decimal = Prisma.Decimal;

/** E3' T5a · las cifras que admite `cantidadDesde.cantidad` en lo que se guarda (formas-valor.ts, ENTERO_CANTIDAD_DESDE: `^[1-9]\d{0,14}$`). Una cantidad con más cifras es «nunca baja» a efectos prácticos. */
export const CIFRAS_CANTIDAD_DESDE = 15;

export interface EntradaComision {
  readonly lado: LadoOrden;
  readonly cantidad: bigint;
  readonly precio: Decimal;
  /** Las tarifas vigentes; se usa la del lado de la orden. */
  readonly tarifas: TarifasVigentes;
  /** La fila de umbrales (la que sale de `leerUmbralesSenales`); null si no hay fila: SIN_DATO «SIN_UMBRALES». Aquí no hay valor por omisión. */
  readonly umbrales: UmbralesSenales | null;
}

/** ¿La comisión de una orden por ese valor NO pasa del umbral? (total × 100 ≤ umbral × valor, exacto). */
const noPasa = (tarifa: TarifaSimulada, valor: Decimal, umbral: Decimal): boolean => !avisaConUmbral("comision", { numerador: desgloseConTarifa(valor, tarifa).total, denominador: valor }, umbral);

function cantidadDesde(tarifa: TarifaSimulada, precio: Decimal, umbral: Decimal): CantidadDesde {
  const u = umbral.div(CIEN);
  const ramas = ramasDeTarifa(tarifa);
  if (ramas.some((r) => r.pendiente.gt(u) || (r.pendiente.eq(u) && r.constante.gt(0)))) return { tipo: "NUNCA_BAJA" };
  const cerrada = ramas.reduce((mayor, r) => {
    if (!r.constante.gt(0)) return mayor;
    const q = BigInt(r.constante.div(u.sub(r.pendiente).mul(precio)).ceil().toFixed());
    return q > mayor ? q : mayor;
  }, 1n);
  // El mismo valor de la orden que usa la señal (40 cifras): así cantidadDesde y la señal no difieren en el borde.
  const cumple = (q: bigint): boolean => noPasa(tarifa, valorDeLaOrden(q, precio), umbral);
  let q = cerrada;
  for (let pasos = 0; !cumple(q); pasos++) {
    if (pasos >= TOPE_AJUSTE) throw new RangeError("Comisión: el ajuste de cantidadDesde hacia arriba no cerró en el tope.");
    q += 1n;
  }
  for (let pasos = 0; q > 1n && cumple(q - 1n); pasos++) {
    if (pasos >= TOPE_AJUSTE) throw new RangeError("Comisión: el ajuste de cantidadDesde hacia abajo no cerró en el tope.");
    q -= 1n;
  }
  // Decisión de producto (Fábrica): si la cantidad no cabe en lo que se guarda, el dominio dice NUNCA_BAJA y no una cantidad que la fila rechazaría.
  const cifras = q.toString();
  return cifras.length > CIFRAS_CANTIDAD_DESDE ? { tipo: "NUNCA_BAJA" } : { tipo: "DESDE", cantidad: cifras };
}

export function senalComision(entrada: EntradaComision & { readonly umbrales: UmbralesSenales }): SenalConUmbralDe<"comision">;
export function senalComision(entrada: EntradaComision & { readonly umbrales: null }): SenalSinFilaDe<"comision">;
export function senalComision(entrada: EntradaComision): SenalComision;
export function senalComision(entrada: EntradaComision): SenalComision {
  const { cantidad, precio } = exigirOrden(entrada.cantidad, entrada.precio);
  // GATE #3: sin fila, SIN_UMBRALES gana sobre «TARIFA» y sobre todo lo demás; los defectos de la orden siguen lanzando.
  if (entrada.umbrales === null) return senalSinDato("comision", "SIN_UMBRALES", null);
  const deFila = umbralDeFila(entrada.umbrales, "comision");
  const tarifa = entrada.tarifas[entrada.lado];
  if (tarifa === undefined) return senalSinDato("comision", "TARIFA", deFila.marca);
  const valorOrden = valorDeLaOrden(cantidad, precio);
  const total = desgloseConTarifa(valorOrden, tarifa).total;
  const pct = texto(porcentajeDe(total, valorOrden));
  const valor = { total: texto(total), pct, cantidadDesde: cantidadDesde(tarifa, precio, deFila.valor) };
  return senalConUmbral("comision", valor, deFila, { numerador: total, denominador: valorOrden });
}
