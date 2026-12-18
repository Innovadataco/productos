// D-038 R5 · simularYGuardar con la base y las lecturas simuladas: el nombre del error de una parte degradada llega a la fila en una forma que `armarFila`
// acepta (un error de Prisma trae «Nombre:CODIGO» desde transaccion.ts), la lectura va primero y la escritura después, y sin error no hay nada degradado.
// Datos inventados.
import { Prisma } from "@prisma/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CONTEXTO, ESTADO, idDe, A, regla } from "../simulador/apoyo/estado.ficticio";
import { CLAVES_DEL_PLAN, clavesDelPlanEn } from "@/operar/guardadas/claves-del-plan";
import { clavesDelDueno, clavesDelPortafolioEn } from "@/operar/guardadas/claves-del-portafolio";
import { OPCIONES_FILA_DUENO, OPCIONES_HTTP_DUENO } from "../apoyo/esquema-dueno";
import { VERSION_VEREDICTO } from "@/operar/decision/parametros";
import { tarifa } from "../tarifa/apoyo/tarifa.ficticio";
import { dbFalsa, type DbFalsa } from "../apoyo/db-transaccion";

const leerEntradasSimulador = vi.hoisted(() => vi.fn());
const analizarSimulacion = vi.hoisted(() => vi.fn());
const insertarSimulacion = vi.hoisted(() => vi.fn());
const leerProximos = vi.hoisted(() => vi.fn());
// D-039 fase 2: el análisis ya no corre para el dueño; la parte opcional que sí lee de la base (y puede degradarse) es la decisión: se simula su lectura de los decretos.
vi.mock("@/datos-oficiales/decretos/leer", () => ({ leerProximos, leerProximosEnUsd: vi.fn().mockResolvedValue([]), leerPagosPendientesDeEspecie: vi.fn().mockResolvedValue([]) }));
vi.mock("@/operar/pantalla/leer", () => ({ leerEntradasSimulador }));
vi.mock("@/operar/pantalla/analisis", () => ({ analizarSimulacion }));
vi.mock("@/operar/guardadas/guardar", () => ({ insertarSimulacion }));
// B3 · el lector ampliado de la señal 8 como doble (la base de esta prueba es falsa): la historia inventada de la especie operada.
vi.mock("@/operar/senales-servidor/leer-escenarios", async () => (await import("../apoyo/escenarios-doble.ficticio")).dobleDelLector("id-ficticia-a"));

import { simularYGuardar } from "@/operar/guardadas/simular-y-guardar";
import { leerPedidoSimulacion } from "@/operar/pantalla/entrada";

const AHORA = new Date("2027-03-17T15:00:00.000Z");
const COMPARACION = { concentracion: { antes: null, despues: null }, volatilidad: { antes: null, despues: null }, pesoOperada: { antes: 0.2113, despues: 0.2371 }, contribucionOperada: { antes: null, despues: null }, puntos: { aparecen: [], desaparecen: [] } };
const pedido = (comisionista = "TRII") => {
  const l = leerPedidoSimulacion({ instrumentoId: idDe(A), lado: "COMPRAR", cantidad: "3", precioLimite: "4.613,27", comisionista, saldoComisionista: "", precioActual: "" });
  if (l === null || !l.ok) throw new Error("pedido");
  return l.valor;
};
let db: DbFalsa;

beforeEach(() => {
  db = dbFalsa();
  leerEntradasSimulador.mockResolvedValue({ estado: ESTADO, contexto: { ...CONTEXTO, tarifas: { COMPRA: tarifa() } }, caja: { fechaCorte: null } });
  analizarSimulacion.mockResolvedValue({ comparacion: COMPARACION, escenarios: null, nombres: new Map([[idDe(A), A]]), cambios: [], versionPuntos: "puntos-v1" });
  insertarSimulacion.mockResolvedValue({ numero: 1234567n, creadaEn: new Date("2027-03-17T20:26:00.000Z") });
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => {
  vi.restoreAllMocks();
  for (const f of [leerEntradasSimulador, analizarSimulacion, insertarSimulacion, leerProximos]) f.mockReset();
});

describe("simularYGuardar", () => {
  // H3 (security-reviewer, E2') · D6: el comisionista del dueño es TRII; la guarda vive también aquí, no solo en la ruta, para que un llamador sin ruta no guarde otra tarifa.
  it("H3 · otro comisionista (AV) para el dueño se rechaza con un error de mensaje fijo, sin transacción, sin lectura y sin fila", async () => {
    await expect(simularYGuardar(db as never, "u-dueno", pedido("AV"), AHORA)).rejects.toThrow(/comisionista/i);
    expect(insertarSimulacion).not.toHaveBeenCalled();
    expect(leerEntradasSimulador).not.toHaveBeenCalled();
    expect(db.transacciones).toHaveLength(0);
  });
  it("H3 · control: con TRII guarda (una fila)", async () => {
    const r = await simularYGuardar(db as never, "u-dueno", pedido("TRII"), AHORA);
    expect(r).toMatchObject({ ok: true });
    expect(insertarSimulacion).toHaveBeenCalledTimes(1);
  });
  it("devuelve la respuesta con `guardada` formateada (7 dígitos desde el millón) y escribe UNA vez, con el usuario de la sesión", async () => {
    const r = await simularYGuardar(db as never, "u-dueno", pedido(), AHORA);
    expect(r).toMatchObject({ ok: true, guardada: { numero: "SIM-1234567", fecha: "17-mar-2027 15:26 COT", fechaHora: "2027-03-17T15:26:00-05:00" } });
    expect(insertarSimulacion).toHaveBeenCalledTimes(1);
    expect(insertarSimulacion.mock.calls[0]![2]).toBe("u-dueno");
    expect(db.transacciones).toHaveLength(1);
  });

  it("D-038 ALTO-1 · el escritor recibe el `tx` que entregó `$transaction` (la MISMA transacción), nunca el `db`", async () => {
    await simularYGuardar(db as never, "u-dueno", pedido(), AHORA);
    const tx = (db as unknown as { tx: unknown }).tx;
    const recibido = insertarSimulacion.mock.calls[0]![0];
    expect(recibido).not.toBe(db);
    expect(recibido).toBe(tx);
  });

  it("un error de Prisma con código en una parte opcional (la decisión) llega a la fila como «Nombre.CODIGO» (el formato de la fila no admite los dos puntos) y la simulación igual se guarda; el análisis ya no corre", async () => {
    leerProximos.mockRejectedValue(Object.assign(new Error("DETAIL: la fila con 4613"), { name: "PrismaClientKnownRequestError", code: "P2010" }));
    const r = await simularYGuardar(db as never, "u-dueno", pedido(), AHORA);
    expect(r.ok).toBe(true);
    const fila = insertarSimulacion.mock.calls[0]![1] as { resultado: { degradadas: { parte: string; error: string }[] } };
    expect(fila.resultado.degradadas).toContainEqual({ parte: "DECISION", error: "PrismaClientKnownRequestError.P2010" });
    expect(fila.resultado.degradadas.map((d) => d.parte)).not.toContain("ANALISIS");
    expect(analizarSimulacion).not.toHaveBeenCalled();
    expect(JSON.stringify(fila.resultado.degradadas)).not.toMatch(/DETAIL|4613/);
  });

  it("si la escritura lanza, la excepción sube (no hay respuesta ni número)", async () => {
    insertarSimulacion.mockRejectedValue(new Error("no se pudo escribir"));
    await expect(simularYGuardar(db as never, "u-dueno", pedido(), AHORA)).rejects.toThrow("no se pudo escribir");
  });

  it("si la transacción rechaza DESPUÉS de que el callback terminó (COMMIT fallido), lanza un error de guardado incierto que conserva la causa", async () => {
    const causa = new Error("commit perdido");
    const corre = db.$transaction.bind(db) as (fn: unknown, o: unknown) => Promise<unknown>;
    vi.spyOn(db as never, "$transaction").mockImplementation((async (fn: unknown, o: unknown) => {
      await corre(fn, o);
      throw causa;
    }) as never);
    const error = await simularYGuardar(db as never, "u-dueno", pedido(), AHORA).catch((e: unknown) => e);
    expect(error).toMatchObject({ name: "GuardadoIncierto", causa });
    expect(insertarSimulacion).toHaveBeenCalledTimes(1);
  });

  it("R8b · si falla lo que va DESPUÉS de resolver la transacción (formatear el número y la fecha), lanza GuardadoIncierto: la fila ya existe", async () => {
    insertarSimulacion.mockResolvedValue({ numero: 1n, creadaEn: new Date("no-es-una-fecha") });
    const error = await simularYGuardar(db as never, "u-dueno", pedido(), AHORA).catch((e: unknown) => e);
    expect(error).toMatchObject({ name: "GuardadoIncierto" });
  });

  it("si la escritura lanza dentro del callback, sube el error tal cual (no es incierto: se deshace)", async () => {
    const causa = new Error("falla el insert");
    insertarSimulacion.mockRejectedValue(causa);
    await expect(simularYGuardar(db as never, "u-dueno", pedido(), AHORA)).rejects.toBe(causa);
  });

  it("si la lectura lanza, no se escribe nada", async () => {
    leerEntradasSimulador.mockRejectedValue(new RangeError("lectura"));
    await expect(simularYGuardar(db as never, "u-dueno", pedido(), AHORA)).rejects.toThrow(RangeError);
    expect(insertarSimulacion).not.toHaveBeenCalled();
  });

  it("D-039 fase 2 (G2) · aunque la lectura traiga certificación y plan, las versiones NO citan la caja (NO_APLICA, sin id ni corte) ni el plan; la tarifa sí", async () => {
    leerEntradasSimulador.mockResolvedValue({
      estado: ESTADO, contexto: { ...CONTEXTO, tarifas: { COMPRA: tarifa() } },
      caja: { fechaCorte: new Date(Date.UTC(2027, 2, 12)), id: "cert-ficticia-1" }, plan: { vigenteDesde: new Date(Date.UTC(2027, 0, 2)), id: "plan-ficticio-1", version: 4 },
    });
    await simularYGuardar(db as never, "u-dueno", pedido(), AHORA);
    const fila = insertarSimulacion.mock.calls[0]![1] as { versiones: Record<string, unknown> };
    expect(fila.versiones).toMatchObject({ fuenteCaja: "NO_APLICA", plan: null, tarifaCompra: { version: 3 } });
    expect(fila.versiones).not.toHaveProperty("certificacionId");
    expect(fila.versiones).not.toHaveProperty("fechaCorte");
    expect(JSON.stringify(fila.versiones)).not.toMatch(/plan-ficticio-1|cert-ficticia-1|2027-03-12|fondos|carga|nombreArchivo/);
  });
});

describe("D-039 fase 1 y 2 · la fila nueva (veredicto-v6) no trae nada del plan ni del portafolio", () => {
  const conPlan = () => {
    const reglas = [regla({ id: "regla-ficticia-v3", instrumentoId: idDe(A), condicion: "MONTO_ORDEN_BAJO", nivel: new Prisma.Decimal("1"), accion: "COMPRAR", detalle: "TEXTO DEL PLAN QUE NO DEBE GUARDARSE" })];
    leerEntradasSimulador.mockResolvedValue({ estado: { ...ESTADO, reglas }, contexto: { ...CONTEXTO, tarifas: { COMPRA: tarifa() } }, caja: { fechaCorte: null }, plan: { vigenteDesde: new Date("2027-01-02T00:00:00.000Z"), id: "plan-ficticio-v3", version: 7 } });
  };
  const filaGuardada = () => insertarSimulacion.mock.calls[0]![1] as { versiones: { veredicto: string; plan: unknown }; resultado: { practica: unknown; tecnica: Record<string, unknown> } };

  it("aun con reglas del plan que tocan la orden, la fila guardada no trae NINGUNA de las claves del plan ni el texto de la regla", async () => {
    conPlan();
    await simularYGuardar(db as never, "u-dueno", pedido(), AHORA);
    const { resultado } = filaGuardada();
    expect(CLAVES_DEL_PLAN.length).toBeGreaterThan(0);
    expect(clavesDelPlanEn(filaGuardada())).toEqual([]);
    expect(filaGuardada().versiones).toMatchObject({ plan: null });
    expect(JSON.stringify(resultado)).not.toMatch(/TEXTO DEL PLAN|Su plan|Plan vigente desde|Plazo mínimo|no venda antes/);
  });
  it("la versión del veredicto que escribe es la vigente (v7)", async () => {
    await simularYGuardar(db as never, "u-dueno", pedido(), AHORA);
    expect(filaGuardada().versiones.veredicto).toBe("veredicto-v7");
    expect(filaGuardada().versiones.veredicto).toBe(VERSION_VEREDICTO);
  });
  it("Rojo 5 · `practica` es null, la técnica trae solo lo del dueño y `analizarSimulacion` y `aVistaPractica` no corren; ninguna clave del portafolio", async () => {
    conPlan();
    await simularYGuardar(db as never, "u-dueno", pedido(), AHORA);
    expect(analizarSimulacion).not.toHaveBeenCalled();
    expect(filaGuardada().resultado.practica).toBeNull();
    expect(Object.keys(filaGuardada().resultado.tecnica).sort()).toEqual(["comision", "condiciones", "decision", "especies", "notas", "tipo", "valorOrden"]); // contrato §2: `tipo:"DUENO"`
    expect(clavesDelDueno(filaGuardada(), OPCIONES_FILA_DUENO)).toEqual([]);
    expect(clavesDelPlanEn(filaGuardada())).toEqual([]);
  });
  it("la respuesta trae la especie operada con sus cantidades y la línea de condiciones, sin pesos ni caja", async () => {
    const r = await simularYGuardar(db as never, "u-dueno", pedido(), AHORA);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.vista).toMatchObject({ especies: [{ nemotecnico: A, cantidadAntes: "1.237", cantidadDespues: "1.240" }], condiciones: expect.stringContaining(A) });
    expect(JSON.stringify(r.vista)).not.toMatch(/pesoAntes|pesoDespues|cajaAntes|valorAcciones/);
    expect(clavesDelDueno(r, OPCIONES_HTTP_DUENO)).toEqual([]);
  });
});
