// H10 · la vista de la hoja de vida (parte pura): del DatosEspecie y los cálculos a un objeto SERIALIZABLE (texto y números, sin Decimal,
// bigint ni Date) con lo que va a la vista, los renglones y los seis plegados. Datos inventados (FICTICIA-A, 2027).
import { describe, expect, it } from "vitest";
import { armarVistaHoja, referenciaDeLaHoja, type CalculoHoja } from "@/app/operar/hoja/vista";
import { dia } from "../../proyecciones/ficticio";
import { D, decretoHoja, proximo, proximoUsd, regla } from "./ficticio";
import { calculoDe, datosCerrada, datosCompletos, datosSinCierres, HOY, YAHOO } from "./apoyo-vista.ficticio";

const vista = (datos = datosCompletos(), yahoo: typeof YAHOO | null = YAHOO, calculo?: CalculoHoja) =>
  armarVistaHoja({ datos, yahoo, calculo: calculo ?? calculoDe(datos, yahoo) });

describe("la línea: acción · precio · hora · variación del día", () => {
  it("con el precio de Yahoo del día: el precio, su hora y la variación contra el último cierre anterior a hoy", () => {
    const l = vista().linea;
    expect(l.precio).toBe("$ 12,5");
    expect(l.cuando).toBe("15:30 · hoy");
    expect(l.variacion).toEqual({ texto: "▲ +4,2 %", tono: "gain", contra: "contra el cierre del 14-jun-2027" });
  });

  it("sin Yahoo: el último cierre CON SU FECHA, y la variación contra el cierre anterior", () => {
    const l = vista(datosCompletos(), null).linea;
    expect(l.precio).toBe("$ 12");
    expect(l.cuando).toBe("cierre del 14-jun-2027");
    expect(l.variacion).toEqual({ texto: "▲ +9,1 %", tono: "gain", contra: "contra el cierre del 11-jun-2027" });
  });

  it("un dato viejo de Yahoo lo dice, y una baja va en rojo con ▼ (el color no es la única señal)", () => {
    const baja = vista(datosCompletos(), { precio: D(9), hora: "10:05", viejo: true }).linea;
    expect(baja.viejo).toBe(true);
    expect(baja.variacion).toMatchObject({ texto: "▼ −25,0 %", tono: "loss" });
  });
});

describe("las dos cifras: resultado total (solo el monto) y costo promedio", () => {
  it("el resultado total es solo el monto, con signo y color; el costo promedio, por acción", () => {
    const c = vista().cifras;
    expect(c.resultado).toMatchObject({ valor: "+$ 339", tono: "gain" });
    expect(c.resultado.nota).not.toMatch(/%/);
    expect(c.costo).toMatchObject({ valor: "$ 10 sin comisiones · $ 10,07 con comisiones", tono: "neutro" });
    expect(c.costo.nota).toBe("por acción · 60 acciones");
  });
});

describe("estados", () => {
  it("normal: sin aviso", () => {
    expect(vista()).toMatchObject({ estado: "NORMAL", aviso: null });
  });

  it("sin posición: no hay costo promedio, y lo dice; el resultado total (lo realizado) sí sale", () => {
    const v = vista(datosCerrada());
    expect(v.estado).toBe("SIN_POSICION");
    expect(v.aviso).toBe("Sin posición: ya no tiene acciones de FICTICIA-A.");
    // H10-REV B1: un solo mensaje por motivo: el aviso ya dice «Sin posición», la nota de la cifra queda sin texto.
    expect(v.cifras.costo).toMatchObject({ valor: null, nota: "" });
    expect(v.cifras.resultado.valor).not.toBeNull();
  });

  it("H10-REV B1 · datos insuficientes: el aviso dice el motivo y las cifras sin valor quedan en «—» sin repetirlo", () => {
    const v = vista(datosSinCierres(), null);
    expect(v.aviso).toBe("Datos insuficientes: la acción no tiene cierres todavía.");
    for (const c of [v.cifras.resultado, v.cifras.costo]) {
      expect(c.valor === null ? c.nota : "").toBe("");
    }
    expect(v.cifras.resultado.valor).toBeNull();
  });

  it("H10-REV B1 · si el motivo de la cifra NO es el del aviso, su nota se queda (no se pierde ningún motivo)", () => {
    // El aviso es el del precio (sin cierres); la posición, además, está incompleta: ese otro motivo no lo dice el aviso.
    const v = vista({ ...datosSinCierres(), incompleta: true }, null);
    expect(v.aviso).toBe("Datos insuficientes: la acción no tiene cierres todavía.");
    const notas = [v.cifras.resultado, v.cifras.costo].filter((c) => c.valor === null).map((c) => c.nota);
    expect(notas).toContain("faltan movimientos por cargar de la acción");
    expect(notas).not.toContain("la acción no tiene cierres todavía");
  });

  it("H10-REV B1 · una cifra con valor conserva su nota (por acción · N acciones)", () => {
    expect(vista().cifras.costo.nota).toBe("por acción · 60 acciones");
  });

  it("sin cierres, los datos son insuficientes: ninguna cifra inventada, el porqué, y la gráfica y la proyección dicen que no hay datos", () => {
    const v = vista(datosSinCierres(), null);
    expect(v.estado).toBe("DATOS_INSUFICIENTES");
    expect(v.aviso).toBe("Datos insuficientes: la acción no tiene cierres todavía.");
    expect(v.linea).toMatchObject({ precio: null, cuando: null, variacion: null });
    expect(v.cifras.resultado.valor).toBeNull();
    expect(v.grafica).toMatchObject({ cierres: { dias: [], valores: [] } });
    expect(v.renglones.proyeccion).toMatchObject({ mediana: null, rango: null });
    expect(v.renglones.proyeccion.texto).toBe("Datos insuficientes: faltan cierres de Yahoo para proyectar");
    expect(v.proyeccion).toMatchObject({ tipo: "DATOS_INSUFICIENTES" });
  });
});

describe("los tres renglones", () => {
  it("próximo dividendo: el valor por acción y la fecha ex", () => {
    expect(vista().renglones.dividendo).toEqual({ rotulo: "Próximo dividendo", texto: "$ 25 por acción · ex 8-jul-2027" });
  });

  it("pago pendiente: el monto estimado y la fecha de pago; nunca «sin decretos» si hay dinero por recibir", () => {
    const d = datosCompletos({ proximos: [], pagosPendientes: [proximo({ id: "dec-2", fechaEx: dia("2027-06-01"), fechaPago: dia("2027-06-20"), brutoEstimado: D(1500) })] });
    expect(vista(d).renglones.dividendo).toEqual({ rotulo: "Pago pendiente", texto: "$ 1.500,00 estimado · pago 20-jun-2027" }); // H10-REV B6: el monto es una estimación y lo dice
  });

  it("sin decretos: lo dice con palabras", () => {
    expect(vista(datosCompletos({ proximos: [] })).renglones.dividendo).toEqual({ rotulo: "Próximo dividendo", texto: "Sin decretos publicados" });
  });

  it("su plan: la regla vigente; con más de una, cuántas más hay; sin regla, lo dice", () => {
    expect(vista().renglones.plan).toEqual({ rotulo: "Su plan", texto: "vender si el cierre queda por debajo de $ 9" });
    const dos = datosCompletos({ reglas: [regla({ id: "r1", nivel: D(9) }), regla({ id: "r2", nivel: D(20), condicion: "CIERRE_SOBRE" })] });
    expect(vista(dos).renglones.plan.texto).toBe("vender si el cierre queda por debajo de $ 9 · y 1 regla más");
    expect(vista(datosCompletos({ reglas: [] })).renglones.plan.texto).toBe("Sin regla para esta acción");
  });

  it("proyección 12 m: la mediana grande y el rango aparte, los de la simulación única de la carga", () => {
    const calculo = calculoDe(datosCompletos());
    if (calculo.tipo !== "CALCULADO" || calculo.renglon.tipo !== "OK") throw new Error("la fixture debía proyectar");
    const r = vista(datosCompletos(), YAHOO, calculo).renglones.proyeccion;
    const { mediana, rango } = calculo.renglon.valor;
    expect(r.mediana).toMatch(/^\$ /);
    expect(r.rango).toMatch(/^rango p5–p95: \$ .+ a \$ .+$/);
    expect(r.rango).toContain(String(Math.round(rango.p5)).slice(0, 1));
    expect(r.mediana).toContain(String(Math.round(mediana)).slice(0, 1));
  });

  it("si el turno de cálculo se rechazó: el renglón y el plegable lo dicen con un texto que dice qué hacer, sin cifras", () => {
    const v = vista(datosCompletos(), YAHOO, { tipo: "RECHAZADO", motivo: "FRECUENCIA", reintentarEnS: 12 });
    expect(v.renglones.proyeccion).toMatchObject({ mediana: null, rango: null });
    expect(v.renglones.proyeccion.texto).toBe("Muchos cálculos seguidos: intente de nuevo en 12 s.");
    expect(v.proyeccion).toEqual({ tipo: "RECHAZADA", texto: "Muchos cálculos seguidos: intente de nuevo en 12 s." });
    expect(vista(datosCompletos(), YAHOO, { tipo: "RECHAZADO", motivo: "EN_VUELO", reintentarEnS: 1 }).proyeccion).toMatchObject({ texto: expect.stringMatching(/en curso/) });
    expect(vista(datosCompletos(), YAHOO, { tipo: "RECHAZADO", motivo: "OCUPADO", reintentarEnS: 1 }).proyeccion).toMatchObject({ texto: expect.stringMatching(/ocupado/i) });
  });
});

describe("la gráfica recibe lo que su componente pide", () => {
  it("cierres, órdenes con su resultado, fecha ex del decreto, costo promedio y el nivel de la regla", () => {
    const g = vista().grafica!;
    expect(g.nemo).toBe("FICTICIA-A");
    expect(g.cierres.dias.length).toBe(g.cierres.valores.length);
    expect(g.cierres.dias.length).toBeGreaterThan(300);
    expect(g.ordenes.map((o) => [o.id, o.lado, o.cantidad, o.precio, o.resultado])).toEqual([["C1", "COMPRA", 100, 10, null], ["V1", "VENTA", 40, 15, 200]]);
    expect(g.fechasEx).toEqual([{ id: "dec-1", fecha: "2027-07-08", valor: 25, resultado: null }]);
    expect(g.costoPromedio).toBe(10);
    expect(g.regla).toEqual({ texto: "Regla $ 9", nivel: 9 });
    expect(g.hoy).toBe("2027-06-15");
  });

  it("sin posición no hay línea de costo; una regla que no es de precio (monto por orden) no es línea", () => {
    expect(vista(datosCerrada()).grafica!.costoPromedio).toBeNull();
    expect(vista(datosCompletos({ reglas: [regla({ condicion: "MONTO_ORDEN_BAJO", nivel: D(987654) })] })).grafica!.regla).toBeNull();
  });
});

describe("los seis plegados, en su orden", () => {
  it("historial con el desglose del resultado total y su resumen", () => {
    const h = vista().historial;
    if (h.tipo !== "OK") throw new Error("debía haber historial");
    expect(h.filas.map((f) => f.tipo)).toEqual(["Dividendo", "Venta", "Compra"]);
    expect(h.desglose.map((d) => [d.rotulo, d.valor])).toEqual([
      ["Realizado", "+$ 200"], ["No realizado", "+$ 120 (+20,0 %)"], ["Dividendos recibidos", "$ 33"], ["Comisiones", "−$ 14"], ["Resultado total", "+$ 339"],
    ]);
    expect(h.resumen).toBe("3 movimientos");
  });

  it("dividendos: el próximo con su fuente y lo pagado por año", () => {
    const d = vista().dividendos;
    if (d.tipo !== "OK") throw new Error("debía haber dividendos");
    expect(d.proximos[0]).toMatchObject({ clase: "Próximo", valor: "$ 25 por acción", ex: "8-jul-2027", pago: "20-jul-2027", fuente: "SFC" });
    expect(d.pagados.map((p) => [p.anio, p.neto])).toEqual([["2027", "$ 33"]]);
  });

  it("la NOTA del decreto viaja como texto tal cual (la pantalla la pinta como texto), recortada a 500", () => {
    const nota = '<img src=x onerror="alert(1)">';
    const d = vista(datosCompletos({ decretos: [decretoHoja({ id: "dec-1", nota })] })).dividendos;
    if (d.tipo !== "OK") throw new Error("debía haber dividendos");
    expect(d.proximos[0]!.nota).toBe(nota);
    const larga = vista(datosCompletos({ decretos: [decretoHoja({ id: "dec-1", nota: "x".repeat(900) })] })).dividendos;
    if (larga.tipo !== "OK") throw new Error("debía haber dividendos");
    expect(larga.proximos[0]!.nota).toHaveLength(500);
  });

  it("comportamiento y riesgo: los cinco rangos y la fila de riesgo, o el motivo si el análisis falló", () => {
    const c = vista().comportamiento;
    expect(c.rangos.map((r) => r.rango)).toEqual(["1 mes", "3 meses", "6 meses", "1 año", "Todo"]);
    expect(c.riesgo.tipo).toBe("FILA");
    // BORRADO de /analisis: el dividendo sobre el precio (12 m) viaja con la fila de riesgo.
    expect(c.riesgo.tipo === "FILA" ? typeof c.riesgo.dividendo : null).toBe("string");
    const sin = vista(datosCompletos(), YAHOO, { ...(calculoDe(datosCompletos()) as Extract<CalculoHoja, { tipo: "CALCULADO" }>), analisis: { tipo: "ERROR", codigo: "CALCULO_FALLIDO" } }).comportamiento;
    expect(sin.riesgo).toEqual({ tipo: "TEXTO", texto: "No se pudo calcular el riesgo del portafolio." });
    expect(sin.rangos).toHaveLength(5);
  });

  it("su plan: la regla vigente, y sin decisiones lo dice", () => {
    const p = vista().plan;
    expect(p.vigente).toMatchObject({ titulo: "Versión 3" });
    expect(p.vigente!.reglas).toEqual(["vender si el cierre queda por debajo de $ 9"]);
    expect(p.decisiones).toEqual([]);
  });

  it("proyección y lo que la IA dijo antes: la sección ya armada; lo de la IA, vacío por ahora (H10-REV MEDIO-4: la propiedad es `iaPrevia`)", () => {
    const v = vista();
    expect(v.proyeccion).toMatchObject({ tipo: "OK" });
    expect(v.iaPrevia).toMatchObject({ tipo: "OK", valor: { filas: [], omitidas: 0 } });
    expect(Object.keys(v)).not.toContain("recomendaciones");
  });
});

describe("serializable", () => {
  it.each([["completa", datosCompletos(), YAHOO], ["cerrada", datosCerrada(), null], ["sin cierres", datosSinCierres(), null]] as const)("la vista %s pasa por JSON sin perder nada (sin Decimal, bigint ni Date)", (_n, datos, yahoo) => {
    const v = vista(datos, yahoo);
    expect(JSON.parse(JSON.stringify(v))).toEqual(v);
  });
});

describe("referenciaDeLaHoja", () => {
  it("con Yahoo: su precio y hoy; sin Yahoo: el último cierre y su fecha; sin nada: null", () => {
    const d = datosCompletos();
    expect(referenciaDeLaHoja(d, YAHOO)).toEqual({ referencia: YAHOO.precio, fecha: HOY });
    expect(referenciaDeLaHoja(d, null)).toEqual({ referencia: D(12), fecha: dia("2027-06-14") });
    expect(referenciaDeLaHoja(datosSinCierres(), null)).toEqual({ referencia: null, fecha: HOY });
  });
});

describe("DIV-USD · la hoja muestra el decreto en USD sin convertir, con su unidad", () => {
  it("renglón: «US$ 0,20 por acción · ex …», con «en USD, no se convierte» y sin el signo de pesos", () => {
    const d = datosCompletos({ proximos: [], decretos: [], proximosUsd: [proximoUsd()] });
    expect(vista(d).renglones.dividendo).toEqual({ rotulo: "Próximo dividendo", texto: "US$ 0,20 por acción (en USD, no se convierte) · ex 8-jul-2027" });
  });

  it("renglón: si el de pesos es el más cercano, el renglón es el de pesos exactamente igual que sin el USD", () => {
    const d = datosCompletos({ proximosUsd: [proximoUsd({ fechaEx: dia("2027-09-01"), fechaPago: dia("2027-09-10") })] });
    expect(vista(d).renglones.dividendo).toEqual(vista().renglones.dividendo);
  });

  it("renglón de pago pendiente en USD: el bruto en dólares, con su unidad y la nota", () => {
    const pend = proximoUsd({ id: "pend", fechaEx: dia("2027-06-01"), fechaPago: dia("2027-06-20") });
    const d = datosCompletos({ proximos: [], decretos: [], pagosPendientesUsd: [pend] });
    expect(vista(d).renglones.dividendo).toEqual({ rotulo: "Pago pendiente", texto: "US$ 12,00 estimado (en USD, no se convierte) · pago 20-jun-2027" });
  });

  it("plegable: la fila en USD dice el valor y el bruto en dólares con la nota; la de pesos no cambia", () => {
    const d = vista(datosCompletos({ proximosUsd: [proximoUsd({ fechaEx: dia("2027-09-01"), fechaPago: dia("2027-09-15") })] })).dividendos;
    if (d.tipo !== "OK") throw new Error("debía haber dividendos");
    const [cop, usd] = d.proximos;
    expect(cop).toMatchObject({ clave: "dec-1", valor: "$ 25 por acción", estimado: "$ 1.500,00 bruto (estimado, con 60 acciones)" });
    expect(usd).toMatchObject({
      clave: "dec-usd", clase: "Próximo", valor: "US$ 0,20 por acción (en USD, no se convierte)", ex: "1-sep-2027", pago: "15-sep-2027",
      estimado: "US$ 12,00 bruto (estimado, con 60 acciones; en USD, no se convierte)", chips: [], notas: [],
    });
    expect(d.resumen).toBe("2 próximos");
  });

  it("un decreto en USD no cambia lo pagado ni los últimos 12 meses", () => {
    const sin = vista().dividendos;
    const con = vista(datosCompletos({ proximosUsd: [proximoUsd()] })).dividendos;
    if (sin.tipo !== "OK" || con.tipo !== "OK") throw new Error("debía haber dividendos");
    expect([con.pagados, con.ultimos12]).toEqual([sin.pagados, sin.ultimos12]);
  });
});

// Frente simulador-costo: el costo promedio de la hoja muestra LAS DOS cifras en una línea. Es solo presentación: la ganancia y el cuadre no cambian.
// El campo `costoVivoConComision` de la posición es nuevo: se agrega aparte para que la prueba compile antes y después del arreglo.
// Fixture: 100 acciones a 10 con comisión 7, 40 vendidas → quedan 60: sin comisión 600 (10 por acción); con comisión 600 + 7 × 60 / 100 = 604,2 (10,07 por acción).
const conComisionDeLote = (costoVivoConComision: string | null) => {
  const datos = datosCompletos();
  return { ...datos, posicion: { ...datos.posicion!, costoVivoConComision: costoVivoConComision === null ? null : D(costoVivoConComision) } } as typeof datos;
};
describe("el costo promedio con las dos cifras en una línea", () => {
  it("«$ X sin comisiones · $ Y con comisiones», con sus rótulos, y la nota sigue diciendo por acción", () => {
    const c = vista(conComisionDeLote("604.2")).cifras.costo;
    expect(c.valor).toBe("$ 10 sin comisiones · $ 10,07 con comisiones");
    expect((c as { dos?: unknown }).dos).toEqual({ sin: "$ 10", con: "$ 10,07" });
    expect(c.nota).toBe("por acción · 60 acciones");
  });
  it("B1: sin el costo con comisión (null) la segunda cifra es «—» con su rótulo, nunca la misma cifra de sin comisiones", () => {
    const c = vista(conComisionDeLote(null)).cifras.costo;
    expect(c.valor).toBe("$ 10 sin comisiones · — con comisiones");
    expect((c as { dos?: unknown }).dos).toEqual({ sin: "$ 10", con: null });
    expect(c.nota).toBe("por acción · 60 acciones");
  });
  it("la ganancia y el resultado total no cambian: salen del costo sin comisión como antes", () => {
    expect(vista(conComisionDeLote("604.2")).cifras.resultado).toEqual(vista().cifras.resultado);
  });
  it("la línea de la gráfica sigue en el costo sin comisión (10)", () => {
    expect(vista(conComisionDeLote("604.2")).grafica!.costoPromedio).toBe(10);
  });
});
