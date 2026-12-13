// S3 · fecha ex y efecto del dividendo en una operación simulada (src/operar/decision/dividendo.ts). Puro y en Decimal.
// Datos inventados: especies FICT*, fechas de 2027. La regla ex exacta sigue por verificar (P12): toda orden cuyo
// resultado depende de ella sale POR_VERIFICAR.
import { Prisma } from "@prisma/client";
import { describe, expect, it } from "vitest";
import { proximos, proximosEnUsd, type DecretoVigente, type Proximo } from "@/datos-oficiales/decretos/proximos";
import type { CalendarioBvc } from "@/precios/negociacion";
import { efectoDelDividendo, IMPUESTOS_POR_CONFIRMAR, type EntradaDividendo } from "@/operar/decision/dividendo";

const dia = (iso: string) => new Date(`${iso}T00:00:00Z`);
const D = (v: string) => new Prisma.Decimal(v);
const CAL: CalendarioBvc = { noHabiles: new Set<string>(), aniosCubiertos: new Set([2027]) };
const calConFestivos = (...f: string[]): CalendarioBvc => ({ noHabiles: new Set(f), aniosCubiertos: new Set([2027]) });

const vigente = (c: Partial<DecretoVigente> = {}): DecretoVigente => ({
  id: "dec-1", instrumentoId: "ins-a", nemotecnico: "FICTA", tipo: "ORDINARIO", cuota: 1, moneda: "COP", valorPorAccion: D("2.613719"),
  fechaAnuncio: dia("2027-03-17"), fechaEx: dia("2027-06-16"), fechaPago: dia("2027-06-23"), referenciaOficial: "sfc:FICT-1237", version: 1,
  vigente: true, anulada: false, ...c,
});
const HOY = dia("2027-06-09");
const lista = (decretos: DecretoVigente[], hoy = HOY): Proximo[] => proximos(decretos, new Map(), hoy);

const entrada = (c: Partial<EntradaDividendo> = {}): EntradaDividendo => ({
  proximos: lista([vigente()]), especie: "FICTA", lado: "COMPRA", cantidad: 100n, fechaOrden: dia("2027-06-10"), hoy: HOY,
  tenenciaActual: 500n, equilibrio: null, calendario: CAL, ...c,
});
const conDecreto = (e: EntradaDividendo) => {
  const r = efectoDelDividendo(e);
  if (r.tipo !== "CON_DECRETO") throw new Error(`se esperaba CON_DECRETO y salió ${r.tipo}`);
  return r;
};

describe("dividendo · COMPRA", () => {
  it("antes de la ex cobra: fecha ex, pago, valor, bruto = valor × Q, impuestos por confirmar", () => {
    const r = conDecreto(entrada());
    expect(r.cobra).toBe("CUMPLE");
    expect(r.fechaEx).toEqual(dia("2027-06-16"));
    expect(r.fechaPago).toEqual(dia("2027-06-23"));
    expect(r.valorPorAccion.toString()).toBe("2.613719");
    expect(r.bruto.toString()).toBe("261.3719");
    expect(r.impuestos).toBe(IMPUESTOS_POR_CONFIRMAR);
    expect(IMPUESTOS_POR_CONFIRMAR).toBe("IMPUESTOS_POR_CONFIRMAR");
    expect(r.diasHabilesALaEx).toBe(5);
    expect(r.brutoQueDejaDeCobrar).toBeNull();
  });

  it("con S*: equilibrio con dividendo = S* − valor, SUBIDO al tick (un precio que se puede poner en el broker)", () => {
    expect(conDecreto(entrada({ equilibrio: D("100.1") })).equilibrioConDividendo?.toString()).toBe("100");
    expect(conDecreto(entrada({ equilibrio: D("1000.1") })).equilibrioConDividendo?.toString()).toBe("1000");
    expect(conDecreto(entrada({ equilibrio: D("1002.7") })).equilibrioConDividendo?.toString()).toBe("1005");
  });
  it("el equilibrio con dividendo que ya cae en el tick se queda donde está; sobre 5.000 usa el paso de 10", () => {
    expect(conDecreto(entrada({ equilibrio: D("102.613719") })).equilibrioConDividendo?.toString()).toBe("100");
    expect(conDecreto(entrada({ equilibrio: D("5102.613719") })).equilibrioConDividendo?.toString()).toBe("5100");
    expect(conDecreto(entrada({ equilibrio: D("5103.5") })).equilibrioConDividendo?.toString()).toBe("5110");
  });
  it("si el dividendo supera al equilibrio, queda el primer tick (nunca cero ni negativo)", () => {
    expect(conDecreto(entrada({ equilibrio: D("2") })).equilibrioConDividendo?.toString()).toBe("5");
  });

  it("sin S*: equilibrio nulo", () => {
    expect(conDecreto(entrada()).equilibrioConDividendo).toBeNull();
  });

  it("el último día hábil antes de la ex cobra; el día ex y el siguiente, no se afirman; después de la ex no cobra", () => {
    expect(conDecreto(entrada({ fechaOrden: dia("2027-06-15") })).cobra).toBe("CUMPLE");
    expect(conDecreto(entrada({ fechaOrden: dia("2027-06-16") })).cobra).toBe("POR_VERIFICAR");
    const despues = conDecreto(entrada({ fechaOrden: dia("2027-06-17"), equilibrio: D("100") }));
    expect(despues.cobra).toBe("NO_CUMPLE");
    expect(despues.equilibrioConDividendo).toBeNull();
  });

  it("POR_VERIFICAR no calcula equilibrio (no es un hecho)", () => {
    expect(conDecreto(entrada({ fechaOrden: dia("2027-06-16"), equilibrio: D("100") })).equilibrioConDividendo).toBeNull();
  });

  it("con un festivo la víspera, la orden del día festivo depende de la regla: POR_VERIFICAR", () => {
    const cal = calConFestivos("2027-06-15");
    expect(conDecreto(entrada({ calendario: cal, fechaOrden: dia("2027-06-14") })).cobra).toBe("CUMPLE");
    expect(conDecreto(entrada({ calendario: cal, fechaOrden: dia("2027-06-15") })).cobra).toBe("POR_VERIFICAR");
  });

  it("el año de la ex sin calendario sembrado: nunca un hecho", () => {
    const sinAnio: CalendarioBvc = { noHabiles: new Set(), aniosCubiertos: new Set() };
    const r = conDecreto(entrada({ calendario: sinAnio }));
    expect(r.cobra).toBe("POR_VERIFICAR");
    expect(r.calendarioCubreLaEx).toBe(false);
  });
});

describe("dividendo · días hábiles a la ex", () => {
  it("ex hoy: 0 días", () => {
    const r = conDecreto(entrada({ hoy: dia("2027-06-16"), fechaOrden: dia("2027-06-16"), proximos: lista([vigente()], dia("2027-06-16")) }));
    expect(r.diasHabilesALaEx).toBe(0);
    expect(r.cobra).toBe("POR_VERIFICAR");
  });

  it("ex mañana: 1 día hábil", () => {
    const hoy = dia("2027-06-15");
    const r = conDecreto(entrada({ hoy, fechaOrden: hoy, proximos: lista([vigente()], hoy) }));
    expect(r.diasHabilesALaEx).toBe(1);
    expect(r.exEnDiaNoHabil).toBe(false);
  });

  it("ex en un festivo: no cuenta ese día y se avisa", () => {
    const hoy = dia("2027-06-15");
    const r = conDecreto(entrada({ hoy, fechaOrden: hoy, calendario: calConFestivos("2027-06-16"), proximos: lista([vigente()], hoy) }));
    expect(r.diasHabilesALaEx).toBe(0);
    expect(r.exEnDiaNoHabil).toBe(true);
  });

  it("los fines de semana no cuentan", () => {
    const hoy = dia("2027-06-11"); // viernes
    const r = conDecreto(entrada({ hoy, fechaOrden: hoy, proximos: lista([vigente()], hoy) }));
    expect(r.diasHabilesALaEx).toBe(3);
  });
});

describe("dividendo · VENTA", () => {
  const venta = (c: Partial<EntradaDividendo> = {}) => conDecreto(entrada({ lado: "VENTA", ...c }));

  it("antes de la ex deja de cobrar valor × Q", () => {
    const r = venta({ cantidad: 100n });
    expect(r.cobra).toBe("NO_CUMPLE");
    expect(r.brutoQueDejaDeCobrar?.toString()).toBe("261.3719");
    expect(r.brutoQuePodriaDejarDeCobrar).toBeNull();
    expect(r.equilibrioConDividendo).toBeNull();
  });

  it("en una venta, bruto = valor × min(Q, tenencia)", () => {
    expect(venta({ cantidad: 100n, tenenciaActual: 40n }).bruto.toString()).toBe("104.54876");
    expect(venta({ cantidad: 100n, tenenciaActual: -3n }).bruto.toString()).toBe("0");
  });

  it("lo que deja de cobrar no pasa de la tenencia", () => {
    expect(venta({ cantidad: 100n, tenenciaActual: 40n }).brutoQueDejaDeCobrar?.toString()).toBe("104.54876");
  });

  it("vender el día de la ex depende de la regla: POR_VERIFICAR", () => {
    const r = venta({ fechaOrden: dia("2027-06-16") });
    expect(r.cobra).toBe("POR_VERIFICAR");
    expect(r.brutoQueDejaDeCobrar).toBeNull();
    expect(r.brutoQuePodriaDejarDeCobrar?.toString()).toBe("261.3719");
    expect(r.equilibrioConDividendo).toBeNull();
  });

  it("vender después de la ex conserva el dividendo", () => {
    const r = venta({ fechaOrden: dia("2027-06-17") });
    expect(r.cobra).toBe("CUMPLE");
    expect(r.brutoQueDejaDeCobrar).toBeNull();
    expect(r.brutoQuePodriaDejarDeCobrar).toBeNull();
  });
});

describe("dividendo · varias cuotas, sin decreto, rechazos", () => {
  const dos = [
    vigente({ id: "c2", cuota: 2, fechaEx: dia("2027-09-15"), fechaPago: dia("2027-09-22"), valorPorAccion: D("1.5") }),
    vigente({ id: "c1" }),
  ];

  it("la próxima ex manda y las demás van en la lista", () => {
    const r = conDecreto(entrada({ proximos: lista(dos) }));
    expect(r.decretos.map((d) => d.cuota)).toEqual([1]);
    expect(r.fechaEx).toEqual(dia("2027-06-16"));
    expect(r.otrasCuotas.map((c) => [c.cuota, c.fechaEx.toISOString().slice(0, 10), c.valorPorAccion.toString()])).toEqual([[2, "2027-09-15", "1.5"]]);
  });

  it("otra especie no cuenta", () => {
    const r = conDecreto(entrada({ especie: "FICTB", proximos: lista([...dos, vigente({ id: "b", nemotecnico: "FICTB", instrumentoId: "ins-b", fechaEx: dia("2027-07-14"), fechaPago: dia("2027-07-21") })]) }));
    expect(r.fechaEx).toEqual(dia("2027-07-14"));
    expect(r.otrasCuotas).toEqual([]);
  });

  it("sin decretos de la especie: SIN_DECRETO", () => {
    expect(efectoDelDividendo(entrada({ proximos: [] })).tipo).toBe("SIN_DECRETO");
    expect(efectoDelDividendo(entrada({ especie: "FICTZ" })).tipo).toBe("SIN_DECRETO");
  });

  it("un decreto anulado se ignora", () => {
    const solo = lista([vigente({ id: "x", anulada: true })]);
    expect(efectoDelDividendo(entrada({ proximos: solo })).tipo).toBe("SIN_DECRETO");
    const mezcla = lista([vigente({ id: "x", anulada: true }), vigente({ id: "ok", cuota: 2, fechaEx: dia("2027-09-15"), fechaPago: dia("2027-09-22") })]);
    expect(conDecreto(entrada({ proximos: mezcla })).decretos.map((d) => d.cuota)).toEqual([2]);
  });

  it("una ex anterior a hoy (lista vieja) se ignora", () => {
    const vieja = lista([vigente({ fechaEx: dia("2027-06-01"), fechaPago: dia("2027-06-08") })], dia("2027-05-01"));
    expect(efectoDelDividendo(entrada({ proximos: vieja })).tipo).toBe("SIN_DECRETO");
  });

  it.each([0n, -5n])("Q = %s se rechaza", (q) => {
    expect(efectoDelDividendo(entrada({ cantidad: q }))).toEqual({ tipo: "RECHAZADA", motivo: "CANTIDAD_INVALIDA" });
  });

  it("orden con fecha anterior a hoy se rechaza", () => {
    expect(efectoDelDividendo(entrada({ fechaOrden: dia("2027-06-08") }))).toEqual({ tipo: "RECHAZADA", motivo: "FECHA_INVALIDA" });
  });

  it("no modifica sus entradas", () => {
    const e = entrada({ proximos: lista(dos) });
    const texto = (ps: readonly Proximo[]) => ps.map((p) => `${p.id}|${p.fechaEx.toISOString()}|${p.valorPorAccion.toString()}|${p.tenencia}`);
    const antes = texto(e.proximos);
    efectoDelDividendo(e);
    expect(texto(e.proximos)).toEqual(antes);
  });
});

describe("dividendo · calendario que cruza de año", () => {
  const exEnero = [vigente({ fechaEx: dia("2028-01-03"), fechaPago: dia("2028-01-10") })];
  const hoy = dia("2027-12-28");
  const cal = (...anios: number[]): CalendarioBvc => ({ noHabiles: new Set<string>(), aniosCubiertos: new Set(anios) });
  const e = (calendario: CalendarioBvc, fechaOrden = dia("2027-12-30")) => entrada({ hoy, fechaOrden, proximos: lista(exEnero, hoy), calendario });

  it("el día hábil anterior cae en el año anterior sin sembrar: no es un hecho", () => {
    const r = conDecreto(e(cal(2028)));
    expect(r.cobra).toBe("POR_VERIFICAR");
    expect(r.calendarioCubreLaEx).toBe(false);
  });

  it("con los dos años sembrados sí es un hecho", () => {
    const r = conDecreto(e(cal(2027, 2028)));
    expect(r.cobra).toBe("CUMPLE");
    expect(r.calendarioCubreLaEx).toBe(true);
  });

  it("el año de hoy sin sembrar (el tramo hoy-ex lo cruza): no es un hecho", () => {
    const largo = entrada({ hoy, fechaOrden: dia("2027-12-30"), proximos: lista([vigente({ fechaEx: dia("2028-01-10"), fechaPago: dia("2028-01-17") })], hoy), calendario: cal(2028) });
    expect(conDecreto(largo).calendarioCubreLaEx).toBe(false);
    expect(conDecreto(largo).cobra).toBe("POR_VERIFICAR");
  });
});

describe("dividendo · mismas ex, horas y días no hábiles", () => {
  it("ordinario y extraordinario con la misma ex: suma el valor y el bruto, y lista los dos", () => {
    const r = conDecreto(entrada({ proximos: lista([
      vigente({ id: "o" }),
      vigente({ id: "x", tipo: "EXTRAORDINARIO", cuota: 2, valorPorAccion: D("0.386281"), fechaPago: dia("2027-06-30") }),
    ]) }));
    expect(r.valorPorAccion.toString()).toBe("3");
    expect(r.bruto.toString()).toBe("300");
    expect(r.fechaPago).toEqual(dia("2027-06-30"));
    expect(r.decretos.map((d) => d.id)).toEqual(["o", "x"]);
    expect(r.otrasCuotas).toEqual([]);
  });

  it("una escisión con la misma ex no es dinero por acción: no entra en valor, bruto ni equilibrio, pero se lista con su tipo", () => {
    const r = conDecreto(entrada({ equilibrio: D("100"), proximos: lista([
      vigente({ id: "o" }),
      vigente({ id: "e", tipo: "FRACCION_ESCISION", cuota: 2, valorPorAccion: D("7.5") }),
    ]) }));
    expect(r.valorPorAccion.toString()).toBe("2.613719");
    expect(r.bruto.toString()).toBe("261.3719");
    expect(r.equilibrioConDividendo?.toString()).toBe("100");
    expect(r.decretos.map((d) => [d.id, d.tipo, d.enEfectivo])).toEqual([["o", "ORDINARIO", true], ["e", "FRACCION_ESCISION", false]]);
  });

  it("dos decretos con la misma ex de OTRA especie no se suman", () => {
    const r = conDecreto(entrada({ proximos: lista([
      vigente({ id: "a" }),
      vigente({ id: "b1", instrumentoId: "ins-b", nemotecnico: "FICTB", valorPorAccion: D("9") }),
      vigente({ id: "b2", instrumentoId: "ins-b", nemotecnico: "FICTB", tipo: "EXTRAORDINARIO", cuota: 2, valorPorAccion: D("4") }),
    ]) }));
    expect(r.valorPorAccion.toString()).toBe("2.613719");
    expect(r.decretos.map((d) => d.id)).toEqual(["a"]);
  });

  it("hoy o la orden con hora distinta de medianoche: FECHA_INVALIDA", () => {
    expect(efectoDelDividendo(entrada({ fechaOrden: new Date("2027-06-10T13:00:00Z") }))).toEqual({ tipo: "RECHAZADA", motivo: "FECHA_INVALIDA" });
    expect(efectoDelDividendo(entrada({ hoy: new Date("2027-06-09T05:00:00Z") }))).toEqual({ tipo: "RECHAZADA", motivo: "FECHA_INVALIDA" });
  });

  it("ex en festivo y orden posterior: no cobra", () => {
    const r = conDecreto(entrada({ calendario: calConFestivos("2027-06-16"), fechaOrden: dia("2027-06-17") }));
    expect(r.cobra).toBe("NO_CUMPLE");
  });

  it("orden en fin de semana antes de la ex: cobra", () => {
    expect(conDecreto(entrada({ fechaOrden: dia("2027-06-12") })).cobra).toBe("CUMPLE");
  });

  it("orden el domingo previo a una ex en lunes: depende de la regla", () => {
    const lunes = lista([vigente({ fechaEx: dia("2027-06-21"), fechaPago: dia("2027-06-28") })]);
    expect(conDecreto(entrada({ proximos: lunes, fechaOrden: dia("2027-06-20") })).cobra).toBe("POR_VERIFICAR");
    expect(conDecreto(entrada({ proximos: lunes, fechaOrden: dia("2027-06-18") })).cobra).toBe("CUMPLE");
  });
});


describe("dividendo · decretos en USD (DIV-USD): aparte, sin convertir y fuera de la cuenta en pesos", () => {
  const usd = (c: Partial<DecretoVigente> = {}) => vigente({ id: "dec-usd", moneda: "USD", valorPorAccion: D("0.2"), cuota: 9, ...c });
  const enUsd = (...d: DecretoVigente[]) => proximosEnUsd(d, new Map(), HOY);
  const sinLista = (x: object) => {
    const { enUsd: _l, ...resto } = x as { enUsd?: unknown };
    return resto;
  };

  it("con decreto en pesos y en USD de la misma ex: todo el resultado en pesos es el mismo y el USD va en `enUsd`, con su valor sin convertir", () => {
    for (const lado of ["COMPRA", "VENTA"] as const) {
      const base = conDecreto(entrada({ lado, equilibrio: D("100.1") }));
      const con = conDecreto(entrada({ lado, equilibrio: D("100.1"), proximosUsd: enUsd(usd()) }));
      expect(sinLista(con), lado).toEqual(sinLista(base));
      expect(base.enUsd, lado).toEqual([]);
      expect(con.enUsd.map((d) => [d.id, d.moneda, d.valorPorAccionUsd.toString(), d.fechaEx, d.fechaPago]), lado)
        .toEqual([["dec-usd", "USD", "0.2", dia("2027-06-16"), dia("2027-06-23")]]);
    }
  });

  it("el valor por acción de la ex NO suma el decreto en USD (2,613719 y no 2,813719) ni su bruto entra al bruto", () => {
    const r = conDecreto(entrada({ proximosUsd: enUsd(usd({ tipo: "EXTRAORDINARIO" })) }));
    expect(r.valorPorAccion.toString()).toBe("2.613719");
    expect(r.bruto.toString()).toBe("261.3719");
    expect(r.decretos.map((d) => d.id)).toEqual(["dec-1"]);
  });

  it("solo hay decreto en USD: SOLO_USD con sus cuotas, y nada que parezca una cifra en pesos", () => {
    const r = efectoDelDividendo(entrada({ proximos: [], proximosUsd: enUsd(usd(), usd({ id: "dec-usd-2", cuota: 10, fechaEx: dia("2027-09-15"), fechaPago: dia("2027-09-22") })) }));
    expect(r.tipo).toBe("SOLO_USD");
    if (r.tipo !== "SOLO_USD") return;
    expect(r.decretos.map((d) => d.id)).toEqual(["dec-usd", "dec-usd-2"]);
    expect(Object.keys(r).sort()).toEqual(["decretos", "tipo"]);
  });

  it("sin ningún decreto, SIN_DECRETO; de otra especie o ya pasado, tampoco cuenta el USD", () => {
    expect(efectoDelDividendo(entrada({ proximos: [] })).tipo).toBe("SIN_DECRETO");
    expect(efectoDelDividendo(entrada({ proximos: [], proximosUsd: enUsd(usd({ nemotecnico: "FICTB" })) })).tipo).toBe("SIN_DECRETO");
    expect(efectoDelDividendo(entrada({ proximos: [], proximosUsd: [] })).tipo).toBe("SIN_DECRETO");
  });

  it("una orden rechazada (cantidad o fecha inválidas) sigue rechazada aunque haya decreto en USD", () => {
    expect(efectoDelDividendo(entrada({ cantidad: 0n, proximosUsd: enUsd(usd()) }))).toEqual({ tipo: "RECHAZADA", motivo: "CANTIDAD_INVALIDA" });
  });
});
