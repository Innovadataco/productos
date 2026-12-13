// E2' · B1 · ayuda de las pruebas de la vista de las señales del dueño (no es una prueba). Señales INVENTADAS (FICTA, 2027), con la forma del DTO del
// dueño: SIN `color` (el color se deriva del estado en la vista, nunca viaja). El tipo `SenalesDueno` es de C (src/operar/guardadas/dto-dueno.ts); aquí solo
// se importa el tipo, y los objetos se arman a mano para no depender de los constructores puros.
import type { SenalesDueno } from "@/operar/guardadas/dto-dueno";

type Obj = Record<string, unknown>;
export const informativa = (clave: string, valor: Obj): Obj => ({ clave, estado: "INFORMATIVA", valor, umbral: null, motivoSinDato: null });
export const sinDato = (clave: string, motivoSinDato: string): Obj => ({ clave, estado: "SIN_DATO", valor: null, umbral: null, motivoSinDato });

/** Señal 1 en pesos: ex en 8 días, $ 420 por acción. `antesDeLaEx` según el lado de la orden. */
export const dividendoCop = (antesDeLaEx: "LO_PIERDE_SI_VENDE_ANTES" | "LO_RECIBE_SI_COMPRA_ANTES" = "LO_PIERDE_SI_VENDE_ANTES"): Obj =>
  informativa("dividendo", { fechaEx: "2027-06-17", dias: 8, fechaPago: "2027-06-24", valorPorAccion: "420", total: "15540", acciones: "37", antesDeLaEx, moneda: "COP", cobra: "CUMPLE" });
/** Señal 1 en dólares, sin convertir: US$ 0,20 por acción. */
export const dividendoUsd = (antesDeLaEx: "LO_PIERDE_SI_VENDE_ANTES" | "LO_RECIBE_SI_COMPRA_ANTES" = "LO_PIERDE_SI_VENDE_ANTES"): Obj =>
  informativa("dividendo", { fechaEx: "2027-06-17", dias: 8, fechaPago: "2027-06-24", valorPorAccion: "0.2", total: "7.4", acciones: "37", antesDeLaEx, moneda: "USD" });
/** Señal 2: $ 150 de comisión sobre una orden de $ 48.100 (0,31 %). */
export const comision = (): Obj => informativa("comision", { total: "150.0000", pct: "0.31185031" });
export const noPerder = (): Obj => informativa("no-perder", { precio: "1303", distanciaPct: "0.230769" });
/** Señal 4 en una venta: la ganancia con el costo promedio (distinta a propósito de la que daría el motor por lotes). */
export const gananciaVenta = (): Obj =>
  informativa("ganancia-real", { aplica: true, recibeNeto: "47950", costoPromedio: "1290.5", costoDeLoVendido: "39200", ganancia: "8750" });
export const gananciaCompra = (): Obj => informativa("ganancia-real", { aplica: false, nota: "NO_APLICA_EN_COMPRA" });
export const tendencia = (diferenciaPct = "2.5"): Obj =>
  informativa("tendencia", { tendencia: diferenciaPct.startsWith("-") ? "BAJA" : "SUBE", media50: "1300", media200: "1268.29", diferenciaPct, volatilidadMensualPct: "6.1" });
export const puntas = (): Obj => informativa("puntas", { compra: "1295", venta: "1305", diferencia: "10", diferenciaPct: "0.76923076923076923077" });

export const LISTA_COMPRA: readonly Obj[] = [dividendoCop("LO_RECIBE_SI_COMPRA_ANTES"), comision(), noPerder(), gananciaCompra(), tendencia(), puntas()];
export const LISTA_VENTA: readonly Obj[] = [dividendoCop(), comision(), noPerder(), gananciaVenta(), tendencia(), puntas()];

/** El DTO del dueño: las 6 claves de E2', sin color, y la historia que usó la tendencia (usados, noVerificados). */
export const senalesDueno = (lista: readonly Obj[] = LISTA_COMPRA, noVerificados = 247, usados = 250): SenalesDueno =>
  ({ version: "senales-v1", lista, historia: { usados, noVerificados } }) as unknown as SenalesDueno;

// ---- E3' · T6 · las líneas v6 (AVISO y SIN_AVISO), con su umbral: dividendo 15 días, comisión 1 %, puntas 2 %. Inventadas (FICTA, 2027).
export const umbralDe = (valor: string, unidad: "dias" | "%"): Obj => ({ valor, unidad });
export const conUmbral = (clave: string, estado: "AVISO" | "SIN_AVISO", valor: Obj, umbral: Obj): Obj => ({ clave, estado, valor, umbral, motivoSinDato: null });
type Antes = "LO_PIERDE_SI_VENDE_ANTES" | "LO_RECIBE_SI_COMPRA_ANTES";
const valorDividendo = (antesDeLaEx: Antes, dias: number, fechaEx: string, fechaPago: string): Obj =>
  ({ fechaEx, dias, fechaPago, valorPorAccion: "420", total: "15540", acciones: "37", antesDeLaEx, moneda: "COP", cobra: "CUMPLE" });
/** Señal 1 con aviso: ex en 8 días (umbral: 15 días o menos). */
export const dividendoAviso = (antes: Antes = "LO_PIERDE_SI_VENDE_ANTES"): Obj =>
  conUmbral("dividendo", "AVISO", valorDividendo(antes, 8, "2027-06-17", "2027-06-24"), umbralDe("15", "dias"));
/** Señal 1 con aviso, en dólares sin convertir. */
export const dividendoUsdAviso = (antes: Antes = "LO_PIERDE_SI_VENDE_ANTES"): Obj =>
  conUmbral("dividendo", "AVISO", { fechaEx: "2027-06-17", dias: 8, fechaPago: "2027-06-24", valorPorAccion: "0.2", total: "7.4", acciones: "37", antesDeLaEx: antes, moneda: "USD" }, umbralDe("15", "dias"));
/** Señal 1 con tabla y sin aviso: ex en 40 días. */
export const dividendoSinAviso = (antes: Antes = "LO_RECIBE_SI_COMPRA_ANTES"): Obj =>
  conUmbral("dividendo", "SIN_AVISO", valorDividendo(antes, 40, "2027-07-19", "2027-07-26"), umbralDe("15", "dias"));
/** Señal 2 con aviso: $ 800 sobre una orden de $ 48.100 (1,63 %); desde 99 acciones baja del 1 %. */
export const comisionAviso = (): Obj => conUmbral("comision", "AVISO", { total: "800.0000", pct: "1.63", cantidadDesde: { tipo: "DESDE", cantidad: "99" } }, umbralDe("1", "%"));
/** Señal 2 con aviso y sin cantidad que la baje del umbral. */
export const comisionAvisoNunca = (): Obj => conUmbral("comision", "AVISO", { total: "800.0000", pct: "1.63", cantidadDesde: { tipo: "NUNCA_BAJA" } }, umbralDe("1", "%"));
/** Señal 2 con tabla y sin aviso: $ 164, 0,6 % de la orden. */
export const comisionSinAviso = (): Obj => conUmbral("comision", "SIN_AVISO", { total: "164.0000", pct: "0.6", cantidadDesde: { tipo: "DESDE", cantidad: "30" } }, umbralDe("1", "%"));
const valorPuntas = (venta: string, diferencia: string, medio: string, diferenciaPct: string): Obj => ({ compra: "1295", venta, diferencia, medio, diferenciaPct, hora: null });
/** Señal 7 con aviso: compra 1.295, venta 1.330, diferencia 35 (2,67 %; umbral 2 %). */
export const puntasAviso = (): Obj => conUmbral("puntas", "AVISO", valorPuntas("1330", "35", "1312.5", "2.66666666666666666667"), umbralDe("2", "%"));
/** Señal 7 con tabla y sin aviso: la de siempre (0,77 %). */
export const puntasSinAviso = (): Obj => conUmbral("puntas", "SIN_AVISO", valorPuntas("1305", "10", "1300", "0.76923076923076923077"), umbralDe("2", "%"));
/** Con tabla de umbrales y ningún aviso (las tres con umbral en SIN_AVISO). */
export const LISTA_CON_TABLA: readonly Obj[] = [dividendoSinAviso(), comisionSinAviso(), noPerder(), gananciaCompra(), tendencia(), puntasSinAviso()];
/** Sin tabla (GATE #3): las tres con umbral en SIN_DATO por SIN_UMBRALES. */
export const LISTA_SIN_TABLA: readonly Obj[] = [sinDato("dividendo", "SIN_UMBRALES"), sinDato("comision", "SIN_UMBRALES"), noPerder(), gananciaCompra(), tendencia(), sinDato("puntas", "SIN_UMBRALES")];

/** La misma lista con una señal cambiada (por clave). */
export const conSenal = (lista: readonly Obj[], nueva: Obj): readonly Obj[] => lista.map((s) => (s.clave === nueva.clave ? nueva : s));
