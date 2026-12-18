/**
 * Los formatos de las cifras de la zona de decisión, en un solo lugar (los usan vista.ts y motivos.ts): pesos con hasta dos decimales, el
 * signo de un valor ya redondeado y los porcentajes. Con los formatos del tablero (sin Intl, iguales en servidor y navegador). Puro.
 */
import { Prisma } from "@prisma/client";
import { numero } from "../../tablero/formato";
import { TEXTOS as T } from "./textos";

const CIEN = 100;
export const CENTAVOS = 2;

/** «2,50» a «2,5» y «2,00» a «2»; sin coma, igual. */
export const sinCeros = (escrito: string): string => (escrito.includes(",") ? escrito.replace(/0+$/, "").replace(/,$/, "") : escrito);

/** El texto decimal a Decimal; lo que no es un número finito y el vacío o el blanco (un dato que falta no es cero) son null. */
function aDecimal(valor: string): Prisma.Decimal | null {
  if (valor.trim() === "" || !Number.isFinite(Number(valor))) return null;
  try {
    return new Prisma.Decimal(valor.trim());
  } catch {
    return new Prisma.Decimal(Number(valor));
  }
}

/** El valor a centavos con ROUND_HALF_UP (el medio centavo se aleja de cero: 0,015 es 0,02), desde el texto decimal y no desde el flotante; null si no es un número. */
export function aCentavos(valor: string): Prisma.Decimal | null {
  return aDecimal(valor)?.toDecimalPlaces(CENTAVOS, Prisma.Decimal.ROUND_HALF_UP) ?? null;
}

/** «$ 4.613,27», «$ 2,5», «−$ 1.234»: hasta dos decimales, sin ceros a la derecha. */
export function pesos(valor: string): string {
  const centavos = aCentavos(valor);
  if (centavos === null) return "—";
  return `${centavos.isNeg() && !centavos.isZero() ? "−" : ""}$ ${sinCeros(numero(centavos.abs().toNumber(), CENTAVOS))}`;
}
export const pesosAbs = (valor: string): string => pesos(valor.replace(/^-/, ""));
/** −1, 0 o 1 según el valor ya redondeado a centavos (lo que redondea a cero no es ganancia ni pérdida). */
export function signoDe(valor: string): number {
  const centavos = aCentavos(valor);
  return centavos === null || centavos.isZero() ? 0 : centavos.isNeg() ? -1 : 1;
}
/** «56 %»; nunca «100 %» ni «0 %» por redondeo: «más de 99 %» y «menos de 1 %». */
export function porcentaje(p: number): string {
  const entero = Math.round(p * CIEN);
  if (entero >= CIEN) return T.masDe99;
  return entero < 1 ? T.menosDe1 : `${entero} %`;
}
/**
 * B5 · el % de la señal 8 («escenarios») desde su TEXTO Decimal («28.50»), mitad hacia arriba exacta (28,50 es «29 %»; el float 28,499999… diría «28 %»). Un solo formateador para la línea principal, el detalle y la sección «Probabilidad».
 * Nunca «100 %» ni «0 %» por redondeo: «más de 99 %» (desde 99,50) y «menos de 1 %» (bajo 0,50). Lo que no es un número finito no inventa una cifra: «—».
 */
export function pctEscenario(texto: string): string {
  const p = aDecimal(texto);
  if (p === null) return "—";
  const entero = p.toDecimalPlaces(0, Prisma.Decimal.ROUND_HALF_UP);
  if (entero.gte(CIEN)) return T.masDe99;
  return entero.lt(1) ? T.menosDe1 : `${entero.toFixed(0)} %`;
}
/** Una fracción como porcentaje con `decimales` fijos y coma («0,82 %», «+1,7 %»); con `conSigno`, el «+» de lo positivo. El signo menos es «−». Sobre Decimal, sin flotante. */
export function porcentajeDe(fraccion: Prisma.Decimal, decimales: number, conSigno: boolean): string {
  const p = fraccion.mul(CIEN).toDecimalPlaces(decimales, Prisma.Decimal.ROUND_HALF_UP);
  const signo = p.isNeg() && !p.isZero() ? "−" : conSigno && p.gt(0) ? "+" : "";
  return `${signo}${numero(p.abs().toNumber(), decimales)} %`;
}
