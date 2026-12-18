// Señal 8 · escenarios con la historia (D-039 §1; E3b (b) · B2). Informativa, sin umbral. Rojo primero. Datos FICTICIOS.
// Pura: recibe el `EscenariosEspecie` YA calculado por el motor y la señal 3 (en compra); no corre la simulación.
// D2: mínimos de historia por plazo 250/250/250/500 (provisionales). D3: por plazo SOLO probabilidad y peor 5 % (p5 neto), con decimales fijos.
// D6: el motivo «OCUPADO» (turno ocupado) solo en esta señal.
import { describe, expect, it } from "vitest";
import { escenariosEspecie } from "@/operar/decision/escenarios-especie";
import { equilibrioDeCompra } from "@/operar/decision/equilibrio";
import { mantenerContraNetoDeHoy } from "@/operar/decision/neto-hoy";
import { decisionDesdeEscenarios, gananciaNeta } from "@/operar/decision/probabilidad";
import { desgloseConTarifa } from "@/operar/simulador/tarifa";
import { senalSinDato } from "@/operar/senales/construir";
import { senalNoPerder } from "@/operar/senales/no-perder";
import {
  DECIMALES_PESOS_ESCENARIOS,
  DECIMALES_PROBABILIDAD_PCT,
  historiaAlcanzaParaPlazo,
  MOTIVOS_SIN_DATO_ESCENARIOS,
  senalEscenarios,
  type CorridaEscenarios,
  type OrdenEscenarios,
  type PlazoEscenarioV3,
  type SenalEscenariosV3,
} from "@/operar/senales/escenarios";
import { MINIMO_CIERRES_ESCENARIOS } from "@/operar/senales/minimo-cierres";
import { MINIMO_DIAS } from "@/proyecciones/metodo";
import { Prisma } from "@prisma/client";
import { dosLados, SIN_COMISION } from "./apoyo/tarifas.ficticio";
import { tarifaSimple } from "../tarifa/apoyo/tarifa.ficticio";
import { D, entradaReal, escenariosFabricados, escenariosReales, preciosDe, type PreciosPorPlazo } from "./apoyo/escenarios.ficticio";

// ---------------------------------------------------------------- la compra y la venta de la mano
const CANTIDAD = 100n;
const PRECIO = D(1000);
const TARIFAS = dosLados();

/** Compra de 100 a 1.000: costo de entrada 114.875 (comisión 12.500 con IVA 19 % = 14.875), precio para no perder 1.300 (señal 3). */
const noPerderDeCompra = (tarifas = TARIFAS, cantidad = CANTIDAD, precio = PRECIO) => senalNoPerder({ lado: "COMPRA", cantidad, precio, tarifas });
const ordenCompra = (c: Partial<Extract<OrdenEscenarios, { lado: "COMPRA" }>> = {}): OrdenEscenarios => ({
  lado: "COMPRA", cantidad: CANTIDAD, precio: PRECIO, tarifas: TARIFAS, noPerder: noPerderDeCompra(), ...c,
});
/** Venta de 100 a 1.000: lo que recibe hoy, 85.125 (valor 100.000 menos 14.875). */
const ordenVenta = (c: Partial<Extract<OrdenEscenarios, { lado: "VENTA" }>> = {}): OrdenEscenarios => ({ lado: "VENTA", cantidad: CANTIDAD, precio: PRECIO, tarifas: TARIFAS, ...c });

// n = 21: el p5 (tipo 7) cae justo en el 2.º menor (posición 20 × 5 / 100 = 1). Compra: precio para no perder 1.300 (el igual cuenta).
//   plazo 1: 6 arriba · 2.º menor 1.100 · plazo 3: 11 arriba (uno exacto en 1.300) · 2.º menor 1.000 · plazo 6: 16 arriba · 2.º menor 1.200 · plazo 12: 1 arriba · 2.º menor 1.250.
const PRECIOS: PreciosPorPlazo = {
  1: preciosDe(21, 900, 1100, 6),
  3: preciosDe(21, 900, 1000, 11, [1300, ...Array.from({ length: 10 }, () => 1400)]),
  6: preciosDe(21, 900, 1200, 16),
  12: preciosDe(21, 900, 1250, 1),
};
const corrida = (cierres: number, porPlazo: PreciosPorPlazo = PRECIOS): CorridaEscenarios => ({ estado: "CORRIDA", escenarios: escenariosFabricados(porPlazo), cierres });
const compra = (cierres: number, orden: OrdenEscenarios = ordenCompra()): SenalEscenariosV3 => senalEscenarios({ corrida: corrida(cierres), orden });
const venta = (cierres: number): SenalEscenariosV3 => senalEscenarios({ corrida: corrida(cierres), orden: ordenVenta() });

const plazosDe = (s: SenalEscenariosV3): readonly PlazoEscenarioV3[] => {
  if (s.estado !== "INFORMATIVA") throw new Error(`esperaba INFORMATIVA y salió SIN_DATO ${s.motivoSinDato}`);
  return s.valor.plazos;
};
const SIN_DATO = (motivo: string) => ({ clave: "escenarios", estado: "SIN_DATO", color: "NEUTRO", valor: null, umbral: null, motivoSinDato: motivo });

// ---------------------------------------------------------------- D2 · las constantes de historia
describe("D2 · mínimos de historia por plazo (constantes, provisionales)", () => {
  it("1, 3 y 6 meses piden 250 cierres hábiles y 12 meses piden 500", () => {
    expect({ ...MINIMO_CIERRES_ESCENARIOS }).toEqual({ 1: 250, 3: 250, 6: 250, 12: 500 });
  });
  it("el mínimo de 1, 3 y 6 meses es el MINIMO_DIAS del motor (si el motor cambia, esta prueba avisa)", () => {
    expect(MINIMO_CIERRES_ESCENARIOS[3]).toBe(MINIMO_DIAS);
    expect(MINIMO_CIERRES_ESCENARIOS[1]).toBe(MINIMO_DIAS);
    expect(MINIMO_CIERRES_ESCENARIOS[6]).toBe(MINIMO_DIAS);
  });
  it("no es un umbral editable: la tabla está congelada", () => {
    expect(Object.isFrozen(MINIMO_CIERRES_ESCENARIOS)).toBe(true);
  });
});

describe("el borde de cada plazo (historiaAlcanzaParaPlazo)", () => {
  it.each([1, 3, 6] as const)("%i meses: 249 no alcanza y 250 sí", (meses) => {
    expect(historiaAlcanzaParaPlazo(meses, 249)).toBe(false);
    expect(historiaAlcanzaParaPlazo(meses, 250)).toBe(true);
    expect(historiaAlcanzaParaPlazo(meses, 251)).toBe(true);
  });
  it("12 meses: 499 no alcanza y 500 sí; 250 tampoco", () => {
    expect(historiaAlcanzaParaPlazo(12, 250)).toBe(false);
    expect(historiaAlcanzaParaPlazo(12, 499)).toBe(false);
    expect(historiaAlcanzaParaPlazo(12, 500)).toBe(true);
    expect(historiaAlcanzaParaPlazo(12, 501)).toBe(true);
  });
  it("un plazo que no existe o unos cierres que no son un entero no negativo son un defecto de quien llama (RangeError)", () => {
    expect(() => historiaAlcanzaParaPlazo(2 as never, 300)).toThrow(RangeError);
    for (const malo of [-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) expect(() => historiaAlcanzaParaPlazo(3, malo)).toThrow(RangeError);
  });
});

// ---------------------------------------------------------------- el borde en la señal: 249/250 y 499/500
describe("el borde de la historia en la señal (compra)", () => {
  it("249 cierres: SIN_DATO HISTORIA_INSUFICIENTE (no hay historia para el plazo de 3 meses)", () => {
    expect(compra(249)).toEqual(SIN_DATO("HISTORIA_INSUFICIENTE"));
  });
  it("250 cierres: INFORMATIVA; 1, 3 y 6 meses con dato y 12 meses INSUFICIENTE con sus cifras (250 de 500)", () => {
    const s = compra(250);
    expect(s).toMatchObject({ clave: "escenarios", estado: "INFORMATIVA", color: "NEUTRO", umbral: null, motivoSinDato: null });
    const p = plazosDe(s);
    expect(p.map((x) => [x.meses, x.estado])).toEqual([[1, "OK"], [3, "OK"], [6, "OK"], [12, "INSUFICIENTE"]]);
    expect(p[3]).toEqual({ meses: 12, estado: "INSUFICIENTE", motivo: "HISTORIA_INSUFICIENTE", cierres: 250, minimo: 500 });
  });
  it("499 cierres: 12 meses sigue INSUFICIENTE (499 de 500) y los otros tres dan dato", () => {
    const p = plazosDe(compra(499));
    expect(p.map((x) => x.estado)).toEqual(["OK", "OK", "OK", "INSUFICIENTE"]);
    expect(p[3]).toMatchObject({ cierres: 499, minimo: 500 });
  });
  it("500 cierres: los cuatro plazos dan dato", () => {
    expect(plazosDe(compra(500)).map((x) => x.estado)).toEqual(["OK", "OK", "OK", "OK"]);
  });
  it("251 y 501 cierres: igual que 250 y 500 (el borde es exacto, no un rango)", () => {
    expect(plazosDe(compra(251)).map((x) => x.estado)).toEqual(["OK", "OK", "OK", "INSUFICIENTE"]);
    expect(plazosDe(compra(501)).map((x) => x.estado)).toEqual(["OK", "OK", "OK", "OK"]);
  });
  it("los mismos bordes en la venta", () => {
    expect(venta(249)).toEqual(SIN_DATO("HISTORIA_INSUFICIENTE"));
    expect(plazosDe(venta(250)).map((x) => x.estado)).toEqual(["OK", "OK", "OK", "INSUFICIENTE"]);
    expect(plazosDe(venta(499)).map((x) => x.estado)).toEqual(["OK", "OK", "OK", "INSUFICIENTE"]);
    expect(plazosDe(venta(500)).map((x) => x.estado)).toEqual(["OK", "OK", "OK", "OK"]);
  });
  it("un plazo insuficiente no lleva cifras de probabilidad ni de p5", () => {
    const p12 = plazosDe(compra(250))[3]!;
    expect(Object.keys(p12).sort()).toEqual(["cierres", "estado", "meses", "minimo", "motivo"]);
  });
});

// ---------------------------------------------------------------- D3 · la forma del valor
describe("D3 · compra: probabilidad de estar sobre el precio para no perder (señal 3) y peor 5 %", () => {
  it("la señal 3 de esta compra es 1.300 (a mano: costo 114.875 + venta 14.875 = 129.750 → 1.297,5 → tick 1.300)", () => {
    expect(noPerderDeCompra()).toMatchObject({ estado: "INFORMATIVA", valor: { precio: "1300" } });
  });
  it("la referencia ES el precio de la señal 3, con decimales fijos, y no el precio de la orden", () => {
    const s = compra(500);
    const sen3 = noPerderDeCompra();
    if (s.estado !== "INFORMATIVA" || sen3.estado !== "INFORMATIVA") throw new Error("esperaba informativas");
    expect(s.valor.lado).toBe("COMPRA");
    expect(s.valor.referencia).toBe("1300.00");
    expect(D(s.valor.referencia).eq(D(sen3.valor.precio))).toBe(true);
    expect(D(s.valor.referencia).eq(PRECIO)).toBe(false);
  });
  it("por plazo, a mano: probabilidad = trayectorias con precio ≥ 1.300 / 21 (el igual cuenta) y p5 = ganancia neta del 2.º menor", () => {
    expect(plazosDe(compra(500))).toEqual([
      { meses: 1, estado: "OK", probabilidadPct: "28.57", p5: "-19750.00" },
      { meses: 3, estado: "OK", probabilidadPct: "52.38", p5: "-29750.00" },
      { meses: 6, estado: "OK", probabilidadPct: "76.19", p5: "-9750.00" },
      { meses: 12, estado: "OK", probabilidadPct: "4.76", p5: "-4750.00" },
    ]);
  });
  it("sin p50 ni p95 en el valor (D3): solo la probabilidad y el peor 5 % por plazo", () => {
    const ok = plazosDe(compra(500)).filter((x) => x.estado === "OK");
    for (const p of ok) expect(Object.keys(p).sort()).toEqual(["estado", "meses", "p5", "probabilidadPct"]);
  });
  it("cada plazo usa SUS trayectorias (no las de otro plazo)", () => {
    const pct = plazosDe(compra(500)).map((x) => (x.estado === "OK" ? x.probabilidadPct : null));
    expect(new Set(pct).size).toBe(4);
  });
  it("el precio de la orden NO es la referencia: con otra señal 3 cambia la probabilidad (control de la referencia)", () => {
    // Una compra a 1.000 sin comisión: el precio para no perder es 1.000 y las 20 de 21 trayectorias ≥ 1.000 dan 95,24 % a 3 meses.
    const tarifas = dosLados(SIN_COMISION);
    const s = compra(500, ordenCompra({ tarifas, noPerder: noPerderDeCompra(tarifas) }));
    if (s.estado !== "INFORMATIVA") throw new Error("esperaba INFORMATIVA");
    expect(s.valor.referencia).toBe("1000.00");
    expect(plazosDe(s)[1]).toMatchObject({ meses: 3, probabilidadPct: "95.24", p5: "0.00" });
  });
  it("cantidad, lado y precio de la orden entran: 200 acciones duplican el p5 de la ganancia (costo y venta de 200)", () => {
    const s = compra(500, ordenCompra({ cantidad: 200n, noPerder: noPerderDeCompra(TARIFAS, 200n) }));
    // 200 a 1.000: valor 200.000, comisión 12.500 × 1,19 = 14.875 (el mínimo manda aún) → entrada 214.875; 200 × 1.000 − 14.875 − 214.875 = −29.750
    expect(plazosDe(s)[1]).toMatchObject({ meses: 3, p5: "-29750.00" });
  });
});

describe("D3 · venta: probabilidad de recibir más que hoy (neto de hoy) y peor 5 %", () => {
  it("la referencia es lo que recibe hoy (85.125), no el precio de la orden ni el costo", () => {
    const s = venta(500);
    if (s.estado !== "INFORMATIVA") throw new Error("esperaba INFORMATIVA");
    expect(s.valor.lado).toBe("VENTA");
    expect(s.valor.referencia).toBe("85125.00");
  });
  it("por plazo, a mano: probabilidad = trayectorias con neto MAYOR que el de hoy (el igual no cuenta) y p5 = Δ del 2.º menor", () => {
    // Δ = 100 × (precio − 1.000) mientras la comisión sea la mínima. p1: 20/21 (2.º menor 1.100) · p3: 19/21 (el 2.º menor es 1.000: Δ = 0 no cuenta) · p6: 20/21 · p12: 20/21.
    expect(plazosDe(venta(500))).toEqual([
      { meses: 1, estado: "OK", probabilidadPct: "95.24", p5: "10000.00" },
      { meses: 3, estado: "OK", probabilidadPct: "90.48", p5: "0.00" },
      { meses: 6, estado: "OK", probabilidadPct: "95.24", p5: "20000.00" },
      { meses: 12, estado: "OK", probabilidadPct: "95.24", p5: "25000.00" },
    ]);
  });
  it("coincide con `mantenerContraNetoDeHoy` del motor, plazo por plazo (no repite sus cuentas)", () => {
    const escenarios = escenariosFabricados(PRECIOS);
    const m = mantenerContraNetoDeHoy({ cantidad: CANTIDAD, precioLimite: PRECIO, tarifaVenta: TARIFAS.VENTA!, trayectorias: escenarios.precios });
    const s = senalEscenarios({ corrida: { estado: "CORRIDA", escenarios, cierres: 500 }, orden: ordenVenta() });
    const esperado = m.horizontes.map((h) => ({ meses: h.mes, estado: "OK", probabilidadPct: D(h.probabilidad).mul(100).toFixed(2), p5: h.ganancia.p5.toFixed(2) }));
    expect(plazosDe(s)).toEqual(esperado);
    if (s.estado === "INFORMATIVA") expect(s.valor.referencia).toBe(m.netoHoy.toFixed(2));
  });
  it("sin la tarifa de venta: SIN_DATO TARIFA", () => {
    expect(senalEscenarios({ corrida: corrida(500), orden: ordenVenta({ tarifas: { COMPRA: TARIFAS.COMPRA! } }) })).toEqual(SIN_DATO("TARIFA"));
  });
  // B5 · la referencia es lo que la pantalla dice en «Recibe»: el valor de la orden menos la comisión de la señal 2 (su `total` a 4 decimales) redondeada a centavos UNA vez. Con el neto exacto (valor − total a 4 decimales,
  // redondeado al final) a veces difiere en un centavo (doble redondeo); la pantalla tendría que decir «sin dato», así que se arregla aquí, en el origen.
  it("la referencia de la venta es el valor menos la comisión a centavos (la de la señal 2), también cuando el neto exacto redondearía distinto", () => {
    const tarifas = { COMPRA: tarifaSimple("COMPRA"), VENTA: tarifaSimple("VENTA") };
    const valor = D(61).mul(D("999.995")); // 60.999,695 · comisión 0,2731 % = 166,5902 (señal 2: 166,59) · neto exacto 60.833,1048
    const total = desgloseConTarifa(valor, tarifas.VENTA!).total;
    expect(total.toFixed()).toBe("166.5902");
    expect(valor.sub(total).toFixed(2)).toBe("60833.10"); // control: el neto exacto, al final, daría 60.833,10
    const s = senalEscenarios({ corrida: corrida(500), orden: { lado: "VENTA", cantidad: 61n, precio: D("999.995"), tarifas } });
    if (s.estado !== "INFORMATIVA") throw new Error("esperaba INFORMATIVA");
    // «Recibe» = 60.999,695 − 166,59 = 60.833,105, que sube al centavo: 60.833,11
    expect(s.valor.referencia).toBe("60833.11");
  });
  it("la referencia de la venta no cambia donde la comisión ya estaba a centavos (85.125,00)", () => {
    const s = venta(500);
    if (s.estado !== "INFORMATIVA") throw new Error("esperaba INFORMATIVA");
    expect(s.valor.referencia).toBe("85125.00");
  });
});

// ---------------------------------------------------------------- B6a · (P) · la venta mide contra el neto EXACTO, no contra la referencia redondeada
// La referencia que se escribe en la fila (lo que la pantalla llama «Recibe») sale de la comisión a centavos y a veces difiere en un centavo del neto exacto del motor. Las cifras de CADA plazo (probabilidad y peor 5 %) se siguen midiendo contra el neto
// exacto, como en `mantenerContraNetoDeHoy`: aquí se prueba con el caso fijo de 61 acciones a $ 999,995 (valor 60.999,695; comisión 166,5902; neto exacto 60.833,1048; referencia «60833.11») y trayectorias hechas para que medir contra la referencia dé OTRAS cifras.
describe("(P) venta · la probabilidad y el peor 5 % de cada plazo son los del neto EXACTO (no los de la referencia redondeada)", () => {
  const tarifas = { COMPRA: tarifaSimple("COMPRA"), VENTA: tarifaSimple("VENTA") };
  const orden: OrdenEscenarios = { lado: "VENTA", cantidad: 61n, precio: D("999.995"), tarifas };
  /** Un precio entre el neto exacto (60.833,1048) y la referencia (60.833,11): «mayor que hoy» contra el exacto, no contra la referencia. */
  const ENTRE = 999.99505;
  // n = 21 por plazo (el p5 cae en el 2.º menor). El 2.º menor de cada plazo es el que fija el peor 5 %: elegidos para que el neto exacto y la referencia den centavos distintos.
  const plazo = (segundoMenor: number, entre: number, arriba: number): number[] => {
    const lista = [500, segundoMenor, ...Array.from({ length: entre }, () => ENTRE), ...Array.from({ length: arriba }, () => 1100), ...Array.from({ length: 19 - entre - arriba }, () => 950)];
    return [...lista.slice(7), ...lista.slice(0, 7)];
  };
  const PRECIOS_61: PreciosPorPlazo = { 1: plazo(900.02, 1, 15), 3: plazo(900.03, 0, 10), 6: plazo(900.04, 2, 5), 12: plazo(900.08, 0, 8) };
  const escenarios = escenariosFabricados(PRECIOS_61);
  const senal = senalEscenarios({ corrida: { estado: "CORRIDA", escenarios, cierres: 500 }, orden });
  const motor = mantenerContraNetoDeHoy({ cantidad: 61n, precioLimite: D("999.995"), tarifaVenta: tarifas.VENTA!, trayectorias: escenarios.precios });

  it("el caso: la referencia que se guarda es «60833.11» y el neto exacto del motor es 60.833,1048 (control: no son lo mismo)", () => {
    if (senal.estado !== "INFORMATIVA") throw new Error("esperaba INFORMATIVA");
    expect(senal.valor.referencia).toBe("60833.11");
    expect(motor.netoHoy.toFixed()).toBe("60833.1048");
    expect(motor.netoHoy.toFixed(2)).toBe("60833.10");
  });
  it("cada plazo: probabilidad y p5 son EXACTAMENTE los de una llamada directa a `mantenerContraNetoDeHoy` sobre las mismas trayectorias, a 2 decimales", () => {
    const esperado = motor.horizontes.map((h) => ({ meses: h.mes, estado: "OK", probabilidadPct: D(h.probabilidad).mul(100).toFixed(2), p5: h.ganancia.p5.toFixed(2) }));
    expect(plazosDe(senal)).toEqual(esperado);
  });
  it("las cifras, escritas a mano (a partir de la cuenta de las trayectorias contra el neto exacto 60.833,1048)", () => {
    // p5 = neto(2.º menor) − 60.833,1048: 900,02 → −6.081,82 · 900,03 → −6.081,21 · 900,04 → −6.080,60 · 900,08 → −6.078,17.
    // probabilidad = trayectorias con neto MAYOR que 60.833,1048 / 21: plazo 1: 15 + 1 «entre» = 16 · plazo 3: 10 · plazo 6: 5 + 2 «entre» = 7 · plazo 12: 8.
    expect(plazosDe(senal)).toEqual([
      { meses: 1, estado: "OK", probabilidadPct: "76.19", p5: "-6081.82" },
      { meses: 3, estado: "OK", probabilidadPct: "47.62", p5: "-6081.21" },
      { meses: 6, estado: "OK", probabilidadPct: "33.33", p5: "-6080.60" },
      { meses: 12, estado: "OK", probabilidadPct: "38.10", p5: "-6078.17" },
    ]);
  });
  it("CONTROL: medir contra la referencia redondeada «60833.11» daría OTRAS cifras en cada plazo (el peor 5 % a 1 centavo) y otra probabilidad en los plazos con precios «entre» (1 y 6): la prueba distingue", () => {
    const referencia = D("60833.11");
    const comision = (valor: Prisma.Decimal) => desgloseConTarifa(valor, tarifas.VENTA!).total;
    const contraLaReferencia = [1, 3, 6, 12].map((mes) => {
      const precios = escenarios.precios.get(mes)!;
      const p5 = gananciaNeta(precios, { cantidad: D(61), costoEntrada: referencia, comisionVenta: comision }).p5;
      const mas = Array.from(precios).filter((p) => D(61).mul(D(p)).sub(comision(D(61).mul(D(p)))).gt(referencia)).length;
      return { meses: mes, probabilidadPct: D(mas / precios.length).mul(100).toFixed(2), p5: p5.toFixed(2) };
    });
    const real = plazosDe(senal).map((p) => (p.estado === "OK" ? { meses: p.meses, probabilidadPct: p.probabilidadPct, p5: p.p5 } : null));
    for (let i = 0; i < 4; i += 1) expect(contraLaReferencia[i]!.p5, `p5 del plazo ${contraLaReferencia[i]!.meses}`).not.toBe(real[i]!.p5);
    expect(contraLaReferencia[0]!.probabilidadPct).not.toBe(real[0]!.probabilidadPct);
    expect(contraLaReferencia[2]!.probabilidadPct).not.toBe(real[2]!.probabilidadPct);
  });
  it("CONTROL de la otra cara: cuando la comisión cae justo en centavos la referencia ES el neto exacto (99.750,00) y las cifras siguen siendo las del motor", () => {
    const aCentavos = { COMPRA: tarifaSimple("COMPRA", { porcentaje: D("0.25") }), VENTA: tarifaSimple("VENTA", { porcentaje: D("0.25") }) };
    const s = senalEscenarios({ corrida: { estado: "CORRIDA", escenarios, cierres: 500 }, orden: { lado: "VENTA", cantidad: 100n, precio: D(1000), tarifas: aCentavos } });
    const m = mantenerContraNetoDeHoy({ cantidad: 100n, precioLimite: D(1000), tarifaVenta: aCentavos.VENTA!, trayectorias: escenarios.precios });
    if (s.estado !== "INFORMATIVA") throw new Error("esperaba INFORMATIVA");
    expect(s.valor.referencia).toBe(m.netoHoy.toFixed(2)); // sin doble redondeo la referencia ES el neto: 99.750,00
    expect(plazosDe(s)).toEqual(m.horizontes.map((h) => ({ meses: h.mes, estado: "OK", probabilidadPct: D(h.probabilidad).mul(100).toFixed(2), p5: h.ganancia.p5.toFixed(2) })));
  });
});

// ---------------------------------------------------------------- la compra reutiliza la señal 3 y el motor
describe("compra · reutiliza la señal 3 y `decisionDesdeEscenarios` (sin repetir cuentas)", () => {
  it("si la señal 3 está SIN_DATO (sin la tarifa de un lado), la 8 sale SIN_DATO TARIFA", () => {
    const tarifas = { COMPRA: TARIFAS.COMPRA! };
    const sen3 = noPerderDeCompra(tarifas);
    expect(sen3.estado).toBe("SIN_DATO");
    expect(compra(500, ordenCompra({ tarifas, noPerder: sen3 }))).toEqual(SIN_DATO("TARIFA"));
  });
  // B6b · el caso que motivó T15: la señal 3 SIN_DATO con la tarifa de venta PRESENTE (no entra por la falta de tarifa). Sin la mitad «la 3 no es INFORMATIVA» de la guarda de `prepararOrden`, la 8 intentaría
  // el equilibrio o leería `.valor` de una señal sin valor: lanzaría en vez de salir SIN_DATO «TARIFA» (y quien llama degradaría SENALES entera).
  describe("la señal 3 SIN_DATO con la tarifa de venta presente: la 8 sale SIN_DATO «TARIFA» (no lanza)", () => {
    const INVIABLE = dosLados({ porcentaje: D("100"), ivaPct: D("0"), minimoPorOrden: D("0") });
    it("TARIFA_INVIABLE (una tarifa que se come todo el valor, la de venta presente): señal 3 SIN_DATO real, la 8 SIN_DATO TARIFA", () => {
      const sen3 = noPerderDeCompra(INVIABLE);
      expect(sen3).toMatchObject({ estado: "SIN_DATO", motivoSinDato: "TARIFA_INVIABLE" });
      expect(INVIABLE.VENTA).toBeDefined();
      expect(() => compra(500, ordenCompra({ tarifas: INVIABLE, noPerder: sen3 }))).not.toThrow();
      expect(compra(500, ordenCompra({ tarifas: INVIABLE, noPerder: sen3 }))).toEqual(SIN_DATO("TARIFA"));
    });
    it("AJUSTE_NO_CIERRA (el tipo lo permite en la 3; el dominio hoy solo lo da en venta): la 8 de una compra con esa 3 sale SIN_DATO TARIFA, sin leer `.valor`", () => {
      const sen3 = senalSinDato("no-perder", "AJUSTE_NO_CIERRA");
      expect(TARIFAS.VENTA).toBeDefined();
      expect(compra(500, ordenCompra({ noPerder: sen3 }))).toEqual(SIN_DATO("TARIFA"));
    });
    it("el motivo TARIFA de la 8 no depende de la historia: con historia corta manda HISTORIA_INSUFICIENTE (precedencia), y con historia completa TARIFA", () => {
      const sen3 = noPerderDeCompra(INVIABLE);
      expect(compra(249, ordenCompra({ tarifas: INVIABLE, noPerder: sen3 }))).toEqual(SIN_DATO("HISTORIA_INSUFICIENTE"));
      expect(compra(250, ordenCompra({ tarifas: INVIABLE, noPerder: sen3 }))).toEqual(SIN_DATO("TARIFA"));
    });
  });
  it("una señal 3 de otra orden es un defecto de quien llama (RangeError): la referencia no sería la de esta compra", () => {
    expect(() => compra(500, ordenCompra({ noPerder: noPerderDeCompra(TARIFAS, 500n) }))).toThrow(RangeError);
  });
  it("una señal 3 que no salió de un constructor (forjada) se rechaza (TypeError)", () => {
    const forjada = { ...noPerderDeCompra() } as never;
    expect(() => compra(500, ordenCompra({ noPerder: forjada }))).toThrow(TypeError);
  });
  it("con el motor real: probabilidad y p5 de cada plazo son los de `decisionDesdeEscenarios` (la cuenta que la pantalla muestra hoy)", () => {
    const entrada = entradaReal({ cantidad: 37, dias: 520 });
    const eq = equilibrioDeCompra({ cantidad: CANTIDAD, precioCompra: PRECIO }, TARIFAS);
    if (eq.estado !== "CALCULADO") throw new Error("esperaba CALCULADO");
    const decision = decisionDesdeEscenarios(escenariosEspecie(entrada), {
      cantidad: D(CANTIDAD.toString()), costoEntrada: eq.costoEntrada, sEstrella: eq.precioEquilibrio,
      comisionVenta: (valor) => desgloseConTarifa(valor, TARIFAS.VENTA!).total,
    });
    if (decision.estado !== "OK") throw new Error("el motor debía dar OK");
    const s = senalEscenarios({ corrida: { estado: "CORRIDA", escenarios: escenariosEspecie(entrada), cierres: 520 }, orden: ordenCompra() });
    const esperado = decision.horizontes.map((h) => ({ meses: h.mes, estado: "OK", probabilidadPct: D(h.probabilidad).mul(100).toFixed(2), p5: h.ganancia.p5.toFixed(2) }));
    expect(plazosDe(s)).toEqual(esperado);
    if (s.estado === "INFORMATIVA") expect(s.valor.referencia).toBe(eq.precioEquilibrio.toFixed(2));
    // control: las cifras no son todas iguales (la comparación no es vacua)
    expect(new Set(esperado.map((e) => e.p5)).size).toBeGreaterThan(1);
  });
});

// ---------------------------------------------------------------- SIN_CIERRES, historia corta y OCUPADO
describe("SIN_DATO y sus motivos", () => {
  it("la especie sin cierres (el motor dice SIN_CIERRES): SIN_DATO SIN_CIERRES", () => {
    expect(senalEscenarios({ corrida: { estado: "CORRIDA", escenarios: { estado: "SIN_CIERRES" }, cierres: 0 }, orden: ordenCompra() })).toEqual(SIN_DATO("SIN_CIERRES"));
    expect(senalEscenarios({ corrida: { estado: "CORRIDA", escenarios: { estado: "SIN_CIERRES" }, cierres: 0 }, orden: ordenVenta() })).toEqual(SIN_DATO("SIN_CIERRES"));
  });
  it("0 cierres gana aunque el motor traiga OK (la cuenta de cierres decide); y SIN_CIERRES del motor gana aunque se cuenten cierres", () => {
    expect(compra(0)).toEqual(SIN_DATO("SIN_CIERRES"));
    expect(senalEscenarios({ corrida: { estado: "CORRIDA", escenarios: { estado: "SIN_CIERRES" }, cierres: 400 }, orden: ordenVenta() })).toEqual(SIN_DATO("SIN_CIERRES"));
  });
  it("el motor dice HISTORIA_CORTA: SIN_DATO HISTORIA_INSUFICIENTE, también si la cuenta de cierres alcanza (manda el motor)", () => {
    expect(senalEscenarios({ corrida: { estado: "CORRIDA", escenarios: { estado: "HISTORIA_CORTA", dias: 120 }, cierres: 120 }, orden: ordenCompra() })).toEqual(SIN_DATO("HISTORIA_INSUFICIENTE"));
    expect(senalEscenarios({ corrida: { estado: "CORRIDA", escenarios: { estado: "HISTORIA_CORTA", dias: 120 }, cierres: 900 }, orden: ordenVenta() })).toEqual(SIN_DATO("HISTORIA_INSUFICIENTE"));
  });
  it("1 y 2 cierres: HISTORIA_INSUFICIENTE (no SIN_CIERRES)", () => {
    expect(compra(1)).toEqual(SIN_DATO("HISTORIA_INSUFICIENTE"));
    expect(compra(2)).toEqual(SIN_DATO("HISTORIA_INSUFICIENTE"));
  });
  it("OCUPADO (D6): el turno de la decisión está ocupado o la frecuencia superada; sin corrida no hay cifras", () => {
    expect(senalEscenarios({ corrida: { estado: "OCUPADO" }, orden: ordenCompra() })).toEqual(SIN_DATO("OCUPADO"));
    expect(senalEscenarios({ corrida: { estado: "OCUPADO" }, orden: ordenVenta() })).toEqual(SIN_DATO("OCUPADO"));
  });
  it("FALLO (B3 · D-B3-1): el lector o el motor fallaron; la señal sale SIN_DATO «NO_CALCULADA», distinto de OCUPADO, en compra y en venta", () => {
    expect(senalEscenarios({ corrida: { estado: "FALLO" }, orden: ordenCompra() })).toEqual(SIN_DATO("NO_CALCULADA"));
    expect(senalEscenarios({ corrida: { estado: "FALLO" }, orden: ordenVenta() })).toEqual(SIN_DATO("NO_CALCULADA"));
    expect(SIN_DATO("NO_CALCULADA").motivoSinDato).not.toBe(SIN_DATO("OCUPADO").motivoSinDato);
  });
  it("FALLO no tapa los defectos de quien llama: una señal 3 de otra orden lanza (RangeError) también con FALLO, como con OCUPADO", () => {
    expect(() => senalEscenarios({ corrida: { estado: "FALLO" }, orden: ordenCompra({ noPerder: noPerderDeCompra(TARIFAS, 500n) }) })).toThrow(RangeError);
    expect(() => senalEscenarios({ corrida: { estado: "OCUPADO" }, orden: ordenCompra({ noPerder: noPerderDeCompra(TARIFAS, 500n) }) })).toThrow(RangeError);
  });
  it("la lista de motivos de esta señal (la de tipos.ts desde B4): los dos que ya existen, OCUPADO (D6), TARIFA y NO_CALCULADA (D-B3-1)", () => {
    expect([...MOTIVOS_SIN_DATO_ESCENARIOS]).toEqual(["HISTORIA_INSUFICIENTE", "SIN_CIERRES", "OCUPADO", "TARIFA", "NO_CALCULADA"]);
  });
  it("siempre sin color, sin umbral y sin valor", () => {
    for (const s of [compra(249), compra(0), senalEscenarios({ corrida: { estado: "OCUPADO" }, orden: ordenCompra() }), senalEscenarios({ corrida: { estado: "FALLO" }, orden: ordenCompra() })]) {
      expect(s).toMatchObject({ estado: "SIN_DATO", color: "NEUTRO", valor: null, umbral: null });
    }
  });
});

describe("la orden mal formada es un defecto de quien llama (RangeError)", () => {
  it("cantidad cero o negativa, precio no positivo o con más de 6 decimales, cierres que no son un entero no negativo", () => {
    expect(() => compra(500, ordenCompra({ cantidad: 0n }))).toThrow(RangeError);
    expect(() => senalEscenarios({ corrida: corrida(500), orden: ordenVenta({ cantidad: -1n }) })).toThrow(RangeError);
    expect(() => senalEscenarios({ corrida: corrida(500), orden: ordenVenta({ precio: D(0) }) })).toThrow(RangeError);
    expect(() => senalEscenarios({ corrida: corrida(500), orden: ordenVenta({ precio: D("1.0000001") }) })).toThrow(RangeError);
    for (const malo of [-1, 2.5, Number.NaN]) expect(() => compra(malo)).toThrow(RangeError);
  });
  it("una corrida sin las trayectorias de un plazo o con una lista vacía no se calla: RangeError", () => {
    const completo = escenariosFabricados(PRECIOS);
    const sin12 = { ...completo, precios: new Map([...completo.precios].filter(([meses]) => meses !== 12)) };
    expect(() => senalEscenarios({ corrida: { estado: "CORRIDA", escenarios: sin12, cierres: 500 }, orden: ordenVenta() })).toThrow(RangeError);
    expect(() => senalEscenarios({ corrida: corrida(500, { ...PRECIOS, 6: [] }), orden: ordenVenta() })).toThrow(RangeError);
  });
  it("con 249 cierres no se miran las trayectorias (una lista vacía no estorba: no se calcula)", () => {
    expect(compra(249, ordenCompra())).toEqual(SIN_DATO("HISTORIA_INSUFICIENTE"));
  });
});

// ---------------------------------------------------------------- cifras: decimales fijos, sin notación científica
const cifrasDe = (s: SenalEscenariosV3): string[] => {
  if (s.estado !== "INFORMATIVA") return [];
  return [s.valor.referencia, ...s.valor.plazos.flatMap((p) => (p.estado === "OK" ? [p.probabilidadPct, p.p5] : []))];
};
const FIJO_PESOS = new RegExp(`^-?\\d+\\.\\d{${DECIMALES_PESOS_ESCENARIOS}}$`);
const FIJO_PCT = new RegExp(`^\\d+\\.\\d{${DECIMALES_PROBABILIDAD_PCT}}$`);

describe("decimales fijos y sin notación científica", () => {
  it("los decimales fijos son 2 para pesos y 2 para el porcentaje (si cambian, cambia el contrato de la pantalla)", () => {
    expect([DECIMALES_PESOS_ESCENARIOS, DECIMALES_PROBABILIDAD_PCT]).toEqual([2, 2]);
  });
  it("cada cifra de la compra, de la venta y del motor real: ni una `e`, y exactamente los decimales fijos", () => {
    const reales = escenariosReales({ cantidad: 0, dias: 520 });
    const señales = [
      compra(500), venta(500),
      senalEscenarios({ corrida: { estado: "CORRIDA", escenarios: reales, cierres: 520 }, orden: ordenCompra() }),
      senalEscenarios({ corrida: { estado: "CORRIDA", escenarios: reales, cierres: 520 }, orden: ordenVenta() }),
    ];
    const todas = señales.flatMap(cifrasDe);
    expect(todas.length).toBeGreaterThanOrEqual(36);
    for (const c of todas) expect(c, c).not.toMatch(/e/i);
    for (const s of señales) {
      if (s.estado !== "INFORMATIVA") continue;
      expect(s.valor.referencia).toMatch(FIJO_PESOS);
      for (const p of s.valor.plazos) if (p.estado === "OK") { expect(p.probabilidadPct).toMatch(FIJO_PCT); expect(p.p5).toMatch(FIJO_PESOS); }
    }
  });
  it("un p5 de 1e-7 (el riesgo que vio el type-design de (a)) se escribe 0.00, no «1e-7» ni con 20 decimales", () => {
    const tarifas = dosLados(SIN_COMISION);
    const arriba = Array.from({ length: 21 }, (_, i) => 1000.0000001 + i * 1e-7);
    const s = senalEscenarios({
      corrida: corrida(500, { 1: arriba, 3: arriba, 6: arriba, 12: arriba }),
      orden: ordenCompra({ cantidad: 1n, precio: D(1000), tarifas, noPerder: noPerderDeCompra(tarifas, 1n, D(1000)) }),
    });
    const p = plazosDe(s)[0]!;
    expect(p).toMatchObject({ estado: "OK", p5: "0.00", probabilidadPct: "100.00" });
  });
  it("un p5 negativo que redondea a cero sale «0.00», nunca «-0.00»", () => {
    const tarifas = dosLados(SIN_COMISION);
    const abajo = Array.from({ length: 21 }, (_, i) => 999.9999999 - i * 1e-7);
    const s = senalEscenarios({
      corrida: corrida(500, { 1: abajo, 3: abajo, 6: abajo, 12: abajo }),
      orden: ordenCompra({ cantidad: 1n, precio: D(1000), tarifas, noPerder: noPerderDeCompra(tarifas, 1n, D(1000)) }),
    });
    const p = plazosDe(s)[0]!;
    expect(p).toMatchObject({ estado: "OK", p5: "0.00", probabilidadPct: "0.00" });
    for (const c of cifrasDe(s)) expect(c).not.toMatch(/^-0(\.0+)?$/);
  });
  it("un p5 muy negativo se escribe entero, con sus 2 decimales (sin notación científica)", () => {
    const grande = Array.from({ length: 21 }, () => 1);
    const s = senalEscenarios({ corrida: corrida(500, { 1: grande, 3: grande, 6: grande, 12: grande }), orden: ordenCompra({ cantidad: 1_000_000_000n, precio: D(1_000_000_000), tarifas: dosLados(SIN_COMISION), noPerder: noPerderDeCompra(dosLados(SIN_COMISION), 1_000_000_000n, D(1_000_000_000)) }) });
    expect(plazosDe(s)[0]).toMatchObject({ p5: "-999999999000000000.00" });
  });
});

describe("el porcentaje de la probabilidad: redondeo exacto (mitad hacia arriba) y sin ruido del punto flotante", () => {
  // 800 trayectorias: k/800 × 100 = k/8 %, con el tercer decimal en 5 para k impar (el borde del redondeo a 2 decimales).
  it.each([0, 1, 3, 5, 7, 9, 400, 401, 799, 800])("k = %i de 800 llegan al precio para no perder → el porcentaje de la mitad hacia arriba exacta", (k) => {
    const tarifas = dosLados(SIN_COMISION);
    const precios = [...Array.from({ length: k }, () => 1500), ...Array.from({ length: 800 - k }, () => 500)];
    const todos = { 1: precios, 3: precios, 6: precios, 12: precios };
    const s = senalEscenarios({ corrida: corrida(500, todos), orden: ordenCompra({ tarifas, noPerder: noPerderDeCompra(tarifas) }) });
    const esperado = D(k).mul(100).div(800).toDecimalPlaces(2, 4).toFixed(2); // ROUND_HALF_UP exacto sobre la fracción, sin float
    expect(plazosDe(s)[1]).toMatchObject({ probabilidadPct: esperado });
  });
  it("las 801 cuentas posibles de 800 trayectorias dan el redondeo exacto (ninguna cae del lado equivocado por el float)", () => {
    const tarifas = dosLados(SIN_COMISION);
    const orden = ordenCompra({ tarifas, noPerder: noPerderDeCompra(tarifas) });
    for (let k = 0; k <= 800; k += 1) {
      const precios = [...Array.from({ length: k }, () => 1500), ...Array.from({ length: 800 - k }, () => 500)];
      const s = senalEscenarios({ corrida: corrida(500, { 1: precios, 3: precios, 6: precios, 12: precios }), orden });
      const esperado = D(k).mul(100).div(800).toDecimalPlaces(2, 4).toFixed(2);
      const obtenido = plazosDe(s)[1]!;
      if (obtenido.estado !== "OK" || obtenido.probabilidadPct !== esperado) throw new Error(`k=${k}: salió ${JSON.stringify(obtenido)} y se esperaba ${esperado}`);
    }
  }, 60_000); // 801 corridas de la señal: en el CI, con la suite en paralelo, los 5 s por omisión se agotan (como el candado de (a))
});

// ---------------------------------------------------------------- determinismo, inmutabilidad y peso
describe("determinista e inmutable", () => {
  it("la misma semilla da el mismo resultado, byte a byte; otra semilla da otras cifras (control: la prueba no es vacua)", () => {
    const a = senalEscenarios({ corrida: { estado: "CORRIDA", escenarios: escenariosReales({ dias: 520, semilla: 777 }), cierres: 520 }, orden: ordenCompra() });
    const b = senalEscenarios({ corrida: { estado: "CORRIDA", escenarios: escenariosReales({ dias: 520, semilla: 777 }), cierres: 520 }, orden: ordenCompra() });
    const otra = senalEscenarios({ corrida: { estado: "CORRIDA", escenarios: escenariosReales({ dias: 520, semilla: 778 }), cierres: 520 }, orden: ordenCompra() });
    expect(a.estado).toBe("INFORMATIVA");
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    expect(JSON.stringify(otra)).not.toBe(JSON.stringify(a));
  });
  it("misma entrada, misma salida en llamadas repetidas (compra y venta)", () => {
    for (const orden of [ordenCompra(), ordenVenta()]) {
      const c = corrida(500);
      expect(JSON.stringify(senalEscenarios({ corrida: c, orden }))).toBe(JSON.stringify(senalEscenarios({ corrida: c, orden })));
    }
  });
  it("no cambia lo que recibe: las trayectorias quedan en su orden", () => {
    const escenarios = escenariosFabricados(PRECIOS);
    const antes = [...escenarios.precios.values()].map((p) => [...p]);
    senalEscenarios({ corrida: { estado: "CORRIDA", escenarios, cierres: 500 }, orden: ordenCompra() });
    senalEscenarios({ corrida: { estado: "CORRIDA", escenarios, cierres: 500 }, orden: ordenVenta() });
    expect([...escenarios.precios.values()].map((p) => [...p])).toEqual(antes);
  });
  it("la señal sale congelada a fondo (la copia del DTO no puede mutarla)", () => {
    const s = compra(500);
    const hondo = (x: unknown): boolean => typeof x !== "object" || x === null || (Object.isFrozen(x) && Object.values(x).every(hondo));
    expect(hondo(s)).toBe(true);
    expect(hondo(compra(249))).toBe(true);
  });
});

describe("el peso del valor (para el tope de 4 KiB del bloque de señales, B4)", () => {
  it("la señal 8 con los 4 plazos y cifras corrientes pesa menos de 450 octetos (medido: 434)", () => {
    expect(Buffer.byteLength(JSON.stringify(compra(500)), "utf8")).toBeLessThan(450);
  });
  it("el peor caso (el p5 y la referencia en el tope de la orden, 1e18, y el p5 negativo de 18 dígitos) pesa menos de 520 octetos (medido: 488)", () => {
    const tarifas = dosLados(SIN_COMISION);
    const enormes = Array.from({ length: 21 }, () => 1);
    const s = senalEscenarios({
      corrida: corrida(500, { 1: enormes, 3: enormes, 6: enormes, 12: enormes }),
      orden: ordenCompra({ cantidad: 1_000_000_000n, precio: D(1_000_000_000), tarifas, noPerder: noPerderDeCompra(tarifas, 1_000_000_000n, D(1_000_000_000)) }),
    });
    const octetos = Buffer.byteLength(JSON.stringify(s), "utf8");
    expect(octetos).toBeGreaterThan(Buffer.byteLength(JSON.stringify(compra(500)), "utf8"));
    expect(octetos).toBeLessThan(520);
  });
});

// ---------------------------------------------------------------- la prueba obligatoria del Líder (07-12), a nivel de dominio
describe("compra con 0 acciones y con historia completa: la 8 trae valor (el e2e viene en B5)", () => {
  it("el motor real con una especie de 0 acciones da OK (no SIN_CIERRES): la cantidad 0 no la excluye", () => {
    expect(escenariosReales({ cantidad: 0, dias: 520 }).estado).toBe("OK");
  });
  it("520 cierres: la 8 sale INFORMATIVA con los cuatro plazos con dato", () => {
    const s = senalEscenarios({ corrida: { estado: "CORRIDA", escenarios: escenariosReales({ cantidad: 0, dias: 520 }), cierres: 520 }, orden: ordenCompra() });
    expect(s).toMatchObject({ clave: "escenarios", estado: "INFORMATIVA", motivoSinDato: null });
    expect(plazosDe(s).map((p) => p.estado)).toEqual(["OK", "OK", "OK", "OK"]);
    expect(s.valor).not.toBeNull();
  });
  it("300 cierres (la historia completa de la hoja): 3 meses con dato (la línea principal) y 12 meses con «historia insuficiente»", () => {
    const s = senalEscenarios({ corrida: { estado: "CORRIDA", escenarios: escenariosReales({ cantidad: 0, dias: 300 }), cierres: 300 }, orden: ordenCompra() });
    expect(plazosDe(s).map((p) => p.estado)).toEqual(["OK", "OK", "OK", "INSUFICIENTE"]);
  });
  it("30 cierres: el motor dice HISTORIA_CORTA y la 8 sale SIN_DATO HISTORIA_INSUFICIENTE (la vista principal dirá «sin dato»)", () => {
    const corta = escenariosReales({ cantidad: 0, dias: 30 });
    expect(corta.estado).toBe("HISTORIA_CORTA");
    expect(senalEscenarios({ corrida: { estado: "CORRIDA", escenarios: corta, cierres: 30 }, orden: ordenCompra() })).toEqual(SIN_DATO("HISTORIA_INSUFICIENTE"));
  });
  it("el mismo resultado con 0 acciones y con acciones (la señal no mira la tenencia)", () => {
    const con = escenariosReales({ cantidad: 37, dias: 520 });
    const sin = escenariosReales({ cantidad: 0, dias: 520 });
    const de = (e: typeof con) => JSON.stringify(senalEscenarios({ corrida: { estado: "CORRIDA", escenarios: e, cierres: 520 }, orden: ordenCompra() }));
    expect(de(sin)).toBe(de(con));
  });
});

// ---------------------------------------------------------------- tipos: lo que no debe compilar
describe("tipos", () => {
  it("el valor por plazo no admite p50 ni p95 (D3), un plazo INSUFICIENTE no admite cifras y el motivo es de la lista", () => {
    // @ts-expect-error · D3: sin p50 ni p95 en el plazo con dato
    const conMediana: PlazoEscenarioV3 = { meses: 3, estado: "OK", probabilidadPct: "50.00", p5: "0.00", p50: "0.00" };
    // @ts-expect-error · un plazo insuficiente no lleva probabilidad
    const insuficienteConCifra: PlazoEscenarioV3 = { meses: 12, estado: "INSUFICIENTE", motivo: "HISTORIA_INSUFICIENTE", cierres: 1, minimo: 500, probabilidadPct: "1.00" };
    // @ts-expect-error · SIN_CIERRES no es un motivo de un plazo (la señal entera sale SIN_DATO)
    const motivoDeOtro: PlazoEscenarioV3 = { meses: 12, estado: "INSUFICIENTE", motivo: "SIN_CIERRES", cierres: 1, minimo: 500 };
    const noEsMotivo: SenalEscenariosV3 | null = null;
    expect([conMediana, insuficienteConCifra, motivoDeOtro, noEsMotivo].length).toBe(4);
  });
  it("SIN_DATO no lleva valor y la INFORMATIVA no lleva motivo (las combinaciones inválidas no compilan)", () => {
    // @ts-expect-error · SIN_DATO con valor
    const a: SenalEscenariosV3 = { clave: "escenarios", estado: "SIN_DATO", color: "NEUTRO", valor: { lado: "COMPRA", referencia: "1.00", plazos: [] }, umbral: null, motivoSinDato: "OCUPADO" };
    // @ts-expect-error · INFORMATIVA con motivo
    const b: SenalEscenariosV3 = { clave: "escenarios", estado: "INFORMATIVA", color: "NEUTRO", valor: { lado: "COMPRA", referencia: "1.00", plazos: [] }, umbral: null, motivoSinDato: "OCUPADO" };
    // @ts-expect-error · un motivo que no es de la 8
    const c: SenalEscenariosV3 = { clave: "escenarios", estado: "SIN_DATO", color: "NEUTRO", valor: null, umbral: null, motivoSinDato: "EVENTO_EN_VENTANA" };
    expect([a, b, c].length).toBe(3);
  });
});
