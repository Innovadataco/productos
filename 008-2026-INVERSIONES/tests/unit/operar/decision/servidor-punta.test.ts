// S-PUNTA · POST /api/operar/simular con la punta opcional: el dueño la recibe en su bloque aparte; la familia no recibe la decisión; una punta
// mala se ignora con su aviso y la simulación sigue; sin punta la respuesta es la de siempre. Dobles de la sesión, la base y las lecturas. Datos inventados.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ORIGENES_DESARROLLO } from "@/auth/origen";
import { CONTEXTO, ESTADO, idDe, A } from "../simulador/apoyo/estado.ficticio";
import { tarifa } from "../tarifa/apoyo/tarifa.ficticio";
import { proximos } from "@/datos-oficiales/decretos/proximos";
import { decreto, escenariosFicticios, dia, D } from "./apoyo/calculos.ficticio";

const exigirSesionApi = vi.hoisted(() => vi.fn());
const leerEntradasSimulador = vi.hoisted(() => vi.fn());
const analizarSimulacion = vi.hoisted(() => vi.fn());
const leerProximos = vi.hoisted(() => vi.fn());
const leerProximosEnUsd = vi.hoisted(() => vi.fn());
const leerPagosPendientesDeEspecie = vi.hoisted(() => vi.fn());
const proximosPorMonedaDeEspecieEnFoto = vi.hoisted(() => vi.fn());
const leerCierresDeSenales = vi.hoisted(() => vi.fn());
const leerCierresDeLaVentana = vi.hoisted(() => vi.fn());
const movimientosDeEspecies = vi.hoisted(() => vi.fn());
const leerLotesAbiertos = vi.hoisted(() => vi.fn());
const leerEntradas = vi.hoisted(() => vi.fn());
const calendarioConRespaldo = vi.hoisted(() => vi.fn());
const grande = vi.hoisted(() => ({ practico: false, llamadas: 0 }));
const turno = vi.hoisted(() => ({ rechazo: null as string | null, claves: [] as string[] }));
vi.mock("@/auth/sesion", () => ({ exigirSesionApi, exigirDuenoApi: vi.fn() }));
const insertarSimulacion = vi.hoisted(() => vi.fn());
vi.mock("@/lib/db", async () => ({ db: (await import("../apoyo/db-transaccion")).dbFalsa() }));
vi.mock("@/operar/guardadas/guardar", () => ({ insertarSimulacion }));
vi.mock("@/operar/pantalla/leer", () => ({ leerEntradasSimulador }));
vi.mock("@/operar/pantalla/analisis", () => ({ analizarSimulacion }));
vi.mock("@/datos-oficiales/decretos/leer", () => ({ leerProximos, leerProximosEnUsd, leerPagosPendientesDeEspecie, proximosPorMonedaDeEspecieEnFoto }));
// E2' · el bloque de señales lee los decretos de la especie y los cierres: dobles, para que no se degrade.
vi.mock("@/operar/senales-servidor/leer-historia", () => ({ leerCierresDeSenales }));
vi.mock("@/operar/senales-servidor/leer-ventana-historia", () => ({ leerCierresDeLaVentana }));
// E3' T3 · doble del lector de umbrales (el ensamblador lo llama): sirve la v1 ficticia (15 días, 1 %, 2 %) por el lector REAL, así la fila va marcada. Hasta T5a la copia del DTO rechaza el umbral.
vi.mock("@/operar/senales/umbrales", async (importar) => {
  const real = await importar<typeof import("@/operar/senales/umbrales")>();
  const { lectorDeFilaFicticia } = await import("../senales/apoyo/lector-doble.ficticio");
  return { ...real, leerUmbralesSenales: async () => real.leerUmbralesSenales(lectorDeFilaFicticia()) };
});
vi.mock("@/plan/resultados-lote", () => ({ movimientosDeEspecies }));
vi.mock("@/operar/pantalla/lotes-abiertos", () => ({ leerLotesAbiertos }));
// B3 · la decisión ya no lee su propia historia: el lector ampliado de la señal 8 trae la de la especie operada (doble).
vi.mock("@/operar/senales-servidor/leer-escenarios", () => ({ leerEntradasDeEscenarios: leerEntradas }));
vi.mock("@/app/_comun/calendario-con-respaldo", () => ({ calendarioConRespaldo }));

vi.mock("@/app/operar/practico/vista", async (importar) => {
  const real = await importar<typeof import("@/app/operar/practico/vista")>();
  return { ...real, aVistaPractica: (e: Parameters<typeof real.aVistaPractica>[0]) => (grande.llamadas++, grande.practico ? ({ relleno: "x".repeat(20 * 1024) } as never) : real.aVistaPractica(e)) };
});
vi.mock("@/app/proyecciones/turno", async (importar) => {
  const real = await importar<typeof import("@/app/proyecciones/turno")>();
  return {
    ...real,
    conTurno: (...a: Parameters<typeof real.conTurno>) => {
      turno.claves.push(a[0]);
      return turno.rechazo === null ? real.conTurno(...a) : Promise.resolve({ ok: false, motivo: turno.rechazo, reintentarEnS: 1 });
    },
  };
});

import { POST as simular } from "@/app/api/operar/simular/route";
import { reiniciarFrecuenciaSimulador } from "@/operar/pantalla/frecuencia";

const ORIGEN = ORIGENES_DESARROLLO[0]!;
const DUENO = { ok: true, usuario: { id: "u-dueno-4613", email: "dueno@ejemplo.invalid", rol: "DUENO" } };
const FAMILIA = { ok: true, usuario: { id: "u-familia-4613", email: "familia@ejemplo.invalid", rol: "FAMILIA" } };
const COMPARACION = {
  concentracion: { antes: null, despues: null }, volatilidad: { antes: 0.184, despues: 0.19 }, pesoOperada: { antes: 0.2113, despues: 0.2371 },
  contribucionOperada: { antes: null, despues: null }, puntos: { aparecen: [], desaparecen: [] },
};
const HOY_ESPERADO = new Date(Date.UTC(2027, 2, 17));
const pedido = (lado: "COMPRAR" | "VENDER" = "VENDER", punta: Record<string, string> = {}) =>
  new Request(`${ORIGEN}/api/operar/simular`, {
    method: "POST", headers: { "content-type": "application/json", origin: ORIGEN },
    body: JSON.stringify({ instrumentoId: idDe(A), lado, cantidad: "100", precioLimite: "4.613,27", comisionista: "TRII", saldoComisionista: "", precioActual: "", ...punta }),
  });
const lote = (id: string, cantidad: bigint, costo: string) => ({ id, fechaCompra: dia("2026-11-02"), cantidad, costo: D(costo) });

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2027-03-17T15:00:00.000Z"));
  vi.stubEnv("NODE_ENV", "development");
  exigirSesionApi.mockResolvedValue(DUENO);
  insertarSimulacion.mockResolvedValue({ numero: 7n, creadaEn: new Date("2027-03-17T20:26:00.000Z") });
  leerEntradasSimulador.mockResolvedValue({
    estado: ESTADO, contexto: { ...CONTEXTO, hoy: HOY_ESPERADO, tarifas: { COMPRA: tarifa({ lado: "COMPRA" }), VENTA: tarifa({ lado: "VENTA" }) } },
    caja: { fechaCorte: dia("2027-03-12") }, plan: { vigenteDesde: dia("2027-01-02") },
  });
  analizarSimulacion.mockResolvedValue({ comparacion: COMPARACION, escenarios: null, nombres: new Map([[idDe(A), A]]), versionPuntos: "puntos-v1", cambios: [], especie: null });
  const esc = escenariosFicticios(idDe(A), undefined, 4613);
  leerEntradas.mockResolvedValue(esc.historia);
  leerProximos.mockResolvedValue(proximos([decreto({ nemotecnico: A })], new Map(), HOY_ESPERADO));
  leerProximosEnUsd.mockResolvedValue([]);
  leerPagosPendientesDeEspecie.mockResolvedValue([]);
  proximosPorMonedaDeEspecieEnFoto.mockImplementation(async () => ({ pesos: await leerProximos(), usd: await leerProximosEnUsd() }));
  leerCierresDeSenales.mockResolvedValue({ cierres: [], noVerificados: 0 });
  leerCierresDeLaVentana.mockResolvedValue([]);
  movimientosDeEspecies.mockResolvedValue(new Map());
  leerLotesAbiertos.mockResolvedValue([lote("l1", 60n, "250000.0000"), lote("l2", 80n, "400000.0000")]);
  calendarioConRespaldo.mockResolvedValue({ noHabiles: new Set<string>(), aniosCubiertos: new Set([2027]) });
  reiniciarFrecuenciaSimulador();
});
afterEach(() => {
  grande.practico = false;
  grande.llamadas = 0;
  turno.rechazo = null;
  turno.claves = [];
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  for (const f of [exigirSesionApi, insertarSimulacion, leerEntradasSimulador, analizarSimulacion, leerProximos, leerProximosEnUsd, leerPagosPendientesDeEspecie, proximosPorMonedaDeEspecieEnFoto, leerCierresDeSenales, leerCierresDeLaVentana, movimientosDeEspecies, leerLotesAbiertos, leerEntradas, calendarioConRespaldo]) f.mockReset();
});

type Fila = { rotulo: string | null; texto: string };
type Vista = { veredicto: { codigo: string; linea: string }; secciones: { clave: string }[]; punta?: { titulo: string; filas: Fila[] } };
type Cuerpo = { ok: boolean; vista: { decision?: Vista; avisoPunta?: string; practico?: { limite: { lineas: string[] } } } };
const cuerpo = async (r: Response) => (await r.json()) as Cuerpo;
const PUNTA = { puntaCompra: "1.295", puntaVenta: "1.305", puntaHora: "10:35" };

describe("POST /api/operar/simular · la punta", () => {
  it("sin punta: la decisión no trae la clave `punta` ni la respuesta el aviso", async () => {
    const { vista } = await cuerpo(await simular(pedido()));
    expect("punta" in vista.decision!).toBe(false);
    expect("avisoPunta" in vista).toBe(false);
  });
  it("con punta, la decisión del dueño ya no trae el bloque aparte (D5); el spread y el costo de 100 acciones llegan en la señal «puntas» (medio spread por lado)", async () => {
    const { vista, senales } = (await (await simular(pedido("VENDER", PUNTA))).json()) as Cuerpo & { senales: { lista: { clave: string; estado: string; valor: Record<string, string> | null }[] } | null };
    expect("punta" in vista.decision!).toBe(false);
    expect(JSON.stringify(vista.decision)).not.toMatch(/medio spread|Costo del spread|punta escrita por usted/);
    const puntas = senales!.lista.find((l) => l.clave === "puntas")!;
    expect(puntas.estado).toBe("SIN_AVISO");
    expect(puntas.valor).toMatchObject({ diferencia: expect.any(String), diferenciaPct: expect.any(String) });
    expect("avisoPunta" in vista).toBe(false);
  });
  it("la punta no cambia el veredicto ni las secciones del dueño", async () => {
    const sin = (await cuerpo(await simular(pedido("COMPRAR")))).vista.decision!;
    const con = (await cuerpo(await simular(pedido("COMPRAR", PUNTA)))).vista.decision!;
    expect(con.veredicto).toEqual(sin.veredicto);
    expect(con.secciones).toEqual(sin.secciones);
  });
  it("la punta entra en las referencias del precio límite de la vista práctica (la de la FAMILIA: el dueño ya no recibe la vista práctica)", async () => {
    exigirSesionApi.mockResolvedValue(FAMILIA);
    const { vista } = await cuerpo(await simular(pedido("COMPRAR", PUNTA)));
    expect(vista.practico!.limite.lineas.filter((l) => l.includes("punta"))).toEqual([
      "+256,24 % frente a la punta de compra que escribió ($ 1.295)", "+253,51 % frente a la punta de venta que escribió ($ 1.305)",
    ]);
  });
  it("la familia no recibe la decisión ni el costo del spread, y el servidor no la calcula; el límite sí usa la punta que ella escribió", async () => {
    exigirSesionApi.mockResolvedValue(FAMILIA);
    const { vista } = await cuerpo(await simular(pedido("COMPRAR", PUNTA)));
    expect("decision" in vista).toBe(false);
    expect(JSON.stringify(vista)).not.toMatch(/medio spread|Costo del spread/);
    expect(leerProximos).not.toHaveBeenCalled();
    // PUNTA-REV M4 · el límite de la familia lleva las dos líneas de punta (con la punta que ella escribió).
    expect(vista.practico!.limite.lineas.filter((l) => l.includes("punta"))).toEqual([
      "+256,24 % frente a la punta de compra que escribió ($ 1.295)", "+253,51 % frente a la punta de venta que escribió ($ 1.305)",
    ]);
  });
  it.each([
    ["la compra mayor que la venta", { puntaCompra: "1.310", puntaVenta: "1.305", puntaHora: "" }, "Punta ignorada: la compra supera la venta."],
    ["falta la venta", { puntaCompra: "1.295", puntaVenta: "", puntaHora: "" }, "Punta ignorada: escriba compra y venta."],
    ["números inválidos", { puntaCompra: "abc", puntaVenta: "1.305", puntaHora: "" }, "Punta ignorada: compra y venta no válidas."],
    ["hora inválida", { puntaCompra: "1.295", puntaVenta: "1.305", puntaHora: "25:00" }, "Punta ignorada: la hora va como 10:35."],
  ])("%s: la entrada se ignora con su aviso y la simulación sigue igual que sin punta", async (_n, punta, aviso) => {
    const sin = await cuerpo(await simular(pedido("COMPRAR")));
    const mala = await cuerpo(await simular(pedido("COMPRAR", punta)));
    expect(mala.ok).toBe(true);
    expect(mala.vista.avisoPunta).toBe(aviso);
    expect("punta" in mala.vista.decision!).toBe(false);
    expect(mala.vista.decision).toEqual(sin.vista.decision);
    expect(mala.vista).not.toHaveProperty("practico");
    // la familia (que sí recibe la vista práctica) tampoco cambia con una punta ignorada
    exigirSesionApi.mockResolvedValue(FAMILIA);
    reiniciarFrecuenciaSimulador();
    const familiaSin = await cuerpo(await simular(pedido("COMPRAR")));
    reiniciarFrecuenciaSimulador();
    const familiaMala = await cuerpo(await simular(pedido("COMPRAR", punta)));
    expect(familiaMala.vista.practico!.limite).toEqual(familiaSin.vista.practico!.limite);
  });
  it("D-038 / D-039 fase 2: la fila guarda la punta leída con su hora; de la punta ignorada, en `punta` SOLO el motivo, y lo escrito queda únicamente en `recibidas` (no en ningún otro lado)", async () => {
    await simular(pedido("COMPRAR", PUNTA));
    const buena = insertarSimulacion.mock.calls[0]![1] as { entradas: { punta: unknown; recibidas: Record<string, string> } };
    expect(buena.entradas.punta).toEqual({ estado: "OK", compra: "1295", venta: "1305", hora: "10:35" });
    expect(buena.entradas.recibidas).toMatchObject({ puntaCompra: "1.295", puntaVenta: "1.305", puntaHora: "10:35" });
    insertarSimulacion.mockClear();
    await simular(pedido("COMPRAR", { puntaCompra: "abc-secreto", puntaVenta: "1.305", puntaHora: "" }));
    const mala = insertarSimulacion.mock.calls[0]![1] as { entradas: { punta: unknown; recibidas: Record<string, string> } };
    expect(mala.entradas.punta).toEqual({ estado: "IGNORADA", motivo: "NO_VALIDA" });
    // Rojo 1: lo que el dueño escribió en la punta ignorada se guarda en `recibidas` (las tres claves) y en ninguna otra parte de la fila.
    expect(mala.entradas.recibidas).toMatchObject({ puntaCompra: "abc-secreto", puntaVenta: "1.305", puntaHora: "" });
    const fuera = { ...mala, entradas: { ...mala.entradas, recibidas: {} } };
    expect(JSON.stringify(fuera, (_c, v: unknown) => (typeof v === "bigint" ? v.toString() : v))).not.toContain("abc-secreto");
    expect(mala.entradas).not.toHaveProperty("recortadas");
  });
  it("una punta con claves de menos o de más es un cuerpo ilegible (400)", async () => {
    const r = await simular(pedido("COMPRAR", { puntaCompra: "1.295" }));
    expect(r.status).toBe(400);
  });
});
