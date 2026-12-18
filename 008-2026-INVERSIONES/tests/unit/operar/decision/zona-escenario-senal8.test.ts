// E3b (b) · B5 · la línea principal de probabilidad (el «escenario» de la zona) y la sección «Probabilidad» salen SIEMPRE de la señal 8 (D4, D-B5-2). Sustituye a `zona-escenario-d10.test.ts`:
//  · la fuente es la 8, no el motor (motor 0,31 contra la 8 «62.00» dice 62 %); sin la 8 (v1, v2, SIN_DATO, degradadas) dice «sin dato» y NO vuelve al motor;
//  · la referencia de la 8 se cruza con lo que la zona muestra: en COMPRA, la señal 3 («Para no perder»); en VENTA, «Recibe». Si no cuadran, «sin dato», nunca dos $ distintos;
//  · un solo formateador del porcentaje (texto Decimal, mitad hacia arriba): la línea, el detalle y la sección dicen lo mismo;
//  · la sección «Probabilidad» toma el % por plazo de la 8; mediana y rango del motor solo en los plazos con dato de la 8; plazo insuficiente con su texto; 8 SIN_DATO = una sola fila con su motivo.
// Datos inventados (FICTICIA-*, 2027).
import { describe, expect, it } from "vitest";
import { pesos, porcentaje } from "@/app/operar/decision/formato";
import { aVistaDecision, type VistaDecision } from "@/app/operar/decision/vista";
import { calcularTodo } from "@/operar/decision/calcular";
import { compra, D, entradaCalcular, venta } from "./apoyo/calculos.ficticio";
import { conSenal, conUmbral, informativa, LISTA_COMPRA, senalesDueno, sinDato, umbralDe } from "./apoyo/senales.ficticio";
import {
  LISTA_V3_CON_TABLA, ochoConValor, ochoSinDato, plazoCorto, plazoOk, senalesConVersion, senalesDuenoV3, VALOR_OCHO_COMPRA, VALOR_OCHO_VENTA,
} from "./apoyo/senales-v3.ficticio";

type Obj = Record<string, unknown>;
const SIN_DATO_COMPRA = "Con la historia, a 3 meses: sin dato";
const SIN_DATO_VENTA = "Si espera 3 meses: sin dato";
const escenario = (v: VistaDecision): string => v.cifras.find((c) => c.clave === "escenario")!.texto;
const seccion = (v: VistaDecision) => v.secciones.find((s) => s.clave === "probabilidad")!;
const filaDe = (v: VistaDecision, rotulo: string) => seccion(v).filas.find((f) => f.rotulo === rotulo);

const comision = (total: string): Obj => conUmbral("comision", "SIN_AVISO", { total, pct: "0.31", cantidadDesde: { tipo: "DESDE", cantidad: "30" } }, umbralDe("1", "%"));
/** La lista de la v3 de una COMPRA: la señal 3 con ese precio y la 8 dada. */
const listaCompra = (ocho: Obj, precioNoPerder = "15460"): readonly Obj[] => conSenal(conSenal(LISTA_V3_CON_TABLA, informativa("no-perder", { precio: precioNoPerder, distanciaPct: "0.5" })), ocho);
const compraCon = (ocho: Obj, precioNoPerder = "15460"): VistaDecision => aVistaDecision(compra(), senalesDuenoV3(listaCompra(ocho, precioNoPerder)));
/** Una VENTA de 100 acciones a $ 24.212,50 (valor $ 2.421.250) con la comisión dada: recibe valor − comisión. */
const ventaDe100 = () => calcularTodo(entradaCalcular({ costoDeLotes: D("61250") }, { lado: "VENDER", cantidad: 100n, precioLimite: D("24212.5") }, []));
const ventaCon = (ocho: Obj, comisionTotal = "150.0000"): VistaDecision => aVistaDecision(ventaDe100(), senalesDuenoV3(conSenal(conSenal(LISTA_V3_CON_TABLA, comision(comisionTotal)), ocho)));
const valorConPlazo3 = (probabilidadPct: string, base: Obj = VALOR_OCHO_COMPRA): Obj => ({
  ...base,
  plazos: (base.plazos as Obj[]).map((p) => (p.meses === 3 ? plazoOk(3, probabilidadPct, p.p5 as string) : p)),
});

describe("la línea principal sale de la 8 (D4): nunca del motor", () => {
  it("COMPRA: «Con la historia: 52 % de estar sobre $ 15.460 en 3 meses» (el 3 meses de la 8, con su referencia)", () => {
    expect(escenario(compraCon(ochoConValor(VALOR_OCHO_COMPRA)))).toBe("Con la historia: 52 % de estar sobre $ 15.460 en 3 meses");
  });
  it("VENTA: «Si espera 3 meses: 47 % de recibir más que hoy ($ 2.421.100)» (referencia = «Recibe»)", () => {
    const v = ventaCon(ochoConValor(VALOR_OCHO_VENTA));
    expect(v.cifras.find((c) => c.clave === "recibe")!.texto).toBe("Recibe $ 2.421.100");
    expect(escenario(v)).toBe("Si espera 3 meses: 47 % de recibir más que hoy ($ 2.421.100)");
  });
  it("la fuente es la 8: el motor da otra probabilidad y la línea dice la de la 8 (62 %)", () => {
    const r = compra();
    const motor = (r.decision as unknown as { horizontes: { mes: number; probabilidad: number }[] }).horizontes.find((h) => h.mes === 3)!.probabilidad;
    expect(porcentaje(motor)).not.toBe("62 %");
    expect(escenario(aVistaDecision(r, senalesDuenoV3(listaCompra(ochoConValor(valorConPlazo3("62.00"))))))).toBe("Con la historia: 62 % de estar sobre $ 15.460 en 3 meses");
  });
  it("la referencia que se dice es la de la 8 (no la del equilibrio del motor)", () => {
    const motor = String((compra().equilibrio as unknown as { precioEquilibrio: string }).precioEquilibrio);
    expect(pesos(motor)).not.toBe("$ 15.460");
    expect(escenario(compraCon(ochoConValor(VALOR_OCHO_COMPRA)))).toContain("$ 15.460");
    expect(escenario(compraCon(ochoConValor(VALOR_OCHO_COMPRA)))).not.toContain(pesos(motor));
  });
  it.each(["OCUPADO", "NO_CALCULADA", "TARIFA", "SIN_CIERRES", "HISTORIA_INSUFICIENTE"])("la 8 SIN_DATO (%s) con el motor en OK: «sin dato» en compra y en venta, sin volver al motor", (motivo) => {
    const r = compra();
    expect((r.decision as unknown as { estado: string }).estado).toBe("OK"); // control: el motor sí tenía la cifra
    expect(escenario(compraCon(ochoSinDato(motivo)))).toBe(SIN_DATO_COMPRA);
    expect(escenario(ventaCon(ochoSinDato(motivo)))).toBe(SIN_DATO_VENTA);
  });
  it("sin la 8 en la lista (v1 y v2, solo lectura): «sin dato», aunque el motor tenga la cifra", () => {
    expect(escenario(aVistaDecision(compra(), senalesDueno(LISTA_COMPRA)))).toBe(SIN_DATO_COMPRA);
    expect(escenario(aVistaDecision(venta(), senalesConVersion("senales-v2", LISTA_V3_CON_TABLA.filter((l) => !["historia", "escenarios"].includes(l.clave as string)))))).toBe(SIN_DATO_VENTA);
  });
  it("la lista de la v3 sin la clave 8 (ausente): «sin dato»", () => {
    expect(escenario(aVistaDecision(compra(), senalesDuenoV3(listaCompra(ochoConValor(VALOR_OCHO_COMPRA)).filter((l) => l.clave !== "escenarios"))))).toBe(SIN_DATO_COMPRA);
  });
  it("las señales degradadas (null o mal formadas): «sin dato»", () => {
    expect(escenario(aVistaDecision(compra(), null))).toBe(SIN_DATO_COMPRA);
    expect(escenario(aVistaDecision(venta(), null))).toBe(SIN_DATO_VENTA);
    expect(escenario(compraCon({ ...ochoConValor(VALOR_OCHO_COMPRA), valor: { ...VALOR_OCHO_COMPRA, referencia: "15460" } }))).toBe(SIN_DATO_COMPRA);
  });
  it("el lado de la 8 tiene que ser el de la orden: una 8 de VENTA en una compra (y al revés) dice «sin dato»", () => {
    expect(escenario(compraCon(ochoConValor({ ...VALOR_OCHO_VENTA, referencia: "15460.00" })))).toBe(SIN_DATO_COMPRA);
    expect(escenario(ventaCon(ochoConValor({ ...VALOR_OCHO_COMPRA, referencia: "2421100.00" })))).toBe(SIN_DATO_VENTA);
  });
  it("el plazo de 3 meses de la 8 tiene que tener dato: si es insuficiente, «sin dato»", () => {
    const sin3 = { ...VALOR_OCHO_COMPRA, plazos: (VALOR_OCHO_COMPRA.plazos as Obj[]).map((p) => (p.meses === 3 ? plazoCorto(3, 100, 250) : p)) };
    expect(escenario(compraCon(ochoConValor(sin3)))).toBe(SIN_DATO_COMPRA);
  });
});

describe("el cruce de la referencia: lo que la zona muestra y lo que dice la 8 no pueden ser dos $ distintos", () => {
  it("COMPRA: la señal 3 con otro precio (un peso o un centavo de diferencia) dice «sin dato»", () => {
    expect(escenario(compraCon(ochoConValor(VALOR_OCHO_COMPRA), "15461"))).toBe(SIN_DATO_COMPRA);
    expect(escenario(compraCon(ochoConValor(VALOR_OCHO_COMPRA), "15460.01"))).toBe(SIN_DATO_COMPRA);
  });
  it("COMPRA: la igualdad es numérica y a centavos, no de texto: «15460.0000» y «15460.004» (redondea a 15460,00) son la misma cifra", () => {
    expect(escenario(compraCon(ochoConValor(VALOR_OCHO_COMPRA), "15460.0000"))).toBe("Con la historia: 52 % de estar sobre $ 15.460 en 3 meses");
    expect(escenario(compraCon(ochoConValor(VALOR_OCHO_COMPRA), "15460.004"))).toBe("Con la historia: 52 % de estar sobre $ 15.460 en 3 meses");
    expect(escenario(compraCon(ochoConValor(VALOR_OCHO_COMPRA), "15460.005"))).toBe(SIN_DATO_COMPRA); // 15460,005 sube a 15460,01
  });
  it("COMPRA: la señal 3 SIN_DATO (o con un precio que no es número): «sin dato»", () => {
    expect(escenario(aVistaDecision(compra(), senalesDuenoV3(conSenal(listaCompra(ochoConValor(VALOR_OCHO_COMPRA)), sinDato("no-perder", "AJUSTE_NO_CIERRA")))))).toBe(SIN_DATO_COMPRA);
    for (const precio of ["abc", "", "NaN"]) expect(() => compraCon(ochoConValor(VALOR_OCHO_COMPRA), precio), precio).not.toThrow();
    expect(escenario(compraCon(ochoConValor(VALOR_OCHO_COMPRA), "abc"))).toBe(SIN_DATO_COMPRA);
  });
  it("COMPRA: la línea «Para no perder» y la del escenario dicen el mismo precio", () => {
    const v = compraCon(ochoConValor(VALOR_OCHO_COMPRA));
    expect(v.cifras.find((c) => c.clave === "no-perder")!.texto).toContain("vender sobre $ 15.460 ");
    expect(escenario(v)).toContain("estar sobre $ 15.460 ");
  });
  it("VENTA: una referencia que difiere de «Recibe» en un centavo dice «sin dato»", () => {
    expect(escenario(ventaCon(ochoConValor({ ...VALOR_OCHO_VENTA, referencia: "2421100.01" })))).toBe(SIN_DATO_VENTA);
    expect(escenario(ventaCon(ochoConValor({ ...VALOR_OCHO_VENTA, referencia: "2421099.99" })))).toBe(SIN_DATO_VENTA);
  });
  it("VENTA: sin la señal 2 no hay «Recibe» y la línea dice «sin dato»", () => {
    const sin2 = senalesDuenoV3(conSenal(conSenal(LISTA_V3_CON_TABLA, sinDato("comision", "TARIFA")), ochoConValor(VALOR_OCHO_VENTA)));
    expect(escenario(aVistaDecision(ventaDe100(), sin2))).toBe(SIN_DATO_VENTA);
  });
  it("VENTA: la comisión con centavos entra a «Recibe» a centavos una vez (150,004 → 150,00): la 8 con $ 2.421.100,00 cuadra", () => {
    expect(escenario(ventaCon(ochoConValor(VALOR_OCHO_VENTA), "150.0040"))).toBe("Si espera 3 meses: 47 % de recibir más que hoy ($ 2.421.100)");
    expect(escenario(ventaCon(ochoConValor(VALOR_OCHO_VENTA), "150.0050"))).toBe(SIN_DATO_VENTA); // 150,005 sube a 150,01: Recibe 2.421.099,99
  });
});

describe("un solo formateador del %: la línea, el detalle y la sección dicen lo mismo, desde el texto Decimal", () => {
  it("28.50 es «29 %» en la línea principal y en la sección (el float 28,499999… diría 28 %)", () => {
    const v = compraCon(ochoConValor(valorConPlazo3("28.50")));
    expect(escenario(v)).toBe("Con la historia: 29 % de estar sobre $ 15.460 en 3 meses");
    expect(filaDe(v, "3 meses")!.texto.startsWith("29 %;")).toBe(true);
  });
  it("99.50 es «más de 99 %» y 0.49 es «menos de 1 %» (nunca «100 %» ni «0 %»)", () => {
    expect(escenario(compraCon(ochoConValor(valorConPlazo3("99.50"))))).toBe("Con la historia: más de 99 % de estar sobre $ 15.460 en 3 meses");
    expect(escenario(compraCon(ochoConValor(valorConPlazo3("0.49"))))).toBe("Con la historia: menos de 1 % de estar sobre $ 15.460 en 3 meses");
    expect(escenario(compraCon(ochoConValor(valorConPlazo3("100.00"))))).toBe("Con la historia: más de 99 % de estar sobre $ 15.460 en 3 meses");
  });
  it("la referencia grande con 7 cifras cabe entera: «más de 99 %» y $ 1.234.567", () => {
    const grande = { ...valorConPlazo3("99.60"), referencia: "1234567.00" };
    expect(escenario(compraCon(ochoConValor(grande), "1234567"))).toBe("Con la historia: más de 99 % de estar sobre $ 1.234.567 en 3 meses");
  });
});

describe("la sección «Probabilidad» (D-B5-2, opción A): el % por plazo de la 8; mediana y rango del motor solo donde la 8 tiene dato", () => {
  const v = () => compraCon(ochoConValor(VALOR_OCHO_COMPRA));
  it("control: la sección tiene la nota, los plazos y el escenario malo (el motor corrió)", () => {
    expect(seccion(v()).filas.length).toBeGreaterThan(4);
    expect(seccion(v()).filas[0]!.rotulo).toBeNull();
  });
  it("el % de cada plazo con dato es el de la 8 (48, 52 y 55 %), con la mediana y el rango del motor", () => {
    for (const [plazo, pct] of [["1 mes", "48 %"], ["3 meses", "52 %"], ["6 meses", "55 %"]] as const) {
      expect(filaDe(v(), plazo)!.texto, plazo).toMatch(new RegExp(`^${pct}; ganancia neta mediana .*, rango de .* a .*\\.$`));
    }
  });
  it("el plazo insuficiente dice su texto y no lleva mediana ni rango ni «Escenario malo»", () => {
    expect(filaDe(v(), "12 meses")!.texto).toBe("historia insuficiente (410 de 500 cierres)");
    expect(filaDe(v(), "Escenario malo, 12 meses")).toBeUndefined();
    expect(filaDe(v(), "Escenario malo, 3 meses")).toBeDefined();
  });
  it("el mínimo y los cierres de la sección salen del valor de cada plazo (6 meses con 180 de 250; 12 meses con 180 de 1.500: los mismos cierres, B6a · T2): ninguno es una constante", () => {
    const plazos = (VALOR_OCHO_COMPRA.plazos as Obj[]).map((p) => (p.meses === 6 ? plazoCorto(6, 180, 250) : p.meses === 12 ? plazoCorto(12, 180, 1500) : p));
    const x = compraCon(ochoConValor({ ...VALOR_OCHO_COMPRA, plazos }));
    expect(filaDe(x, "6 meses")!.texto).toBe("historia insuficiente (180 de 250 cierres)");
    expect(filaDe(x, "12 meses")!.texto).toBe("historia insuficiente (180 de 1.500 cierres)");
    expect(filaDe(x, "Escenario malo, 6 meses")).toBeUndefined();
  });
  it("la línea del 3 meses a la vista y la fila del 3 meses de la sección dicen el mismo %", () => {
    const x = v();
    expect(escenario(x)).toContain("52 % de estar sobre");
    expect(filaDe(x, "3 meses")!.texto.startsWith("52 %;")).toBe(true);
  });
  it("la VENTA lleva su nota y su fila de «diferencia mediana frente a recibir hoy»", () => {
    const x = ventaCon(ochoConValor(VALOR_OCHO_VENTA));
    expect(filaDe(x, "3 meses")!.texto).toMatch(/^47 %; diferencia mediana .* frente a recibir hoy, rango de .* a .*\.$/);
    expect(filaDe(x, "12 meses")!.texto).toMatch(/^52 %; diferencia mediana /);
  });
  it.each([
    ["HISTORIA_INSUFICIENTE", "Sin dato: escenarios, historia insuficiente para 3 meses: menos de 250 cierres"],
    ["SIN_CIERRES", "Sin dato: escenarios, la especie no tiene cierres guardados"],
    ["OCUPADO", "Sin dato: escenarios, el cálculo estaba ocupado en ese momento"],
    ["TARIFA", "Sin dato: escenarios, sin precio de referencia para esta orden"],
    ["NO_CALCULADA", "Sin dato: escenarios, el cálculo con la historia falló en esta simulación"],
  ])("la 8 SIN_DATO (%s): una sola fila, con su motivo", (motivo, esperado) => {
    const filas = seccion(compraCon(ochoSinDato(motivo))).filas;
    expect(filas).toEqual([{ rotulo: null, texto: esperado }]);
    expect(seccion(ventaCon(ochoSinDato(motivo))).filas).toEqual([{ rotulo: null, texto: esperado }]);
  });
  it("las señales degradadas o sin la 8: una sola fila de «sin dato» (nada del motor)", () => {
    for (const x of [aVistaDecision(compra(), null), aVistaDecision(compra(), senalesDueno(LISTA_COMPRA))]) {
      expect(seccion(x).filas).toHaveLength(1);
      expect(seccion(x).filas[0]!.texto).toMatch(/^Sin dato: /);
      expect(JSON.stringify(seccion(x))).not.toMatch(/mediana|Escenario malo/);
    }
  });
});
