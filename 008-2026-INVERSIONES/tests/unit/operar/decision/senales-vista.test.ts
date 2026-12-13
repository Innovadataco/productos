// E2' · B1 · la vista PURA de las señales del dueño (D-039 fase 2): las cifras de la zona salen de las señales (P8: «Paga» con la sola tarifa de compra), el
// detalle lleva una línea por señal en el orden 1, 2, 3, 4, 6, 7, y D5 retira del detalle «equilibrio», «dividendo» y la punta. Rojo primero: hoy no existe
// `vista-senales.ts` ni `textos-senales.ts`, y `aVistaDecision` ignora las señales. Datos inventados (FICTA, 2027).
// Contrato que fija esta prueba (lo confirma el verde): `aVistaDecision(r, senales)` con `senales: SenalesDueno | null`; `aVistaSenales(senales)` da
// `{ lineas: LineaSenal[], principal: string | null, sinDato: string | null } | null` (principal = línea de la vista principal, solo nombres; sinDato = la del final del detalle, con motivos) (null = las señales se degradaron); `LineaSenal = { clave, estado, texto, informativa, noVerificados? }`.
import { describe, expect, it } from "vitest";
import { aVistaDecision, ORDEN_SECCIONES } from "@/app/operar/decision/vista";
import { aVistaSenales } from "@/app/operar/decision/vista-senales";
import { tarifaSimple } from "../tarifa/apoyo/tarifa.ficticio";
import type { Punta } from "@/operar/decision/punta";
import { compra, D, venta } from "./apoyo/calculos.ficticio";
import {
  comision, conSenal, dividendoCop, dividendoUsd, gananciaCompra, gananciaVenta, informativa, LISTA_COMPRA, LISTA_VENTA, noPerder, puntas, senalesDueno, sinDato, tendencia,
} from "./apoyo/senales.ficticio";

const lineaDe = (v: ReturnType<typeof aVistaSenales>, clave: string) => v!.lineas.find((l) => l.clave === clave)!;
const cifraDe = (r: ReturnType<typeof aVistaDecision>, clave: string) => r.cifras.find((c) => c.clave === clave)?.texto;
/** Una compra con SOLO la tarifa de compra (la de venta no está cargada): el motor da SIN_TARIFA y hoy «Paga» sale «sin dato». */
const compraSoloTarifaDeCompra = () => compra({ tarifas: { COMPRA: tarifaSimple("COMPRA") } });
const LISTA_P8 = conSenal(LISTA_COMPRA, sinDato("no-perder", "TARIFA"));

describe("P8 · «Paga» sale de la señal 2, con la sola tarifa de compra", () => {
  it("señal 2 INFORMATIVA y señal 3 SIN_DATO por TARIFA: «Paga $ 48.250», su desglose y «Para no perder: sin dato»", () => {
    const r = compraSoloTarifaDeCompra();
    expect((r.equilibrio as { estado: string }).estado).toBe("SIN_TARIFA"); // control: el motor no puede dar «Paga» con una sola tarifa
    const v = aVistaDecision(r, senalesDueno(LISTA_P8));
    expect(cifraDe(v, "paga")).toBe("Paga $ 48.250");
    expect(cifraDe(v, "desglose")).toBe("orden $ 48.100 + comisión $ 150 (0,31 %)");
    expect(cifraDe(v, "no-perder")).toBe("Para no perder: sin dato");
  });
  it("«Paga» es la orden más la comisión de la señal 2: cambia con ella, no con el motor", () => {
    const v = aVistaDecision(compra(), senalesDueno(conSenal(LISTA_COMPRA, informativa("comision", { total: "300.0000", pct: "0.62370062" }))));
    expect(cifraDe(v, "paga")).toBe("Paga $ 48.400");
    expect(cifraDe(v, "desglose")).toBe("orden $ 48.100 + comisión $ 300 (0,62 %)");
  });
  it("sin la señal 2 (SIN_DATO por TARIFA) no hay «Paga» ni desglose, aunque el motor tenga las dos tarifas", () => {
    const v = aVistaDecision(compra(), senalesDueno(conSenal(LISTA_COMPRA, sinDato("comision", "TARIFA"))));
    expect(cifraDe(v, "paga")).toBe("Paga: sin dato");
    expect(cifraDe(v, "desglose")).toBeUndefined();
  });
  it("«Recibe» sale de la señal 2: la orden menos su comisión", () => {
    const v = aVistaDecision(venta(), senalesDueno(LISTA_VENTA));
    expect(cifraDe(v, "recibe")).toBe("Recibe $ 47.950");
    const sin = aVistaDecision(venta(), senalesDueno(conSenal(LISTA_VENTA, sinDato("comision", "TARIFA"))));
    expect(cifraDe(sin, "recibe")).toBe("Recibe: sin dato");
  });
  it("«Ganancia real» sale de la señal 4 (costo promedio), no de la ganancia por lotes del motor", () => {
    const v = aVistaDecision(venta(), senalesDueno(LISTA_VENTA));
    expect(cifraDe(v, "ganancia")).toBe("Ganancia real $ 8.750 frente a su costo, ya con comisiones");
    // control: con una ganancia negativa en la señal, la línea dice «Pérdida real» con el valor absoluto de la señal
    const perdida = informativa("ganancia-real", { aplica: true, recibeNeto: "47950", costoPromedio: "1290.5", costoDeLoVendido: "48950", ganancia: "-1000" });
    expect(cifraDe(aVistaDecision(venta(), senalesDueno(conSenal(LISTA_VENTA, perdida))), "ganancia")).toBe("Pérdida real $ 1.000 frente a su costo, ya con comisiones");
    const sin = aVistaDecision(venta(), senalesDueno(conSenal(LISTA_VENTA, sinDato("ganancia-real", "COSTO"))));
    expect(cifraDe(sin, "ganancia")).toBe("Ganancia real: sin dato");
  });
  it("si las señales se degradaron (null), la zona dice «sin dato» y no inventa cifras con el motor", () => {
    const c = aVistaDecision(compra(), null);
    expect(cifraDe(c, "paga")).toBe("Paga: sin dato");
    expect(cifraDe(c, "desglose")).toBeUndefined();
    expect(cifraDe(c, "no-perder")).toBe("Para no perder: sin dato");
    const v = aVistaDecision(venta(), null);
    expect(cifraDe(v, "recibe")).toBe("Recibe: sin dato");
    expect(cifraDe(v, "ganancia")).toBe("Ganancia real: sin dato");
  });
});

describe("«Ver detalle» · una línea por señal, en el orden 1, 2, 3, 4, 6, 7", () => {
  it("el orden es fijo aunque la lista llegue desordenada, y cada línea trae su clave y su estado", () => {
    const desordenada = [...LISTA_VENTA].reverse();
    const v = aVistaSenales(senalesDueno(desordenada));
    expect(v!.lineas.map((l) => l.clave)).toEqual(["dividendo", "comision", "no-perder", "ganancia-real", "tendencia", "puntas"]);
    expect(v!.lineas.map((l) => l.estado)).toEqual(Array(6).fill("INFORMATIVA"));
  });
  it("las 1, 2 y 7 van sin «Informativa» y sin texto de umbral; las 3, 4 y 6 son informativas", () => {
    const v = aVistaSenales(senalesDueno(LISTA_VENTA));
    expect(v!.lineas.map((l) => [l.clave, l.informativa])).toEqual([
      ["dividendo", false], ["comision", false], ["no-perder", true], ["ganancia-real", true], ["tendencia", true], ["puntas", false],
    ]);
    for (const clave of ["dividendo", "comision", "puntas"]) expect(lineaDe(v, clave).texto).not.toMatch(/informativa|umbral|avisa sobre/i);
  });
  it("señal 1, venta: «Dividendo: fecha ex 17-jun-2027, en 8 días; pago 24-jun-2027 …» y «Si vende antes de la fecha ex, no lo recibe.» (nunca «lo pierde»)", () => {
    const t = lineaDe(aVistaSenales(senalesDueno(LISTA_VENTA)), "dividendo").texto;
    expect(t).toMatch(/^Dividendo: fecha ex 17-jun-2027, en 8 días; pago 24-jun-2027\. \$ 420 por acción, \$ 15\.540 por sus 37\. /);
    expect(t).toContain("Si vende antes de la fecha ex, no lo recibe.");
    expect(t).not.toMatch(/pierde/i);
  });
  it("señal 1, compra: «Dividendo: fecha ex 17-jun-2027, en 8 días; pago 24-jun-2027 …» y «Si compra antes de la fecha ex, lo recibe.»", () => {
    const t = lineaDe(aVistaSenales(senalesDueno(LISTA_COMPRA)), "dividendo").texto;
    expect(t).toMatch(/^Dividendo: fecha ex 17-jun-2027, en 8 días; pago 24-jun-2027\. \$ 420 por acción, \$ 15\.540 por sus 37\. /);
    expect(t).toContain("Si compra antes de la fecha ex, lo recibe.");
    expect(t).not.toContain("no lo recibe");
  });
  it("señal 1 en dólares: el monto va en su moneda, sin convertir", () => {
    const t = lineaDe(aVistaSenales(senalesDueno(conSenal(LISTA_VENTA, dividendoUsd()))), "dividendo").texto;
    expect(t).toContain("US$ 0,20 por acción");
    expect(t).not.toMatch(/(^|[^S])\$ \d/); // ningún «$ » que no sea el de «US$ »
  });
  it("señal 2: «Comisión (tarifa de Trii): $ 150, 0,31 % de la orden»", () => {
    expect(lineaDe(aVistaSenales(senalesDueno()), "comision").texto).toBe("Comisión (tarifa de Trii): $ 150, 0,31 % de la orden");
  });
  it("señal 3: «Para no perder: vender sobre $ 1.303 (+0,2 %)»", () => {
    expect(lineaDe(aVistaSenales(senalesDueno()), "no-perder").texto).toBe("Para no perder: vender sobre $ 1.303 (+0,2 %)");
  });
  it("señal 4, venta: la ganancia real con el costo promedio; en una compra, «no aplica»", () => {
    const venta4 = lineaDe(aVistaSenales(senalesDueno(LISTA_VENTA)), "ganancia-real").texto;
    expect(venta4).toMatch(/Ganancia real \$ 8\.750/);
    expect(venta4).toMatch(/costo promedio \$ 1\.290,5/);
    expect(lineaDe(aVistaSenales(senalesDueno(LISTA_COMPRA)), "ganancia-real").texto).toMatch(/no aplica/i);
    expect(lineaDe(aVistaSenales(senalesDueno(conSenal(LISTA_COMPRA, gananciaCompra()))), "ganancia-real").texto).not.toMatch(/\$/);
  });
  it("señal 6: «la media de 50 cierres está 2,5 % sobre la de 200 · volatilidad del mes 6,1 %»; con la media bajo la otra, «bajo»", () => {
    expect(lineaDe(aVistaSenales(senalesDueno()), "tendencia").texto).toMatch(/^Tendencia: la media de 50 cierres está 2,5 % sobre la de 200 · volatilidad del mes 6,1 %/);
    expect(lineaDe(aVistaSenales(senalesDueno(conSenal(LISTA_COMPRA, tendencia("-1.2")))), "tendencia").texto).toMatch(/^Tendencia: la media de 50 cierres está 1,2 % bajo la de 200 · /);
  });
  it("señal 7: «Puntas: compra $ 1.295, venta $ 1.305, diferencia $ 10 (0,77 %)» (el % sobre el punto medio)", () => {
    expect(lineaDe(aVistaSenales(senalesDueno()), "puntas").texto).toBe("Puntas: compra $ 1.295, venta $ 1.305, diferencia $ 10 (0,77 %)");
  });
});

describe("la línea de cierres NO_VERIFICADO · solo dentro de la señal 6", () => {
  it("con valor y N > 0: «247 de los 250 cierres que usa la tendencia no están verificados», en la línea de la 6 y en ninguna otra", () => {
    const v = aVistaSenales(senalesDueno());
    expect(lineaDe(v, "tendencia").noVerificados).toBe("247 de los 250 cierres que usa la tendencia no están verificados");
    for (const l of v!.lineas.filter((x) => x.clave !== "tendencia")) expect(l.noVerificados).toBeUndefined();
  });
  it("con N = 0 no hay línea; con N = 1 sí (borde)", () => {
    expect(lineaDe(aVistaSenales(senalesDueno(LISTA_COMPRA, 0)), "tendencia").noVerificados).toBeUndefined();
    expect(lineaDe(aVistaSenales(senalesDueno(LISTA_COMPRA, 1)), "tendencia").noVerificados).toBe("1 de los 250 cierres que usa la tendencia no están verificados");
  });
  it("sin valor en la señal 6 (SIN_DATO) no hay línea, aunque N > 0", () => {
    const v = aVistaSenales(senalesDueno(conSenal(LISTA_COMPRA, sinDato("tendencia", "HISTORIA_INSUFICIENTE")), 247, 120));
    expect(lineaDe(v, "tendencia").noVerificados).toBeUndefined();
  });
  it("no aparece en la línea del escenario a 3 meses (control: la probabilidad de hoy no lleva la marca)", () => {
    const v = aVistaDecision(compra(), senalesDueno());
    expect(v.cifras.map((c) => c.texto).join(" | ")).not.toMatch(/verificad/i);
    for (const s of v.secciones) expect(s.filas.map((f) => f.texto).join(" | ")).not.toMatch(/verificad/i);
  });
});

describe("los SIN_DATO van en una línea al final, con su motivo", () => {
  it("«Sin dato: puntas, no las escribió»", () => {
    const v = aVistaSenales(senalesDueno(conSenal(LISTA_COMPRA, sinDato("puntas", "PUNTAS_NO_ESCRITAS"))));
    expect(v!.sinDato).toBe("Sin dato: puntas, no las escribió");
    expect(lineaDe(v, "puntas").estado).toBe("SIN_DATO");
  });
  it("con varios, una sola línea con todos y cada uno con su motivo en palabras (no el código)", () => {
    const v = aVistaSenales(senalesDueno(conSenal(conSenal(LISTA_COMPRA, sinDato("puntas", "PUNTAS_NO_ESCRITAS")), sinDato("no-perder", "TARIFA"))));
    expect(v!.sinDato).toMatch(/^Sin dato: /);
    expect(v!.sinDato).toContain("puntas, no las escribió");
    expect(v!.sinDato).toMatch(/para no perder, \S/);
    expect(v!.sinDato).not.toMatch(/[A-Z]{4,}/); // ni PUNTAS_NO_ESCRITAS ni TARIFA
  });
  it("con el libro cruzado (COMPRA_MAYOR_QUE_VENTA) dice que las puntas se ignoraron", () => {
    const v = aVistaSenales(senalesDueno(conSenal(LISTA_COMPRA, sinDato("puntas", "COMPRA_MAYOR_QUE_VENTA"))));
    expect(v!.sinDato).toMatch(/^Sin dato: puntas, .*ignora/);
  });
  it("sin ningún SIN_DATO no hay línea", () => {
    expect(aVistaSenales(senalesDueno())!.sinDato).toBeNull();
  });
});

describe("la línea principal (corrección de Fábrica a D3, 10:24)", () => {
  it("`principal` lista solo los nombres de las señales sin dato, en el orden de las señales; sin ninguna, null", () => {
    const v = aVistaSenales(senalesDueno(conSenal(conSenal(LISTA_COMPRA, sinDato("puntas", "PUNTAS_NO_ESCRITAS")), sinDato("no-perder", "TARIFA"))));
    expect(v!.principal).toBe("Sin dato: para no perder, puntas");
    expect(aVistaSenales(senalesDueno())!.principal).toBeNull();
  });
  it("nunca dice «Sin avisos»", () => {
    for (const l of [LISTA_COMPRA, conSenal(LISTA_COMPRA, sinDato("puntas", "PUNTAS_NO_ESCRITAS"))]) {
      const v = aVistaSenales(senalesDueno(l))!;
      expect(`${v.principal ?? ""} ${v.sinDato ?? ""} ${v.lineas.map((x) => x.texto).join(" ")}`).not.toMatch(/sin avisos/i);
    }
  });
});

describe("D9 · si las señales se degradan, una sola línea «sin dato»", () => {
  it("`aVistaSenales(null)` es null: la pantalla pone una única línea, no seis", () => {
    expect(aVistaSenales(null)).toBeNull();
  });
});

describe("D5 · el detalle del dueño ya no trae «equilibrio», «dividendo» ni la punta", () => {
  const PUNTA: Punta = { compra: D("1295"), venta: D("1305"), hora: "10:35" };
  it("las secciones de la vista son solo la probabilidad", () => {
    const r = compra();
    for (const v of [aVistaDecision(r, senalesDueno()), aVistaDecision(venta(), senalesDueno(LISTA_VENTA))]) {
      expect(v.secciones.map((s) => s.clave)).toEqual(["probabilidad"]);
    }
    expect(ORDEN_SECCIONES).toEqual(["probabilidad", "dividendo"]); // «dividendo» solo con filas de «por cobrar» (Líder, 11:09)
  });
  it("con una punta escrita tampoco hay bloque S-PUNTA (la señal 7 la reemplaza)", () => {
    const r = compra({ punta: PUNTA });
    expect(r.punta).toBeDefined(); // control: el motor sí calcula la punta; lo que se retira es su bloque
    const v = aVistaDecision(r, senalesDueno());
    expect("punta" in v).toBe(false);
  });
});

describe("D5 · «Dividendo por cobrar» se queda: la sección «dividendo» solo con filas de «por cobrar»", () => {
  const conCobro = (extra: Record<string, unknown> = {}) => ({
    ...compra(),
    dividendoPorCobrar: [{ fechaEx: "2027-06-16", fechaPago: "2027-06-23", valorPorAccion: "37", cobra: "CUMPLE", bruto: "92.5", brutoPorVerificar: null, ...extra }],
  }) as ReturnType<typeof compra>;
  it("sin dividendo por cobrar, no hay sección «dividendo»", () => {
    expect(aVistaDecision(compra(), senalesDueno()).secciones.map((s) => s.clave)).toEqual(["probabilidad"]);
  });
  it("con una fila que cobra, la sección «dividendo» trae solo esas filas, sin fecha ex ni equilibrio", () => {
    const v = aVistaDecision(conCobro(), senalesDueno());
    expect(v.secciones.map((s) => s.clave)).toEqual(["probabilidad", "dividendo"]);
    const d = v.secciones.find((s) => s.clave === "dividendo")!;
    expect(d.filas).toHaveLength(1);
    expect(d.filas[0]!.texto).toMatch(/^Dividendo por cobrar: \$ 92,5 brutos el .*; lo recibe aun si vende$/);
    expect(JSON.stringify(d)).not.toMatch(/Fecha ex|Equilibrio|Pierde/);
  });
  it("con una parte por verificar, suma la fila de «por verificar»; si no cobra ni hay cota, la sección no sale", () => {
    const dos = aVistaDecision(conCobro({ brutoPorVerificar: "10" }), senalesDueno()).secciones.find((s) => s.clave === "dividendo")!;
    expect(dos.filas).toHaveLength(2);
    expect(dos.filas[1]!.texto).toMatch(/por verificar si lo cobra/);
    expect(aVistaDecision(conCobro({ cobra: "NO_CUMPLE", bruto: null }), senalesDueno()).secciones.map((s) => s.clave)).toEqual(["probabilidad"]);
  });
});

describe("#13 · una señal ausente de la lista nunca se omite en silencio", () => {
  const sin = (clave: string) => senalesDueno(LISTA_COMPRA.filter((l) => l.clave !== clave));
  it("con una lista de 5 (sin la tendencia), la sexta sale «Sin dato» con el motivo desconocido, en su sitio del orden", () => {
    const v = aVistaSenales(sin("tendencia"))!;
    expect(v.lineas.map((l) => l.clave)).toEqual(["dividendo", "comision", "no-perder", "ganancia-real", "tendencia", "puntas"]);
    const t = v.lineas.find((l) => l.clave === "tendencia")!;
    expect(t.estado).toBe("SIN_DATO");
    expect(v.principal).toBe("Sin dato: tendencia");
    expect(v.sinDato).toContain("tendencia, sin motivo registrado");
  });
  it("cada una de las seis, ausente, sale como sin dato; control: con las seis completas no hay «sin motivo registrado»", () => {
    for (const c of ["dividendo", "comision", "no-perder", "ganancia-real", "tendencia", "puntas"]) expect(aVistaSenales(sin(c))!.lineas.find((l) => l.clave === c)!.estado, c).toBe("SIN_DATO");
    expect(aVistaSenales(senalesDueno())!.sinDato ?? "").not.toContain("sin motivo registrado");
  });
});

describe("tendencia IGUAL y dividendo a 1 día", () => {
  it("la tendencia IGUAL dice «es igual a la de 200», sin «sobre» ni «bajo»", () => {
    const igual = informativa("tendencia", { tendencia: "IGUAL", media50: "1300", media200: "1300", diferenciaPct: "0", volatilidadMensualPct: "6.1" });
    const t = lineaDe(aVistaSenales(senalesDueno(conSenal(LISTA_COMPRA, igual))), "tendencia").texto;
    expect(t).toBe("Tendencia: la media de 50 cierres es igual a la de 200 · volatilidad del mes 6,1 %");
    expect(t).not.toMatch(/sobre|bajo/);
  });
  it("control: SUBE y BAJA siguen diciendo «sobre» y «bajo»", () => {
    expect(lineaDe(aVistaSenales(senalesDueno(LISTA_COMPRA)), "tendencia").texto).toMatch(/sobre la de 200/);
    expect(lineaDe(aVistaSenales(senalesDueno(conSenal(LISTA_COMPRA, tendencia("-2.5")))), "tendencia").texto).toMatch(/bajo la de 200/);
  });
  it("dividendo a 1 día dice «1 día» (singular) y a 8 «8 días»", () => {
    const a1 = informativa("dividendo", { fechaEx: "2027-06-10", dias: 1, fechaPago: "2027-06-17", valorPorAccion: "420", total: "15540", acciones: "37", antesDeLaEx: "LO_PIERDE_SI_VENDE_ANTES", moneda: "COP", cobra: "CUMPLE" });
    expect(lineaDe(aVistaSenales(senalesDueno(conSenal(LISTA_COMPRA, a1))), "dividendo").texto).toMatch(/^Dividendo: fecha ex 10-jun-2027, en 1 día; pago 17-jun-2027\. /);
    expect(lineaDe(aVistaSenales(senalesDueno(LISTA_COMPRA)), "dividendo").texto).toMatch(/^Dividendo: fecha ex 17-jun-2027, en 8 días; pago 24-jun-2027\. /);
  });
});
