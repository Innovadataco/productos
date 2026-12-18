// E3b (b) · B6a · (e) · la rama FALLO de la decisión en `simularYGuardar` (simular-y-guardar.ts, `leerYArmar`): si el lector o el motor de los escenarios fallan, la corrida es FALLO y de ahí salen UNA sola degradada «DECISION»
// (con el nombre del error original, nunca el mensaje), la decisión «NO_CALCULADA» en la respuesta y en la fila, y la simulación igual se guarda. Hasta ahora solo la cubría la integración (`escenarios-savepoints.test.ts`);
// quitar `degradar("DECISION", error)` (mutación M28) sobrevivía en las unitarias. Sin base de datos: la base es falsa (`dbFalsa`) y el lector de escenarios, un doble que lanza. Datos FICTICIOS.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { A, CONTEXTO, ESTADO, idDe } from "../simulador/apoyo/estado.ficticio";
import { tarifa } from "../tarifa/apoyo/tarifa.ficticio";
import { dbFalsa, type DbFalsa } from "../apoyo/db-transaccion";

const leerEntradasSimulador = vi.hoisted(() => vi.fn());
const analizarSimulacion = vi.hoisted(() => vi.fn());
const insertarSimulacion = vi.hoisted(() => vi.fn());
const leerEntradasDeEscenarios = vi.hoisted(() => vi.fn());
vi.mock("@/datos-oficiales/decretos/leer", () => ({ leerProximos: vi.fn().mockResolvedValue([]), leerProximosEnUsd: vi.fn().mockResolvedValue([]), leerPagosPendientesDeEspecie: vi.fn().mockResolvedValue([]) }));
vi.mock("@/operar/pantalla/leer", () => ({ leerEntradasSimulador }));
vi.mock("@/operar/pantalla/analisis", () => ({ analizarSimulacion }));
vi.mock("@/operar/guardadas/guardar", () => ({ insertarSimulacion }));
vi.mock("@/operar/senales-servidor/leer-escenarios", () => ({ leerEntradasDeEscenarios }));
// La decisión calculada contra una base falsa degrada sola (no hay tablas): se sustituye por un doble para que el CONTROL (sin falla del lector) tenga una decisión de verdad y se pueda ver que la rama FALLO no la calcula.
const decisionCalculada = vi.hoisted(() => vi.fn());
vi.mock("@/operar/pantalla/simular-servidor", async (importar) => ({ ...(await importar<typeof import("@/operar/pantalla/simular-servidor")>()), decisionCalculada }));

import { simularYGuardar } from "@/operar/guardadas/simular-y-guardar";
import { leerPedidoSimulacion } from "@/operar/pantalla/entrada";

const AHORA = new Date("2027-03-17T15:00:00.000Z");
const pedido = () => {
  const l = leerPedidoSimulacion({ instrumentoId: idDe(A), lado: "COMPRAR", cantidad: "3", precioLimite: "4.613,27", comisionista: "TRII", saldoComisionista: "", precioActual: "" });
  if (l === null || !l.ok) throw new Error("pedido");
  return l.valor;
};
type Degradada = { readonly parte: string; readonly error: string };
type FilaGuardada = { readonly resultado: { readonly degradadas: readonly Degradada[]; readonly tecnica: { readonly decision: unknown }; readonly senales: { readonly lista: readonly { readonly clave: string; readonly estado: string; readonly motivoSinDato: string | null }[] } | null } };
let db: DbFalsa;

beforeEach(() => {
  db = dbFalsa();
  leerEntradasSimulador.mockResolvedValue({ estado: ESTADO, contexto: { ...CONTEXTO, tarifas: { COMPRA: tarifa() } }, caja: { fechaCorte: null } });
  analizarSimulacion.mockResolvedValue({ comparacion: null, escenarios: null, nombres: new Map([[idDe(A), A]]), cambios: [], versionPuntos: "puntos-v1" });
  insertarSimulacion.mockResolvedValue({ numero: 1234567n, creadaEn: new Date("2027-03-17T20:26:00.000Z") });
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => {
  vi.restoreAllMocks();
  for (const f of [leerEntradasSimulador, analizarSimulacion, insertarSimulacion, leerEntradasDeEscenarios, decisionCalculada]) f.mockReset();
});

const decisiones = (fila: FilaGuardada): Degradada[] => fila.resultado.degradadas.filter((d) => d.parte === "DECISION");

describe("(e) · la decisión con la corrida FALLO: UNA sola degradada «DECISION» y «NO_CALCULADA»", () => {
  it("el lector de los escenarios lanza: la simulación se guarda, la respuesta trae la decisión NO_CALCULADA y la fila trae exactamente UNA degradada DECISION con el nombre del error (sin su mensaje)", async () => {
    leerEntradasDeEscenarios.mockRejectedValue(Object.assign(new Error("DETAIL: el lector con 4613 falló"), { name: "ErrorDelLector" }));
    const r = await simularYGuardar(db as never, "u-dueno", pedido(), AHORA);
    expect(leerEntradasDeEscenarios, "el camino real llegó al lector").toHaveBeenCalledTimes(1);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.vista.decision).toEqual({ sinCifras: "NO_CALCULADA" });
    expect(insertarSimulacion).toHaveBeenCalledTimes(1);
    const fila = insertarSimulacion.mock.calls[0]![1] as FilaGuardada;
    expect(decisiones(fila)).toEqual([{ parte: "DECISION", error: "ErrorDelLector" }]);
    expect(fila.resultado.tecnica.decision).toEqual({ sinCifras: "NO_CALCULADA" });
    expect(JSON.stringify(fila.resultado.degradadas)).not.toMatch(/DETAIL|4613|falló/);
    expect(fila.resultado.degradadas.map((d) => d.parte)).not.toContain("ANALISIS");
  });
  it("el error se registra UNA vez como «decisión no calculada» (el paso de los escenarios no registra nada por su cuenta)", async () => {
    leerEntradasDeEscenarios.mockRejectedValue(Object.assign(new Error("x"), { name: "ErrorDelLector" }));
    await simularYGuardar(db as never, "u-dueno", pedido(), AHORA);
    const mensajes = (console.error as unknown as { mock: { calls: unknown[][] } }).mock.calls.map((c) => String(c[0]));
    expect(mensajes.filter((m) => m.includes("decisión no calculada (ErrorDelLector)"))).toHaveLength(1);
  });
  it("un error de Prisma con código llega a la degradada como «Nombre.CODIGO» (el formato que acepta la fila)", async () => {
    leerEntradasDeEscenarios.mockRejectedValue(Object.assign(new Error("DETAIL: x"), { name: "PrismaClientKnownRequestError", code: "P2010" }));
    await simularYGuardar(db as never, "u-dueno", pedido(), AHORA);
    expect(decisiones(insertarSimulacion.mock.calls[0]![1] as FilaGuardada)).toEqual([{ parte: "DECISION", error: "PrismaClientKnownRequestError.P2010" }]);
  });
  it("la rama FALLO no calcula la decisión: `decisionCalculada` no corre (la decisión sale de la corrida FALLO, no de un segundo cálculo)", async () => {
    leerEntradasDeEscenarios.mockRejectedValue(Object.assign(new Error("x"), { name: "ErrorDelLector" }));
    await simularYGuardar(db as never, "u-dueno", pedido(), AHORA);
    expect(decisionCalculada).not.toHaveBeenCalled();
  });
  it("CONTROL: sin falla del lector la decisión se calcula, sale tal cual y no hay degradada DECISION (la prueba no pasa porque la parte siempre degrade)", async () => {
    const { dobleDelLector } = await import("../apoyo/escenarios-doble.ficticio");
    leerEntradasDeEscenarios.mockImplementation(dobleDelLector(idDe(A)).leerEntradasDeEscenarios);
    const calculada = { cifras: [], secciones: [], tick: null };
    decisionCalculada.mockResolvedValue(calculada);
    const r = await simularYGuardar(db as never, "u-dueno", pedido(), AHORA);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(decisionCalculada).toHaveBeenCalledTimes(1);
    expect(r.vista.decision).toEqual(calculada);
    expect(decisiones(insertarSimulacion.mock.calls[0]![1] as FilaGuardada)).toEqual([]);
  });
});
