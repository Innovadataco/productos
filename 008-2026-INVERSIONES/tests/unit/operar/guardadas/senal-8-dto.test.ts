// E3b (b) · B4 · la señal 8 («escenarios») entra al DTO cerrado del dueño: `copiarSenalesDueno` (escribe) y la forma de su valor (`valorCumpleForma`, la MISMA tabla que usa la lectura). ROJO primero. Datos FICTICIOS.
// Mutaciones que muerden (ver el reporte de B4): quitar `escenarios` de `ORDEN_SENALES_V3`; ponerla en otra posición; aceptar `p50`/`p95` en la forma; aceptar 3 plazos en vez de 4; aceptar un motivo de otra señal;
// dejar pasar un decimal con notación científica o con 1 decimal.
import { describe, expect, it } from "vitest";
import { copiarSenalesDueno, motivosSinDatoDe, ORDEN_SENALES_DUENO } from "@/operar/guardadas/dto-dueno";
import { valorCumpleForma } from "@/operar/guardadas/formas-valor";
import { ordenDeSenales, ORDEN_SENALES_V1, ORDEN_SENALES_V2, ORDEN_SENALES_V3 } from "@/operar/senales/orden-senales";
import { CLAVES_SENAL, MOTIVOS_SIN_DATO } from "@/operar/senales/tipos";
import { a8Lineas, LINEA_ESCENARIOS_FICTICIA, LISTA_V7_FICTICIA, lineaEscenariosSinDato, VALOR_ESCENARIOS_FICTICIO } from "./apoyo/fila-v7.ficticio";

const MENSAJE = "Señales del dueño: el origen no cumple la forma de E2'.";
const conColor = <T extends { readonly estado: string }>(l: T) => ({ ...l, color: l.estado === "AVISO" ? "ROJO" : "NEUTRO" });
const origen = (lista: readonly unknown[] = LISTA_V7_FICTICIA) => ({ lista: lista.map((l) => conColor(l as { estado: string })), historia: { usados: 3, noVerificados: 1 } }) as never;
const sustituyendo8 = (linea: unknown): readonly unknown[] => [...LISTA_V7_FICTICIA.filter((l) => l.clave !== "escenarios"), linea];
const rechaza = (lista: readonly unknown[]): void => {
  let error: unknown;
  try {
    copiarSenalesDueno(origen(lista));
  } catch (e) {
    error = e;
  }
  expect(error).toBeInstanceOf(RangeError);
  expect((error as RangeError).message).toBe(MENSAJE);
};
const acepta = (lista: readonly unknown[]) => copiarSenalesDueno(origen(lista));
const con8 = (valor: unknown) => sustituyendo8({ ...LINEA_ESCENARIOS_FICTICIA, valor });
const plazosCon = (cambia: (p: readonly Record<string, unknown>[]) => readonly unknown[]) => con8({ ...VALOR_ESCENARIOS_FICTICIO, plazos: cambia(VALOR_ESCENARIOS_FICTICIO.plazos as unknown as readonly Record<string, unknown>[]) });

describe("el orden: la 8 va AL FINAL de la lista v3 (ocho claves)", () => {
  it("`ORDEN_SENALES_V3` son las ocho, con `escenarios` en la última posición y `historia` entre la ganancia real y la tendencia", () => {
    expect([...ORDEN_SENALES_V3]).toEqual(["dividendo", "comision", "no-perder", "ganancia-real", "historia", "tendencia", "puntas", "escenarios"]);
    expect(ORDEN_SENALES_V3.at(-1)).toBe("escenarios");
    expect([...ORDEN_SENALES_V3]).toEqual([...CLAVES_SENAL]);
  });
  it("las versiones viejas NO traen la 8: la v1 y la v2 siguen con sus seis, byte a byte", () => {
    expect([...ORDEN_SENALES_V1]).toEqual(["dividendo", "comision", "no-perder", "ganancia-real", "tendencia", "puntas"]);
    expect([...ORDEN_SENALES_V2]).toEqual([...ORDEN_SENALES_V1]);
    expect(ordenDeSenales("senales-v1")).not.toContain("escenarios");
    expect(ordenDeSenales("senales-v2")).not.toContain("escenarios");
    expect(ordenDeSenales("senales-v3")).toContain("escenarios");
  });
  it("el DTO escribe ese mismo orden (el mismo objeto, una sola fuente) y la copia trae 8 líneas", () => {
    expect(ORDEN_SENALES_DUENO).toBe(ORDEN_SENALES_V3);
    const s = acepta(LISTA_V7_FICTICIA);
    expect(s.lista.map((l) => l.clave)).toEqual([...ORDEN_SENALES_V3]);
    expect(s.lista).toHaveLength(8);
    expect(s.version).toBe("senales-v3");
  });
  it("una lista de 7 (sin la 8) ya no se copia: RangeError de mensaje fijo", () => {
    rechaza(LISTA_V7_FICTICIA.filter((l) => l.clave !== "escenarios"));
  });
  it("la 8 en otra posición (antes de las puntas) se rechaza: el DTO exige el orden", () => {
    const lista = [...LISTA_V7_FICTICIA];
    const [octava] = lista.splice(7, 1);
    lista.splice(6, 0, octava!);
    rechaza(lista);
  });
  it("la 8 al principio se rechaza", () => {
    rechaza([LINEA_ESCENARIOS_FICTICIA, ...LISTA_V7_FICTICIA.filter((l) => l.clave !== "escenarios")]);
  });
  it("9 líneas (la 8 repetida) se rechazan", () => {
    rechaza([...LISTA_V7_FICTICIA, LINEA_ESCENARIOS_FICTICIA]);
  });
});

describe("la 8 INFORMATIVA: forma exacta, plazos en el orden 1, 3, 6, 12", () => {
  it("se copia tal cual (claves, orden de los plazos, cifras de 2 decimales fijos) y sale congelada a fondo", () => {
    const s = acepta(LISTA_V7_FICTICIA);
    const ocho = s.lista[7]!;
    expect(ocho).toEqual({ clave: "escenarios", estado: "INFORMATIVA", valor: VALOR_ESCENARIOS_FICTICIO, umbral: null, motivoSinDato: null });
    expect(Object.keys(ocho)).toEqual(["clave", "estado", "valor", "umbral", "motivoSinDato"]);
    const v = ocho.valor as unknown as typeof VALOR_ESCENARIOS_FICTICIO;
    expect(Object.keys(v)).toEqual(["lado", "referencia", "plazos"]);
    expect(v.plazos.map((p) => p.meses)).toEqual([1, 3, 6, 12]);
    expect(Object.keys(v.plazos[0]!)).toEqual(["meses", "estado", "probabilidadPct", "p5"]);
    expect(Object.keys(v.plazos[3]!)).toEqual(["meses", "estado", "motivo", "cierres", "minimo"]);
    expect(Object.isFrozen(ocho)).toBe(true);
    expect(Object.isFrozen(v)).toBe(true);
    expect(Object.isFrozen(v.plazos)).toBe(true);
    expect(Object.isFrozen(v.plazos[0])).toBe(true);
    expect(JSON.stringify(ocho)).not.toMatch(/p50|p95|e[+-]?\d/);
  });
  it("compra y venta valen; la venta con los cuatro plazos OK también", () => {
    const venta = { lado: "VENTA", referencia: "1990.00", plazos: [1, 3, 6, 12].map((meses) => ({ meses, estado: "OK", probabilidadPct: "100.00", p5: "0.00" })) };
    expect(() => acepta(con8(venta))).not.toThrow();
    expect(() => acepta(con8({ ...venta, lado: "COMPRA" }))).not.toThrow();
  });
  it("B6a · T2 · los cuatro plazos INSUFICIENTE se RECHAZAN: en una INFORMATIVA el plazo de 3 meses tiene que ser OK (sin historia para el de 3 meses la señal entera es SIN_DATO, D2)", () => {
    const todos = [1, 3, 6, 12].map((meses) => ({ meses, estado: "INSUFICIENTE", motivo: "HISTORIA_INSUFICIENTE", cierres: 10, minimo: meses === 12 ? 500 : 250 }));
    rechaza(con8({ lado: "COMPRA", referencia: "10.00", plazos: todos }));
  });
  it("una cifra negativa del peor 5 % vale; el cero va «0.00» y el «-0.00» no", () => {
    expect(() => acepta(plazosCon((p) => p.map((x, i) => (i === 0 ? { ...x, p5: "-0.01" } : x))))).not.toThrow();
    rechaza(plazosCon((p) => p.map((x, i) => (i === 0 ? { ...x, p5: "-0.00" } : x))));
  });
  it("sin `escenarios`.valor (null) en una INFORMATIVA se rechaza", () => {
    rechaza(sustituyendo8({ ...LINEA_ESCENARIOS_FICTICIA, valor: null }));
  });
  it("una INFORMATIVA con umbral se rechaza (la 8 no tiene umbral)", () => {
    rechaza(sustituyendo8({ ...LINEA_ESCENARIOS_FICTICIA, umbral: { valor: "1", unidad: "%" } }));
  });
  it("la 8 con estado AVISO o SIN_AVISO se rechaza (no tiene umbral ni color)", () => {
    rechaza(sustituyendo8({ ...LINEA_ESCENARIOS_FICTICIA, estado: "AVISO", umbral: { valor: "1", unidad: "%" } }));
    rechaza(sustituyendo8({ ...LINEA_ESCENARIOS_FICTICIA, estado: "SIN_AVISO", umbral: { valor: "1", unidad: "%" } }));
  });
});

describe("la 8 INFORMATIVA: lo que NO es de la forma D3 se rechaza (cada caso con su control positivo arriba)", () => {
  it.each([
    ["p50 en un plazo OK (D3: solo la probabilidad y el peor 5 %)", (p: readonly Record<string, unknown>[]) => p.map((x, i) => (i === 1 ? { ...x, p50: "100.00" } : x))],
    ["p95 en un plazo OK", (p: readonly Record<string, unknown>[]) => p.map((x, i) => (i === 1 ? { ...x, p95: "100.00" } : x))],
    ["p50 y p95 en lugar de la probabilidad", (p: readonly Record<string, unknown>[]) => p.map((x, i) => (i === 1 ? { meses: 3, estado: "OK", p5: "1.00", p50: "2.00", p95: "3.00" } : x))],
    ["3 plazos en vez de 4", (p: readonly Record<string, unknown>[]) => p.slice(0, 3)],
    ["5 plazos", (p: readonly Record<string, unknown>[]) => [...p, { meses: 12, estado: "OK", probabilidadPct: "1.00", p5: "1.00" }]],
    ["ningún plazo", () => []],
    ["los plazos en otro orden (3, 1, 6, 12)", (p: readonly Record<string, unknown>[]) => [p[1], p[0], p[2], p[3]]],
    ["los plazos en orden inverso", (p: readonly Record<string, unknown>[]) => [...p].reverse()],
    ["un plazo repetido (1, 1, 6, 12)", (p: readonly Record<string, unknown>[]) => [p[0], p[0], p[2], p[3]]],
    ["un plazo de 2 meses", (p: readonly Record<string, unknown>[]) => p.map((x, i) => (i === 0 ? { ...x, meses: 2 } : x))],
    ["`meses` en texto", (p: readonly Record<string, unknown>[]) => p.map((x, i) => (i === 0 ? { ...x, meses: "1" } : x))],
    ["un estado que no es OK ni INSUFICIENTE", (p: readonly Record<string, unknown>[]) => p.map((x, i) => (i === 0 ? { ...x, estado: "SIN_DATO" } : x))],
    ["un OK sin `p5`", (p: readonly Record<string, unknown>[]) => p.map((x, i) => (i === 0 ? { meses: 1, estado: "OK", probabilidadPct: "1.00" } : x))],
    ["un OK con una clave de más", (p: readonly Record<string, unknown>[]) => p.map((x, i) => (i === 0 ? { ...x, extra: "1.00" } : x))],
    ["un OK con las claves de INSUFICIENTE mezcladas (cierres)", (p: readonly Record<string, unknown>[]) => p.map((x, i) => (i === 0 ? { ...x, cierres: 1 } : x))],
    ["un INSUFICIENTE con cifras (probabilidadPct)", (p: readonly Record<string, unknown>[]) => p.map((x, i) => (i === 3 ? { ...x, probabilidadPct: "1.00" } : x))],
    ["un INSUFICIENTE con otro motivo (SIN_CIERRES)", (p: readonly Record<string, unknown>[]) => p.map((x, i) => (i === 3 ? { ...x, motivo: "SIN_CIERRES" } : x))],
    ["un INSUFICIENTE con cierres que ya alcanzan el mínimo", (p: readonly Record<string, unknown>[]) => p.map((x, i) => (i === 3 ? { ...x, cierres: 500 } : x))],
    ["un INSUFICIENTE con cierres negativos", (p: readonly Record<string, unknown>[]) => p.map((x, i) => (i === 3 ? { ...x, cierres: -1 } : x))],
    ["un INSUFICIENTE con cierres fraccionarios", (p: readonly Record<string, unknown>[]) => p.map((x, i) => (i === 3 ? { ...x, cierres: 1.5 } : x))],
    ["un INSUFICIENTE con mínimo en texto", (p: readonly Record<string, unknown>[]) => p.map((x, i) => (i === 3 ? { ...x, minimo: "500" } : x))],
    ["un INSUFICIENTE con mínimo cero", (p: readonly Record<string, unknown>[]) => p.map((x, i) => (i === 3 ? { ...x, minimo: 0 } : x))],
    ["la probabilidad con 1 decimal", (p: readonly Record<string, unknown>[]) => p.map((x, i) => (i === 0 ? { ...x, probabilidadPct: "48.2" } : x))],
    ["la probabilidad con 3 decimales", (p: readonly Record<string, unknown>[]) => p.map((x, i) => (i === 0 ? { ...x, probabilidadPct: "48.250" } : x))],
    ["la probabilidad sin decimales", (p: readonly Record<string, unknown>[]) => p.map((x, i) => (i === 0 ? { ...x, probabilidadPct: "48" } : x))],
    ["la probabilidad con notación científica", (p: readonly Record<string, unknown>[]) => p.map((x, i) => (i === 0 ? { ...x, probabilidadPct: "4.8e1" } : x))],
    ["la probabilidad sobre 100", (p: readonly Record<string, unknown>[]) => p.map((x, i) => (i === 0 ? { ...x, probabilidadPct: "100.01" } : x))],
    ["la probabilidad negativa", (p: readonly Record<string, unknown>[]) => p.map((x, i) => (i === 0 ? { ...x, probabilidadPct: "-1.00" } : x))],
    ["la probabilidad como número", (p: readonly Record<string, unknown>[]) => p.map((x, i) => (i === 0 ? { ...x, probabilidadPct: 48.25 } : x))],
    ["el peor 5 % con notación científica", (p: readonly Record<string, unknown>[]) => p.map((x, i) => (i === 0 ? { ...x, p5: "-3.1e2" } : x))],
    ["el peor 5 % con 1 decimal", (p: readonly Record<string, unknown>[]) => p.map((x, i) => (i === 0 ? { ...x, p5: "-310.5" } : x))],
    ["el peor 5 % «NaN»", (p: readonly Record<string, unknown>[]) => p.map((x, i) => (i === 0 ? { ...x, p5: "NaN" } : x))],
    ["el peor 5 % «Infinity»", (p: readonly Record<string, unknown>[]) => p.map((x, i) => (i === 0 ? { ...x, p5: "Infinity" } : x))],
    ["el peor 5 % con coma decimal", (p: readonly Record<string, unknown>[]) => p.map((x, i) => (i === 0 ? { ...x, p5: "-310,50" } : x))],
    ["el peor 5 % vacío", (p: readonly Record<string, unknown>[]) => p.map((x, i) => (i === 0 ? { ...x, p5: "" } : x))],
    ["el peor 5 % como número", (p: readonly Record<string, unknown>[]) => p.map((x, i) => (i === 0 ? { ...x, p5: -310.5 } : x))],
  ])("%s", (_nombre, cambia) => {
    rechaza(plazosCon(cambia));
  });

  it.each([
    ["sin `lado`", { referencia: "1.00", plazos: VALOR_ESCENARIOS_FICTICIO.plazos }],
    ["sin `referencia`", { lado: "COMPRA", plazos: VALOR_ESCENARIOS_FICTICIO.plazos }],
    ["sin `plazos`", { lado: "COMPRA", referencia: "1.00" }],
    ["una clave de más (`p50` a nivel del valor)", { ...VALOR_ESCENARIOS_FICTICIO, p50: "1.00" }],
    ["un lado que no es COMPRA ni VENTA", { ...VALOR_ESCENARIOS_FICTICIO, lado: "COMPRAR" }],
    ["el lado en minúsculas", { ...VALOR_ESCENARIOS_FICTICIO, lado: "compra" }],
    ["la referencia con 1 decimal", { ...VALOR_ESCENARIOS_FICTICIO, referencia: "2207.0" }],
    ["la referencia con notación científica", { ...VALOR_ESCENARIOS_FICTICIO, referencia: "2.207e3" }],
    ["la referencia como número", { ...VALOR_ESCENARIOS_FICTICIO, referencia: 2207 }],
    ["los plazos como objeto", { ...VALOR_ESCENARIOS_FICTICIO, plazos: { 1: VALOR_ESCENARIOS_FICTICIO.plazos[0] } }],
    ["los plazos como texto", { ...VALOR_ESCENARIOS_FICTICIO, plazos: "[]" }],
  ])("el valor %s", (_nombre, valor) => {
    rechaza(con8(valor));
  });

  it("CONTROL: el valor ficticio base sí se copia (los rechazos de arriba son por lo que dicen)", () => {
    expect(() => acepta(LISTA_V7_FICTICIA)).not.toThrow();
  });
});

describe("la 8 SIN_DATO: cada motivo de su lista y solo esos", () => {
  it("la lista de motivos de la 8 son los cinco (y `MOTIVOS_SIN_DATO` la trae así)", () => {
    expect([...MOTIVOS_SIN_DATO.escenarios]).toEqual(["HISTORIA_INSUFICIENTE", "SIN_CIERRES", "OCUPADO", "TARIFA", "NO_CALCULADA"]);
  });
  it.each(["HISTORIA_INSUFICIENTE", "SIN_CIERRES", "OCUPADO", "TARIFA", "NO_CALCULADA"])("SIN_DATO «%s» se copia, sin valor ni umbral", (motivo) => {
    const s = acepta(sustituyendo8(lineaEscenariosSinDato(motivo)));
    expect(s.lista[7]).toEqual({ clave: "escenarios", estado: "SIN_DATO", valor: null, umbral: null, motivoSinDato: motivo });
    expect(s.lista).toHaveLength(8);
  });
  it.each(["SIN_UMBRALES", "LIMITES_DE_BANDA", "SIN_DECRETO", "EVENTO_EN_VENTANA", "COSTO", "CANTIDAD_SOBRE_LO_TENIDO", "AJUSTE_NO_CIERRA", "TARIFA_INVIABLE", "PUNTAS_NO_ESCRITAS", "inventado", "", null, 7])("SIN_DATO con el motivo %j (de otra señal o inventado) se rechaza", (motivo) => {
    rechaza(sustituyendo8(lineaEscenariosSinDato(motivo as string)));
  });
  it("SIN_DATO con valor se rechaza; SIN_DATO con umbral se rechaza", () => {
    rechaza(sustituyendo8({ ...lineaEscenariosSinDato("OCUPADO"), valor: VALOR_ESCENARIOS_FICTICIO }));
    rechaza(sustituyendo8({ ...lineaEscenariosSinDato("OCUPADO"), umbral: { valor: "1", unidad: "%" } }));
  });
  it("`OCUPADO` y `NO_CALCULADA` NO son motivos de ninguna otra señal en ninguna versión (fuera de la 8 solo existen para ella, en la lista v3)", () => {
    for (const clave of ["dividendo", "comision", "no-perder", "ganancia-real", "historia", "tendencia", "puntas"]) {
      for (const version of ["senales-v1", "senales-v2", "senales-v3"]) {
        expect(motivosSinDatoDe(clave, version), `${clave} en ${version}`).not.toContain("OCUPADO");
        expect(motivosSinDatoDe(clave, version), `${clave} en ${version}`).not.toContain("NO_CALCULADA");
      }
    }
  });
  it("B6a · T4 · la garantía «OCUPADO y NO_CALCULADA solo en la v3» la da el ORDEN, no una lista de motivos: la 8 no está en el orden de la v1 ni de la v2, así que `motivosSinDatoDe` no le da ningún motivo allí (ni esos dos ni los demás)", () => {
    for (const version of ["senales-v1", "senales-v2"]) {
      expect(ordenDeSenales(version), version).not.toContain("escenarios");
      expect(motivosSinDatoDe("escenarios", version), version).toEqual([]);
      for (const motivo of ["OCUPADO", "NO_CALCULADA"]) {
        for (const clave of ["dividendo", "comision", "no-perder", "ganancia-real", "historia", "tendencia", "puntas", "escenarios"]) expect(motivosSinDatoDe(clave, version), `${clave} en ${version}`).not.toContain(motivo);
      }
    }
    expect(motivosSinDatoDe("escenarios", "senales-v3")).toEqual(expect.arrayContaining(["OCUPADO", "NO_CALCULADA"]));
  });
  it("B6a · T4 · el filtro `MOTIVOS_SOLO_V3` es solo el de LIMITES_DE_BANDA (la única señal de la v1 y la v2 con un motivo que nació en la v3): las puntas no lo traen en la v1 ni en la v2 y sí en la v3", () => {
    for (const version of ["senales-v1", "senales-v2"]) expect(motivosSinDatoDe("puntas", version), version).not.toContain("LIMITES_DE_BANDA");
    expect(motivosSinDatoDe("puntas", "senales-v3")).toContain("LIMITES_DE_BANDA");
    // y lo que SÍ traen las puntas en la v2 sigue ahí (el filtro no se come lo demás)
    expect(motivosSinDatoDe("puntas", "senales-v2")).toEqual(expect.arrayContaining(["PUNTAS_NO_ESCRITAS", "SIN_UMBRALES"]));
    expect(motivosSinDatoDe("puntas", "senales-v1")).not.toContain("SIN_UMBRALES");
  });
  it("`escenarios` no es señal de la v1 ni de la v2: sin motivos allí (cierra); en la v3, los cinco", () => {
    expect(motivosSinDatoDe("escenarios", "senales-v1")).toEqual([]);
    expect(motivosSinDatoDe("escenarios", "senales-v2")).toEqual([]);
    expect(motivosSinDatoDe("escenarios", "senales-v3")).toEqual(["HISTORIA_INSUFICIENTE", "SIN_CIERRES", "OCUPADO", "TARIFA", "NO_CALCULADA"]);
    expect(motivosSinDatoDe("escenarios", "senales-v4")).toEqual([]);
  });
  it("OCUPADO y NO_CALCULADA puestos en una señal de la v3 que no es la 8 se rechazan (el motivo es de la clave)", () => {
    for (const motivo of ["OCUPADO", "NO_CALCULADA"]) {
      const lista = LISTA_V7_FICTICIA.map((l) => (l.clave === "tendencia" ? { clave: "tendencia", estado: "SIN_DATO", valor: null, umbral: null, motivoSinDato: motivo } : l));
      rechaza(lista);
    }
  });
});

describe("la forma del valor (la tabla que usa el DTO y la lectura)", () => {
  it("`valorCumpleForma('escenarios', …)`: el ficticio vale; p50/p95 o 3 plazos no", () => {
    expect(valorCumpleForma("escenarios", VALOR_ESCENARIOS_FICTICIO)).toBe(true);
    expect(valorCumpleForma("escenarios", { ...VALOR_ESCENARIOS_FICTICIO, plazos: VALOR_ESCENARIOS_FICTICIO.plazos.slice(0, 3) })).toBe(false);
    expect(valorCumpleForma("escenarios", { ...VALOR_ESCENARIOS_FICTICIO, plazos: VALOR_ESCENARIOS_FICTICIO.plazos.map((p) => (p.estado === "OK" ? { ...p, p50: "1.00" } : p)) })).toBe(false);
    expect(valorCumpleForma("escenarios", null)).toBe(false);
    expect(valorCumpleForma("escenarios", [])).toBe(false);
  });
  const mini = (meses: number, cierres: number, minimo: number) => ({ meses, estado: "INSUFICIENTE", motivo: "HISTORIA_INSUFICIENTE", cierres, minimo });
  const ok = (meses: number) => ({ meses, estado: "OK", probabilidadPct: "50.00", p5: "-1.00" });
  it("B6a · T2 · el DTO acepta la 8 con el 12 meses INSUFICIENTE con el mínimo que le toca (500) y con cualquier mínimo entero positivo coherente; 6 y 12 INSUFICIENTE valen si comparten `cierres`", () => {
    expect(() => acepta(con8({ lado: "COMPRA", referencia: "1.00", plazos: [ok(1), ok(3), ok(6), mini(12, 499, 500)] }))).not.toThrow();
    expect(() => acepta(con8({ lado: "VENTA", referencia: "1.00", plazos: [ok(1), ok(3), mini(6, 300, 400), mini(12, 300, 500)] }))).not.toThrow();
  });
  it("B6a · T2 · el plazo de 3 meses INSUFICIENTE se rechaza aunque los demás den dato o sean INSUFICIENTE con su mínimo (la señal entera sería SIN_DATO)", () => {
    rechaza(con8({ lado: "COMPRA", referencia: "1.00", plazos: [ok(1), mini(3, 249, 250), ok(6), ok(12)] }));
    rechaza(con8({ lado: "COMPRA", referencia: "1.00", plazos: [mini(1, 249, 250), mini(3, 249, 250), mini(6, 249, 250), mini(12, 249, 500)] }));
    rechaza(con8({ lado: "VENTA", referencia: "1.00", plazos: [ok(1), mini(3, 249, 250), mini(6, 249, 250), mini(12, 249, 500)] }));
  });
  it("B6a · T2 · todos los INSUFICIENTE comparten `cierres` (son los de la misma serie): con valores distintos se rechaza; con el mismo, vale", () => {
    rechaza(con8({ lado: "COMPRA", referencia: "1.00", plazos: [ok(1), ok(3), mini(6, 300, 400), mini(12, 299, 500)] }));
    rechaza(con8({ lado: "COMPRA", referencia: "1.00", plazos: [ok(1), ok(3), mini(6, 299, 400), mini(12, 300, 500)] }));
    expect(() => acepta(con8({ lado: "COMPRA", referencia: "1.00", plazos: [ok(1), ok(3), mini(6, 299, 400), mini(12, 299, 500)] }))).not.toThrow();
  });
  it("la lista de líneas con la 8 sin dato por completo (como sale sin cierres) se copia con las otras siete intactas", () => {
    const base = acepta(LISTA_V7_FICTICIA);
    const sin = acepta(sustituyendo8(lineaEscenariosSinDato("SIN_CIERRES")));
    expect(JSON.stringify(sin.lista.slice(0, 7))).toBe(JSON.stringify(base.lista.slice(0, 7)));
  });
  it("`a8Lineas` (la ayuda de las pruebas) lleva 6 líneas a 8 con la 8 al final", () => {
    const seis = LISTA_V7_FICTICIA.filter((l) => l.clave !== "historia" && l.clave !== "escenarios");
    expect(a8Lineas(seis).map((l) => l.clave)).toEqual([...ORDEN_SENALES_V3]);
  });
});
