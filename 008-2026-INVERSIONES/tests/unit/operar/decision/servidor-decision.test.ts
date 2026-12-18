// S5a · POST /api/operar/simular con lo que calcula el sistema: SOLO para el dueño (D-030; decisión P3). La familia NO recibe la clave
// (el servidor ni calcula). Tope: el bloque de la decisión < 6 KiB (la respuesta ya no tiene tope de tamaño, D-038 R8c). Dobles de la sesión, la base y las lecturas. Datos inventados.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ORIGENES_DESARROLLO } from "@/auth/origen";
import { CONTEXTO, ESTADO, idDe, A } from "../simulador/apoyo/estado.ficticio";
import { tarifa } from "../tarifa/apoyo/tarifa.ficticio";
import { pagosPendientes, proximos, proximosEnUsd } from "@/datos-oficiales/decretos/proximos";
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
const grande = vi.hoisted(() => ({ practico: false, llamadas: 0, relleno: 20 * 1024, decision: 0, visto: { decision: undefined as unknown, dueno: undefined as unknown } }));
const turno = vi.hoisted(() => ({ rechazo: null as string | null, claves: [] as string[] }));
vi.mock("@/auth/sesion", () => ({ exigirSesionApi, exigirDuenoApi: vi.fn() }));
const insertarSimulacion = vi.hoisted(() => vi.fn());
vi.mock("@/lib/db", async () => ({ db: (await import("../apoyo/db-transaccion")).dbFalsa() }));
vi.mock("@/operar/guardadas/guardar", () => ({ insertarSimulacion }));
vi.mock("@/operar/pantalla/leer", () => ({ leerEntradasSimulador }));
vi.mock("@/operar/pantalla/analisis", () => ({ analizarSimulacion }));
vi.mock("@/datos-oficiales/decretos/leer", () => ({ leerProximos, leerProximosEnUsd, leerPagosPendientesDeEspecie, proximosPorMonedaDeEspecieEnFoto }));
// E2' · las señales del dueño leen los decretos de la especie y los cierres: dobles, para que el bloque de señales no se degrade en estas pruebas.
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
// B3 · UN SOLO MOTOR: la decisión ya no lee su propia historia (`leerEntradas`): el lector ampliado de la señal 8 trae la de la especie operada (doble: la `historia` del motor ficticio).
vi.mock("@/operar/senales-servidor/leer-escenarios", () => ({ leerEntradasDeEscenarios: leerEntradas }));
vi.mock("@/app/_comun/calendario-con-respaldo", () => ({ calendarioConRespaldo }));

vi.mock("@/app/operar/practico/vista", async (importar) => {
  const real = await importar<typeof import("@/app/operar/practico/vista")>();
  return { ...real, aVistaPractica: (e: Parameters<typeof real.aVistaPractica>[0]) => (grande.llamadas++, grande.practico ? ({ relleno: "x".repeat(grande.relleno) } as never) : real.aVistaPractica(e)) };
});
// D-039 fase 2 · el dueño ya no pasa por `aVistaPractica`: lo que se infla para llevar la respuesta y el resultado a un borde de tamaño es su vista (`aVistaDueno`).
vi.mock("@/app/operar/serializar-dueno", async (importar) => {
  const real = await importar<typeof import("@/app/operar/serializar-dueno")>();
  return { ...real, aVistaDueno: (...a: Parameters<typeof real.aVistaDueno>) => ((grande.visto.dueno = (a[0] as { senales?: unknown }).senales), grande.practico ? (() => { const v = real.aVistaDueno(...a); return { ...v, notas: [...v.notas, "x".repeat(grande.relleno)] }; })() : real.aVistaDueno(...a)) };
});
// D5: la decisión ya no crece con los decretos próximos; lo que se infla para llevar su bloque a un borde exacto de octetos es una fila de relleno en su primera sección.
vi.mock("@/app/operar/decision/vista", async (importar) => {
  const real = await importar<typeof import("@/app/operar/decision/vista")>();
  return {
    ...real,
    aVistaDecision: (...a: Parameters<typeof real.aVistaDecision>) => {
      grande.visto.decision = a[1];
      const v = real.aVistaDecision(...a);
      if (grande.decision === 0) return v;
      return { ...v, secciones: v.secciones.map((x, i) => (i === 0 ? { ...x, filas: [...x.filas, { rotulo: null, texto: "x".repeat(grande.decision) }] } : x)) };
    },
  };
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
import { reiniciarTurnoParaPruebas } from "@/app/proyecciones/turno";
import { octetosJsonb, TOPE_DECISION_NO_ENVIADA, TOPES_JSONB } from "@/operar/guardadas/fila";
import { regla } from "../simulador/apoyo/estado.ficticio";
import { CLAVES_DEL_PLAN, clavesDelPlanEn } from "@/operar/guardadas/claves-del-plan";
import { CLAVES_DEL_PORTAFOLIO, clavesDelDueno, clavesDelPortafolioEn } from "@/operar/guardadas/claves-del-portafolio";
import { ESQUEMA_RESPUESTA_DUENO } from "@/operar/guardadas/dto-dueno";
import { OPCIONES_FILA_DUENO, OPCIONES_HTTP_DUENO } from "../apoyo/esquema-dueno";

const ORIGEN = ORIGENES_DESARROLLO[0]!;
const DUENO = { ok: true, usuario: { id: "u-dueno-4613", email: "dueno@ejemplo.invalid", rol: "DUENO" } };
const FAMILIA = { ok: true, usuario: { id: "u-familia-4613", email: "familia@ejemplo.invalid", rol: "FAMILIA" } };
const COMPARACION = {
  concentracion: { antes: null, despues: null }, volatilidad: { antes: 0.184, despues: 0.19 }, pesoOperada: { antes: 0.2113, despues: 0.2371 },
  contribucionOperada: { antes: null, despues: null }, puntos: { aparecen: [], desaparecen: [] },
};
const HOY_ESPERADO = new Date(Date.UTC(2027, 2, 17));
const pedido = (lado: "COMPRAR" | "VENDER" = "VENDER") =>
  new Request(`${ORIGEN}/api/operar/simular`, {
    method: "POST", headers: { "content-type": "application/json", origin: ORIGEN },
    body: JSON.stringify({ instrumentoId: idDe(A), lado, cantidad: "100", precioLimite: "4.613,27", comisionista: "TRII", saldoComisionista: "", precioActual: "" }),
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
  reiniciarTurnoParaPruebas();
});
afterEach(() => {
  grande.practico = false;
  grande.llamadas = 0;
  grande.relleno = 20 * 1024;
  grande.decision = 0;
  grande.visto = { decision: undefined, dueno: undefined };
  turno.rechazo = null;
  turno.claves = [];
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  for (const f of [exigirSesionApi, insertarSimulacion, leerEntradasSimulador, analizarSimulacion, leerProximos, leerProximosEnUsd, leerPagosPendientesDeEspecie, proximosPorMonedaDeEspecieEnFoto, leerCierresDeSenales, leerCierresDeLaVentana, movimientosDeEspecies, leerLotesAbiertos, leerEntradas, calendarioConRespaldo]) f.mockReset();
});

type Fila = { rotulo: string | null; texto: string };
type Vista = { cifras: { clave: string; texto: string; grande?: true }[]; secciones: { clave: string; titulo: string; filas: Fila[] }[] };
type Decision = Vista | { sinCifras: string };
type Cuerpo = { ok: boolean; vista: { decision?: Decision } };
const textos = (d: Decision | undefined, clave: string): string => ((d as Vista).secciones.find((x) => x.clave === clave)?.filas ?? []).map((f) => `${f.rotulo ?? ""} ${f.texto}`.trim()).join(" | ");
const cuerpo = async (r: Response) => (await r.json()) as Cuerpo;

describe("POST /api/operar/simular · lo que calcula el sistema", () => {
  it("el dueño recibe `decision` con todas las secciones del cálculo", async () => {
    const { vista } = await cuerpo(await simular(pedido()));
    // Solo viajan las filas a pintar (S5a, revisión): ni el ResultadoCalculo crudo ni campos que no se pintan.
    expect(Object.keys(vista.decision!)).toEqual(["cifras", "secciones", "tick"]);
    // D5 (D-039 fase 2): la sección «equilibrio» ya no sale de la decisión del dueño; su contenido vive en las señales.
    expect((vista.decision as Vista).secciones.map((x) => x.clave)).toEqual(["probabilidad"]);
    expect((vista.decision as Vista).secciones.map((x) => x.clave)).toContain("probabilidad");
    expect((vista.decision as Vista).cifras.map((x) => x.clave)).toEqual(["recibe", "ganancia", "escenario"]);
    expect(JSON.stringify(vista.decision)).not.toMatch(/instrumentoId|reglaId|abanico|"calidad"|precioEquilibrio|veredicto|"plan"|Su plan|Plazo mínimo|no venda antes/);
  });
  it("una venta lee los lotes de la especie (100 de 140 acciones)", async () => {
    const { vista } = await cuerpo(await simular(pedido()));
    // D5: el texto «los lotes costaron $ 450.000» ya no sale en la decisión (la sección «equilibrio» se quitó); el servidor sigue leyendo los lotes (simular-servidor.ts:200) y calculando su costo FIFO (:204), pero ese costo no se pinta: la ganancia de la venta sale de la señal 4 con el costo PROMEDIO (R4). El FIFO solo decide si la decisión se completa (:205 lanza si los lotes no alcanzan; calcular.ts:157 si no hay equilibrio); no cambia la probabilidad.
    expect(JSON.stringify(vista.decision)).not.toContain("los lotes costaron");
    expect((vista.decision as Vista).secciones.map((x) => x.clave)).not.toContain("equilibrio");
    expect(leerLotesAbiertos).toHaveBeenCalledWith({ soy: "la base" }, idDe(A));
  });
  it("una venta lee los pagos pendientes y los movimientos de la especie, y dice el dividendo por cobrar (la ex vencida cobra aunque venda)", async () => {
    const movs = [{ fecha: dia("2027-02-01"), cantidad: 140n }];
    leerPagosPendientesDeEspecie.mockResolvedValue(pagosPendientes([decreto({ nemotecnico: A, instrumentoId: idDe(A), fechaEx: dia("2027-03-10"), fechaPago: dia("2027-03-25") })], new Map([[idDe(A), movs]]), HOY_ESPERADO));
    movimientosDeEspecies.mockResolvedValue(new Map([[idDe(A), movs]]));
    const { vista } = await cuerpo(await simular(pedido()));
    expect(textos(vista.decision, "dividendo")).toContain("Dividendo por cobrar: $ 350 brutos el 25-mar-2027; lo recibe aun si vende");
    expect(leerPagosPendientesDeEspecie).toHaveBeenCalledWith({ soy: "la base" }, HOY_ESPERADO, idDe(A));
    expect(movimientosDeEspecies).toHaveBeenCalledWith({ soy: "la base" }, [idDe(A)], HOY_ESPERADO);
  });
  it("una compra no lee los pagos pendientes ni los movimientos", async () => {
    await simular(pedido("COMPRAR"));
    expect(leerPagosPendientesDeEspecie).not.toHaveBeenCalled();
    expect(movimientosDeEspecies).not.toHaveBeenCalled();
  });
  it("una compra no lee los lotes", async () => {
    const { vista } = await cuerpo(await simular(pedido("COMPRAR")));
    // D5: «Costo de entrada» ya no sale en la decisión (sección «equilibrio» quitada).
    expect(JSON.stringify(vista.decision)).not.toContain("Costo de entrada");
    expect(leerLotesAbiertos).not.toHaveBeenCalled();
  });
  it("lee los decretos próximos con el día de Colombia", async () => {
    await simular(pedido());
    expect(leerProximos).toHaveBeenCalledWith({ soy: "la base" }, HOY_ESPERADO);
    expect(leerProximosEnUsd).toHaveBeenCalledWith({ soy: "la base" }, HOY_ESPERADO);
  });
  it("sin tarifa de un lado: la decisión sale con SIN_TARIFA, no se inventa", async () => {
    leerEntradasSimulador.mockResolvedValue({ estado: ESTADO, contexto: { ...CONTEXTO, hoy: HOY_ESPERADO, tarifas: {} }, caja: { fechaCorte: null }, plan: { vigenteDesde: null } });
    const { vista } = await cuerpo(await simular(pedido("COMPRAR")));
    // D5 y D7: la decisión ya no dice nada de la comisión en una sección; sin tarifa lo dice la señal 2 (SIN_TARIFA), no se inventa.
    expect((vista.decision as Vista).secciones.map((x) => x.clave)).not.toContain("equilibrio");
    expect((vista.decision as Vista).cifras.map((x) => x.texto)).toEqual(["Paga: sin dato", "Para no perder: sin dato", "Con la historia, a 3 meses: sin dato"]);
  });
});

describe("POST /api/operar/simular · E2' · las señales se arman ANTES de la decisión (D10) y se degradan solas (D9)", () => {
  type ConSenales = { ok: boolean; vista: { decision?: Decision }; senales: { lista: { clave: string }[] } | null; guardada?: { numero: string } };
  const corre = async () => (await (await simular(pedido("COMPRAR"))).json()) as ConSenales;
  it("con todo servido: las 8 señales llegan (la 8, escenarios, al final), y la decisión sale con las cifras", async () => {
    const c = await corre();
    expect(c.senales!.lista.map((l) => l.clave)).toEqual(["dividendo", "comision", "no-perder", "ganancia-real", "historia", "tendencia", "puntas", "escenarios"]);
    expect(c.vista.decision).toHaveProperty("cifras");
    // La decisión se arma con las señales (no con null): «Paga» trae cifra y no «sin dato».
    expect((c.vista.decision as Vista).cifras.map((x) => x.texto).join(" | ")).not.toMatch(/Paga: sin dato/);
    // D10: la decisión y la vista del dueño reciben LA MISMA copia (el mismo objeto), la que sale en el cuerpo.
    expect(grande.visto.decision).not.toBeNull();
    expect(grande.visto.decision).toBe(grande.visto.dueno);
    const fila = insertarSimulacion.mock.calls[0]![1] as { resultado: { senales: unknown; degradadas: unknown[] } };
    expect(fila.resultado.degradadas).toEqual([]);
    // la fila guarda la misma copia que sale en el cuerpo (D10)
    expect(fila.resultado.senales).toEqual(c.senales);
  });
  it("el lector de cierres lanza: senales null, degradada SENALES con solo el nombre del error, y la simulación, la decisión y la fila siguen", async () => {
    const registro = vi.spyOn(console, "error").mockImplementation(() => undefined);
    leerCierresDeSenales.mockRejectedValue(new RangeError("el saldo 4613,27 de la cuenta 379"));
    const c = await corre();
    expect(c.ok).toBe(true);
    expect(c.senales).toBeNull();
    expect(c.vista.decision).toHaveProperty("cifras");
    expect(c.guardada?.numero).toBe("SIM-000007");
    const fila = insertarSimulacion.mock.calls[0]![1] as { resultado: { senales: unknown; degradadas: unknown[] } };
    expect(fila.resultado.senales).toBeNull();
    expect(fila.resultado.degradadas).toEqual([{ parte: "SENALES", error: "RangeError" }]);
    expect(JSON.stringify(fila.resultado.degradadas)).not.toMatch(/4613|379|saldo/);
    expect(registro.mock.calls.flat().join(" ")).toContain("RangeError");
    expect(registro.mock.calls.flat().join(" ")).not.toMatch(/4613|379|saldo/);
  });
  it("las señales se arman con la misma copia que la decisión: si no hay copia, la decisión sale sin las cifras que vienen de ellas pero sale", async () => {
    leerCierresDeSenales.mockRejectedValue(new TypeError("x"));
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const c = await corre();
    expect(c.vista.decision).not.toHaveProperty("sinCifras");
    expect((c.vista.decision as Vista).cifras.length).toBeGreaterThan(0);
    // Sin copia, la decisión se arma con null (no con restos): «Paga» dice «sin dato», y la vista del dueño también recibe null.
    expect((c.vista.decision as Vista).cifras.map((x) => x.texto).join(" | ")).toMatch(/Paga: sin dato/);
    expect(grande.visto.decision).toBeNull();
    expect(grande.visto.dueno).toBeNull();
  });
});

describe("POST /api/operar/simular · la familia no recibe lo que calcula el sistema (D-030)", () => {
  it("la respuesta de la familia no trae la clave `decision` y el servidor ni lee ni calcula", async () => {
    exigirSesionApi.mockResolvedValue(FAMILIA);
    const r = await simular(pedido());
    const { ok, vista } = await cuerpo(r);
    expect(ok).toBe(true);
    expect("decision" in vista).toBe(false);
    expect(JSON.stringify(vista)).not.toMatch(/"decision"|veredicto|probabilidad|precioEquilibrio/);
    for (const f of [leerProximos, leerLotesAbiertos, leerEntradas, calendarioConRespaldo]) expect(f).not.toHaveBeenCalled();
  });
  it("el dueño sí la recibe con el mismo pedido", async () => {
    const { vista } = await cuerpo(await simular(pedido()));
    expect("decision" in vista).toBe(true);
  });
});

describe("POST /api/operar/simular · topes de tamaño", () => {
  it("el bloque mide menos de 6 KiB aun con 80 decretos (40 en la misma ex) y SÍ llega, no es un null", async () => {
    const muchos = Array.from({ length: 80 }, (_, i) => decreto({ id: `dec-${i}`, nemotecnico: A, cuota: i + 1, fechaEx: dia(i < 40 ? "2027-06-16" : "2027-09-15") }));
    leerProximos.mockResolvedValue(proximos(muchos, new Map(), HOY_ESPERADO));
    const { vista } = await cuerpo(await simular(pedido()));
    const d = vista.decision as Vista;
    // D5: ni «equilibrio» ni las filas de los decretos próximos («Fecha ex») salen de la decisión; los 80 decretos ya no la inflan. «Dividendo por cobrar» (pagos pendientes) sí queda, y aquí no hay.
    expect(d.secciones.map((x) => x.clave)).toEqual(["probabilidad"]);
    expect(JSON.stringify(d)).not.toMatch(/Fecha ex/);
    expect(Buffer.byteLength(JSON.stringify(d), "utf8")).toBeGreaterThan(200);
    expect(Buffer.byteLength(JSON.stringify(d), "utf8")).toBeLessThan(6 * 1024);
  });
  it("si el bloque pasa del tope: «PASA_DEL_TOPE», con su código propio al registro y sin montos (B3: por el camino único, `simularYGuardar`; `calcularDecisionEnServidor` se borró, D-B3-2)", async () => {
    const registro = vi.spyOn(console, "error").mockImplementation(() => undefined);
    grande.decision = 7000; // una fila de relleno que lleva el bloque de la decisión por encima de los 6 KiB
    const { vista } = await cuerpo(await simular(pedido("COMPRAR")));
    expect(vista.decision).toEqual({ sinCifras: "PASA_DEL_TOPE" });
    expect(registro.mock.calls.flat().join(" ")).toContain("DECISION_PASA_DEL_TOPE");
    expect(registro.mock.calls.flat().join(" ")).not.toMatch(/4613|\$/);
  });
});

describe("POST /api/operar/simular · si el cálculo falla", () => {
  it("el dueño recibe `decision: null`, la simulación sigue y al registro solo va el nombre del error", async () => {
    leerProximos.mockRejectedValue(new RangeError("el saldo 4613,27 de la cuenta 379"));
    const registro = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const r = await simular(pedido());
    expect(r.status).toBe(200);
    const { ok, vista } = await cuerpo(r);
    expect(ok).toBe(true);
    expect(vista.decision).toEqual({ sinCifras: "NO_CALCULADA" });
    const dicho = registro.mock.calls.flat().join(" ");
    expect(dicho).toContain("RangeError");
    expect(dicho).not.toMatch(/4613|379|saldo/);
  });
  it("una venta que no se puede repartir en lotes: `decision: null`", async () => {
    leerLotesAbiertos.mockResolvedValue([lote("l1", 10n, "1000")]);
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { vista } = await cuerpo(await simular(pedido()));
    expect(vista.decision).toEqual({ sinCifras: "NO_CALCULADA" });
  });
  it("«ocupado» es distinto de «no se pudo»: con el turno ocupado, OCUPADO y el motivo al registro", async () => {
    turno.rechazo = "OCUPADO";
    const registro = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { vista } = await cuerpo(await simular(pedido()));
    expect(vista.decision).toEqual({ sinCifras: "OCUPADO" });
    expect(registro.mock.calls.flat().join(" ")).toContain("TURNO_OCUPADO");
  });
  it("la decisión no gasta la cuota del análisis: su turno lleva clave propia", async () => {
    await simular(pedido());
    expect(turno.claves).toEqual(["u-dueno-4613:decision"]);
  });
  it("R8c · la respuesta grande NO manda la decisión a PASA_DEL_TOPE: solo la manda un bloque de decisión de 6 KiB o más", async () => {
    grande.practico = true;
    const registro = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { vista } = await cuerpo(await simular(pedido()));
    expect(vista.decision).toHaveProperty("secciones");
    expect(registro.mock.calls.flat().join(" ")).not.toContain("DECISION_PASA_DEL_TOPE");
  });
  it("la vista práctica de la FAMILIA se arma UNA sola vez aunque la respuesta pase del tope", async () => {
    exigirSesionApi.mockResolvedValue(FAMILIA);
    grande.practico = true;
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    await simular(pedido());
    expect(grande.llamadas).toBe(1);
  });
  it("una simulación con errores del dueño no calcula la decisión", async () => {
    const mala = new Request(`${ORIGEN}/api/operar/simular`, {
      method: "POST", headers: { "content-type": "application/json", origin: ORIGEN },
      body: JSON.stringify({ instrumentoId: idDe(A), lado: "VENDER", cantidad: "99999999", precioLimite: "4.613,27", comisionista: "TRII", saldoComisionista: "", precioActual: "" }),
    });
    const { ok } = await cuerpo(await simular(mala));
    expect(ok).toBe(false);
    expect(leerProximos).not.toHaveBeenCalled();
  });
});

describe("POST /api/operar/simular · D-038 R8c: la decisión solo tiene el tope de su bloque (6 KiB); la respuesta no tiene tope de tamaño; D8 (la que no cupo se GUARDA marcada)", () => {
  type Respuesta = { ok: boolean; vista: { decision?: Decision; practico?: unknown; condiciones?: string }; guardada?: { numero: string } };
  type FilaResultado = { resultado: { decisionEnviada: boolean; decisionNoEnviada: { cifras?: unknown[]; secciones?: unknown[] } | null; degradadas: unknown[] } };
  /** Los 16 KiB que antes medían la respuesta (ya no existen): se conservan solo para llevar las pruebas a ese borde y ver que ya no vuelca nada. */
  const BORDE_ANTIGUO = 16 * 1024;
  const BLOQUE_MAX = 6 * 1024;
  /** Los bytes de la respuesta COMO LA ARMABA LA IMAGEN 7: sin `condiciones` y sin `guardada`. */
  const bytesImagen7 = (c: Respuesta) => {
    const { condiciones: _condiciones, ...vista } = c.vista;
    return Buffer.byteLength(JSON.stringify({ ok: c.ok, vista }), "utf8");
  };
  const correr = async (relleno: number): Promise<Respuesta> => {
    grande.practico = true;
    grande.relleno = relleno;
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    insertarSimulacion.mockClear();
    reiniciarFrecuenciaSimulador();
    reiniciarTurnoParaPruebas();
    return (await (await simular(pedido())).json()) as Respuesta;
  };
  const filaInsertada = () => insertarSimulacion.mock.calls[0]![1] as FilaResultado;

  it("R8c · una respuesta de más de 16 KiB con un bloque de decisión de menos de 6 KiB: la decisión VA y la fila la guarda enviada (decisionNoEnviada null)", async () => {
    const c = await correr(BORDE_ANTIGUO + 4096);
    expect(bytesImagen7(c)).toBeGreaterThan(BORDE_ANTIGUO);
    expect(c.vista.decision).toHaveProperty("secciones");
    expect(Buffer.byteLength(JSON.stringify(c.vista.decision), "utf8")).toBeLessThan(BLOQUE_MAX);
    expect(c.guardada?.numero).toBe("SIM-000007");
    expect(filaInsertada().resultado.decisionEnviada).toBe(true);
    expect(filaInsertada().resultado.decisionNoEnviada).toBeNull();
  });

  describe("el borde del bloque de 6 KiB, `>=` como siempre (por el camino real, con una fila de relleno de largo exacto)", () => {
    // D5: el tamaño del bloque ya no lo mueven los decretos; se mueve con una fila de relleno de la decisión (ver el mock de `aVistaDecision`), de a un octeto.
    const comprar = () => pedido("COMPRAR");
    const correrCon = async (n: number, _extra = 0): Promise<Respuesta> => {
      grande.decision = n;
      vi.spyOn(console, "error").mockImplementation(() => undefined);
      insertarSimulacion.mockClear();
      reiniciarFrecuenciaSimulador();
      reiniciarTurnoParaPruebas();
      return (await (await simular(comprar())).json()) as Respuesta;
    };
    /** Los octetos del bloque que el servidor mide contra los 6 KiB: el que va en la respuesta, o, si no cupo, el que la fila guarda aparte. */
    const bloque = (c: Respuesta): number =>
      Buffer.byteLength(JSON.stringify("secciones" in (c.vista.decision ?? {}) ? c.vista.decision : filaInsertada().resultado.decisionNoEnviada), "utf8");
    /** El relleno con que el bloque mide EXACTAMENTE `objetivo` octetos (cada carácter del relleno es un octeto). */
    async function sembrarPara(objetivo: number): Promise<{ k: number; extra: number }> {
      const con1 = bloque(await correrCon(1));
      return { k: 1 + objetivo - con1, extra: 0 };
    }

    it("de 6143 octetos: la decisión VA, enviada y sin copia aparte", async () => {
      const { k, extra } = await sembrarPara(BLOQUE_MAX - 1);
      const c = await correrCon(k, extra);
      expect(c.vista.decision).toHaveProperty("secciones");
      expect(bloque(c)).toBe(BLOQUE_MAX - 1);
      expect(filaInsertada().resultado.decisionEnviada).toBe(true);
      expect(filaInsertada().resultado.decisionNoEnviada).toBeNull();
    });

    it("de 6144 octetos: NO va (PASA_DEL_TOPE) y la completa queda en decisionNoEnviada, con decisionEnviada false", async () => {
      const { k, extra } = await sembrarPara(BLOQUE_MAX);
      const c = await correrCon(k, extra);
      expect(c.vista.decision).toEqual({ sinCifras: "PASA_DEL_TOPE" });
      expect(filaInsertada().resultado.decisionEnviada).toBe(false);
      expect(filaInsertada().resultado.decisionNoEnviada).toMatchObject({ cifras: expect.any(Array), secciones: expect.any(Array) });
      expect(bloque(c)).toBe(BLOQUE_MAX);
    });
  });

  it("D-039 · lo guardado es lo mismo que recibió el dueño: con reglas del plan que tocan la orden, la decisión enviada y la de la fila son la misma, sin veredicto ni sección del plan ni ninguna clave del plan", async () => {
    const reglas = [regla({ id: "regla-ficticia-0", instrumentoId: idDe(A), condicion: "NINGUNA", accion: "NO_COMPRAR", detalle: "TEXTO DEL PLAN QUE NO DEBE SALIR" })];
    leerEntradasSimulador.mockResolvedValue({
      estado: { ...ESTADO, reglas }, contexto: { ...CONTEXTO, hoy: HOY_ESPERADO, tarifas: { COMPRA: tarifa({ lado: "COMPRA" }), VENTA: tarifa({ lado: "VENTA" }) } },
      caja: { fechaCorte: dia("2027-03-12") }, plan: { vigenteDesde: dia("2027-01-02") },
    });
    const c = await correr(0);
    const fila = insertarSimulacion.mock.calls[0]![1] as { versiones: { veredicto: string }; resultado: { tecnica: { decision?: unknown } } };
    expect(c.vista.decision).toHaveProperty("secciones");
    expect(fila.resultado.tecnica.decision).toEqual(c.vista.decision);
    expect(CLAVES_DEL_PLAN.length).toBe(10);
    expect(clavesDelPlanEn(fila)).toEqual([]);
    expect((fila as unknown as { versiones: { plan: unknown } }).versiones.plan).toBeNull();
    expect(JSON.stringify(c.vista)).not.toMatch(/TEXTO DEL PLAN|Su plan|veredicto|Plazo mínimo/);
    expect(JSON.stringify(fila.resultado)).not.toMatch(/TEXTO DEL PLAN|Su plan|"veredicto"|Plazo mínimo/);
    expect(fila.versiones.veredicto).toBe("veredicto-v7");
  });

  it("D-039 fase 2 · Rojo 3 · ni la respuesta ni la fila del dueño traen ninguna clave del portafolio (versiones v4 y NO_APLICA); la familia, con el mismo pedido y su salida real, las trae todas las de la vista", async () => {
    // sin el relleno de las pruebas de tamaño: la forma real de lo que sale
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    reiniciarFrecuenciaSimulador();
    reiniciarTurnoParaPruebas();
    insertarSimulacion.mockClear();
    const c = (await (await simular(pedido())).json()) as Respuesta;
    const fila = insertarSimulacion.mock.calls[0]![1] as { versiones: Record<string, unknown>; resultado: { practica: unknown; tecnica: Record<string, unknown> } };
    expect(CLAVES_DEL_PORTAFOLIO.length).toBeGreaterThan(0);
    expect(clavesDelDueno(c, OPCIONES_HTTP_DUENO)).toEqual([]);
    expect(clavesDelDueno(fila, OPCIONES_FILA_DUENO)).toEqual([]);
    expect(clavesDelPlanEn(fila)).toEqual([]);
    expect(fila.versiones).toMatchObject({ veredicto: "veredicto-v7", fuenteCaja: "NO_APLICA" });
    expect(fila.versiones).not.toHaveProperty("certificacionId");
    expect(fila.versiones).not.toHaveProperty("fechaCorte");
    expect(fila.resultado.practica).toBeNull();
    expect(Object.keys(fila.resultado.tecnica).sort()).toEqual(["comision", "condiciones", "decision", "especies", "notas", "tipo", "valorOrden"]);
    expect(Object.keys(c.vista).sort()).toEqual(["comision", "condiciones", "decision", "especies", "notas", "tipo", "valorOrden"]);
    // control: la familia con el mismo pedido (salida real de `aRespuestaSimulacion`, con 2 especies o más y el análisis)
    exigirSesionApi.mockResolvedValue(FAMILIA);
    reiniciarFrecuenciaSimulador();
    const familia = (await (await simular(pedido())).json()) as unknown;
    const contraElDueno = clavesDelPortafolioEn(familia, undefined, { esquema: ESQUEMA_RESPUESTA_DUENO });
    expect(contraElDueno.some((h) => h.startsWith("clave nueva: vista."))).toBe(true);
    expect(contraElDueno.some((h) => h.startsWith("texto: "))).toBe(true);
    expect(clavesDelPortafolioEn(familia)).toEqual(expect.arrayContaining(["tecnica.analisis", "tecnica.cajaAntes", "tecnica.cajaDespues", "tecnica.cajaFuente", "tecnica.valorAccionesAntes", "tecnica.valorAccionesDespues", "tecnica.avisos"]));
  });

  describe("R8c · la caja no mueve la decisión (candado, D-039: dos cajas): AV certificada y SIN_CERTIFICACION en 0 dan el MISMO bloque, byte a byte", () => {
    const comprar = (saldoComisionista: string) =>
      new Request(`${ORIGEN}/api/operar/simular`, {
        method: "POST", headers: { "content-type": "application/json", origin: ORIGEN },
        body: JSON.stringify({ instrumentoId: idDe(A), lado: "COMPRAR", cantidad: "100", precioLimite: "4.613,27", comisionista: "TRII", saldoComisionista, precioActual: "" }),
      });
    const bloque = async (caja: "AV" | "SIN"): Promise<string> => {
      vi.spyOn(console, "error").mockImplementation(() => undefined);
      reiniciarFrecuenciaSimulador();
      reiniciarTurnoParaPruebas();
      const tarifas = { COMPRA: tarifa({ lado: "COMPRA" }), VENTA: tarifa({ lado: "VENTA" }) };
      leerEntradasSimulador.mockResolvedValue(
        caja === "SIN"
          ? { estado: { ...ESTADO, caja: D(0) }, contexto: { ...CONTEXTO, hoy: HOY_ESPERADO, tarifas }, caja: { fechaCorte: null }, plan: { vigenteDesde: dia("2027-01-02") } }
          : { estado: ESTADO, contexto: { ...CONTEXTO, hoy: HOY_ESPERADO, tarifas }, caja: { fechaCorte: dia("2027-03-12") }, plan: { vigenteDesde: dia("2027-01-02") } },
      );
      const c = (await (await simular(comprar(""))).json()) as Respuesta;
      expect(c.vista.decision).toHaveProperty("secciones");
      return JSON.stringify(c.vista.decision);
    };
    it("el bloque serializado es idéntico en las dos cajas", async () => {
      const av = await bloque("AV");
      const sin = await bloque("SIN");
      expect(sin).toBe(av);
    });
    it("un saldo escrito ya no es una tercera caja: la ruta lo rechaza con 400 y el campo", async () => {
      const r = await simular(comprar("90.000.000"));
      expect(r.status).toBe(400);
      expect(((await r.json()) as { campos: string[] }).campos).toEqual(["saldoComisionista"]);
    });
  });

  describe("D-039 fase 2 · Rojo 4 · la caja no entra a lo que el dueño recibe ni a lo que guarda", () => {
    type CajaLectura = { readonly estado: unknown; readonly caja: { fechaCorte: Date | null; id?: string | null } };
    const tarifas = { COMPRA: tarifa({ lado: "COMPRA" }), VENTA: tarifa({ lado: "VENTA" }) };
    // Las tres cajas del plan: la certificada de A&V, ninguna certificación (caja 0, como `leerCaja`) y una grande con otro corte (sin el aviso de «pasa la caja»).
    const CAJAS: Readonly<Record<"AV" | "SIN" | "GRANDE", CajaLectura>> = {
      AV: { estado: ESTADO, caja: { fechaCorte: dia("2027-03-12"), id: "cert-ficticia-av" } },
      SIN: { estado: { ...ESTADO, caja: D(0) }, caja: { fechaCorte: null, id: null } },
      GRANDE: { estado: { ...ESTADO, caja: D("90000000") }, caja: { fechaCorte: dia("2027-03-15"), id: "cert-ficticia-grande" } },
    };
    const comprar = () => pedido("COMPRAR");
    const con = (c: keyof typeof CAJAS) => {
      reiniciarFrecuenciaSimulador();
      reiniciarTurnoParaPruebas();
      insertarSimulacion.mockClear();
      leerEntradasSimulador.mockResolvedValue({ estado: CAJAS[c].estado, contexto: { ...CONTEXTO, hoy: HOY_ESPERADO, tarifas }, caja: CAJAS[c].caja, plan: { vigenteDesde: dia("2027-01-02") } });
    };
    type Guardada = { huella: string; versiones: unknown; resultado: { tecnica: { decision?: unknown } } };
    const comoDueno = async (c: keyof typeof CAJAS) => {
      vi.spyOn(console, "error").mockImplementation(() => undefined);
      exigirSesionApi.mockResolvedValue(DUENO);
      con(c);
      const r = await simular(comprar());
      const cuerpoDueno = (await r.json()) as Respuesta;
      return { estado: r.status, cuerpo: cuerpoDueno, fila: insertarSimulacion.mock.calls[0]?.[1] as Guardada | undefined };
    };
    const comoFamilia = async (c: keyof typeof CAJAS) => {
      vi.spyOn(console, "error").mockImplementation(() => undefined);
      exigirSesionApi.mockResolvedValue(FAMILIA);
      con(c);
      return ((await (await simular(comprar())).json()) as { vista: { cajaAntes: string; cajaFuente: string; avisos: string[] } }).vista;
    };

    it("el dueño: la respuesta (la vista entera) y `fila.resultado` salen idénticos, byte a byte, con las tres cajas", async () => {
      const av = await comoDueno("AV");
      const sin = await comoDueno("SIN");
      const grande = await comoDueno("GRANDE");
      for (const x of [av, sin, grande]) {
        expect(x.estado).toBe(200);
        expect(x.fila).toBeDefined();
      }
      expect(JSON.stringify(sin.cuerpo.vista)).toBe(JSON.stringify(av.cuerpo.vista));
      expect(JSON.stringify(grande.cuerpo.vista)).toBe(JSON.stringify(av.cuerpo.vista));
      expect(JSON.stringify(sin.fila!.resultado)).toBe(JSON.stringify(av.fila!.resultado));
      expect(JSON.stringify(grande.fila!.resultado)).toBe(JSON.stringify(av.fila!.resultado));
    });
    it("el dueño: `tecnica.decision` es la misma con las tres cajas y la fila no cita la certificación (versiones y huella iguales)", async () => {
      const av = await comoDueno("AV");
      const sin = await comoDueno("SIN");
      const grande = await comoDueno("GRANDE");
      expect(av.fila!.resultado.tecnica.decision).toHaveProperty("secciones");
      expect(JSON.stringify(sin.fila!.resultado.tecnica.decision)).toBe(JSON.stringify(av.fila!.resultado.tecnica.decision));
      expect(JSON.stringify(grande.fila!.resultado.tecnica.decision)).toBe(JSON.stringify(av.fila!.resultado.tecnica.decision));
      expect(JSON.stringify(sin.fila!.versiones)).toBe(JSON.stringify(av.fila!.versiones));
      expect(JSON.stringify(grande.fila!.versiones)).toBe(JSON.stringify(av.fila!.versiones));
      expect(sin.fila!.huella).toBe(av.fila!.huella);
      expect(grande.fila!.huella).toBe(av.fila!.huella);
      expect(JSON.stringify(av.fila!.versiones)).not.toMatch(/cert-ficticia|2027-03-12|2027-03-15/);
    });
    it("el control: la familia, con las mismas tres cajas, SÍ cambia en `cajaAntes`, `cajaFuente` y `avisos`", async () => {
      const av = await comoFamilia("AV");
      const sin = await comoFamilia("SIN");
      const grande = await comoFamilia("GRANDE");
      expect(new Set([av.cajaAntes, sin.cajaAntes, grande.cajaAntes]).size).toBe(3);
      expect(new Set([av.cajaFuente, sin.cajaFuente, grande.cajaFuente]).size).toBe(3);
      expect(JSON.stringify(grande.avisos)).not.toBe(JSON.stringify(av.avisos));
      expect(JSON.stringify(sin.avisos)).not.toBe(JSON.stringify(grande.avisos));
    });
    it("el dueño no arma el análisis del portafolio ni la vista práctica (ni una llamada a `analizarSimulacion` ni a `aVistaPractica`)", async () => {
      await comoDueno("AV");
      expect(analizarSimulacion).not.toHaveBeenCalled();
      expect(grande.llamadas).toBe(0);
    });

    it("Rojo 4b · el dueño SIN ninguna certificación de caja cargada: caja 0, corte e id null; simula igual que con la caja de A&V (vista, fila.resultado y decisión) y guarda la fila sin error", async () => {
      const av = await comoDueno("AV");
      const sin = await comoDueno("SIN");
      // La lectura devolvió lo que devuelve `leerCaja` sin certificación: la caja del estado es 0, el corte y el id son null.
      expect(CAJAS.SIN.caja).toEqual({ fechaCorte: null, id: null });
      expect(sin.estado).toBe(200);
      expect(sin.cuerpo.ok).toBe(true);
      expect(sin.cuerpo.guardada?.numero).toBe("SIM-000007");
      expect(sin.fila).toBeDefined();
      expect(JSON.stringify(sin.cuerpo.vista)).toBe(JSON.stringify(av.cuerpo.vista));
      expect(JSON.stringify(sin.fila!.resultado)).toBe(JSON.stringify(av.fila!.resultado));
      expect(JSON.stringify(sin.fila!.resultado.tecnica.decision)).toBe(JSON.stringify(av.fila!.resultado.tecnica.decision));
    });
  });

  it("B2 · el peor caso de tamaño de la decisión (relleno de 40.000 octetos): la pantalla sigue en PASA_DEL_TOPE y la fila guarda el marcador con la fila válida", async () => {
    // D5: los decretos próximos ya no inflan la decisión; el peor caso se arma con el relleno de la decisión (30.000 octetos, más de 300 × 80).
    grande.decision = 40000;
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    reiniciarFrecuenciaSimulador();
    reiniciarTurnoParaPruebas();
    const r = await simular(pedido("COMPRAR"));
    expect(r.status).toBe(200);
    const c = (await r.json()) as Respuesta;
    expect(c.vista.decision).toEqual({ sinCifras: "PASA_DEL_TOPE" });
    expect(c.guardada?.numero).toBe("SIM-000007");
    const fila = insertarSimulacion.mock.calls[0]![1] as { resultado: { decisionEnviada: boolean; decisionNoEnviada: unknown } };
    expect(fila.resultado.decisionEnviada).toBe(false);
    expect(fila.resultado.decisionNoEnviada).toEqual({ omitida: "TAMANO", bytes: expect.any(Number) });
    const { bytes } = fila.resultado.decisionNoEnviada as { bytes: number };
    expect(Number.isInteger(bytes)).toBe(true);
    expect(bytes).toBeGreaterThan(TOPE_DECISION_NO_ENVIADA);
    expect(bytes).toBeGreaterThan(300 * 80);
  });

  it("MEDIO «por cobrar» · 300 pagos pendientes REALES (sin relleno de la decisión): la pantalla da PASA_DEL_TOPE y la fila guarda el marcador, la simulación se guarda", async () => {
    // Una cuota por cada ex distinta (300 días hacia atrás desde hoy), todas con el pago por venir: cada una dice «Dividendo por cobrar» en su fila.
    const movs = [{ fecha: dia("2025-01-02"), cantidad: 140n }];
    const cuotas = Array.from({ length: 300 }, (_, i) => decreto({ id: `dec-pc-${i}`, nemotecnico: A, instrumentoId: idDe(A), cuota: i + 1, valorPorAccion: D("100.2"), fechaEx: new Date(Date.UTC(2027, 2, 10) - i * 86_400_000), fechaPago: dia("2027-03-25") }));
    leerPagosPendientesDeEspecie.mockResolvedValue(pagosPendientes(cuotas, new Map([[idDe(A), movs]]), HOY_ESPERADO));
    movimientosDeEspecies.mockResolvedValue(new Map([[idDe(A), movs]]));
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    reiniciarFrecuenciaSimulador();
    reiniciarTurnoParaPruebas();
    expect(grande.decision).toBe(0); // sin el relleno de la decisión: el tamaño sale solo de los pagos pendientes
    const r = await simular(pedido("VENDER"));
    expect(r.status).toBe(200);
    const c = (await r.json()) as { vista: { decision?: Decision }; guardada?: { numero: string } };
    expect(c.vista.decision).toEqual({ sinCifras: "PASA_DEL_TOPE" });
    expect(c.guardada?.numero).toBe("SIM-000007");
    const fila = insertarSimulacion.mock.calls[0]![1] as { resultado: { decisionEnviada: boolean; decisionNoEnviada: unknown } };
    expect(fila.resultado.decisionEnviada).toBe(false);
    expect(fila.resultado.decisionNoEnviada).not.toBeNull();
  });

  // D-039 · el bloque «R8c · el saldo no debe voltear…» se retira: el saldo ya no se escribe (400), así que no hay saldo que voltee la decisión.

  describe("B2-bis · el resultado de más de 64 KiB falla cerrado: texto propio, sin fila, registro solo con tamaños", () => {
    const NO_SE_GUARDO_TAMANO = "La simulación no se guardó: su resultado pasa del tamaño que se puede guardar. Repetirla no cambia nada; avise con la especie que simuló.";
    type FilaConResultado = { resultado: object };
    /** Corre con la práctica de `relleno` caracteres y devuelve la respuesta; los octetos del resultado se miden de la fila insertada. */
    const conRelleno = async (relleno: number) => {
      grande.practico = true;
      grande.relleno = relleno;
      insertarSimulacion.mockClear();
      reiniciarFrecuenciaSimulador();
      reiniciarTurnoParaPruebas();
      return simular(pedido());
    };
    /** El relleno ASCII con que el `resultado` mide exactamente `objetivo` octetos (una pasada de medida, otra a la medida). */
    const rellenoParaResultado = async (objetivo: number): Promise<number> => {
      const R0 = 40 * 1024;
      expect((await conRelleno(R0)).status).toBe(200);
      const medido = octetosJsonb((insertarSimulacion.mock.calls[0]![1] as FilaConResultado).resultado);
      return R0 + (objetivo - medido);
    };

    it("el borde: exactamente 65536 octetos entra y se inserta; con 65537 sale el texto nuevo, 500 y el insert no se llama", async () => {
      vi.spyOn(console, "error").mockImplementation(() => undefined);
      const justo = await rellenoParaResultado(TOPES_JSONB.resultado);
      const entra = await conRelleno(justo);
      expect(entra.status).toBe(200);
      expect(insertarSimulacion).toHaveBeenCalledTimes(1);
      expect(octetosJsonb((insertarSimulacion.mock.calls[0]![1] as FilaConResultado).resultado)).toBe(65536);
      const pasa = await conRelleno(justo + 1);
      expect(pasa.status).toBe(500);
      const texto = await pasa.text();
      expect(JSON.parse(texto)).toEqual({ error: NO_SE_GUARDO_TAMANO });
      expect(texto).not.toMatch(/vista|guardada|SIM-/);
      expect(insertarSimulacion).not.toHaveBeenCalled();
    });

    it("el registro trae solo números: claves fijas y enteros, y nada del contenido de la simulación", async () => {
      const registro = vi.spyOn(console, "error").mockImplementation(() => undefined);
      const justo = await rellenoParaResultado(TOPES_JSONB.resultado);
      registro.mockClear();
      const pasa = await conRelleno(justo + 1);
      expect(pasa.status).toBe(500);
      const lineas = registro.mock.calls.map((c) => c.join(" ")).filter((l) => /resultado/.test(l));
      expect(lineas).toHaveLength(1);
      const medidas = lineas[0]!.replace(/\[operar:simular\]/, "");
      // Quitadas las claves fijas, no queda ninguna letra: solo números y signos.
      expect(medidas.replace(/resultado|tecnica|practica|decision|tope/g, "")).not.toMatch(/[A-Za-zÁ-ÿ]/);
      const numeros = [...medidas.matchAll(/(resultado|tecnica|practica|decision)=(\d+)/g)].map((m) => m[1]!);
      expect(numeros).toEqual(["resultado", "tecnica", "practica", "decision"]);
      expect(Number(/resultado=(\d+)/.exec(medidas)![1])).toBe(65537);
      const todo = registro.mock.calls.flat().join(" ");
      expect(todo).not.toMatch(/FICTICIA|id-ficticia|xxxx|4613|u-dueno/);
    });
  });

  it("la familia con la misma vista grande no se ve afectada: sigue como hoy (sin decisión)", async () => {
    exigirSesionApi.mockResolvedValue(FAMILIA);
    grande.practico = true;
    grande.relleno = 16 * 1024 - 512;
    const c = (await (await simular(pedido())).json()) as Respuesta;
    expect(c.ok).toBe(true);
    expect("decision" in c.vista).toBe(false);
    expect(insertarSimulacion).not.toHaveBeenCalled();
  });

  it("si la decisión no se pudo calcular (NO_CALCULADA), la fila registra la parte DECISION degradada con solo el nombre del error", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    leerProximos.mockRejectedValue(new RangeError("el saldo 4613,27 de la cuenta 379"));
    const c = (await (await simular(pedido())).json()) as Respuesta;
    expect(c.vista.decision).toEqual({ sinCifras: "NO_CALCULADA" });
    const fila = insertarSimulacion.mock.calls[0]![1] as FilaResultado;
    // `leerProximos` también lo lee el bloque de señales (D9): SENALES se degrada con la misma causa, y solo el nombre del error.
    expect(fila.resultado.degradadas).toHaveLength(2);
    expect(fila.resultado.degradadas).toEqual(expect.arrayContaining([{ parte: "DECISION", error: "RangeError" }, { parte: "SENALES", error: "RangeError" }]));
    expect(fila.resultado.decisionEnviada).toBe(true);
    expect(fila.resultado.decisionNoEnviada).toBeNull();
    expect(JSON.stringify(fila.resultado.degradadas)).not.toMatch(/4613|379|saldo/);
  });
});
