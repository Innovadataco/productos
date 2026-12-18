// E3b (a) · A5 · ayuda de las pruebas de la vista de las señales de la v3 (senales-v3; ocho desde B4) del dueño (no es una prueba). Señales INVENTADAS (`.ficticio.`, FICTA, 2027), con la forma del DTO: sin `color`.
// Las cifras de la 5 son las del ejemplo autorizado por Fábrica Inv (17-12): no son coherentes entre sí (la vista solo las dice, no las recalcula).
import type { SenalesDueno } from "@/operar/guardadas/dto-dueno";
import { LINEA_ESCENARIOS_FICTICIA } from "../../guardadas/apoyo/fila-v7.ficticio";
import {
  comisionSinAviso, conUmbral, dividendoSinAviso, gananciaCompra, noPerder, sinDato, tendencia, umbralDe,
} from "./senales.ficticio";

type Obj = Record<string, unknown>;

/** El valor de la señal 5 con el precio a 2,5 % del máximo (el del ejemplo autorizado): máximo $ 16.900, mínimo $ 12.100, 231 cierres, medias $ 15.200 y $ 14.800. */
export const VALOR_HISTORIA: Obj = {
  cierresEnVentana: 231,
  maximo52: { precio: "16900", dia: "2026-10-01" },
  minimo52: { precio: "12100", dia: "2026-03-02" },
  media50: "15200",
  media200: "14800",
  distanciaMaximoPct: "2.5",
  distanciaMinimoPct: "31",
  distanciaMedia50Pct: "8.4",
  distanciaMedia200Pct: "11.4",
  extremoCercano: "MAXIMO",
  distanciaCercanaPct: "2.5",
  fueraDelRango: false,
};
const UMBRAL_HISTORIA = umbralDe("10", "%");
const historia = (estado: "AVISO" | "SIN_AVISO", cambios: Obj): Obj => conUmbral("historia", estado, { ...VALOR_HISTORIA, ...cambios }, UMBRAL_HISTORIA);

/** Señal 5 con aviso, el precio a 2,5 % del máximo. */
export const historiaAvisoMaximo = (): Obj => historia("AVISO", {});
/** Señal 5 con aviso, el precio a 3 % del mínimo (el mínimo es el extremo más cercano). */
export const historiaAvisoMinimo = (): Obj =>
  historia("AVISO", { distanciaMaximoPct: "28.4", distanciaMinimoPct: "3", extremoCercano: "MINIMO", distanciaCercanaPct: "3" });
/** Señal 5 con aviso, el precio SOBRE el máximo (distancia al máximo negativa); sigue a 31 % del mínimo. */
export const historiaSobreMaximo = (): Obj => historia("AVISO", { distanciaMaximoPct: "-4", distanciaCercanaPct: "-4", fueraDelRango: true });
/** Señal 5 con aviso, el precio BAJO el mínimo (distancia al mínimo negativa); sigue a 2,5 % del máximo en el texto de las pruebas de «a 2,5 % del máximo y bajo el mínimo». */
export const historiaBajoMinimo = (): Obj =>
  historia("AVISO", { distanciaMaximoPct: "2.5", distanciaMinimoPct: "-6", extremoCercano: "MINIMO", distanciaCercanaPct: "-6", fueraDelRango: true });
/** Señal 5 sin aviso: a 14 % del máximo y a 20 % del mínimo; las medias, a 1 % y a 0,5 % del precio (cerca, y aun así no avisan). */
export const historiaSinAviso = (): Obj =>
  historia("SIN_AVISO", { distanciaMaximoPct: "14", distanciaMinimoPct: "20", distanciaCercanaPct: "14", distanciaMedia50Pct: "1", distanciaMedia200Pct: "0.5" });
/** Señal 5 sin dato con fila de umbrales: la historia no alcanza. */
export const historiaInsuficiente = (): Obj => ({ clave: "historia", estado: "SIN_DATO", valor: null, umbral: UMBRAL_HISTORIA, motivoSinDato: "HISTORIA_INSUFICIENTE" });
/** Señal 5 sin dato y sin fila de umbrales. */
export const historiaSinUmbrales = (): Obj => sinDato("historia", "SIN_UMBRALES");

/** Señal 7 con el valor de la v3: `banda` dice si se revisó la banda del precio de trii. Umbral 2 %. */
const valorPuntas = (venta: string, diferencia: string, medio: string, diferenciaPct: string, banda: "REVISADA" | "SIN_PRECIO_TRII"): Obj => ({ compra: "1295", venta, diferencia, medio, diferenciaPct, hora: null, banda });
export const puntasV3SinAviso = (banda: "REVISADA" | "SIN_PRECIO_TRII" = "REVISADA"): Obj =>
  conUmbral("puntas", "SIN_AVISO", valorPuntas("1305", "10", "1300", "0.76923076923076923077", banda), umbralDe("2", "%"));
export const puntasV3Aviso = (banda: "REVISADA" | "SIN_PRECIO_TRII" = "REVISADA"): Obj =>
  conUmbral("puntas", "AVISO", valorPuntas("1330", "35", "1312.5", "2.66666666666666666667", banda), umbralDe("2", "%"));
/** Señal 7 sin dato con fila: una punta coincide con un límite de la banda. */
export const puntasLimitesDeBanda = (): Obj => ({ clave: "puntas", estado: "SIN_DATO", valor: null, umbral: umbralDe("2", "%"), motivoSinDato: "LIMITES_DE_BANDA" });

/** La señal 8 de la v3 (B4): INFORMATIVA, sin umbral, con la forma D3 (4 plazos). Cómo se dice en pantalla es de B5 (los textos los aprueba Fábrica Inv). */
export const escenariosV3 = (): Obj => ({ ...LINEA_ESCENARIOS_FICTICIA });

/** Las ocho de la v3 con la tabla de umbrales a la vista y ningún aviso (la 1, la 2, la 5 y la 7 en SIN_AVISO; la 8 al final, informativa). */
export const LISTA_V3_CON_TABLA: readonly Obj[] = [dividendoSinAviso(), comisionSinAviso(), noPerder(), gananciaCompra(), historiaSinAviso(), tendencia(), puntasV3SinAviso(), escenariosV3()];

/** El DTO del dueño de la v3: las 8 claves, sin color, y la historia que usó la tendencia. */
export const senalesDuenoV3 = (lista: readonly Obj[] = LISTA_V3_CON_TABLA, noVerificados = 247, usados = 250): SenalesDueno =>
  ({ version: "senales-v3", lista, historia: { usados, noVerificados } }) as unknown as SenalesDueno;
/** La misma lista, pero con la versión que se pida (para probar que el orden y la forma salen de la versión de la fila). */
export const senalesConVersion = (version: string, lista: readonly Obj[]): SenalesDueno =>
  ({ version, lista, historia: { usados: 250, noVerificados: 0 } }) as unknown as SenalesDueno;

// ---- B5 · la 8 «escenarios» en pantalla: valores INVENTADOS para decir sus textos (los aprobados por Fábrica Inv). Cifras con 2 decimales fijos, como las guarda la fila.
type PlazoMeses = 1 | 3 | 6 | 12;
export const plazoOk = (meses: PlazoMeses, probabilidadPct: string, p5: string): Obj => ({ meses, estado: "OK", probabilidadPct, p5 });
export const plazoCorto = (meses: PlazoMeses, cierres: number, minimo: number): Obj => ({ meses, estado: "INSUFICIENTE", motivo: "HISTORIA_INSUFICIENTE", cierres, minimo });
/** Los cuatro plazos con la misma probabilidad y p5 (para probar una cifra sola). */
export const plazosIguales = (probabilidadPct: string, p5: string): Obj[] => ([1, 3, 6, 12] as const).map((m) => plazoOk(m, probabilidadPct, p5));
export const ochoConValor = (valor: Obj): Obj => ({ clave: "escenarios", estado: "INFORMATIVA", valor, umbral: null, motivoSinDato: null });
export const ochoSinDato = (motivo: string): Obj => sinDato("escenarios", motivo);
/** COMPRA (el ejemplo aprobado): sobre $ 15.460; 1, 3 y 6 meses con dato (6 con ganancia en el 5 % más bajo) y 12 meses sin historia (410 de 500 cierres). */
export const VALOR_OCHO_COMPRA: Obj = {
  lado: "COMPRA",
  referencia: "15460.00",
  plazos: [plazoOk(1, "48.00", "-21300.00"), plazoOk(3, "52.00", "-35800.00"), plazoOk(6, "55.00", "4100.00"), plazoCorto(12, 410, 500)],
};
/** VENTA (el ejemplo aprobado): lo que recibe hoy, $ 2.421.100; 6 meses con el p5 en cero y 12 con p5 positivo. */
export const VALOR_OCHO_VENTA: Obj = {
  lado: "VENTA",
  referencia: "2421100.00",
  plazos: [plazoOk(1, "45.00", "-90400.00"), plazoOk(3, "47.00", "-70200.00"), plazoOk(6, "49.00", "0.00"), plazoOk(12, "52.00", "12500.00")],
};
export const ochoCompra = (): Obj => ochoConValor(VALOR_OCHO_COMPRA);
export const ochoVenta = (): Obj => ochoConValor(VALOR_OCHO_VENTA);
