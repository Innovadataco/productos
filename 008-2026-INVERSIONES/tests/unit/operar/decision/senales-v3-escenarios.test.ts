// E3b (b) · B5 · la señal 8 «escenarios» en la lista de «Ver detalle» (aVistaSenales): el texto aprobado por Fábrica Inv, letra por letra, en compra y venta; los plazos en orden 1, 3, 6, 12; el p5 con su signo en
// palabras (nunca «peor»/«mejor»); el plazo insuficiente con los cierres y el mínimo SALIDOS DEL VALOR; los cinco motivos de SIN_DATO, distintos entre sí y de cualquier otro estado; y la degradación de todo lo mal formado.
// Datos inventados (FICTICIA-*, 2027). Cada prueba tiene una mutación que la hace fallar (ver el reporte de B5).
import { describe, expect, it } from "vitest";
import { aVistaSenales, ORDEN_LINEAS, type VistaSenales } from "@/app/operar/decision/vista-senales";
import { TEXTOS_SENALES } from "@/app/operar/decision/textos-senales";
import { MINIMO_CIERRES_ESCENARIOS } from "@/operar/senales/minimo-cierres";
import { MOTIVOS_SIN_DATO } from "@/operar/senales/tipos";
import { conSenal, sinDato } from "./apoyo/senales.ficticio";
import {
  LISTA_V3_CON_TABLA, ochoCompra, ochoConValor, ochoSinDato, ochoVenta, plazoCorto, plazoOk, plazosIguales, puntasLimitesDeBanda, senalesConVersion, senalesDuenoV3, VALOR_OCHO_COMPRA, VALOR_OCHO_VENTA,
} from "./apoyo/senales-v3.ficticio";

type Obj = Record<string, unknown>;
const conOcho = (ocho: Obj) => senalesDuenoV3(conSenal(LISTA_V3_CON_TABLA, ocho));
const ver = (ocho: Obj): VistaSenales | null => aVistaSenales(conOcho(ocho));
const linea8 = (ocho: Obj) => ver(ocho)!.lineas.find((l) => l.clave === "escenarios")!;
const texto8 = (ocho: Obj): string => linea8(ocho).texto;
const valorCon = (cambios: Obj, base: Obj = VALOR_OCHO_COMPRA): Obj => ochoConValor({ ...base, ...cambios });

const COMPRA =
  "Escenarios: probabilidad de estar sobre $ 15.460 · 1 mes: 48 %; en el 5 % de los casos más bajos, pérdida de $ 21.300 · 3 meses: 52 %; en el 5 % de los casos más bajos, pérdida de $ 35.800 · 6 meses: 55 %; en el 5 % de los casos más bajos, ganancia de $ 4.100 · 12 meses: historia insuficiente (410 de 500 cierres)";
const VENTA =
  "Escenarios: probabilidad de recibir más que hoy ($ 2.421.100) · 1 mes: 45 %; en el 5 % de los casos más bajos, $ 90.400 menos que hoy · 3 meses: 47 %; en el 5 % de los casos más bajos, $ 70.200 menos que hoy · 6 meses: 49 %; en el 5 % de los casos más bajos, igual que hoy · 12 meses: 52 %; en el 5 % de los casos más bajos, $ 12.500 más que hoy";

describe("la 8 en «Ver detalle» · el texto aprobado, letra por letra", () => {
  it("COMPRA: probabilidad de estar sobre la referencia y el 5 % más bajo con su signo en palabras, 4 plazos en orden y 12 meses con su historia", () => {
    expect(texto8(ochoCompra())).toBe(COMPRA);
  });
  it("VENTA: probabilidad de recibir más que hoy; el 5 % más bajo «menos que hoy», «igual que hoy» o «más que hoy»", () => {
    expect(texto8(ochoVenta())).toBe(VENTA);
  });
  it("es la última línea de la lista (la octava), INFORMATIVA y con la palabra «Informativa» (informativa: true), sin aviso ni palabra en negrita", () => {
    const v = ver(ochoCompra())!;
    expect(v.lineas).toHaveLength(8);
    expect(v.lineas.map((l) => l.clave)).toEqual([...ORDEN_LINEAS]);
    expect(v.lineas[7]!.clave).toBe("escenarios");
    expect(v.lineas[7]).toMatchObject({ estado: "INFORMATIVA", informativa: true, aviso: false });
    expect(v.lineas[7]!.palabra).toBeUndefined();
    expect(v.avisos.map((a) => a.clave)).not.toContain("escenarios");
  });
  it("los plazos salen en el orden 1, 3, 6, 12 (los meses de la línea van en ese orden)", () => {
    const meses = [...texto8(ochoCompra()).matchAll(/ · (\d+) mes(?:es)?:/g)].map((m) => m[1]);
    expect(meses).toEqual(["1", "3", "6", "12"]);
  });
  it("el p5 en cero de una COMPRA se dice «sin ganancia ni pérdida»; positivo, «ganancia de»; negativo, «pérdida de» (sin el signo menos)", () => {
    const t = texto8(valorCon({ plazos: [plazoOk(1, "50.00", "0.00"), plazoOk(3, "50.00", "1250.50"), plazoOk(6, "50.00", "-1250.50"), plazoCorto(12, 300, 500)] }));
    expect(t).toContain("1 mes: 50 %; en el 5 % de los casos más bajos, sin ganancia ni pérdida · ");
    expect(t).toContain("3 meses: 50 %; en el 5 % de los casos más bajos, ganancia de $ 1.250,5 · ");
    expect(t).toContain("6 meses: 50 %; en el 5 % de los casos más bajos, pérdida de $ 1.250,5 · ");
    expect(t).not.toContain("−");
  });
  it("el p5 de una VENTA: positivo «$ X más que hoy», negativo «$ X menos que hoy», cero «igual que hoy»", () => {
    const t = texto8(valorCon({ plazos: [plazoOk(1, "50.00", "0.00"), plazoOk(3, "50.00", "300.00"), plazoOk(6, "50.00", "-300.00"), plazoOk(12, "50.00", "-0.40")] }, VALOR_OCHO_VENTA));
    expect(t).toContain("1 mes: 50 %; en el 5 % de los casos más bajos, igual que hoy · ");
    expect(t).toContain("3 meses: 50 %; en el 5 % de los casos más bajos, $ 300 más que hoy · ");
    expect(t).toContain("6 meses: 50 %; en el 5 % de los casos más bajos, $ 300 menos que hoy · ");
    expect(t).toContain("12 meses: 50 %; en el 5 % de los casos más bajos, $ 0,4 menos que hoy");
  });
  it("cada «5 % de los casos más bajos» lleva su signo en palabras (uno por plazo con dato: 3 en la compra, 4 en la venta) y nunca «peor» ni «mejor»", () => {
    const SIGNO = /en el 5 % de los casos más bajos, (pérdida de \$ [\d.,]+|ganancia de \$ [\d.,]+|sin ganancia ni pérdida|igual que hoy|\$ [\d.,]+ (más|menos) que hoy)/g;
    expect(texto8(ochoCompra()).match(SIGNO)).toHaveLength(3);
    expect(texto8(ochoCompra()).match(/en el 5 % de los casos más bajos/g)).toHaveLength(3);
    expect(texto8(ochoVenta()).match(SIGNO)).toHaveLength(4);
    expect(texto8(ochoVenta()).match(/en el 5 % de los casos más bajos/g)).toHaveLength(4);
    for (const ocho of [ochoCompra(), ochoVenta()]) expect(texto8(ocho)).not.toMatch(/\b(peor|mejor|va a|suba|baje|subirá|bajará)\b/i);
  });
  it("la referencia grande se escribe entera con puntos de mil, sin notación científica ni «e»", () => {
    const t = texto8(valorCon({ referencia: "123456789012.00" }));
    expect(t).toContain("probabilidad de estar sobre $ 123.456.789.012 ·");
    expect(t).not.toMatch(/\d[eE][+-]?\d/);
  });
  it("sin una referencia en centavos se dice con ellos: «2207.50» es «$ 2.207,5»", () => {
    expect(texto8(valorCon({ referencia: "2207.50" }))).toContain("estar sobre $ 2.207,5 ·");
  });
  it("nada de «—» en las líneas con dato", () => {
    for (const ocho of [ochoCompra(), ochoVenta()]) expect(texto8(ocho)).not.toContain("—");
  });
});

describe("la 8 · los porcentajes salen del texto Decimal, con un solo formateador (mitad hacia arriba exacta)", () => {
  const pct = (p: string): string => texto8(valorCon({ plazos: [plazoOk(1, p, "-1.00"), plazoOk(3, p, "-1.00"), plazoOk(6, p, "-1.00"), plazoCorto(12, 1, 500)] })).match(/1 mes: ([^;]+);/)![1]!;
  it.each([
    ["28.50", "29 %"],
    ["52.50", "53 %"],
    ["52.49", "52 %"],
    ["99.49", "99 %"],
    ["99.50", "más de 99 %"],
    ["100.00", "más de 99 %"],
    ["0.49", "menos de 1 %"],
    ["0.00", "menos de 1 %"],
    ["0.50", "1 %"],
    ["1.00", "1 %"],
    ["48.00", "48 %"],
  ])("%s se dice «%s»", (texto, dicho) => {
    expect(pct(texto)).toBe(dicho);
  });
  it("lo que el float redondearía mal: 0,285 es «29 %» (el float 28,499999… daría «28 %»)", () => {
    expect(pct("28.50")).toBe("29 %");
    expect(Math.round(0.285 * 100)).toBe(28); // control: el camino de float de hoy daba 28
  });
});

describe("la 8 · un plazo insuficiente dice los cierres y el mínimo que salen del VALOR (nunca constantes)", () => {
  it("12 meses con 410 de 500, con 1.234 de 5.000 (miles con punto) y con 499 de 500", () => {
    const con = (c: number, m: number) => texto8(valorCon({ plazos: [plazoOk(1, "48.00", "-1.00"), plazoOk(3, "52.00", "-1.00"), plazoOk(6, "55.00", "-1.00"), plazoCorto(12, c, m)] }));
    expect(con(410, 500)).toMatch(/ · 12 meses: historia insuficiente \(410 de 500 cierres\)$/);
    expect(con(1234, 5000)).toMatch(/ · 12 meses: historia insuficiente \(1\.234 de 5\.000 cierres\)$/);
    expect(con(499, 500)).toMatch(/\(499 de 500 cierres\)$/);
    expect(con(0, 321)).toMatch(/\(0 de 321 cierres\)$/);
  });
  it("cualquier plazo puede ser el insuficiente, sin cifras de probabilidad ni de p5 en él", () => {
    const t = texto8(valorCon({ plazos: [plazoCorto(1, 100, 250), plazoOk(3, "52.00", "-1.00"), plazoOk(6, "55.00", "-1.00"), plazoCorto(12, 100, 500)] }));
    // B6a · T2 · todos los INSUFICIENTE comparten los `cierres` de la misma serie (100); cada uno trae su mínimo.
    expect(t).toContain("estar sobre $ 15.460 · 1 mes: historia insuficiente (100 de 250 cierres) · 3 meses: 52 %");
    expect(t).toMatch(/ · 12 meses: historia insuficiente \(100 de 500 cierres\)$/);
  });
});

describe("la 8 en SIN_DATO · el nombre, el motivo y la lista de nombres", () => {
  const MOTIVOS = MOTIVOS_SIN_DATO.escenarios;
  const MINIMO_3 = MINIMO_CIERRES_ESCENARIOS[3];
  const ESPERADO: Readonly<Record<string, string>> = {
    HISTORIA_INSUFICIENTE: `historia insuficiente para 3 meses: menos de ${MINIMO_3} cierres`,
    SIN_CIERRES: "la especie no tiene cierres guardados",
    OCUPADO: "el cálculo estaba ocupado en ese momento",
    TARIFA: "sin precio de referencia para esta orden",
    NO_CALCULADA: "el cálculo con la historia falló en esta simulación",
  };
  const sinDatoDe = (motivo: string, lista: readonly Obj[] = LISTA_V3_CON_TABLA) => aVistaSenales(senalesDuenoV3(conSenal(lista, ochoSinDato(motivo))))!;
  it("control: son cinco motivos y esta prueba los cubre todos", () => {
    expect([...MOTIVOS].sort()).toEqual(Object.keys(ESPERADO).sort());
    expect(MINIMO_3).toBe(250);
  });
  it.each(MOTIVOS.map((m) => [m] as const))("%s: la línea del detalle dice «Escenarios: sin dato» y el final, «Sin dato: escenarios, <motivo>»", (motivo) => {
    const v = sinDatoDe(motivo);
    expect(v.lineas[7]).toMatchObject({ clave: "escenarios", estado: "SIN_DATO", texto: "Escenarios: sin dato", informativa: false, aviso: false });
    expect(v.sinDato).toBe(`Sin dato: escenarios, ${ESPERADO[motivo]}`);
  });
  it("los cinco motivos son distintos entre sí", () => {
    const textos = MOTIVOS.map((m) => sinDatoDe(m).sinDato);
    expect(new Set(textos).size).toBe(5);
  });
  it("y distintos de los demás estados: la 6 (historia insuficiente), la 5, un plazo insuficiente, el «ocupado» de la zona y la tarifa de las otras señales", () => {
    const motivosDe8 = MOTIVOS.map((m) => ESPERADO[m]!);
    const otros = [
      "historia insuficiente: menos de 250 cierres", // la 6
      "historia insuficiente: menos de 200 cierres en 365 días", // la 5
      "historia insuficiente (410 de 500 cierres)", // un plazo
      "El cálculo está ocupado: intente de nuevo en un momento.", // la zona
      TEXTOS_SENALES.FALTA_TARIFA_TRII, // la 2 y la 3
      TEXTOS_SENALES.FALTA_TARIFA_GANANCIA, // la 4
    ];
    for (const t of motivosDe8) expect(otros, t).not.toContain(t);
    expect(new Set([...motivosDe8, ...otros]).size).toBe(motivosDe8.length + otros.length);
  });
  it("el 250 sale de MINIMO_CIERRES_ESCENARIOS[3]: el texto del motivo lo dice con ese número", () => {
    expect(sinDatoDe("HISTORIA_INSUFICIENTE").sinDato).toContain(`menos de ${MINIMO_CIERRES_ESCENARIOS[3]} cierres`);
  });
  it("la HISTORIA_INSUFICIENTE y la TARIFA de las otras señales conservan su texto (la rama «escenarios» no las pisa)", () => {
    const v = aVistaSenales(senalesDuenoV3(conSenal(LISTA_V3_CON_TABLA, sinDato("comision", "TARIFA"))))!;
    expect(v.sinDato).toBe("Sin dato: comisión, falta la tarifa de Trii");
    const t = aVistaSenales(senalesDuenoV3(conSenal(LISTA_V3_CON_TABLA, sinDato("tendencia", "HISTORIA_INSUFICIENTE"))))!;
    expect(t.sinDato).toBe("Sin dato: tendencia, historia insuficiente: menos de 250 cierres");
  });
  it("la vista principal: «Sin avisos · sin dato: escenarios» con la tabla a la vista; con un aviso o sin tabla, «Sin dato: puntas, escenarios» (la 8 se suma a la lista de nombres)", () => {
    expect(sinDatoDe("OCUPADO").principal).toBe("Sin avisos · sin dato: escenarios");
    expect(sinDatoDe("OCUPADO").sinAvisos).toBe(true);
    const puntasSin = conSenal(LISTA_V3_CON_TABLA, sinDato("puntas", "PUNTAS_NO_ESCRITAS"));
    expect(sinDatoDe("OCUPADO", puntasSin).principal).toBe("Sin avisos · sin dato: puntas, escenarios");
    const sinTabla = LISTA_V3_CON_TABLA.map((l) => (["dividendo", "comision", "historia", "puntas"].includes(l.clave as string) ? sinDato(l.clave as string, "SIN_UMBRALES") : l));
    expect(sinDatoDe("OCUPADO", sinTabla).principal).toBe("Sin dato: dividendo, comisión, historia, puntas, escenarios");
    expect(sinDatoDe("OCUPADO", conSenal(LISTA_V3_CON_TABLA, puntasLimitesDeBanda())).sinDato).toMatch(/^Sin dato: puntas, límites de la banda, no son órdenes, escenarios, /);
  });
  it("con dato, la 8 no entra en la línea de sin dato ni la frena el resto", () => {
    const v = ver(ochoCompra())!;
    expect(v.sinDato).toBeNull();
    expect(v.principal).toBe("Sin avisos");
  });
});

describe("la 8 · lo mal formado degrada TODAS las señales (no lanza)", () => {
  const casos: readonly (readonly [string, Obj])[] = [
    ["p5 con notación científica", valorCon({ plazos: [plazoOk(1, "48.00", "1e3"), plazoOk(3, "52.00", "-1.00"), plazoOk(6, "55.00", "-1.00"), plazoCorto(12, 1, 500)] })],
    ["probabilidad sobre 100", valorCon({ plazos: [plazoOk(1, "100.01", "-1.00"), plazoOk(3, "52.00", "-1.00"), plazoOk(6, "55.00", "-1.00"), plazoCorto(12, 1, 500)] })],
    ["probabilidad sin los dos decimales", valorCon({ plazos: [plazoOk(1, "48", "-1.00"), plazoOk(3, "52.00", "-1.00"), plazoOk(6, "55.00", "-1.00"), plazoCorto(12, 1, 500)] })],
    ["plazos desordenados", valorCon({ plazos: [plazoOk(3, "52.00", "-1.00"), plazoOk(1, "48.00", "-1.00"), plazoOk(6, "55.00", "-1.00"), plazoCorto(12, 1, 500)] })],
    ["tres plazos", valorCon({ plazos: [plazoOk(1, "48.00", "-1.00"), plazoOk(3, "52.00", "-1.00"), plazoOk(6, "55.00", "-1.00")] })],
    ["lado que no existe", valorCon({ lado: "OTRO" })],
    ["un plazo con mediana (p50)", valorCon({ plazos: [{ ...plazoOk(1, "48.00", "-1.00"), p50: "1.00" }, plazoOk(3, "52.00", "-1.00"), plazoOk(6, "55.00", "-1.00"), plazoCorto(12, 1, 500)] })],
    ["referencia con exponente", valorCon({ referencia: "1.5e3" })],
    ["referencia sin decimales fijos", valorCon({ referencia: "15460" })],
    ["plazo insuficiente con los cierres sobre el mínimo", valorCon({ plazos: [plazoOk(1, "48.00", "-1.00"), plazoOk(3, "52.00", "-1.00"), plazoOk(6, "55.00", "-1.00"), plazoCorto(12, 600, 500)] })],
    ["una clave de más en el valor", { ...ochoCompra(), valor: { ...VALOR_OCHO_COMPRA, extra: "1" } }],
  ];
  it.each(casos.map(([n, v]) => [n, v] as const))("%s: degrada", (_n, ocho) => {
    const o = (ocho as Obj).clave === "escenarios" ? (ocho as Obj) : ochoConValor(ocho as Obj);
    expect(() => aVistaSenales(conOcho(o))).not.toThrow();
    expect(aVistaSenales(conOcho(o))).toBeNull();
  });
  it("control: el mismo valor bien escrito pasa", () => {
    expect(ver(ochoCompra())).not.toBeNull();
  });
  it("la 8 en una lista de la v2 o de la v1 degrada (no es de esa versión); una versión desconocida, también", () => {
    const lista = LISTA_V3_CON_TABLA;
    expect(aVistaSenales(senalesConVersion("senales-v2", lista))).toBeNull();
    expect(aVistaSenales(senalesConVersion("senales-v1", lista))).toBeNull();
    expect(aVistaSenales(senalesConVersion("senales-v9", lista))).toBeNull();
  });
  it("un SIN_DATO de la 8 con un motivo que no es suyo degrada", () => {
    expect(ver(ochoSinDato("PUNTAS_NO_ESCRITAS"))).toBeNull();
    expect(ver(ochoSinDato("SIN_DECRETO"))).toBeNull();
  });
  it("una 8 con estado de aviso o con umbral no existe (es sin umbral): degrada", () => {
    expect(ver({ ...ochoCompra(), estado: "AVISO", umbral: { valor: "1", unidad: "%" } })).toBeNull();
    expect(ver({ ...ochoCompra(), umbral: { valor: "1", unidad: "%" } })).toBeNull();
  });
});

describe("la 8 · plazosIguales (control de la ayuda)", () => {
  it("los cuatro plazos con la misma cifra salen en orden y sin repetir el plazo", () => {
    const t = texto8(valorCon({ plazos: plazosIguales("60.00", "-5.00") }));
    expect([...t.matchAll(/(\d+ mes(?:es)?): 60 %/g)].map((m) => m[1])).toEqual(["1 mes", "3 meses", "6 meses", "12 meses"]);
  });
});
