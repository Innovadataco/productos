// La vista de /dividendos (parámetro del horizonte y serialización): los textos del mockup aprobado con datos inventados y las funciones puras reales.
// El horizonte sale de `?h=6m|1a|2a`; un valor desconocido cae en 1 año. Cada chip dice «por verificar» cuando algo no cuadra y nada se descarta.
import { Prisma } from "@prisma/client";
import { describe, expect, it } from "vitest";
import type { EventoControlado } from "@/dividendos/controles";
import { HORIZONTES, horizonteDe } from "@/app/dividendos/parametros";
import { aVistaDividendos } from "@/app/dividendos/serializar";
import { resultadosFicticios } from "./apoyo/panel.ficticio";

describe("horizonteDe · ?h=6m|1a|2a", () => {
  it("los tres horizontes con sus meses y su texto", () => {
    expect(Object.entries(HORIZONTES).map(([k, v]) => [k, v.meses, v.texto])).toEqual([["6m", 6, "6 meses"], ["1a", 12, "1 año"], ["2a", 24, "2 años"]]);
  });

  it.each([["6m", "6m"], ["1a", "1a"], ["2a", "2a"], [["6m"], "6m"], [["2a", "6m"], "2a"]])("%j → %s", (valor, esperado) => {
    expect(horizonteDe(valor)).toBe(esperado);
  });

  it.each([[undefined], [null], [""], ["3a"], ["6M"], ["constructor"], ["__proto__"], ["toString"], [["x"]], [[]], [7], [{}]])("%j (desconocido) cae en 1 año", (valor) => {
    expect(horizonteDe(valor)).toBe("1a");
  });
});

describe("aVistaDividendos · las tarjetas y los diales", () => {
  const v = aVistaDividendos(resultadosFicticios());

  it("el corte, el neto acumulado y la rentabilidad del portafolio con su nota (neto ÷ costo)", () => {
    expect(v.corte).toBe("1-jul-2027");
    expect(v.netoAcumulado).toEqual({ titulo: "Neto acumulado del portafolio", valor: "$ 71.181", nota: "4 pagos de 3 especies, ya recibidos en los últimos 12 meses." });
    expect(v.rentabilidad).toEqual({ titulo: "Rentabilidad por dividendo del portafolio", valor: "0,44 %", nota: "$ 71.181 ÷ $ 16.100.000 de costo." });
  });

  it("un dial del portafolio (primero, con la marca del promedio) y uno por especie, con su valor real y su texto accesible", () => {
    expect(v.dials.items.map((d) => [d.titulo, d.valor, d.esPortafolio])).toEqual([["Portafolio", "0,44", true], ["FICTICIA-A", "0,44", false], ["FICTICIA-B", "0,47", false], ["FICTICIA-C", "0,40", false]]);
    expect(v.dials.items[0]!.aria).toBe("Rentabilidad por dividendo del portafolio: 0,44 por ciento, escala de 0 a 1 por ciento; informativo, sin umbral");
    expect(v.dials.items[2]!.aria).toBe("Rentabilidad por dividendo de FICTICIA-B: 0,47 por ciento, escala de 0 a 1 por ciento; informativo, sin umbral");
    expect(v.dials.items[0]!.geometria.marca).not.toBeNull();
    expect(v.dials.items.slice(1).every((d) => d.geometria.marca === null)).toBe(true);
  });

  it("la nota de los diales dice que no hay rojo ni umbral, la escala y el costo de cada especie", () => {
    expect(v.dials.nota).toContain("Escala neutra de 0 a 1 %: aquí no hay rojo, no es un riesgo.");
    expect(v.dials.nota).toContain("promedio de las especies (0,44 %)");
    expect(v.dials.nota).toContain("FICTICIA-A $ 8.000.000");
  });

  it("el detalle de lo pagado: por especie con pagos, último pago, neto y rentabilidad; y el pie del portafolio", () => {
    expect(v.pagado.filas.map((f) => [f.especie, f.pagos, f.ultimoPago, f.neto, f.rentabilidad])).toEqual([
      ["FICTICIA-A", "2", "29-mar-2027", "$ 35.181", "0,44 %"],
      ["FICTICIA-B", "1", "16-mar-2027", "$ 24.000", "0,47 %"],
      ["FICTICIA-C", "1", "5-jun-2027", "$ 12.000", "0,40 %"],
    ]);
    expect(v.pagado.pie).toEqual({ especie: "Portafolio", pagos: "4", ultimoPago: "", neto: "$ 71.181", rentabilidad: "$ 71.181 ÷ $ 16.100.000 = 0,44 %" });
  });

  it("el selector de horizonte son enlaces con ?h=, con el actual marcado", () => {
    expect(v.selector).toEqual([
      { clave: "6m", texto: "6 meses", href: "?h=6m", actual: false },
      { clave: "1a", texto: "1 año", href: "?h=1a", actual: true },
      { clave: "2a", texto: "2 años", href: "?h=2a", actual: false },
    ]);
  });
});

describe("aVistaDividendos · sin posiciones ni pagos", () => {
  it("sin datos dice que no hay, sin inventar ceros ni diales", () => {
    const base = resultadosFicticios();
    const cero = new Prisma.Decimal(0);
    const v = aVistaDividendos({ ...base, pagado: { porEspecie: [], netoTotal: cero, pagosTotal: 0 }, rentabilidades: { porEspecie: [], portafolio: { neto: cero, costo: cero, fraccion: null, pct: null, especies: 0, sinPosicion: 0 } }, controlados: [] });
    expect(v.dials.items).toEqual([]);
    expect(v.dials.vacio).toBe("Sin acciones con costo: no hay rentabilidad que medir.");
    expect(v.rentabilidad.valor).toBe("—");
    expect(v.pagado.vacio).toBe("Sin pagos de Trii en los últimos 12 meses.");
    expect(v.yahoo.vacio).toBe("Todavía no hay dividendos de Yahoo guardados: la captura corre una vez al día, de lunes a viernes, a las 18:00.");
  });
});

describe("aVistaDividendos · el historial de Yahoo (fuente no oficial)", () => {
  const v = aVistaDividendos(resultadosFicticios());
  const tarjeta = (especie: string, fecha: string) => v.yahoo.tarjetas.find((t) => t.especie === especie && t.fecha === fecha)!;

  it("una tarjeta por evento, la más reciente primero, con el valor por acción y la fecha del evento", () => {
    expect(v.yahoo.tarjetas.map((t) => [t.especie, t.fecha, t.valor])).toEqual([
      ["FICTICIA-C", "21-jun-2027", "$ 25"],
      ["FICTICIA-A", "15-mar-2027", "$ 44"],
      ["FICTICIA-B", "2-mar-2027", "$ 120"],
      ["FICTICIA-B", "2-mar-2027", "$ 120"],
      ["FICTICIA-A", "14-dic-2026", "$ 44"],
    ]);
  });

  it("lo que cuadra, con ✓ y en verde; la diferencia con lo cobrado con su signo y la pista de la retención; todo lo demás «por verificar»", () => {
    expect(tarjeta("FICTICIA-A", "15-mar-2027").chips).toEqual([{ texto: "✓ Cuadra con el decreto", tono: "ok" }, { texto: "✓ Cuadra con lo cobrado", tono: "ok" }]);
    expect(tarjeta("FICTICIA-A", "15-mar-2027").tono).toBe("ok");
    const a2 = tarjeta("FICTICIA-A", "14-dic-2026");
    expect(a2.chips).toEqual([{ texto: "! Diferencia con lo cobrado: −$ 19,40 (¿retención?) · por verificar", tono: "med" }]);
    expect(a2.tono).toBe("med");
  });

  it("el valor atípico frente al decreto dice cuánto dice el decreto; el posible duplicado, por verificar", () => {
    const c = tarjeta("FICTICIA-C", "21-jun-2027");
    expect(c.chips.map((x) => x.texto)).toEqual(["! Valor atípico frente al decreto · por verificar", "! Sin pago de Trii en los 45 días siguientes · por verificar"]);
    expect(c.notas).toEqual(["El decreto dice $ 15."]);
    const b = v.yahoo.tarjetas.filter((t) => t.especie === "FICTICIA-B");
    expect(b.every((t) => t.chips.some((x) => x.texto === "! Posible duplicado · por verificar"))).toBe(true);
  });

  it("la fuente es no oficial y los controles no descartan: el detalle trae tantas filas como eventos", () => {
    expect(v.yahoo.filas).toHaveLength(5);
    expect(v.yahoo.recortadas).toBeNull();
    expect(v.yahoo.filas[0]).toMatchObject({ especie: "FICTICIA-C", fecha: "21-jun-2027", valor: "$ 25" });
  });

  it("un valor que Yahoo cambió: «Yahoo cambió el valor: $ A → $ B · por verificar»", () => {
    const fila = (valor: string, traidoEn: string) => ({ instrumentoId: "id-a", instante: new Date("2027-03-15T14:30:00Z"), valor: new Prisma.Decimal(valor), traidoEn: new Date(traidoEn) });
    const v2 = aVistaDividendos(resultadosFicticios("1a", [fila("40", "2027-03-16T23:00:00Z"), fila("44", "2027-06-02T23:00:00Z")]));
    expect(v2.yahoo.tarjetas).toHaveLength(1);
    expect(v2.yahoo.tarjetas[0]!.chips.map((x) => x.texto)).toContain("! Yahoo cambió el valor: $ 40 → $ 44 · por verificar");
  });

  it("con más de 12 eventos, las tarjetas son las 12 más recientes, lo dice, y el detalle trae todos", () => {
    const base = resultadosFicticios();
    const modelo = base.controlados[0]!.evento;
    const controlados: EventoControlado[] = Array.from({ length: 15 }, (_, i) => ({
      evento: { ...modelo, id: `${modelo.id}-${i}`, instante: new Date(Date.UTC(2027, 0, 1 + i, 14)), dia: `2027-01-${String(1 + i).padStart(2, "0")}` },
      hallazgos: [],
    }));
    const v3 = aVistaDividendos({ ...base, controlados });
    expect(v3.yahoo.tarjetas).toHaveLength(12);
    expect(v3.yahoo.filas).toHaveLength(15);
    expect(v3.yahoo.tarjetas[0]!.fecha).toBe("15-ene-2027");
    expect(v3.yahoo.recortadas).toBe("Se muestran las 12 tarjetas más recientes; el detalle trae los 15 eventos.");
  });
});

describe("aVistaDividendos · la proyección", () => {
  it("a 1 año: total decretado + supuesto, con el corte y el último día; las barras de jul-2027 (decretado), dic-2027 (decretado) y mar-2028 (supuesto)", () => {
    const p = aVistaDividendos(resultadosFicticios("1a")).proyeccion;
    expect([p.clave, p.periodo, p.corte, p.hasta]).toEqual(["1a", "1 año", "1-jul-2027", "30-jun-2028"]);
    expect([p.total, p.decretadoTexto, p.supuestoTexto]).toEqual(["$ 51.800", "$ 34.200", "$ 17.600"]);
    expect(p.barras.map((b) => [b.geometria.etiqueta, b.totalTexto, b.geometria.segmentos.map((s) => s.serie)])).toEqual([
      ["jul-2027", "$ 15.000", ["lleno"]],
      ["dic-2027", "$ 19.200", ["lleno"]],
      ["mar-2028", "$ 17.600", ["rayado"]],
    ]);
    expect(p.filas.map((f) => [f.mes, f.especie, f.bruto, f.origen])).toEqual([
      ["jul-2027", "FICTICIA-C", "$ 15.000", "Decretado"],
      ["dic-2027", "FICTICIA-A", "$ 19.200", "Decretado"],
      ["mar-2028", "FICTICIA-A", "$ 17.600", "Supuesto"],
    ]);
    expect(p.aria).toBe("Proyección a 1 año, total $ 51.800: decretado $ 34.200 y supuesto $ 17.600; jul-2027 $ 15.000 decretado; dic-2027 $ 19.200 decretado; mar-2028 $ 17.600 supuesto");
    expect(p.vacia).toBe(false);
  });

  it("a 6 meses: todo decretado ($ 34.200); a 2 años: el último decreto de cada especie se repite año a año, también el de la que solo tiene uno", () => {
    const seis = aVistaDividendos(resultadosFicticios("6m")).proyeccion;
    expect([seis.total, seis.supuestoTexto, seis.hasta]).toEqual(["$ 34.200", "$ 0", "31-dic-2027"]);
    const dos = aVistaDividendos(resultadosFicticios("2a")).proyeccion;
    expect([dos.total, dos.decretadoTexto, dos.supuestoTexto]).toEqual(["$ 103.600", "$ 34.200", "$ 69.400"]);
    expect(dos.barras.map((b) => b.geometria.etiqueta)).toEqual(["jul-2027", "dic-2027", "mar-2028", "jul-2028", "dic-2028", "mar-2029"]);
  });

  it("sin pagos en el período: la proyección está vacía y lo dice (sin gráfica inventada)", () => {
    const base = resultadosFicticios("6m");
    const cero = new Prisma.Decimal(0);
    const v = aVistaDividendos({ ...base, proyeccion: { ...base.proyeccion, pagos: [], porMes: [], totalDecretado: cero, totalSupuesto: cero, total: cero } });
    expect(v.proyeccion.vacia).toBe(true);
    expect(v.proyeccion.aria).toBe("Proyección a 6 meses: sin pagos decretados ni supuestos en el período.");
  });

  it("las especies sin decreto anterior se dicen, sin supuesto (en los datos inventados, FICTICIA-B no tiene decretos)", () => {
    const base = resultadosFicticios("1a");
    expect(aVistaDividendos(base).proyeccion.sinDecretoAnterior).toBe("Sin decreto anterior (no tienen supuesto): FICTICIA-B.");
    expect(aVistaDividendos({ ...base, proyeccion: { ...base.proyeccion, sinDecretoAnterior: ["id-c", "id-b"] } }).proyeccion.sinDecretoAnterior).toBe("Sin decreto anterior (no tienen supuesto): FICTICIA-B, FICTICIA-C.");
    expect(aVistaDividendos({ ...base, proyeccion: { ...base.proyeccion, sinDecretoAnterior: [] } }).proyeccion.sinDecretoAnterior).toBeNull();
  });
});

describe("aVistaDividendos · avisos de la lectura", () => {
  it("los avisos de tope pasan a la vista tal cual; sin avisos, una lista vacía", () => {
    const base = resultadosFicticios("1a");
    expect(aVistaDividendos(base).avisos).toEqual([]);
    expect(aVistaDividendos({ ...base, avisos: ["Hay más de 3 filas de decretos: se muestran las primeras 3; el resultado puede estar incompleto."] }).avisos).toEqual(["Hay más de 3 filas de decretos: se muestran las primeras 3; el resultado puede estar incompleto."]);
  });
});

describe("aVistaDividendos · decretos en USD (DIV-USD): aparte, con su unidad y sin tocar ninguna cifra en pesos", () => {
  const usd = (c: Partial<NonNullable<ReturnType<typeof resultadosFicticios>["decretosEnUsd"]>[number]> = {}) => ({
    id: "usd-1", instrumentoId: "id-a", cuota: 1, valorPorAccionUsd: new Prisma.Decimal("0.2"), fechaAnuncio: new Date("2027-05-01T00:00:00Z"),
    fechaEx: new Date("2027-08-10T00:00:00Z"), fechaPago: new Date("2027-08-20T00:00:00Z"), ...c,
  });

  it("sin decretos en USD, el bloque no existe", () => {
    expect(aVistaDividendos(resultadosFicticios()).enUsd).toBeNull();
  });

  it("con decretos en USD, una lista con el valor «US$ 0,20», las fechas y la nota «en USD, no se convierte»", () => {
    const v = aVistaDividendos({ ...resultadosFicticios(), decretosEnUsd: [usd(), usd({ id: "usd-2", cuota: 2, valorPorAccionUsd: new Prisma.Decimal("0.123456"), fechaEx: new Date("2027-11-10T00:00:00Z"), fechaPago: new Date("2027-11-20T00:00:00Z") })] });
    expect(v.enUsd).not.toBeNull();
    expect(v.enUsd!.filas.map((f) => [f.clave, f.especie, f.cuota, f.valor, f.fechaEx, f.fechaPago])).toEqual([
      ["usd-1", "FICTICIA-A", "1", "US$ 0,20", "10-ago-2027", "20-ago-2027"],
      ["usd-2", "FICTICIA-A", "2", "US$ 0,123456", "10-nov-2027", "20-nov-2027"],
    ]);
    expect(v.enUsd!.nota).toContain("en USD, no se convierte");
    expect(v.enUsd!.nota).toMatch(/No entran/);
  });

  it("todo lo demás de la vista (tarjetas, diales, lo pagado, Yahoo y la proyección en pesos) es idéntico con y sin ellos", () => {
    const sin = aVistaDividendos(resultadosFicticios());
    const con = aVistaDividendos({ ...resultadosFicticios(), decretosEnUsd: [usd()] });
    const { enUsd: _a, ...restoSin } = sin;
    const { enUsd: _b, ...restoCon } = con;
    expect(restoCon).toEqual(restoSin);
  });
});
