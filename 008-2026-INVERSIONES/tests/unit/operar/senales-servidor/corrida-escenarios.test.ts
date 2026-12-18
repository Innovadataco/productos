// E3b (b) · B3 · U1 · `correrEscenarios`: la UNA corrida del motor por simulación del dueño (lector ampliado + `escenariosEspecie` dentro de `conTurno(`${usuarioId}:decision`)).
// Puro de base: el lector y el turno son dobles; el motor es el REAL (con un espía que cuenta). Datos FICTICIOS (FICTCORRIDA, 2019-2021).
// Rojo primero: el módulo no existía. Mutaciones que muerden (ver el informe de B3): clave sin el sufijo «:decision»; EN_VUELO/FRECUENCIA/OCUPADO sin mapear a OCUPADO (lanzar, o correr igual);
// la regla de la referencia en otro orden; los cierres tomados de otra cuenta que `escenarios.dias`; el motor llamado dos veces.
import { Prisma } from "@prisma/client";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { diasHabiles, dia, entradas, serieAleatoria, accion } from "../../proyecciones/ficticio";

const lector = vi.hoisted(() => ({ llamadas: [] as unknown[][], cae: null as unknown, historia: null as unknown }));
const turno = vi.hoisted(() => ({ claves: [] as string[], ahoras: [] as number[], rechazo: null as string | null }));
const motor = vi.hoisted(() => ({ llamadas: 0, cae: null as unknown }));

vi.mock("@/operar/senales-servidor/leer-escenarios", () => ({
  leerEntradasDeEscenarios: async (...a: unknown[]) => {
    lector.llamadas.push(a);
    if (lector.cae !== null) throw lector.cae;
    return lector.historia;
  },
}));
vi.mock("@/app/proyecciones/turno", async (importar) => {
  const real = await importar<typeof import("@/app/proyecciones/turno")>();
  return {
    ...real,
    conTurno: (...a: Parameters<typeof real.conTurno>) => {
      turno.claves.push(a[0]);
      turno.ahoras.push(a[1]);
      return turno.rechazo === null ? real.conTurno(...a) : Promise.resolve({ ok: false, motivo: turno.rechazo, reintentarEnS: 1 });
    },
  };
});
vi.mock("@/operar/decision/escenarios-especie", async (importar) => {
  const real = await importar<typeof import("@/operar/decision/escenarios-especie")>();
  return { ...real, escenariosEspecie: (...a: Parameters<typeof real.escenariosEspecie>) => { motor.llamadas += 1; if (motor.cae !== null) throw motor.cae; return real.escenariosEspecie(...a); } };
});

import { reiniciarTurnoParaPruebas } from "@/app/proyecciones/turno";
import { PARAMETROS_ESPECIE } from "@/operar/practico/proyeccion";
import { SEMILLA_PANTALLA, TRAYECTORIAS_PANTALLA } from "@/app/proyecciones/controles";
import { CLAVE_TURNO_DECISION, correrEscenarios, referenciaDeEscenarios } from "@/operar/senales-servidor/corrida-escenarios";
import { escenariosEspecie } from "@/operar/decision/escenarios-especie";
import { validarParametros } from "@/proyecciones/parametros";
import type { AccionEntrada, Cierre } from "@/proyecciones/tipos";

const D = (v: string | number) => new Prisma.Decimal(v);
const HOY = dia("2027-12-31");
const ID = "id-fictcorrida";

const accionConDias = (n: number, cantidad = 0): AccionEntrada => accion(ID, cantidad, serieAleatoria(diasHabiles("2019-01-02", n), 1000, 11));
const ponerHistoria = (a: AccionEntrada) => { lector.historia = entradas([a]); };
const entrada = (cambios: Partial<Parameters<typeof correrEscenarios>[1]> = {}): Parameters<typeof correrEscenarios>[1] => ({
  usuarioId: "u-dueno-fict", hoy: HOY, instrumentoId: ID, nemotecnico: "FICTCORRIDA", cantidad: 0n, precioActual: null, cierrePosicion: null, ahoraMs: 1_800_000_000_000, ...cambios,
});
const TX = { soy: "la transacción" } as never;

beforeEach(() => {
  lector.llamadas = [];
  lector.cae = null;
  turno.claves = [];
  turno.ahoras = [];
  turno.rechazo = null;
  motor.llamadas = 0;
  motor.cae = null;
  reiniciarTurnoParaPruebas();
  ponerHistoria(accionConDias(300));
});

describe("referenciaDeEscenarios · la regla de la referencia (la de la decisión, movida tal cual)", () => {
  const cierres = [{ dia: dia("2027-12-29"), precio: 111 }, { dia: dia("2027-12-30"), precio: 222 }];
  it("el precio actual escrito manda sobre todo", () => {
    expect(referenciaDeEscenarios(D("333.5"), D("444"), cierres)).toBe(333.5);
  });
  it("sin precio actual, el cierre de la posición", () => {
    expect(referenciaDeEscenarios(null, D("444"), cierres)).toBe(444);
  });
  it("sin precio actual ni cierre de la posición, el último cierre de la serie", () => {
    expect(referenciaDeEscenarios(null, null, cierres)).toBe(222);
  });
  it("sin nada: 1 (el motor ni lo mira: sin cierres no hay trayectorias)", () => {
    expect(referenciaDeEscenarios(null, null, [])).toBe(1);
  });
});

describe("correrEscenarios · el turno y la clave", () => {
  it("la clave del turno es «<usuarioId>:decision» (cuota propia, la misma de siempre) y la constante es «:decision»", async () => {
    await correrEscenarios(TX, entrada({ usuarioId: "u-9" }));
    expect(CLAVE_TURNO_DECISION).toBe(":decision");
    expect(turno.claves).toEqual(["u-9:decision"]);
    expect(turno.claves[0]!.endsWith(":decision")).toBe(true);
  });
  it("el instante del turno es el que llega (`ahoraMs`), no un reloj propio", async () => {
    await correrEscenarios(TX, entrada({ ahoraMs: 1234567 }));
    expect(turno.ahoras).toEqual([1234567]);
  });
  it.each(["EN_VUELO", "FRECUENCIA", "OCUPADO"])("turno no concedido (%s): `{ estado: \"OCUPADO\" }` y el motor NO corre", async (motivo) => {
    turno.rechazo = motivo;
    const registro = vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(await correrEscenarios(TX, entrada())).toEqual({ estado: "OCUPADO" });
    expect(motor.llamadas).toBe(0);
    expect(registro.mock.calls.flat().join(" ")).toContain(`TURNO_${motivo}`);
    registro.mockRestore();
  });
  it("con el turno REAL: la simulación 31 del minuto del mismo usuario da OCUPADO (FRECUENCIA) y no corre el motor; las 30 primeras sí", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    for (let i = 0; i < 30; i++) expect((await correrEscenarios(TX, entrada())).estado).toBe("CORRIDA");
    expect(motor.llamadas).toBe(30);
    expect(await correrEscenarios(TX, entrada())).toEqual({ estado: "OCUPADO" });
    expect(motor.llamadas).toBe(30);
  });
  it("con el turno REAL: dos simulaciones a la vez del mismo usuario: la segunda da OCUPADO (EN_VUELO)", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const [a, b] = await Promise.all([correrEscenarios(TX, entrada()), correrEscenarios(TX, entrada())]);
    expect([a.estado, b.estado].sort()).toEqual(["CORRIDA", "OCUPADO"]);
    expect(motor.llamadas).toBe(1);
  });
});

describe("correrEscenarios · UNA corrida del motor y lo que se le entrega", () => {
  it("el motor corre UNA vez y el resultado es la corrida con sus escenarios OK y `cierres` = los días hábiles del MOTOR (`escenarios.dias`)", async () => {
    const c = await correrEscenarios(TX, entrada());
    expect(motor.llamadas).toBe(1);
    expect(c.estado).toBe("CORRIDA");
    if (c.estado !== "CORRIDA") throw new Error("se esperaba CORRIDA");
    expect(c.escenarios.estado).toBe("OK");
    expect(c.cierres).toBe(300);
    if (c.escenarios.estado === "OK") expect(c.cierres).toBe(c.escenarios.dias);
  });
  it("lee con el cliente que llega, el día de hoy y la especie (id, nemotécnico, cantidad: bigint)", async () => {
    await correrEscenarios(TX, entrada({ cantidad: 7n, nemotecnico: "FICTX" }));
    expect(lector.llamadas).toHaveLength(1);
    expect(lector.llamadas[0]![0]).toBe(TX);
    expect(lector.llamadas[0]![1]).toBe(HOY);
    expect(lector.llamadas[0]![2]).toEqual({ instrumentoId: ID, nemotecnico: "FICTX", cantidad: 7n });
  });
  it("los parámetros son los de la pantalla: PARAMETROS_ESPECIE, TRAYECTORIAS_PANTALLA y SEMILLA_PANTALLA (el resultado es el del motor con esos parámetros, byte a byte)", async () => {
    const c = await correrEscenarios(TX, entrada());
    const p = validarParametros({ ...PARAMETROS_ESPECIE, trayectorias: TRAYECTORIAS_PANTALLA, semilla: SEMILLA_PANTALLA });
    if (!p.ok || c.estado !== "CORRIDA") throw new Error("preparación");
    const a = accionConDias(300);
    const esperado = escenariosEspecie({ historia: entradas([a]), accion: a, referencia: a.cierres.at(-1)!.precio, parametros: p.valor });
    if (esperado.estado !== "OK" || c.escenarios.estado !== "OK") throw new Error("se esperaba OK");
    expect(c.escenarios.precios.get(3)!.length).toBe(TRAYECTORIAS_PANTALLA);
    for (const m of [1, 3, 6, 12]) expect(Buffer.from(c.escenarios.precios.get(m)!.buffer).equals(Buffer.from(esperado.precios.get(m)!.buffer))).toBe(true);
  });
  it("la referencia: el precio actual del pedido arranca las trayectorias; sin él, el cierre de la posición; sin los dos, el último cierre", async () => {
    const ref = async (cambios: Partial<Parameters<typeof correrEscenarios>[1]>) => {
      const c = await correrEscenarios(TX, entrada(cambios));
      if (c.estado !== "CORRIDA" || c.escenarios.estado !== "OK") throw new Error("se esperaba OK");
      return c.escenarios.referencia;
    };
    reiniciarTurnoParaPruebas();
    expect(await ref({ precioActual: D("2507.5"), cierrePosicion: D("2301") })).toBe(2507.5);
    reiniciarTurnoParaPruebas();
    expect(await ref({ cierrePosicion: D("1800") })).toBe(1800);
    reiniciarTurnoParaPruebas();
    expect(await ref({})).toBe(accionConDias(300).cierres.at(-1)!.precio);
  });
  it("(iii) `cierres` son los días HÁBILES del motor, no las filas que trae el lector: 300 hábiles + 3 filas de fin de semana dan 300 (y el lector entregó 303)", async () => {
    const habiles = serieAleatoria(diasHabiles("2019-01-02", 300), 1000, 11);
    const fines: Cierre[] = [dia("2019-02-02"), dia("2019-02-09"), dia("2019-02-10")].map((d, j) => ({ dia: d, precio: 1000 + j }));
    const cierres = [...habiles, ...fines].sort((a, b) => a.dia.getTime() - b.dia.getTime());
    ponerHistoria(accion(ID, 0, cierres));
    expect(cierres).toHaveLength(303);
    const c = await correrEscenarios(TX, entrada());
    expect(c).toMatchObject({ estado: "CORRIDA", cierres: 300 });
  });
  it("historia corta (30 días): CORRIDA con HISTORIA_CORTA y `cierres` = sus días (la señal 8 la dirá HISTORIA_INSUFICIENTE)", async () => {
    ponerHistoria(accionConDias(30));
    const c = await correrEscenarios(TX, entrada());
    expect(c).toMatchObject({ estado: "CORRIDA", cierres: 30, escenarios: { estado: "HISTORIA_CORTA", dias: 30 } });
  });
  it("sin cierres: CORRIDA con SIN_CIERRES y `cierres` 0 (referencia 1: el motor ni la mira)", async () => {
    ponerHistoria({ ...accionConDias(300), cierres: [] });
    const c = await correrEscenarios(TX, entrada());
    expect(c).toEqual({ estado: "CORRIDA", escenarios: { estado: "SIN_CIERRES" }, cierres: 0 });
  });
});

describe("correrEscenarios · los fallos suben (quien llama los envuelve en `opcional`)", () => {
  it("el lector lanza: lanza ese mismo error y el motor no corre", async () => {
    const falla = new RangeError("lector caído ficticio");
    lector.cae = falla;
    await expect(correrEscenarios(TX, entrada())).rejects.toBe(falla);
    expect(motor.llamadas).toBe(0);
  });
  it("el motor lanza: lanza ese mismo error (también dentro del turno: el turno se libera y la siguiente corre)", async () => {
    const falla = new RangeError("motor caído ficticio");
    motor.cae = falla;
    await expect(correrEscenarios(TX, entrada())).rejects.toBe(falla);
    motor.cae = null;
    expect((await correrEscenarios(TX, entrada())).estado).toBe("CORRIDA");
  });
});
