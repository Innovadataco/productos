// R6 · la vista práctica: titular, datos al día, resumen (Recibe o Paga cuadra con la caja), su plan, dónde mirar, riesgo, límite,
// sensibilidad, historia y proyección, todo como texto. Con el análisis en null, cada bloque dice «no se pudo calcular». Chica y
// sin ids. Datos inventados.
import { Prisma } from "@prisma/client";
import { describe, expect, it } from "vitest";
import { aVistaPractica } from "@/app/operar/practico/vista";
import { simularOperacion } from "@/operar/simulador/simular";
import { A, B, CONTEXTO, D, ESTADO, SIN_HISTORIA, exito, idDe, operacion, regla } from "../simulador/apoyo/estado.ficticio";
import { tarifaSimple } from "../tarifa/apoyo/tarifa.ficticio";
import { sensibilidadDePrecio } from "@/operar/practico/sensibilidad";
import { tickDe } from "@/bolsa/tick";
import { AHORA, cambioFicticio, dia, entradaCompleta, especieConHistoria } from "./apoyo/entrada-vista";
import { hojas } from "./apoyo/hojas";

const vista = (c = {}) => aVistaPractica(entradaCompleta(c));

describe("titular y resumen", () => {
  it("el titular dice la operación como un hecho: «Vender 100 FICTICIA-A a $ 4.613,27»", () => {
    expect(vista().titular).toBe("Vender 100 FICTICIA-A a $ 4.613,27");
    const op = operacion(A, "COMPRAR", 3n, "4613.27");
    const s = exito(simularOperacion(ESTADO, op, SIN_HISTORIA));
    expect(vista({ operacion: op, simulacion: s, sensibilidad: [] }).titular).toBe("Comprar 3 FICTICIA-A a $ 4.613,27");
  });

  it("«Recibe» cuadra con la caja (venta) y «Paga» con la caja (compra), con y sin comisión", () => {
    const casos = [
      { op: operacion(A, "VENDER", 100n, "4613.27"), ctx: { ...CONTEXTO, tarifas: { VENTA: tarifaSimple("VENTA") } }, rotulo: "Recibe" },
      { op: operacion(A, "VENDER", 100n, "4613.27"), ctx: SIN_HISTORIA, rotulo: "Recibe" },
      { op: operacion(A, "COMPRAR", 3n, "4613.27"), ctx: { ...CONTEXTO, tarifas: { COMPRA: tarifaSimple("COMPRA") } }, rotulo: "Paga" },
      { op: operacion(B, "COMPRAR", 3n, "11.71"), ctx: SIN_HISTORIA, rotulo: "Paga" },
    ] as const;
    for (const { op, ctx, rotulo } of casos) {
      const s = exito(simularOperacion(ESTADO, op, ctx));
      const v = vista({ operacion: op, simulacion: s, sensibilidad: [] });
      const monto = (rotulo === "Recibe" ? s.cajaDespues.sub(s.cajaAntes) : s.cajaAntes.sub(s.cajaDespues)).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
      expect(v.resumen.lineas[0]!.startsWith(`${rotulo} $ `)).toBe(true);
      const texto = v.resumen.lineas[0]!.slice(`${rotulo} $ `.length).replace(/\./g, "").replace(",", ".");
      expect(new Prisma.Decimal(texto).eq(monto)).toBe(true);
    }
  });

  it("la segunda línea dice orden, comisión y qué porcentaje de la orden es; la tercera, la caja de antes y de después", () => {
    const v = vista();
    expect(v.resumen.lineas[1]).toMatch(/^Orden \$ 461\.327 − comisión \$ [\d.,]+ · comisión = 0,05 % de la orden$/);
    expect(v.resumen.lineas[2]).toMatch(/^Caja \$ 37\.911,47 → \$ [\d.,]+$/);
    expect(v.resumen.lineas[3]).toMatch(/^FICTICIA-A 1\.237 → 1\.137 acciones · pesa [\d,]+ % → [\d,]+ %$/);
  });

  it("en una compra la orden se suma a la comisión", () => {
    const op = operacion(A, "COMPRAR", 3n, "4613.27");
    const s = exito(simularOperacion(ESTADO, op, { ...CONTEXTO, tarifas: { COMPRA: tarifaSimple("COMPRA") } }));
    expect(vista({ operacion: op, simulacion: s, sensibilidad: [] }).resumen.lineas[1]).toMatch(/^Orden \$ 13\.839,81 \+ comisión/);
  });

  it("sin tarifa ni historia no inventa comisión", () => {
    const op = operacion(A, "VENDER", 100n, "4613.27");
    const s = exito(simularOperacion(ESTADO, op, SIN_HISTORIA));
    const v = vista({ operacion: op, simulacion: s, sensibilidad: [] });
    expect(v.resumen.lineas[1]).toBe("Orden $ 461.327 · sin comisión: no hay tarifa ni historia para estimarla");
    expect(v.resumen.lineas[0]).toBe("Recibe $ 461.327");
  });

  it("los avisos del motor van aparte, en su lista", () => {
    const op = operacion(A, "COMPRAR", 9n, "4613.27");
    const s = exito(simularOperacion(ESTADO, op, SIN_HISTORIA));
    expect(vista({ operacion: op, simulacion: s, sensibilidad: [] }).resumen.avisos.join(" ")).toMatch(/pasa la caja registrada/);
    expect(vista().resumen.avisos).toEqual([]);
  });
});

describe("«La acción sola»: los campos paralelos, sin caja, sin peso y sin plan", () => {
  it("el resumen de la acción: Recibe, la orden y las acciones, sin «Caja» ni «pesa»", () => {
    const r = vista().resumen;
    expect(r.lineasAccion).toEqual([r.lineas[0], r.lineas[1], "FICTICIA-A 1.237 → 1.137 acciones"]);
    expect(r.lineasAccion.join(" ")).not.toMatch(/Caja|pesa|%  ?→/);
    // El del portafolio sigue como era.
    expect(r.lineas).toHaveLength(4);
  });
  it("los datos de la acción: la línea sin «Caja» y las fuentes sin el plan vigente", () => {
    const d = vista().datos;
    expect(d.lineaAccion).toBe("Precios al cierre del 25-mar-2027 (hace 1 día hábil)");
    expect(vista({ cierre: null }).datos.lineaAccion).toBe("La especie no tiene un cierre guardado");
    expect(d.fuentes.lineasAccion).toEqual(d.fuentes.lineas.filter((l) => !/^(Plan vigente|Sin plan vigente)/.test(l)));
    expect(d.fuentes.lineasAccion.join(" ")).not.toMatch(/Plan vigente|Caja/);
    expect(d.fuentes.lineasAccion.length).toBe(d.fuentes.lineas.length - 1);
    expect(d.linea).toContain("Caja:");
  });
  it("los avisos de caja o de portafolio no entran a los de la acción; los de la acción misma sí", () => {
    const op = operacion(A, "COMPRAR", 9n, "4613.27");
    const sCaja = exito(simularOperacion(ESTADO, op, SIN_HISTORIA));
    const conCaja = vista({ operacion: op, simulacion: sCaja, sensibilidad: [] }).resumen;
    expect(conCaja.avisos.join(" ")).toMatch(/pasa la caja registrada/);
    expect(conCaja.avisosAccion).toEqual([]);
    const sinCierre = { ...ESTADO, posiciones: ESTADO.posiciones.map((p) => (p.instrumentoId === idDe(A) ? { ...p, cierre: null } : p)) };
    const op2 = operacion(A, "VENDER", 5n, "4613.27");
    const s2 = exito(simularOperacion(sinCierre, op2, SIN_HISTORIA));
    const r2 = vista({ operacion: op2, simulacion: s2, sensibilidad: [] }).resumen;
    expect(r2.avisosAccion).toEqual(["Sin cierre guardado de FICTICIA-A: no se calcula su valor."]);
    expect(r2.avisos.length).toBeGreaterThan(0);
    // Sin cierre de OTRA especie, el aviso no es de la acción.
    const otra = { ...ESTADO, posiciones: ESTADO.posiciones.map((p) => (p.instrumentoId === idDe(B) ? { ...p, cierre: null } : p)) };
    const s3 = exito(simularOperacion(otra, operacion(A, "VENDER", 5n, "4613.27"), SIN_HISTORIA));
    expect(vista({ operacion: operacion(A, "VENDER", 5n, "4613.27"), simulacion: s3, sensibilidad: [] }).resumen.avisosAccion).toEqual([]);
  });
});

describe("el rótulo de los precios según el día y la hora (nunca «al día» cuando el cierre de hoy aún no se carga)", () => {
  // Colombia es UTC−5: 15:00Z son las 10:00; 22:30Z, las 17:30; 00:30Z del día siguiente, las 19:30 del anterior.
  const linea = (ahora: string, cierre: string, c: { atrasoHabil: number | null; hoyHabil: boolean | null }, modo: "linea" | "lineaAccion" = "lineaAccion") =>
    vista({ ahora: new Date(ahora), cierre: { precio: D("4560.5"), fecha: dia(cierre) }, ...c }).datos[modo];
  const PENDIENTE = "(el de hoy se carga después de las 18:00)";

  it("si el cierre es de hoy: «Precios al cierre de hoy, <fecha>»", () => {
    expect(linea("2027-03-26T23:30:00.000Z", "2027-03-26", { atrasoHabil: 0, hoyHabil: true })).toBe("Precios al cierre de hoy, 26-mar-2027");
  });
  it("hoy hábil, antes de las 17:00 (la barra aún no es definitiva): el cierre es el de ayer y el de hoy se carga después de las 18:00", () => {
    expect(linea("2027-03-26T15:00:00.000Z", "2027-03-25", { atrasoHabil: 0, hoyHabil: true })).toBe(`Precios al cierre del 25-mar-2027 ${PENDIENTE}`);
  });
  it("hoy hábil, entre las 17:00 y las 18:00 (cerró la rueda, falta la carga): lo mismo, y no dice «al día» ni «hace 1 día hábil»", () => {
    const l = linea("2027-03-26T22:30:00.000Z", "2027-03-25", { atrasoHabil: 1, hoyHabil: true });
    expect(l).toBe(`Precios al cierre del 25-mar-2027 ${PENDIENTE}`);
    expect(l).not.toMatch(/al día|hace/);
  });
  it("hoy hábil, después de la carga y sin el cierre de hoy: está atrasado y dice cuántos días hábiles", () => {
    expect(linea("2027-03-27T00:30:00.000Z", "2027-03-25", { atrasoHabil: 1, hoyHabil: true })).toBe("Precios al cierre del 25-mar-2027 (hace 1 día hábil)");
    expect(linea("2027-03-27T00:30:00.000Z", "2027-03-22", { atrasoHabil: 4, hoyHabil: true })).toBe("Precios al cierre del 22-mar-2027 (hace 4 días hábiles)");
  });
  it("un cierre más viejo que el del día hábil anterior: «hace N días hábiles», también antes de la carga", () => {
    expect(linea("2027-03-26T15:00:00.000Z", "2027-03-22", { atrasoHabil: 3, hoyHabil: true })).toBe("Precios al cierre del 22-mar-2027 (hace 3 días hábiles)");
  });
  it("fin de semana: el cierre del viernes es el último; no se promete carga ni se dice atraso", () => {
    expect(linea("2027-03-27T16:00:00.000Z", "2027-03-26", { atrasoHabil: 0, hoyHabil: false })).toBe("Precios al cierre del 26-mar-2027");
  });
  it("festivo: lo mismo (hoy no hay rueda)", () => {
    expect(linea("2027-03-22T16:00:00.000Z", "2027-03-19", { atrasoHabil: 0, hoyHabil: false })).toBe("Precios al cierre del 19-mar-2027");
  });
  it("sin saber el atraso, no afirma que el de hoy se carga después (hoy hábil, antes de la carga)", () => {
    expect(linea("2027-03-26T15:00:00.000Z", "2027-03-25", { atrasoHabil: null, hoyHabil: true })).toBe("Precios al cierre del 25-mar-2027");
  });

  describe("el margen de la carga: la corrida de las 18:00 tarda, y hasta 30 minutos después un cierre normal de ayer no es atraso", () => {
    // 18:00 en Bogotá son las 23:00Z. Ayer fue el último hábil: con la barra definitiva desde las 17:00 el atraso cuenta 1.
    const a = (hhmmZ: string) => linea(`2027-03-26T${hhmmZ}:00.000Z`, "2027-03-25", { atrasoHabil: 1, hoyHabil: true });
    it.each([["22:59", "17:59"], ["23:00", "18:00"], ["23:29", "18:29"]])("a las %s Z (%s en Bogotá) sigue diciendo que el de hoy se carga", (z) => {
      expect(a(z)).toBe(`Precios al cierre del 25-mar-2027 ${PENDIENTE}`);
    });
    it("a las 18:30 en Bogotá (23:30Z) ya es atraso real: «hace 1 día hábil»", () => {
      expect(a("23:30")).toBe("Precios al cierre del 25-mar-2027 (hace 1 día hábil)");
      expect(a("23:59")).toBe("Precios al cierre del 25-mar-2027 (hace 1 día hábil)");
    });
    it("el margen es una constante de 30 minutos y la hora de la carga sale de la del servicio", async () => {
      const { MARGEN_CARGA_MINUTOS } = await import("@/app/operar/practico/vista");
      expect(MARGEN_CARGA_MINUTOS).toBe(30);
    });
    it("a la medianoche de Bogotá (05:00Z) empieza otro día: el cierre de ayer es el último y el de hoy está por cargarse", () => {
      // A las 23:59 de Bogotá del 25 («hoy» es el 25), el cierre del 24 con la carga ya pasada sí es atraso.
      expect(linea("2027-03-26T04:59:00.000Z", "2027-03-24", { atrasoHabil: 1, hoyHabil: true })).toBe("Precios al cierre del 24-mar-2027 (hace 1 día hábil)");
      expect(linea("2027-03-26T05:00:00.000Z", "2027-03-25", { atrasoHabil: 0, hoyHabil: true })).toBe(`Precios al cierre del 25-mar-2027 ${PENDIENTE}`);
      expect(linea("2027-03-26T04:59:00.000Z", "2027-03-25", { atrasoHabil: 0, hoyHabil: true })).toBe("Precios al cierre de hoy, 25-mar-2027");
    });
  });

  it("si no se sabe si hoy es hábil o cuánto atraso hay, no inventa nada", () => {
    expect(linea("2027-03-26T15:00:00.000Z", "2027-03-25", { atrasoHabil: null, hoyHabil: null })).toBe("Precios al cierre del 25-mar-2027");
  });
  it("vale igual en los dos modos (con y sin caja) y nunca dice «(al día)»", () => {
    const c = { atrasoHabil: 0, hoyHabil: true };
    expect(linea("2027-03-26T15:00:00.000Z", "2027-03-25", c, "linea")).toBe(`Precios al cierre del 25-mar-2027 ${PENDIENTE} · Caja: certificada al 12-mar-2027`);
    for (const a of [0, 1, 2, null]) for (const h of [true, false, null]) expect(linea("2027-03-26T15:00:00.000Z", "2027-03-25", { atrasoHabil: a, hoyHabil: h })).not.toContain("al día");
  });
  it("la hora de la carga sale de la constante del servicio de precios", async () => {
    const { HORA_CORRIDA_COT } = await import("@/servicio-precios/programa");
    expect(PENDIENTE).toContain(`${HORA_CORRIDA_COT.hora}:${String(HORA_CORRIDA_COT.minuto).padStart(2, "0")}`);
  });
});

describe("datos al día", () => {
  it("una sola línea visible: precios al cierre de la fecha, los días hábiles y la caja", () => {
    expect(vista().datos.linea).toBe("Precios al cierre del 25-mar-2027 (hace 1 día hábil) · Caja: certificada al 12-mar-2027");
    expect(vista({ atrasoHabil: 3 }).datos.linea).toContain("(hace 3 días hábiles)");
    expect(vista({ atrasoHabil: 0 }).datos.linea).toBe("Precios al cierre del 25-mar-2027 · Caja: certificada al 12-mar-2027");
    expect(vista({ atrasoHabil: null }).datos.linea).toBe("Precios al cierre del 25-mar-2027 · Caja: certificada al 12-mar-2027");
    expect(vista().datos.linea).not.toContain("\n");
  });
  it("sin cierre lo dice; la caja escrita o sin certificación también", () => {
    expect(vista({ cierre: null }).datos.linea).toBe("La especie no tiene un cierre guardado · Caja: certificada al 12-mar-2027");
    expect(vista({ caja: { fuente: "ESCRITA", fechaCorte: null } }).datos.linea).toMatch(/Caja: su saldo \(no se guarda\)$/);
    expect(vista({ caja: { fuente: "SIN_CERTIFICACION", fechaCorte: null } }).datos.linea).toMatch(/Caja: sin certificación, se toma 0$/);
  });
  it("el resto va en «Fuentes de los datos»: fuente y hora de traída, precio de trii Pro, tarifa con su versión y plan", () => {
    const f = vista({ precioEscrito: D("4600") }).datos.fuentes;
    expect(f.titulo).toBe("Fuentes de los datos");
    expect(f.lineas).toEqual([
      "Fuente yahoo · traído el 25-mar-2027 a las 17:05",
      "Precio de trii Pro escrito por usted a las 17:30 (no se guarda)",
      "Tarifa de Trii para venta · versión 3 · desde el 11-ene-2027",
      "Plan vigente desde el 2-ene-2027",
    ]);
  });
  it("una fuente con caracteres raros no se muestra, y sin fuente ni hora no hay esa línea", () => {
    const f = vista({ cierre: { precio: D("1"), fecha: dia("2027-03-25"), fuente: "<b>x</b>" } }).datos.fuentes.lineas.join(" ");
    expect(f).not.toContain("<");
    expect(vista({ cierre: { precio: D("1"), fecha: dia("2027-03-25") } }).datos.fuentes.lineas[0]).toMatch(/^Tarifa/);
    expect(vista().datos.fuentes.lineas.join(" ")).not.toContain("trii Pro");
  });
  it("la tarifa estimada, sin tarifa ni historia, y sin plan vigente", () => {
    expect(vista({ planDesde: null }).datos.fuentes.lineas.at(-1)).toBe("Sin plan vigente");
    const op = operacion(A, "VENDER", 100n, "4613.27");
    const s = exito(simularOperacion(ESTADO, op, CONTEXTO));
    expect(vista({ operacion: op, simulacion: s, sensibilidad: [] }).datos.fuentes.lineas.at(-2)).toMatch(/^Comisión estimada con su historia de órdenes de venta \(no hay tarifa cargada\)/);
    const sin = exito(simularOperacion(ESTADO, op, SIN_HISTORIA));
    expect(vista({ operacion: op, simulacion: sin, sensibilidad: [] }).datos.fuentes.lineas.at(-2)).toMatch(/^Sin tarifa ni historia de órdenes: no se estima la comisión/);
  });
});

describe("su plan, dónde mirar, riesgo y límite", () => {
  it("«Su plan dice» marca alerta cuando la orden toca una regla", () => {
    const compraOp = operacion(A, "COMPRAR", 100n, "4613.27");
    const reglaMonto = regla({ id: "m", condicion: "MONTO_ORDEN_BAJO", nivel: D("500000"), accion: "NO_ACTUAR" });
    const simulacion = exito(simularOperacion({ ...ESTADO, reglas: [reglaMonto] }, compraOp, { ...CONTEXTO, tarifas: { COMPRA: tarifaSimple("COMPRA") } }));
    const v = vista({ operacion: compraOp, simulacion });
    expect(v.suPlan!.titulo).toBe("Su plan dice");
    expect(v.suPlan!.alerta).toBe(true);
    expect(v.suPlan!.lineas[0]).toMatch(/^Esta orden \(\$ 461\.327\) es menor que el mínimo por orden de su plan \(\$ 500\.000\)\./);
    const sin = vista({ simulacion: exito(simularOperacion(ESTADO, operacion(A, "VENDER", 100n, "4613.27"), CONTEXTO)) });
    expect(sin.suPlan).toEqual({ titulo: "Su plan dice", lineas: ["La orden no toca ninguna regla de su plan que rija hoy."], alerta: false });
  });

  it("«Dónde mirar» trae los puntos que cambian", () => {
    const v = vista();
    expect(v.dondeMirar.titulo).toBe("Dónde mirar");
    expect(v.dondeMirar.items.map((i) => i.nivel)).toEqual(["alta", "media"]);
    expect(v.dondeMirar.mas).toBeNull();
  });

  it("el riesgo dice «casi igual» si cambia menos de 0,5 puntos, y «aumenta» o «disminuye» si no (nunca «sube» ni «baja»: se confundiría con el precio)", () => {
    const r = (antes: number, despues: number) => vista({ analisis: { ...entradaCompleta().analisis!, volatilidad: { antes, despues } } }).riesgo.lineas[0];
    expect(r(0.184, 0.1881)).toBe("Casi igual: de 18,40 % a 18,81 %");
    expect(r(0.184, 0.1795)).toBe("Casi igual: de 18,40 % a 17,95 %");
    expect(r(0.184, 0.179)).toBe("Un poco menos: de 18,40 % a 17,90 %");
    expect(r(0.184, 0.19)).toBe("Un poco más: de 18,40 % a 19,00 %");
    expect(r(0.184, 0.178)).toBe("Un poco menos: de 18,40 % a 17,80 %");
    expect(r(0.184, 0.189)).toBe("Un poco más: de 18,40 % a 18,90 %");
    expect(vista().riesgo.titulo).toBe("Qué tanto se mueve su portafolio");
  });

  it("sin volatilidad (falta historia) lo dice", () => {
    const r = vista({ analisis: { ...entradaCompleta().analisis!, volatilidad: { antes: null, despues: 0.2 } } });
    expect(r.riesgo.lineas).toEqual(["No se calcula: falta historia de precios."]);
  });

  it("el límite frente al cierre, a trii Pro (si lo escribió) y al costo promedio", () => {
    const v = vista({ precioEscrito: D("4600") });
    expect(v.limite.titulo).toBe("Su precio límite");
    expect(v.limite.lineas).toEqual([
      "+1,16 % frente al cierre del 25-mar-2027 ($ 4.560,5)",
      "+0,29 % frente al precio de trii Pro ($ 4.600)",
      "+11,89 % frente a su costo promedio con comisión de compra ($ 4.122,88)",
    ]);
  });

  it("un límite por debajo lleva el signo menos", () => {
    expect(vista({ cierre: { precio: D("5000"), fecha: dia("2027-03-25") } }).limite.lineas[0]).toBe("−7,73 % frente al cierre del 25-mar-2027 ($ 5.000)");
  });

  it("sin precio escrito, sin cierre o sin costo, esas líneas no salen o lo dicen", () => {
    expect(vista().limite.lineas).toHaveLength(2);
    expect(vista({ cierre: null, costoVivoConComision: null }).limite.lineas).toEqual(["Sin cierre guardado: no hay con qué comparar el precio límite."]);
  });
});

const ROTULO_TICK = "inferida de la historia (2025-2026), sin fuente oficial";
const CTX_VENTA = { ...CONTEXTO, tarifas: { VENTA: tarifaSimple("VENTA") } };
/** La vista de una venta de 100 FICTICIA-A al precio dado, con la sensibilidad real (la que redondea al salto de precio). */
const ventaA = (precio: string) => {
  const op = operacion(A, "VENDER", 100n, precio);
  return vista({ operacion: op, simulacion: exito(simularOperacion(ESTADO, op, CTX_VENTA)), sensibilidad: sensibilidadDePrecio(ESTADO, op, CTX_VENTA) }).sensibilidad;
};

describe("sensibilidad · el salto de precio (S-TICK)", () => {
  it("la tabla trae el rótulo literal del salto en `tick` (una sola fuente; la pantalla lo pinta una vez) y no lo repite en sus notas", () => {
    const s = vista().sensibilidad;
    expect(s.tick).toEqual({ rotulo: ROTULO_TICK, enBorde: false });
    expect(s.notas.some((n) => n.includes(ROTULO_TICK))).toBe(false);
  });
  it("el rótulo sale de la inferencia (src/bolsa/tick.ts), no de un texto aparte", () => {
    expect(tickDe([D("4000")]).rotulo).toBe(ROTULO_TICK);
  });
  it("lejos de un borde y con las cinco filas: sin aviso del paso mayor ni de filas repetidas", () => {
    const s = vista().sensibilidad;
    expect(s.filas).toHaveLength(5);
    expect(s.notas).toEqual(["Cada porcentaje es el del precio mostrado: los precios van al salto de precio más cercano."]);
    expect(s.tick!.enBorde).toBe(false);
  });
  it("con un salto grueso salen menos de 5 filas, sin huecos: cada fila trae precio, comisión y resultado, y las notas lo dicen", () => {
    const s = ventaA("200"); // −2 % → 195, −1 % y +1 % caen en 200 (el límite) y +2 % → 205
    expect(s.filas.map((f) => f.etiqueta)).toEqual(["−2,50 %", "Su límite", "+2,50 %"]);
    expect(s.filas.map((f) => f.precio)).toEqual(["$ 195", "$ 200", "$ 205"]);
    for (const f of s.filas) for (const c of [f.precio, f.comision, f.resultado]) expect(c.length).toBeGreaterThan(0);
    expect(s.tick!.rotulo).toBe(ROTULO_TICK);
    expect(s.notas.some((n) => /una sola vez/.test(n))).toBe(true);
  });
  it("B4 · la etiqueta dice el % REAL del precio que se muestra, no el nominal que el redondeo aleja", () => {
    const s = ventaA("4613.27");
    expect(s.filas.map((f) => [f.etiqueta, f.precio])).toEqual([["−2,02 %", "$ 4.520"], ["−1,05 %", "$ 4.565"], ["Su límite", "$ 4.613,27"], ["+1,01 %", "$ 4.660"], ["+1,99 %", "$ 4.705"]]);
    // Cuando el tick no aleja el precio, el real coincide con el nominal.
    expect(ventaA("1000").filas.map((f) => f.etiqueta)).toEqual(["−2,00 %", "−1,00 %", "Su límite", "+1,00 %", "+2,00 %"]);
  });
  it("un precio muy bajo deja solo la fila del límite y la tabla sigue sin huecos", () => {
    const s = ventaA("100");
    expect(s.filas.map((f) => f.etiqueta)).toEqual(["Su límite"]);
    expect(s.notas.some((n) => /una sola vez/.test(n))).toBe(true);
  });
  it("si un precio redondeado cae en el borde de 5.000, avisa que se usó el paso mayor y que no está verificado", () => {
    const s = ventaA("4950"); // +1 % = 4.999,5 → 5.000
    expect(s.filas.some((f) => f.precio === "$ 5.000")).toBe(true);
    expect(s.tick).toEqual({ rotulo: ROTULO_TICK, enBorde: true });
    expect(s.notas.some((n) => /paso mayor/.test(n))).toBe(false);
  });
  it("sin filas de sensibilidad no hay notas ni bloque del salto de precio", () => {
    expect(vista({ sensibilidad: [] }).sensibilidad.notas).toEqual([]);
    expect(vista({ sensibilidad: [] }).sensibilidad.tick).toBeNull();
  });
});

describe("sensibilidad", () => {
  it("cinco filas con la etiqueta, el precio, la comisión y lo que recibe", () => {
    const s = vista().sensibilidad;
    expect(s.titulo).toBe("A otros precios, con su comisión real");
    expect(s.encabezados).toEqual({ precio: "Precio", comision: "Comisión", resultado: "Recibe" });
    expect(s.filas.map((f) => f.etiqueta)).toEqual(["−2,02 %", "−1,05 %", "Su límite", "+1,01 %", "+1,99 %"]);
    expect(s.filas.map((f) => f.esLimite)).toEqual([false, false, true, false, false]);
    expect(s.filas[2]!.precio).toBe("$ 4.613,27");
    expect(s.filas[2]!.resultado).toBe(vista().resumen.lineas[0]!.replace("Recibe ", ""));
  });
  it("en una compra el encabezado dice «Paga» y avisa cuando pasa la caja", () => {
    const op = operacion(A, "COMPRAR", 8n, "4700");
    const ctx = { ...CONTEXTO, tarifas: { COMPRA: tarifaSimple("COMPRA") } };
    const s = vista({ operacion: op, simulacion: exito(simularOperacion(ESTADO, op, ctx)), sensibilidad: sensibilidadDePrecio(ESTADO, op, ctx) }).sensibilidad;
    expect(s.encabezados.resultado).toBe("Paga");
    // El sufijo de caja ya no va en el texto: es una marca aparte, que el modo «con mi plan y portafolio» pinta.
    expect(s.filas.map((f) => f.superaCaja)).toEqual([false, false, false, true, true]);
    expect(s.filas.some((f) => /caja/i.test(f.resultado))).toBe(false);
  });
  it("una fila sin cálculo dice «no se calcula» y sin comisión estimada lo dice", () => {
    const op = operacion(A, "COMPRAR", 1n, "9999999999999");
    const s = vista({ operacion: op, simulacion: exito(simularOperacion(ESTADO, op, SIN_HISTORIA)), sensibilidad: sensibilidadDePrecio(ESTADO, op, SIN_HISTORIA) }).sensibilidad;
    expect(s.filas.map((f) => f.resultado === "no se calcula")).toEqual([false, false, false, true, true]);
    expect(s.filas[0]!.comision).toBe("sin estimar");
    expect(s.filas[3]!.comision).toBe("—");
  });
});

describe("historia de la especie", () => {
  it("con historia: variaciones con su «desde», rango de 12 meses con fechas, posición del límite, volatilidad, costo y ganancia sin vender", () => {
    const h = vista().historia;
    expect(h.titulo).toMatch(/^FICTICIA-A en su historia \(precio, al \d+-[a-z]{3}-\d{4}\)$/);
    expect(h.lineas[0]).toMatch(/^1 mes: [−+]?\d+,\d\d % \(desde el \d+-[a-z]{3}-\d{4}\)$/);
    expect(h.lineas[1]).toMatch(/^3 meses: [−+]?\d+,\d\d % \(desde el \d+-[a-z]{3}-\d{4}\)$/);
    expect(h.lineas[2]).toMatch(/^12 meses: [−+]?\d+,\d\d % \(desde el \d+-[a-z]{3}-\d{4}\)$/);
    const resto = h.lineas.slice(3).join(" | ");
    expect(resto).toMatch(/Mínimo de 12 meses: \$ [\d.,]+ \(el \d+-[a-z]{3}-\d{4}\) · máximo: \$ [\d.,]+ \(el /);
    expect(resto).toMatch(/Qué tanto se mueve el precio: .* alrededor de [\d,]+ % arriba o abajo/);
    expect(resto).toMatch(/Costo promedio \(con comisión de compra\): \$ 1\.243,24 · ganancia o pérdida sin vender: [+−][\d,]+ %/);
  });
  it("la ganancia o pérdida sin vender dice con qué precio: el cierre, el de trii Pro escrito, nunca el límite", () => {
    const l = (c = {}) => vista(c).historia.lineas.find((x) => x.startsWith("Costo promedio"))!;
    expect(l()).toBe("Costo promedio (con comisión de compra): $ 1.243,24 · ganancia o pérdida sin vender: +4,57 %, con el cierre del 25-mar-2027");
    expect(l({ precioEscrito: D("1500"), especie: especieConHistoria(37, "1300", "1500") })).toMatch(/sin vender: \+20,65 %, con \$ 1\.500, el precio de trii Pro que escribió$/);
    // Sin cierre ni precio escrito no hay con qué medirla: la línea no la trae.
    expect(l({ cierre: null })).toBe("Costo promedio (con comisión de compra): $ 1.243,24");
  });

  it("el límite queda en un punto del rango, o por debajo o por encima de él", () => {
    const base = especieConHistoria();
    if (base.estado !== "OK" || base.rango === null) throw new Error("se esperaba un rango");
    const medio = String((base.rango.minimo.precio + base.rango.maximo.precio) / 2);
    const con = (limite: string) => vista({ especie: especieConHistoria(37, limite) }).historia.lineas.join(" | ");
    expect(con(medio)).toMatch(/su precio límite está (cerca del mínimo del año|a mitad de camino|cerca del máximo del año) \(\d+ % del camino entre el mínimo y el máximo\)/);
    expect(con("1")).toMatch(/su precio límite está por debajo del mínimo de 12 meses/);
    expect(con("99999")).toMatch(/su precio límite está por encima del máximo de 12 meses/);
  });
  it("historia corta: dice cuántos días hay y cuántos hacen falta; sin rango ni variaciones", () => {
    const h = vista({ especie: { estado: "HISTORIA_CORTA", dias: 100 } }).historia;
    expect(h.lineas).toEqual(["Historia corta: 100 días con cierre; hacen falta 250 para calcular cambios, mínimo, máximo y movimiento del precio."]);
  });
  it("sin cierres", () => {
    expect(vista({ especie: { estado: "SIN_CIERRES" } }).historia.lineas).toEqual(["La especie no tiene cierres guardados."]);
  });
  it("con un evento (escisión o salto) no muestra el rango crudo y lo explica", () => {
    const base = especieConHistoria();
    if (base.estado !== "OK") throw new Error("se esperaba OK");
    const h = vista({ especie: { ...base, estado: "CON_EVENTO", rango: null } }).historia.lineas.join(" | ");
    expect(h).not.toMatch(/Mínimo de 12 meses/);
    expect(h).toMatch(/escisión o un salto de precio/);
  });
  it("avisa el hueco de más de 10 días y los huecos de las ventanas", () => {
    const base = especieConHistoria();
    if (base.estado !== "OK") throw new Error("se esperaba OK");
    const h = vista({ especie: { ...base, hueco: { dias: 15, desde: "2027-01-05", hasta: "2027-01-20" }, ventanas: [{ meses: 1, variacion: null, desde: null }, ...base.ventanas.slice(1)] } }).historia.lineas.join(" | ");
    expect(h).toContain("1 mes: la historia no alcanza");
    expect(h).toContain("Hay un hueco de 15 días sin cierres entre el 5-ene-2027 y el 20-ene-2027.");
  });
  it("sin volatilidad ni costo, lo dice", () => {
    const base = especieConHistoria();
    if (base.estado !== "OK") throw new Error("se esperaba OK");
    const h = vista({ especie: { ...base, volatilidadAnual: null, costoPromedio: null, sinVenderPct: null } }).historia.lineas.join(" | ");
    expect(h).toContain("Qué tanto se mueve el precio: no se calcula con su historia");
    expect(h).toContain("Costo promedio: sin costo registrado");
  });
});

describe("proyección de la especie", () => {
  it("dice que no es una predicción, con p5, p50 y p95 a 3 y 12 meses desde el precio de referencia", () => {
    const p = vista().proyeccion;
    expect(p.titulo).toBe("Proyección de FICTICIA-A (no es una predicción)");
    expect(p.lineas[0]).toBe("A 3 meses: en 9 de cada 10 escenarios simulados el precio queda entre $ 3.800 y $ 5.601; la mitad queda por debajo de $ 4.650");
    expect(p.lineas[1]).toBe("A 12 meses: en 9 de cada 10 escenarios simulados el precio queda entre $ 3.100 y $ 7.200; la mitad queda por debajo de $ 4.901");
    expect(p.lineas[2]).toBe("Escenarios simulados con la historia de precios de la acción, desde $ 4.560,5 (su último cierre). No es una predicción; no cuentan los dividendos.");
  });
  it("el texto sigue la referencia REALMENTE usada: con precio escrito pero otra referencia, dice el cierre", () => {
    expect(vista({ precioEscrito: D("4600") }).proyeccion.lineas.at(-1)).toContain("desde $ 4.560,5 (su último cierre)");
  });
  it("con el precio de trii Pro la referencia es ese precio", () => {
    const ok = { ...entradaCompleta().proyeccion!, referencia: 4600 } as never;
    expect(vista({ precioEscrito: D("4600"), proyeccion: ok }).proyeccion.lineas.at(-1)).toContain("desde $ 4.600 (el precio de trii Pro que escribió)");
  });
  it("historia corta, sin cierres o sin cálculo: lo dice y no inventa cifras", () => {
    expect(vista({ proyeccion: { estado: "HISTORIA_CORTA", dias: 100 } }).proyeccion.lineas).toEqual(["No se calcula: hacen falta 250 días con cierre y hay 100."]);
    expect(vista({ proyeccion: { estado: "SIN_CIERRES" } }).proyeccion.lineas).toEqual(["No se calcula: la especie no tiene cierres guardados."]);
    expect(vista({ proyeccion: null }).proyeccion.lineas).toEqual(["No se pudo calcular en esta simulación."]);
  });
});

describe("con el análisis en null", () => {
  it("cada bloque que depende de él dice «no se pudo calcular»", () => {
    const v = vista({ analisis: null, especie: null, proyeccion: null });
    expect(v.dondeMirar.items).toEqual([]);
    expect(v.dondeMirar.vacio).toBe("No se pudo calcular en esta simulación.");
    expect(v.riesgo.lineas).toEqual(["No se pudo calcular en esta simulación."]);
    expect(v.historia.lineas).toEqual(["No se pudo calcular en esta simulación."]);
    expect(v.proyeccion.lineas).toEqual(["No se pudo calcular en esta simulación."]);
    // Lo que no depende del análisis sigue completo.
    expect(v.titular).toContain("Vender");
    expect(v.sensibilidad.filas).toHaveLength(5);
    expect(v.limite.lineas.length).toBeGreaterThan(0);
  });
});

describe("forma", () => {
  it("lleva solo texto, sin ids, y mide menos de 6 KiB", () => {
    const v = vista();
    expect(() => hojas(v)).not.toThrow();
    expect(JSON.stringify(v)).not.toMatch(/id-ficticia|regla-interna|instrumentoId/);
    expect(Buffer.byteLength(JSON.stringify(v), "utf8")).toBeLessThan(6 * 1024);
  });
  it("no muta la entrada", () => {
    const e = entradaCompleta();
    const antes = JSON.stringify(e, (_k, x: unknown) => (typeof x === "bigint" ? `${x}n` : x));
    aVistaPractica(e);
    expect(JSON.stringify(e, (_k, x: unknown) => (typeof x === "bigint" ? `${x}n` : x))).toBe(antes);
  });
  it("la hora de hoy sale en la zona de Colombia", () => {
    expect(AHORA.toISOString()).toBe("2027-03-26T22:30:00.000Z");
    void cambioFicticio;
  });
});

describe("pesos enteros en la historia y la proyección", () => {
  it("los percentiles y el mínimo y el máximo de 12 meses van en pesos enteros; el precio de referencia conserva sus decimales", () => {
    const l = vista({ proyeccion: { estado: "OK", referencia: 4560.5, puntos: [{ mes: 3, p5: 7385.85, p50: 7386.4, p95: 7999.5 }, { mes: 12, p5: 99.456, p50: 100.4, p95: 12.349 }] } }).proyeccion.lineas;
    expect(l[0]).toBe("A 3 meses: en 9 de cada 10 escenarios simulados el precio queda entre $ 7.386 y $ 8.000; la mitad queda por debajo de $ 7.386");
    // Por debajo de $ 100 los centavos cuentan: sin ellos la cifra no dice nada.
    expect(l[1]).toBe("A 12 meses: en 9 de cada 10 escenarios simulados el precio queda entre $ 99,46 y $ 12,35; la mitad queda por debajo de $ 100");
    expect(l[2]).toContain("desde $ 4.560,5 (su último cierre)");
  });
  it("el rango de 12 meses, también", () => {
    const base = especieConHistoria();
    if (base.estado !== "OK" || base.rango === null) throw new Error("se esperaba un rango");
    const rango = { ...base.rango, minimo: { ...base.rango.minimo, precio: 3900.4 }, maximo: { ...base.rango.maximo, precio: 4899.6 } };
    expect(vista({ especie: { ...base, rango } }).historia.lineas.join(" | ")).toMatch(/Mínimo de 12 meses: \$ 3\.900 \(el .*\) · máximo: \$ 4\.900 \(el /);
  });
});
