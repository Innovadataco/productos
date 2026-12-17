// D-038 R4 · las versiones de la simulación guardada: con qué se calculó. Puro: todo entra por parámetro (salvo APP_VERSION). Datos
// inventados (.ficticio.), fechas de 2027.
import { Prisma } from "@prisma/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { VERSION_VEREDICTO } from "@/operar/decision/parametros";
import { copiarEntradasDueno, copiarPrecioDueno, copiarResultadoDueno } from "@/operar/guardadas/dto-dueno";
import { armarFila, armarFilaDueno } from "@/operar/guardadas/fila";
import { versionesDe, versionesDeDueno, type EntradaVersiones } from "@/operar/guardadas/versiones";
import { VERSION_PUNTOS } from "@/analisis/puntos/tipos";
import { SEMILLA_PANTALLA, TRAYECTORIAS_PANTALLA } from "@/app/proyecciones/controles";
import type { TarifaSimulada } from "@/operar/simulador/tipos";
import { MOTOR, entradasFicticias, precioFicticio, resultadoFicticio, senalesDuenoFicticias } from "./apoyo/fila.ficticio";

const D = (v: string) => new Prisma.Decimal(v);
const tarifa = (lado: "COMPRA" | "VENTA", version: number): TarifaSimulada => ({
  version, comisionista: "TRII", lado, porcentaje: D("0.2"), minimoPorOrden: D("7"), fijoPorOrden: D("1"), ivaPct: D("19"), otrosCargos: [], vigenteDesde: new Date("2027-01-01T00:00:00.000Z"),
});
const base = (cambios: Partial<EntradaVersiones> = {}): EntradaVersiones => ({
  instanteCalculo: new Date("2027-03-02T15:26:40.000Z"),
  hoy: new Date("2027-03-02T00:00:00.000Z"),
  cierre: { fecha: new Date("2027-03-01T00:00:00.000Z"), fuente: "YAHOO", traidoEn: new Date("2027-03-01T23:00:00.000Z") },
  tarifas: { COMPRA: tarifa("COMPRA", 3), VENTA: tarifa("VENTA", 4) },
  plan: { id: "plan-ficticio-1", version: 2, vigenteDesde: new Date("2027-02-01T00:00:00.000Z") },
  saldo: null,
  certificacion: { id: "cert-ficticia-1", fechaCorte: new Date("2027-02-27T00:00:00.000Z") },
  semilla: SEMILLA_PANTALLA,
  trayectorias: TRAYECTORIAS_PANTALLA,
  ...cambios,
});

afterEach(() => vi.unstubAllEnvs());

describe("versionesDe · lo que se calculó", () => {
  it("trae el instante, hoy, el cierre, las dos tarifas, el plan, las versiones del veredicto y los puntos, y la reproducción", () => {
    vi.stubEnv("APP_VERSION", MOTOR);
    const v = versionesDe(base());
    expect(v).toEqual({
      instanteCalculo: "2027-03-02T15:26:40.000Z",
      hoy: "2027-03-02",
      cierre: { fecha: "2027-03-01", fuente: "YAHOO", traidoEn: "2027-03-01T23:00:00.000Z" },
      tarifaCompra: { version: 3, comisionista: "TRII", vigenteDesde: "2027-01-01" },
      tarifaVenta: { version: 4, comisionista: "TRII", vigenteDesde: "2027-01-01" },
      plan: { id: "plan-ficticio-1", version: 2, vigenteDesde: "2027-02-01" },
      veredicto: VERSION_VEREDICTO,
      puntos: VERSION_PUNTOS,
      motor: MOTOR,
      reproduccion: { semilla: 46133, trayectorias: 2000 },
      fuenteCaja: "AV",
      certificacionId: "cert-ficticia-1",
      fechaCorte: "2027-02-27",
    });
  });

  it("sin cierre, sin tarifa de un lado y sin plan: null en cada uno; el cierre sin fuente ni traidoEn los deja null", () => {
    vi.stubEnv("APP_VERSION", MOTOR);
    const v = versionesDe(base({ cierre: { fecha: new Date("2027-03-01T00:00:00.000Z") }, tarifas: { COMPRA: tarifa("COMPRA", 3) }, plan: null }));
    expect(v.cierre).toEqual({ fecha: "2027-03-01", fuente: null, traidoEn: null });
    expect(v.tarifaVenta).toBeNull();
    expect(v.plan).toBeNull();
    expect(versionesDe(base({ cierre: null })).cierre).toBeNull();
  });
});

describe("versionesDe · el motor (APP_VERSION)", () => {
  it("con un sha de 40 hex lo guarda tal cual", () => {
    vi.stubEnv("APP_VERSION", "abcdef0123456789abcdef0123456789abcdef01");
    expect(versionesDe(base()).motor).toBe("abcdef0123456789abcdef0123456789abcdef01");
  });

  it("sin la variable es «local»", () => {
    vi.stubEnv("APP_VERSION", undefined as unknown as string);
    delete process.env.APP_VERSION;
    expect(versionesDe(base()).motor).toBe("local");
  });

  it.each(["", "abc", "ABCDEF0123456789ABCDEF0123456789ABCDEF01", `${MOTOR}0`, "0123456789abcdef0123456789abcdef0123456g", " 0123456789abcdef0123456789abcdef01234567"])("mal formada (%j) lanza sin repetir el valor", (malo) => {
    vi.stubEnv("APP_VERSION", malo);
    let error: unknown;
    try {
      versionesDe(base());
    } catch (e) {
      error = e;
    }
    expect(error).toBeInstanceOf(RangeError);
    if (malo.trim() !== "") expect((error as Error).message).not.toContain(malo.trim());
  });
});

describe("versionesDe · la caja (VB del Líder)", () => {
  it("con saldo escrito: ESCRITA, sin id ni fecha de corte aunque haya certificación", () => {
    vi.stubEnv("APP_VERSION", MOTOR);
    const v = versionesDe(base({ saldo: "7777770" }));
    expect(v.fuenteCaja).toBe("ESCRITA");
    expect(v).not.toHaveProperty("certificacionId");
    expect(v).not.toHaveProperty("fechaCorte");
  });

  it("sin saldo y sin certificación: SIN_CERTIFICACION, sin id ni fecha", () => {
    vi.stubEnv("APP_VERSION", MOTOR);
    const v = versionesDe(base({ certificacion: null }));
    expect(v.fuenteCaja).toBe("SIN_CERTIFICACION");
    expect(v).not.toHaveProperty("certificacionId");
    expect(v).not.toHaveProperty("fechaCorte");
  });

  it("sin saldo y con certificación: AV con su id y su fecha de corte, y nada más de ella", () => {
    vi.stubEnv("APP_VERSION", MOTOR);
    const v = versionesDe(base({ certificacion: { id: "cert-ficticia-9", fechaCorte: new Date("2027-02-20T00:00:00.000Z"), ...({ fondos: "x", carga: "y", nombreArchivo: "z" } as object) } as EntradaVersiones["certificacion"] }));
    expect(v).toMatchObject({ fuenteCaja: "AV", certificacionId: "cert-ficticia-9", fechaCorte: "2027-02-20" });
    expect(JSON.stringify(v)).not.toMatch(/fondos|carga|nombreArchivo/);
  });
});

describe("versionesDe · la forma pasa armarFila", () => {
  it.each([
    ["ESCRITA", "7777770", { id: "c", fechaCorte: new Date("2027-02-27T00:00:00.000Z") }],
    ["SIN_CERTIFICACION", null, null],
    ["AV", null, { id: "cert-ficticia-1", fechaCorte: new Date("2027-02-27T00:00:00.000Z") }],
  ] as const)("caja %s", (_caja, saldo, certificacion) => {
    vi.stubEnv("APP_VERSION", MOTOR);
    // E2': `versionesDe` ya etiqueta la v5 (la del dueño); estas filas son de la caja vieja (ESCRITA, AV, SIN_CERTIFICACION), que son v2 y v3: se fija «veredicto-v3».
    const versiones = { ...versionesDe(base({ saldo, certificacion })), veredicto: "veredicto-v3" };
    const fila = armarFila({ entradas: entradasFicticias(saldo), precio: precioFicticio(), versiones, resultado: resultadoFicticio() });
    expect(fila.versiones).toEqual(versiones);
    expect(fila.semilla).toBe(46133);
  });

  it("con «local» armarFila lo acepta (decisión de Desarrollo Inv: sin APP_VERSION el motor es «local»)", () => {
    vi.stubEnv("APP_VERSION", undefined as unknown as string);
    delete process.env.APP_VERSION;
    const versiones = { ...versionesDe(base()), veredicto: "veredicto-v3" };
    const fila = armarFila({ entradas: entradasFicticias(null), precio: precioFicticio(), versiones, resultado: resultadoFicticio() });
    expect(fila.versiones.motor).toBe("local");
    expect(fila.huella).toMatch(/^[0-9a-f]{64}$/);
  });
  it("pero un motor que no es «local» ni un sha de 40 hex se rechaza (sin aflojar)", () => {
    const versiones = { ...versionesDe(base()), veredicto: "veredicto-v3" };
    for (const motor of ["Local", "local ", "localx", "abc", "A".repeat(40), ""]) {
      expect(() => armarFila({ entradas: entradasFicticias(null), precio: precioFicticio(), versiones: { ...versiones, motor }, resultado: resultadoFicticio() }), motor).toThrow(/versiones\.motor/);
    }
  });
});

describe("D-039 fase 2 (G2) · la caja no aplica a la fila del dueño (`versionesDeDueno`, sin banderas)", () => {
  const { plan: _p, saldo: _s, certificacion: _c, ...paraElDueno } = base();
  it("la fuente es NO_APLICA, sin certificacionId ni fechaCorte (ni como null), y el plan va en null", () => {
    vi.stubEnv("APP_VERSION", MOTOR);
    const v = versionesDeDueno(paraElDueno, null);
    expect(v.fuenteCaja).toBe("NO_APLICA");
    expect(v.plan).toBeNull();
    expect(Object.keys(v)).not.toContain("certificacionId");
    expect(Object.keys(v)).not.toContain("fechaCorte");
    expect(JSON.stringify(v)).not.toMatch(/cert-ficticia|2027-02-27|plan-ficticio/);
    expect(v).toMatchObject({ veredicto: VERSION_VEREDICTO, tarifaCompra: { version: 3 }, tarifaVenta: { version: 4 } });
  });
  it("`versionesDe` (la familia y las filas viejas) sigue citando la certificación con su id y su corte", () => {
    vi.stubEnv("APP_VERSION", MOTOR);
    expect(versionesDe(base())).toMatchObject({ fuenteCaja: "AV", certificacionId: "cert-ficticia-1", fechaCorte: "2027-02-27" });
  });
  it("el tipo no admite saldo, certificación ni plan", () => {
    // @ts-expect-error `certificacion` no es parte de la entrada del dueño
    void (() => versionesDeDueno({ ...paraElDueno, certificacion: null }, null));
    // @ts-expect-error `saldo` no es parte de la entrada del dueño
    void (() => versionesDeDueno({ ...paraElDueno, saldo: "1" }, null));
    // @ts-expect-error `plan` no es parte de la entrada del dueño
    void (() => versionesDeDueno({ ...paraElDueno, plan: null }, null));
  });
  it("las versiones del dueño pasan `armarFilaDueno` y cambian la huella frente a la misma fila con la caja de A&V", () => {
    vi.stubEnv("APP_VERSION", MOTOR);
    const vista = { tipo: "DUENO" as const, especies: [{ nemotecnico: "FICTICIA-A", cantidadAntes: "1", cantidadDespues: "2" }], valorOrden: "$ 1", comision: { fuente: "TARIFA" as const, valor: null, texto: "t" }, notas: [], decision: { sinCifras: "NO_CALCULADA" as const }, condiciones: "c" };
    const sin = armarFilaDueno({
      entradas: copiarEntradasDueno(entradasFicticias(), null),
      precio: copiarPrecioDueno(precioFicticio()),
      versiones: versionesDeDueno(paraElDueno, null),
      resultado: copiarResultadoDueno({ tecnica: vista, decisionEnviada: true, decisionNoEnviada: null, degradadas: [], senales: senalesDuenoFicticias() }),
    });
    const con = armarFila({ entradas: entradasFicticias(), precio: precioFicticio(), versiones: { ...versionesDe(base()), veredicto: "veredicto-v3" }, resultado: resultadoFicticio() });
    expect(sin.versiones.fuenteCaja).toBe("NO_APLICA");
    expect(sin.huella).not.toBe(con.huella);
  });
});
