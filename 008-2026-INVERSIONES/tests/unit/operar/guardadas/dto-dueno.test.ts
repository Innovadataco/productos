// D-039 fase 2 (orden del Líder 17:11) · el DTO CERRADO del dueño: la vista, la respuesta y la fila se ARMAN campo por campo; un campo de más en el origen no sale.
// Rojo contra el código anterior: `aVistaDueno` pasaba `decision` por referencia y la fila guardaba `respuesta.vista` tal cual. Datos inventados.
import { Prisma } from "@prisma/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CONTEXTO, ESTADO, idDe, A } from "../simulador/apoyo/estado.ficticio";
import { tarifa } from "../tarifa/apoyo/tarifa.ficticio";
import { dbFalsa, type DbFalsa } from "../apoyo/db-transaccion";
import { clavesSobrantes } from "@/operar/guardadas/claves-del-portafolio";
import { aVistaDueno } from "@/app/operar/serializar-dueno";
import { ESQUEMA_DTO_DUENO, CLAVES_RECIBIDAS, ESQUEMA_ENTRADAS_DUENO, ESQUEMA_FILA_DUENO, ESQUEMA_RESPUESTA_DUENO, ESQUEMA_RESULTADO_DUENO, ESQUEMA_VERSIONES_DUENO, copiarDecision, copiarEntradasDueno, copiarResultadoDueno, copiarVersionesDueno, copiarVistaDueno } from "@/operar/guardadas/dto-dueno";
import type { EntradasGuardadas, VersionesGuardadas } from "@/operar/guardadas/tipos";
import type { VistaDueno } from "@/app/operar/tipos-simulador";
import { senalesDuenoFicticias } from "./apoyo/fila.ficticio";

const leerEntradasSimulador = vi.hoisted(() => vi.fn());
const insertarSimulacion = vi.hoisted(() => vi.fn());
const decisionCalculada = vi.hoisted(() => vi.fn());
vi.mock("@/operar/pantalla/leer", () => ({ leerEntradasSimulador }));
vi.mock("@/operar/guardadas/guardar", () => ({ insertarSimulacion }));
// B3 · el lector ampliado de la señal 8 como doble (la base de esta prueba es falsa): la historia inventada de la especie operada.
vi.mock("@/operar/senales-servidor/leer-escenarios", async () => (await import("../apoyo/escenarios-doble.ficticio")).dobleDelLector("id-ficticia-a"));
vi.mock("@/operar/pantalla/simular-servidor", async (original) => ({ ...(await original<typeof import("@/operar/pantalla/simular-servidor")>()), decisionCalculada }));

import { simularYGuardar } from "@/operar/guardadas/simular-y-guardar";
import { leerPedidoSimulacion } from "@/operar/pantalla/entrada";

/** Una decisión ficticia con un campo de más en CADA nivel (los de la caja y el portafolio que no deben salir). */
const decisionConSobrantes = () => ({
  cifras: [{ clave: "paga", texto: "Paga $ 100", grande: true, cajaDespues: 1 }],
  secciones: [{ clave: "equilibrio", titulo: "Equilibrio", saldo: "9", filas: [{ rotulo: "a", texto: "b", pesoPortafolio: "0,3" }] }],
  tick: { rotulo: "tick", enBorde: false, caja: 2 },
  punta: { titulo: "Punta", filas: [{ rotulo: null, texto: "x", hhi: 5 }], extra: 1 },
  cajaDespues: 1,
});
const vistaDecision = (d: unknown) => d as never;
const simulacion = () => ({ comision: { estado: "SIN_HISTORIA", valor: new Prisma.Decimal("0") }, especies: [], valorOrden: new Prisma.Decimal("5000") });

describe("D-039 fase 2 · el DTO del dueño · la vista", () => {
  it("copiarDecision no deja salir ninguna clave fuera del esquema, en ningún nivel (cifras, secciones, filas, tick, punta)", () => {
    const salida = copiarDecision(vistaDecision(decisionConSobrantes()));
    expect(clavesSobrantes(salida, ESQUEMA_DTO_DUENO.decision)).toEqual([]);
    expect(JSON.stringify(salida)).not.toMatch(/cajaDespues|saldo|pesoPortafolio|hhi|"caja"|extra/);
    expect(salida).toMatchObject({ cifras: [{ clave: "paga", texto: "Paga $ 100", grande: true }], tick: { rotulo: "tick", enBorde: false } });
  });
  it("la decisión sin cifras queda solo con su motivo, aunque traiga más", () => {
    expect(copiarDecision(vistaDecision({ sinCifras: "OCUPADO", cajaDespues: 1 }))).toStrictEqual({ sinCifras: "OCUPADO" });
  });
  it("copiarDecision no comparte referencias con el origen (no lo muta ni lo expone)", () => {
    const origen = decisionConSobrantes();
    const salida = copiarDecision(vistaDecision(origen)) as unknown as typeof origen;
    expect(salida.cifras).not.toBe(origen.cifras);
    expect(salida.cifras[0]).not.toBe(origen.cifras[0]);
    expect(salida.secciones[0]!.filas).not.toBe(origen.secciones[0]!.filas);
    expect(origen.cifras[0]).toHaveProperty("cajaDespues", 1);
  });
  it("copiarVistaDueno: una vista con claves de más en la raíz, en la comisión, en las especies y en la decisión sale solo con las del esquema", () => {
    const sucia = { especies: [{ nemotecnico: "AAA", cantidadAntes: "1", cantidadDespues: "2", peso: "0,4" }], valorOrden: "$ 1", comision: { fuente: "TARIFA", valor: "$ 1", texto: "t", saldo: "x" }, notas: ["n"], decision: decisionConSobrantes(), condiciones: "c", cajaAntes: "$ 5", analisis: {} };
    const salida = copiarVistaDueno(sucia as unknown as VistaDueno);
    expect(clavesSobrantes(salida, ESQUEMA_DTO_DUENO)).toEqual([]);
    expect([...clavesSobrantes(sucia, ESQUEMA_DTO_DUENO)].sort()).toEqual(expect.arrayContaining(["analisis", "cajaAntes", "comision.saldo", "especies[0].peso", "decision.cajaDespues"]));
  });
  it("aVistaDueno (el armado real): una decisión con `cajaDespues` y campos de más en lo anidado no sale", () => {
    const vista = aVistaDueno({ simulacion: simulacion() as never, instrumentoId: "i", precioEscrito: null, verificado: null, decision: vistaDecision(decisionConSobrantes()), avisoPunta: undefined, condiciones: "c", senales: null });
    expect(clavesSobrantes(vista, ESQUEMA_DTO_DUENO)).toEqual([]);
    expect(JSON.stringify(vista)).not.toMatch(/cajaDespues|saldo|pesoPortafolio|hhi/);
  });
});

describe("D-039 fase 2 · el DTO del dueño · la fila", () => {
  const entradas = (): EntradasGuardadas => ({ instrumentoId: "i", nemotecnico: "AAA", lado: "COMPRAR", cantidad: "3", precioLimite: "1", comisionista: "TRII", saldo: null, precioActual: null, punta: { estado: "OK", compra: "1", venta: "2", hora: null }, recibidas: { cantidad: "3", saldoComisionista: "" } });
  const versiones = (): VersionesGuardadas => ({ instanteCalculo: "2027-03-17T15:00:00.000Z", hoy: "2027-03-17", cierre: null, tarifaCompra: { version: 3, comisionista: "TRII", vigenteDesde: "2027-01-01" }, tarifaVenta: null, plan: null, veredicto: "veredicto-v4", puntos: "puntos-v1", motor: "a".repeat(40), reproduccion: { semilla: 1, trayectorias: 2 }, fuenteCaja: "NO_APLICA" });

  it("copiarEntradasDueno: `saldoDelPortafolio` y una clave ajena en `recibidas` o en `punta` no salen; `recortadas` solo si trae algo", () => {
    const sucias = { ...entradas(), saldoDelPortafolio: "9", recibidas: { cantidad: "3", saldoComisionista: "", claveAjena: "x" }, punta: { estado: "OK", compra: "1", venta: "2", hora: null, caja: "5" }, recortadas: [] } as unknown as EntradasGuardadas;
    const salida = copiarEntradasDueno(sucias, null);
    expect(clavesSobrantes(salida, ESQUEMA_ENTRADAS_DUENO)).toEqual([]);
    expect(salida).not.toHaveProperty("saldoDelPortafolio");
    expect(salida).not.toHaveProperty("recortadas");
    expect(salida.recibidas).toStrictEqual({ cantidad: "3", saldoComisionista: "" });
    expect(copiarEntradasDueno({ ...entradas(), recibidas: { cantidad: "3", puntaHora: "x".repeat(32) }, recortadas: ["puntaHora"] }, null).recortadas).toStrictEqual(["puntaHora"]);
  });
  it("copiarVersionesDueno: siempre NO_APLICA, sin `certificacionId` ni `fechaCorte` aunque el origen las traiga", () => {
    const origen = { ...versiones(), fuenteCaja: "AV", certificacionId: "cert-ficticia", fechaCorte: "2027-03-12", saldoExtra: 1 } as unknown as VersionesGuardadas;
    const salida = copiarVersionesDueno(origen, null);
    expect(salida.fuenteCaja).toBe("NO_APLICA");
    expect(clavesSobrantes(salida, ESQUEMA_VERSIONES_DUENO)).toEqual([]);
    expect(JSON.stringify(salida)).not.toMatch(/cert-ficticia|2027-03-12|saldoExtra/);
  });
  it("copiarResultadoDueno: `practica` siempre null, `degradadas` solo con parte y error, y la decisión no enviada copiada o con su marcador de tamaño", () => {
    const vista = copiarVistaDueno({ especies: [], valorOrden: "$ 1", comision: { fuente: "TARIFA", valor: null, texto: "t" }, notas: [], decision: { sinCifras: "NO_CALCULADA" }, condiciones: "c" } as unknown as VistaDueno);
    const sucio = { tecnica: vista, decisionEnviada: false, decisionNoEnviada: vistaDecision(decisionConSobrantes()), degradadas: [{ parte: "DECISION", error: "X.P1", saldo: 4 }], senales: senalesDuenoFicticias(), practica: { suPlan: 1 }, saldo: "9" };
    const salida = copiarResultadoDueno(sucio as never);
    expect(salida.practica).toBeNull();
    expect(clavesSobrantes(salida, ESQUEMA_RESULTADO_DUENO)).toEqual([]);
    expect(JSON.stringify(salida)).not.toMatch(/cajaDespues|"saldo"|suPlan|pesoPortafolio/);
    expect(copiarResultadoDueno({ ...sucio, decisionNoEnviada: { omitida: "TAMANO", bytes: 40000, extra: 1 } } as never).decisionNoEnviada).toStrictEqual({ omitida: "TAMANO", bytes: 40000 });
    expect(copiarResultadoDueno({ ...sucio, decisionNoEnviada: null } as never).decisionNoEnviada).toBeNull();
  });
});

describe("D-039 fase 2 · el DTO del dueño · el esquema", () => {
  it("el esquema de `recibidas` trae exactamente las claves permitidas del pedido (la comprobación de tipos no ve ese Record)", () => {
    expect(Object.keys(ESQUEMA_ENTRADAS_DUENO.recibidas).sort()).toEqual([...CLAVES_RECIBIDAS].sort());
  });
  it("la fila completa y el sobre HTTP: una clave de más (`saldoDelPortafolio` en la fila, `cajaAntes` en la vista) sale como sobrante, con su ruta", () => {
    expect([...clavesSobrantes({ huella: "h", saldoDelPortafolio: "9", resultado: { tecnica: { cajaAntes: "$ 1" } } }, ESQUEMA_FILA_DUENO)].sort()).toEqual(["resultado.tecnica.cajaAntes", "saldoDelPortafolio"]);
    expect([...clavesSobrantes({ ok: true, vista: { cajaAntes: "$ 1", especies: [{ nemotecnico: "A", peso: "1" }] } }, ESQUEMA_RESPUESTA_DUENO)].sort()).toEqual(["vista.cajaAntes", "vista.especies[0].peso"]);
  });
});

describe("D-039 fase 2 · el DTO del dueño · de punta a punta (simularYGuardar)", () => {
  let db: DbFalsa;
  beforeEach(() => {
    db = dbFalsa();
    leerEntradasSimulador.mockResolvedValue({ estado: ESTADO, contexto: { ...CONTEXTO, tarifas: { COMPRA: tarifa() } }, caja: { fechaCorte: null } });
    insertarSimulacion.mockResolvedValue({ numero: 1234567n, creadaEn: new Date("2027-03-17T20:26:00.000Z") });
    decisionCalculada.mockResolvedValue(vistaDecision(decisionConSobrantes()));
    vi.spyOn(console, "error").mockImplementation(() => undefined);
  });
  afterEach(() => {
    vi.restoreAllMocks();
    for (const f of [leerEntradasSimulador, insertarSimulacion, decisionCalculada]) f.mockReset();
  });
  const pedido = () => {
    const l = leerPedidoSimulacion({ instrumentoId: idDe(A), lado: "COMPRAR", cantidad: "3", precioLimite: "4.613,27", comisionista: "TRII", saldoComisionista: "", precioActual: "" });
    if (l === null || !l.ok) throw new Error("pedido");
    return l.valor;
  };

  it("con una decisión que trae `cajaDespues` y campos de más, ni la respuesta ni la fila los llevan, en ningún nivel", async () => {
    const r = await simularYGuardar(db as never, "u-dueno", pedido(), new Date("2027-03-17T15:00:00.000Z"));
    if (!r.ok) throw new Error("se esperaba ok");
    expect(clavesSobrantes(r, ESQUEMA_RESPUESTA_DUENO)).toEqual([]);
    const fila = insertarSimulacion.mock.calls[0]![1] as { entradas: unknown; versiones: unknown; resultado: unknown };
    expect(clavesSobrantes({ ...(fila as object) }, ESQUEMA_FILA_DUENO)).toEqual([]);
    expect(clavesSobrantes(fila.resultado, ESQUEMA_RESULTADO_DUENO)).toEqual([]);
    expect(clavesSobrantes(fila.entradas, ESQUEMA_ENTRADAS_DUENO)).toEqual([]);
    expect(clavesSobrantes(fila.versiones, ESQUEMA_VERSIONES_DUENO)).toEqual([]);
    expect(JSON.stringify([r, fila], (_c, v: unknown) => (typeof v === "bigint" ? v.toString() : v))).not.toMatch(/cajaDespues|pesoPortafolio|"hhi"/);
  });
});
