// S5a · vista.ts de la pantalla de la decisión: de ResultadoCalculo (códigos y cifras en texto) a las líneas a la vista (boceto v2) y tres secciones
// de detalle: equilibrio, probabilidad y dividendo. D-039 fase 1: sin veredicto, sin plan, sin plazo mínimo. Datos inventados (FICTICIA-*), 2027.
import { describe, expect, it } from "vitest";
import { aVistaDecision, ORDEN_SECCIONES } from "@/app/operar/decision/vista";
import { proximos, proximosEnUsd } from "@/datos-oficiales/decretos/proximos";
import { unTickMas } from "@/bolsa/tick";
import { calcularTodo } from "@/operar/decision/calcular";
import { pesos } from "@/app/operar/decision/formato";
import { Prisma } from "@prisma/client";
import { compra, conHorizontes, venta, decreto, entradaCalcular, HOY, reglaFicticia, D, dia, escenariosFicticios } from "./apoyo/calculos.ficticio";
import { tarifaSimple } from "../tarifa/apoyo/tarifa.ficticio";
import { diasHabiles } from "../../analisis/fixtures/portafolio.ficticio";
import { vistaDe } from "./apoyo/senales-del-motor.ficticio";

const textoDe = (v: ReturnType<typeof aVistaDecision>, clave: string): string => v.secciones.find((s) => s.clave === clave)!.filas.map((f) => `${f.rotulo ?? ""} ${f.texto}`).join(" | ");

describe("vista de la decisión · el orden", () => {
  it("D5: solo la probabilidad (y «dividendo» solo con filas de «por cobrar»), con su encabezado; «equilibrio» ya no sale", () => {
    const v = vistaDe(compra());
    expect(ORDEN_SECCIONES).toEqual(["probabilidad", "dividendo"]);
    expect(v.secciones.map((s) => s.clave)).toEqual(["probabilidad"]);
    expect(v.secciones.every((s) => s.titulo.length > 0 && s.filas.length > 0)).toBe(true);
    expect(v).not.toHaveProperty("titulo");
  });
  it("es puro: no cambia lo que recibe", () => {
    const r = compra();
    const antes = JSON.stringify(r);
    vistaDe(r);
    expect(JSON.stringify(r)).toBe(antes);
  });
});

describe("vista de la decisión · equilibrio (D5: ya no sale del detalle; lo dicen la señal 3 y la cifra «Recibe»)", () => {
  const filasQueYaNoSalen = /Costo de entrada|Precio para no perder|Neto frente al costo de los lotes|Recompra|menor precio de venta que recupera|sin tarifa de comisión cargada/;
  it("compra y venta: no hay sección «equilibrio» ni sus filas, ni su costo de entrada, su neto o su recompra", () => {
    for (const r of [compra(), venta(), venta("1000"), venta("90000")]) {
      const v = vistaDe(r);
      expect(v.secciones.some((s) => (s.clave as string) === "equilibrio")).toBe(false);
      expect(JSON.stringify(v.secciones)).not.toMatch(filasQueYaNoSalen);
    }
  });
  it("sin tarifa: tampoco el mensaje de «sin tarifa» de la sección retirada; la zona lo dice en las cifras", () => {
    for (const r of [compra({ tarifas: {} }), venta("61250", { tarifas: {} })]) {
      const v = vistaDe(r);
      expect(v.secciones.some((s) => (s.clave as string) === "equilibrio")).toBe(false);
      expect(v.cifras.map((c) => c.texto).join(" | ")).toMatch(/sin dato/);
    }
  });
});

const ROTULO_TICK = "inferida de la historia (2025-2026), sin fuente oficial";
const AVISO_BORDE = /borde.*paso mayor/;
const filasDe = (r: ReturnType<typeof compra>) => vistaDe(r).secciones[0]!.filas; // la probabilidad: la sección del equilibrio ya no existe

describe("vista de la decisión · el salto de precio (S-TICK, S5a-MIN: un bloque aparte, no filas de la sección)", () => {
  it("compra y venta: un bloque `tick` con su título y el rótulo literal de la inferencia; la sección del equilibrio ya no lo repite", () => {
    for (const r of [compra(), venta()]) {
      const v = vistaDe(r);
      expect(v.tick).toEqual({ rotulo: ROTULO_TICK, enBorde: false });
      expect(filasDe(r).some((x) => x.rotulo === "Tabla del salto de precio" || x.texto === ROTULO_TICK)).toBe(false);
    }
  });
  it("el rótulo es el del resultado (una sola fuente), no uno escrito aparte", () => {
    const r = compra();
    expect(vistaDe(r).tick!.rotulo).toBe(r.tick.rotulo);
  });
  it("lejos de un borde no hay aviso del paso mayor, ni en el bloque ni en las filas", () => {
    for (const r of [compra(), venta()]) {
      expect(vistaDe(r).tick!.enBorde).toBe(false);
      expect(filasDe(r).some((f) => AVISO_BORDE.test(f.texto))).toBe(false);
    }
  });
  it("si un precio cae en un borde (5.000), el bloque lo marca (el aviso lo pinta la pantalla, una sola vez) y las filas no lo repiten", () => {
    const r = calcularTodo(entradaCalcular({}, { precioLimite: D(5000) }));
    expect(r.tick.enBorde).toBe(true);
    expect(vistaDe(r).tick).toEqual({ rotulo: ROTULO_TICK, enBorde: true });
    expect(filasDe(r).some((x) => AVISO_BORDE.test(x.texto))).toBe(false);
  });
  it("sobre $ 100.000 también marca el borde", () => {
    const r = calcularTodo(entradaCalcular({}, { precioLimite: D(120000), cantidad: 1n }));
    expect(r.tick.enBorde).toBe(true);
    expect(vistaDe(r).tick!.enBorde).toBe(true);
  });
  it("sin tarifa no hay precios redondeados: no hay bloque del salto", () => {
    for (const r of [compra({ tarifas: {} }), venta("61250", { tarifas: {} })]) expect(vistaDe(r).tick).toBeNull();
  });
});

describe("vista de la decisión · M1 · la recompra que no alcanza (D5: la recompra ya no sale del detalle)", () => {
  it("aun si la recompra no alcanza, ninguna fila dice «recomprar»: ni el primer salto de la tabla del tick ni un «$ 0,01»", () => {
    const r = venta();
    const sin = { ...r, venta: { ...(r.venta as object), recompra: null } } as typeof r;
    expect(JSON.stringify(vistaDe(sin))).not.toMatch(/recomprar|Recompra|0,01/);
  });
});

describe("vista de la decisión · probabilidad y plazo", () => {
  // B5 · D-B5-2: el % por plazo es el de la señal 8; los 12 meses piden 500 cierres (la serie ficticia de 300 no alcanza) y la sección lo dice con sus cierres.
  const con520 = () => escenariosFicticios("FICT-A", diasHabiles("2019-01-02", 520));
  it("una fila por plazo (1, 3, 6 y 12 meses) con probabilidad, rango y ganancia neta mediana (con historia para los cuatro: 520 cierres)", () => {
    const filas = vistaDe(compra({ escenarios: con520() })).secciones[0]!.filas.filter((f) => /^\d+ mes/.test(f.rotulo ?? ""));
    expect(filas.map((f) => f.rotulo)).toEqual(["1 mes", "3 meses", "6 meses", "12 meses"]);
    for (const f of filas) {
      expect(f.texto).toMatch(/\d{1,3} %|más de 99 %|menos de 1 %/);
      expect(f.texto).toMatch(/mediana/);
      expect(f.texto).toMatch(/rango de .* a /);
    }
  });
  it("con 300 cierres los 12 meses dicen su historia (300 de 500 cierres), sin probabilidad ni rango; los otros tres plazos, sus cifras", () => {
    const filas = vistaDe(compra()).secciones[0]!.filas.filter((f) => /^\d+ mes/.test(f.rotulo ?? ""));
    expect(filas.map((f) => f.rotulo)).toEqual(["1 mes", "3 meses", "6 meses", "12 meses"]);
    expect(filas[3]!.texto).toBe("historia insuficiente (300 de 500 cierres)");
    for (const f of filas.slice(0, 3)) expect(f.texto).toMatch(/mediana.*rango de .* a /);
  });
  it("historia corta: la 8 lo dice con su motivo (menos de 250 cierres para 3 meses) en una sola fila", () => {
    const r = compra({ escenarios: escenariosFicticios("FICT-A", diasHabiles("2019-01-02", 30)) });
    expect(vistaDe(r).secciones[0]!.filas).toEqual([{ rotulo: null, texto: "Sin dato: escenarios, historia insuficiente para 3 meses: menos de 250 cierres" }]);
  });
  it("sin cierres: lo dice en palabras", () => {
    const base = escenariosFicticios();
    const sin = { ...base, accion: { ...base.accion, cierres: [] } };
    expect(vistaDe(compra({ escenarios: sin })).secciones[0]!.filas).toEqual([{ rotulo: null, texto: "Sin dato: escenarios, la especie no tiene cierres guardados" }]);
  });
  it("sin tarifa: no hay probabilidad y lo dice", () => {
    expect(vistaDe(compra({ tarifas: {} })).secciones[0]!.filas).toEqual([{ rotulo: null, texto: "Sin dato: escenarios, sin precio de referencia para esta orden" }]);
  });
});

describe("vista de la decisión · dividendo (D5: el próximo dividendo ya no sale; lo dice la señal 1)", () => {
  const filasQueYaNoSalen = /Fecha ex|Pago \d|Valor \$|Cobra|Pierde|Podría perder|Impuestos|No hay decreto de dividendo próximo|Equilibrio con el dividendo|Bruto estimado/;
  const sinSeccion = (r: ReturnType<typeof compra>) => {
    const v = vistaDe(r);
    expect(v.secciones.some((x) => x.clave === "dividendo")).toBe(false);
    expect(JSON.stringify(v.secciones)).not.toMatch(filasQueYaNoSalen);
  };
  it("con decreto próximo, en compra y en venta: ni la sección «dividendo» ni sus filas", () => {
    sinSeccion(compra());
    sinSeccion(venta());
  });
  it("POR_VERIFICAR del próximo dividendo: tampoco «Podría perder hasta» ni «Por verificar»", () => {
    sinSeccion(venta("61250", { hoy: dia("2027-06-16"), proximos: proximos([decreto()], new Map(), dia("2027-06-16")) }));
  });
  it("sin decreto: la sección no dice «No hay decreto…» (eso lo dice la señal 1)", () => {
    sinSeccion(compra({ proximos: [] }));
  });
  it("una escisión no suma dinero y tampoco aparece", () => {
    sinSeccion(compra({ proximos: proximos([decreto({ tipo: "FRACCION_ESCISION", valorPorAccion: D(0) })], new Map(), HOY) }));
  });
});

describe("vista de la decisión · lo que trae S4", () => {
  it("escenario malo: la ganancia o pérdida del p5 por plazo (solo en los plazos con dato en la 8: con 300 cierres, sin el de 12 meses)", () => {
    const rotulos = (r: ReturnType<typeof compra>) => vistaDe(r).secciones[0]!.filas.filter((f) => f.rotulo?.startsWith("Escenario malo")).map((f) => f.rotulo);
    expect(rotulos(compra())).toEqual(["Escenario malo, 1 mes", "Escenario malo, 3 meses", "Escenario malo, 6 meses"]);
    const filas = vistaDe(compra({ escenarios: escenariosFicticios("FICT-A", diasHabiles("2019-01-02", 520)) })).secciones[0]!.filas.filter((f) => f.rotulo?.startsWith("Escenario malo"));
    expect(filas.map((f) => f.rotulo)).toEqual(["Escenario malo, 1 mes", "Escenario malo, 3 meses", "Escenario malo, 6 meses", "Escenario malo, 12 meses"]);
    expect(filas[0]!.texto).toMatch(/^(ganancia|pérdida) de \$ [\d.,]+ en el 5 % de los casos más bajos\.$/);
  });
  it("escenario malo de una venta: es la diferencia frente a lo que recibe hoy, no una ganancia contra el costo", () => {
    const filas = vistaDe(venta("61250", { escenarios: escenariosFicticios("FICT-A", diasHabiles("2019-01-02", 520)) })).secciones[0]!.filas.filter((f) => f.rotulo?.startsWith("Escenario malo"));
    expect(filas).toHaveLength(4);
    for (const f of filas) expect(f.texto).toMatch(/^(\$ [\d.,]+ (menos|más) que|igual que) recibir hoy en el 5 % de los casos más bajos\.$/);
  });
  it("calidad DATOS_INSUFICIENTES del calendario (la ex no cubierta): ya no hay sección «dividendo» que lo diga", () => {
    const r = compra({ calendario: { noHabiles: new Set<string>(), aniosCubiertos: new Set<number>() } });
    const v = vistaDe(r);
    expect(v.secciones.some((x) => x.clave === "dividendo")).toBe(false);
    expect(JSON.stringify(v.secciones)).not.toMatch(/calendario de la bolsa no cubre/);
  });
  it("sin tarifa: la probabilidad no trae cifras (y la sección del equilibrio ya no existe)", () => {
    const v = vistaDe(compra({ tarifas: {} }));
    expect(v.secciones).toHaveLength(1);
    expect(v.secciones[0]!.filas).toHaveLength(1);
    expect(JSON.stringify(v.secciones)).not.toMatch(/\$ \d/);
  });
});

describe("vista de la decisión · la probabilidad de la venta", () => {
  it("D6: en una venta ya no hay probabilidad contra el costo; la nota dice que se compara con lo que recibe hoy y que la comisión futura va con la tarifa de hoy", () => {
    const t = textoDe(vistaDe(venta()), "probabilidad");
    expect(t).not.toMatch(/supere su costo/);
    expect(t).not.toMatch(/en el equilibrio o por encima/);
    expect(t).toMatch(/más de lo que recibe hoy/);
    expect(t).toMatch(/La comisión futura se calcula con la tarifa de hoy\./);
    expect(textoDe(vistaDe(compra()), "probabilidad")).not.toMatch(/tarifa de hoy/);
  });
  it("cada plazo de una venta dice la diferencia mediana frente a recibir hoy, no «ganancia neta»", () => {
    const plazos = vistaDe(venta()).secciones[0]!.filas.filter((f) => f.rotulo === "1 mes" || f.rotulo === "3 meses");
    expect(plazos).toHaveLength(2);
    for (const f of plazos) {
      expect(f.texto).toMatch(/^(menos de 1|más de 99|\d{1,2}) %; diferencia mediana (\$ |-\$ |−\$ )?-?[\d.,]+ frente a recibir hoy, rango de /);
      expect(f.texto).not.toMatch(/ganancia neta/);
    }
  });
});

describe("vista de la decisión · redondeos", () => {
  it("nunca «100 %» ni «0 %» por redondeo: «más de 99 %» y «menos de 1 %»", () => {
    const baja = venta("61250", { escenarios: escenariosFicticios("FICT-A", diasHabiles("2019-01-02", 300), 1300, -1) });
    const t = [compra(), venta(), baja].map((r) => textoDe(vistaDe(r), "probabilidad")).join(" ");
    expect(t).toMatch(/más de 99 %/);
    expect(t).toMatch(/menos de 1 %/);
    expect(t).not.toMatch(/(?<![\d,])(0|100) %/);
  });
  it("ganancia cero: «sin ganancia ni pérdida» en la cifra de la zona (el neto del detalle ya no sale, D5)", () => {
    const r = venta();
    const cero = { ...r, venta: { ...(r.venta as object), gananciaRealizada: "0" } } as typeof r;
    const v = vistaDe(cero);
    expect(v.cifras.find((c) => c.clave === "ganancia")!.texto).toBe("Sin ganancia ni pérdida frente a su costo, ya con comisiones");
    expect(JSON.stringify(v.secciones)).not.toMatch(/los lotes costaron/);
  });
});

describe("vista de la decisión · las líneas a la vista (boceto v2, letra por letra)", () => {
  const lineas = (r: Parameters<typeof aVistaDecision>[0]) => vistaDe(r).cifras;
  const porClave = (r: Parameters<typeof aVistaDecision>[0]) => Object.fromEntries(lineas(r).map((c) => [c.clave, c]));
  const conGanancia = (g: string) => {
    const r = venta();
    return { ...r, venta: { ...(r.venta as object), gananciaRealizada: g } } as typeof r;
  };

  it("COMPRA: Paga (grande), desglose, para no perder y escenario, en ese orden", () => {
    const c = lineas(compra());
    expect(c.map((x) => x.clave)).toEqual(["paga", "desglose", "no-perder", "escenario"]);
    expect(c[0]!.grande).toBe(true);
    expect(c.slice(1).every((x) => x.grande === undefined)).toBe(true);
    expect(c[0]!.texto).toMatch(/^Paga \$ 48\.\d{3}(,\d{1,2})?$/);
    expect(c[1]!.texto).toMatch(/^orden \$ 48\.1\d{2}(,\d{1,2})? \+ comisión \$ [\d.,]+ \(\d,\d{2} %\)$/);
    expect(c[2]!.texto).toMatch(/^Para no perder: vender sobre \$ 1\.\d{3}(,\d{1,2})? \(\+\d,\d %\)$/);
    expect(c[3]!.texto).toMatch(/^Con la historia: (menos de 1|más de 99|\d{1,2}) % de estar sobre \$ 1\.\d{3}(,\d{1,2})? en 3 meses$/);
  });
  it("COMPRA: el desglose cuadra con el costo (orden + comisión) y el % es comisión / orden con 2 decimales", () => {
    const r = compra();
    const eq = r.equilibrio as unknown as { costoEntrada: string; comisionCompra: string };
    const orden = r.orden as unknown as { valor: string };
    const c = porClave(r);
    expect(Number(orden.valor) + Number(eq.comisionCompra)).toBeCloseTo(Number(eq.costoEntrada), 2);
    const pct = ((Number(eq.comisionCompra) / Number(orden.valor)) * 100).toFixed(2).replace(".", ",");
    expect(c.desglose!.texto).toContain(`(${pct} %)`);
    expect(c.paga!.texto).toBe(`Paga ${pesos(eq.costoEntrada)}`);
  });
  it("COMPRA: «para no perder» y el escenario salen del mismo equilibrio que el detalle plegado", () => {
    const r = compra();
    const eq = r.equilibrio as unknown as { precioEquilibrio: string };
    const c = porClave(r);
    expect(c["no-perder"]!.texto).toContain(pesos(eq.precioEquilibrio));
    expect(c.escenario!.texto).toContain(pesos(eq.precioEquilibrio));
    expect(vistaDe(r).secciones.some((x) => (x.clave as string) === "equilibrio")).toBe(false); // D5: el detalle ya no repite el equilibrio
  });
  it("VENTA: Recibe (grande), ganancia real y escenario; «para no perder» no va a la vista", () => {
    const c = lineas(venta("1000"));
    expect(c.map((x) => x.clave)).toEqual(["recibe", "ganancia", "escenario"]);
    expect(c[0]!.grande).toBe(true);
    expect(c[0]!.texto).toMatch(/^Recibe \$ [\d.,]+$/);
    expect(c[1]!.texto).toMatch(/^Ganancia real \$ [\d.,]+ frente a su costo, ya con comisiones$/);
    expect(c[2]!.texto).toMatch(/^Si espera 3 meses: (menos de 1|más de 99|\d{1,2}) % de recibir más que hoy \(\$ [\d.,]+\)$/);
    expect(c.map((x) => x.texto).join(" | ")).not.toMatch(/Para no perder/);
  });
  it("VENTA: el valor entre paréntesis del escenario es lo que recibe hoy", () => {
    const r = venta("1000");
    const neto = (r.venta as unknown as { recibidoNeto: string }).recibidoNeto;
    const c = porClave(r);
    expect(c.recibe!.texto).toBe(`Recibe ${pesos(neto)}`);
    expect(c.escenario!.texto).toContain(`(${pesos(neto)})`);
  });
  it("borde pérdida: «Pérdida real $ X…» con el valor absoluto, sin signo", () => {
    const t = porClave(venta("90000")).ganancia!.texto;
    expect(t).toMatch(/^Pérdida real \$ [\d.,]+ frente a su costo, ya con comisiones$/);
    expect(t).not.toMatch(/−|-/);
  });
  it("borde cero, exacto: lo que se muestra como $ 0 dice «Sin ganancia ni pérdida»; el medio centavo ya es ganancia o pérdida", () => {
    const cero = "Sin ganancia ni pérdida frente a su costo, ya con comisiones";
    for (const g of ["0", "0.004", "-0.004", "-0.0049"]) expect(porClave(conGanancia(g)).ganancia!.texto).toBe(cero);
    expect(porClave(conGanancia("0.005")).ganancia!.texto).toBe("Ganancia real $ 0,01 frente a su costo, ya con comisiones");
    expect(porClave(conGanancia("-0.005")).ganancia!.texto).toBe("Pérdida real $ 0,01 frente a su costo, ya con comisiones");
    expect(porClave(conGanancia("1")).ganancia!.texto).toBe("Ganancia real $ 1 frente a su costo, ya con comisiones");
    for (const g of ["0", "0.004", "-0.004"]) expect(porClave(conGanancia(g)).ganancia!.texto).not.toMatch(/\$ 0\b/);
  });
  it("sin dato: las seis frases exactas, y sin línea de desglose", () => {
    const c = Object.fromEntries(lineas(compra({ tarifas: {} })).map((x) => [x.clave, x.texto]));
    expect(c).toEqual({ paga: "Paga: sin dato", "no-perder": "Para no perder: sin dato", escenario: "Con la historia, a 3 meses: sin dato" });
    expect(lineas(compra({ tarifas: {} })).some((x) => x.clave === "desglose")).toBe(false);
    const v = Object.fromEntries(lineas(venta("61250", { tarifas: {} })).map((x) => [x.clave, x.texto]));
    expect(v).toEqual({ recibe: "Recibe: sin dato", ganancia: "Ganancia real: sin dato", escenario: "Si espera 3 meses: sin dato" });
  });
  it("sin cierres: el escenario dice sin dato y el resto de las líneas sigue", () => {
    const base = escenariosFicticios();
    const sin = { ...base, accion: { ...base.accion, cierres: [] } };
    expect(porClave(compra({ escenarios: sin })).escenario!.texto).toBe("Con la historia, a 3 meses: sin dato");
    expect(porClave(compra({ escenarios: sin })).paga!.texto).toMatch(/^Paga \$/);
    expect(porClave(venta("61250", { escenarios: sin })).escenario!.texto).toBe("Si espera 3 meses: sin dato");
  });
  it("sin dato nunca se pinta como $ 0 ni como un número a medias", () => {
    const t = lineas(compra({ tarifas: {} })).map((x) => x.texto).join(" ");
    expect(t).not.toMatch(/\$|\d(?! meses)/);
  });
  it("el resultado nunca trae veredicto ni la sección del plan", () => {
    for (const r of [compra(), venta(), compra({ tarifas: {} })]) {
      const v = vistaDe(r);
      expect(v).not.toHaveProperty("veredicto");
      expect(v.secciones.some((s) => (s.clave as string) === "plan")).toBe(false);
      expect(JSON.stringify(v)).not.toMatch(/Plazo mínimo|no venda antes|Su plan|SÍ|ESPERAR|SIN VEREDICTO/);
    }
  });
  it("una regla del plan, por dura que sea, no mueve ninguna línea (el servidor ya no la recibe)", () => {
    expect(vistaDe(compra({}, [reglaFicticia({ nivel: D(987654) })]))).toEqual(vistaDe(compra({}, [])));
  });
});


describe("vista de la decisión · dividendo en USD (D5: el decreto en USD ya no sale del detalle; lo dice la señal 1, sin convertir)", () => {
  const usd = (c: Parameters<typeof decreto>[0] = {}) => decreto({ id: "dec-usd", moneda: "USD", valorPorAccion: D("0.2"), cuota: 9, ...c });
  const enUsd = (...d: ReturnType<typeof decreto>[]) => proximosEnUsd(d, new Map(), HOY);
  const QUE_YA_NO_SALE = /En USD|US\$|solo en USD|no se convierte/;

  it("con decreto en pesos y en USD: la vista es idéntica a la de sin USD y no dice «En USD»", () => {
    expect(vistaDe(compra({ proximosUsd: enUsd(usd()) }))).toEqual(vistaDe(compra()));
    expect(JSON.stringify(vistaDe(compra({ proximosUsd: enUsd(usd()) })))).not.toMatch(QUE_YA_NO_SALE);
  });
  it("lo que pierde una venta con USD es lo mismo que sin él (la cifra del detalle ya no sale en ninguno)", () => {
    expect(vistaDe(venta("61250", { proximosUsd: enUsd(usd()) }))).toEqual(vistaDe(venta()));
  });
  it("solo hay decreto en USD: ni la sección «dividendo» ni «solo en USD»", () => {
    const v = vistaDe(compra({ proximos: [], proximosUsd: enUsd(usd(), usd({ id: "dec-usd-2", cuota: 10, fechaEx: dia("2027-09-15"), fechaPago: dia("2027-09-22") })) }));
    expect(v.secciones.some((x) => x.clave === "dividendo")).toBe(false);
    expect(JSON.stringify(v)).not.toMatch(QUE_YA_NO_SALE);
  });
});

// M1 · las cifras de «para no perder» y del escenario se fijan EXACTAS, calculadas en la prueba con Decimal y desde el resultado (no con una regex).
describe("vista de la decisión · «para no perder» y el escenario, exactos (M1)", () => {
  const porClave = (r: Parameters<typeof aVistaDecision>[0]) => Object.fromEntries(vistaDe(r).cifras.map((c) => [c.clave, c.texto]));
  /** (E − precio de la orden) / precio de la orden, a 1 decimal, con signo (el menos es U+2212) y coma: el oráculo, sin pasar por la vista. */
  const porcentajeEsperado = (r: Parameters<typeof aVistaDecision>[0]): string => {
    const eq = new Prisma.Decimal((r.equilibrio as unknown as { precioEquilibrio: string }).precioEquilibrio);
    const precio = new Prisma.Decimal((r.orden as unknown as { precio: string }).precio);
    const p = eq.sub(precio).div(precio).mul(100).toDecimalPlaces(1, Prisma.Decimal.ROUND_HALF_UP);
    const [entero, decimal] = p.abs().toFixed(1).split(".");
    return `${p.isNeg() && !p.isZero() ? "−" : p.gt(0) ? "+" : ""}${entero},${decimal} %`;
  };
  const tarifasAltas = { COMPRA: tarifaSimple("COMPRA", { porcentaje: D("8") }), VENTA: tarifaSimple("VENTA", { porcentaje: D("8") }) };
  const casos = [
    ["la tarifa de siempre", () => compra()],
    ["otro precio de la orden (1.250)", () => calcularTodo(entradaCalcular({}, { precioLimite: D(1250) }))],
    ["una comisión del 8 %: el equilibrio queda lejos y el divisor se nota", () => compra({ tarifas: tarifasAltas })],
  ] as const;

  it.each(casos)("COMPRA, %s: el % de «para no perder» es (E − precio) / precio, con 1 decimal y signo, exacto", (_nombre, hacer) => {
    const r = hacer();
    const eq = (r.equilibrio as unknown as { precioEquilibrio: string }).precioEquilibrio;
    expect(porClave(r)["no-perder"]).toBe(`Para no perder: vender sobre ${pesos(eq)} (${porcentajeEsperado(r)})`);
  });
  it("COMPRA: el oráculo de la prueba distingue el divisor (precio de la orden) del equilibrio con la comisión alta", () => {
    const r = compra({ tarifas: tarifasAltas });
    const eq = new Prisma.Decimal((r.equilibrio as unknown as { precioEquilibrio: string }).precioEquilibrio);
    const precio = new Prisma.Decimal((r.orden as unknown as { precio: string }).precio);
    const sobreEquilibrio = eq.sub(precio).div(eq).mul(100).toDecimalPlaces(1, Prisma.Decimal.ROUND_HALF_UP).toFixed(1).replace(".", ",");
    expect(porcentajeEsperado(r)).not.toBe(`+${sobreEquilibrio} %`);
  });

  const PROBABILIDADES = { 1: 0.31, 3: 0.62, 6: 0.88 } as const;
  it("COMPRA: la probabilidad del escenario es la del MES 3 (62 %), no la del 1 (31 %) ni la del 6 (88 %)", () => {
    const r = conHorizontes(compra(), PROBABILIDADES);
    const h = (r.decision as unknown as { horizontes: { mes: number; probabilidad: number }[] }).horizontes;
    expect(h.filter((x) => [1, 3, 6].includes(x.mes)).map((x) => x.probabilidad)).toEqual([0.31, 0.62, 0.88]);
    const eq = (r.equilibrio as unknown as { precioEquilibrio: string }).precioEquilibrio;
    const del3 = `${Math.round(h.find((x) => x.mes === 3)!.probabilidad * 100)} %`;
    expect(del3).toBe("62 %");
    expect(porClave(r).escenario).toBe(`Con la historia: ${del3} de estar sobre ${pesos(eq)} en 3 meses`);
  });
  it("VENTA: la probabilidad del escenario es la del MES 3 y la referencia es lo que recibe hoy (NETO_HOY), no el equilibrio", () => {
    const r = conHorizontes(venta("1000"), PROBABILIDADES);
    const neto = (r.venta as unknown as { recibidoNeto: string }).recibidoNeto;
    expect(porClave(r).escenario).toBe(`Si espera 3 meses: 62 % de recibir más que hoy (${pesos(neto)})`);
    const eq = (r.equilibrio as unknown as { precioEquilibrio?: string } | null)?.precioEquilibrio;
    // B2: la condición se afirma (no se salta en silencio): el equilibrio existe y es otro monto que lo que recibe hoy.
    expect(eq).toBeDefined();
    expect(pesos(eq!)).not.toBe(pesos(neto));
    expect(porClave(r).escenario).not.toContain(pesos(eq!));
    expect(porClave(r).recibe).toBe(`Recibe ${pesos(neto)}`);
  });
  it("los bordes del escenario siguen: 0 es «menos de 1 %» y 1 es «más de 99 %» en el mes 3, aunque los otros meses digan otra cosa", () => {
    expect(porClave(conHorizontes(compra(), { 1: 0.5, 3: 0, 6: 0.5 })).escenario).toMatch(/^Con la historia: menos de 1 % de estar sobre /);
    expect(porClave(conHorizontes(venta("1000"), { 1: 0.5, 3: 1, 6: 0.5 })).escenario).toMatch(/^Si espera 3 meses: más de 99 % de recibir más que hoy /);
  });
});
