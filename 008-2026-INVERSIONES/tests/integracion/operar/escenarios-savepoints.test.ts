// E3b (b) · B3 · I2 (R2) · el lector y el motor de la señal 8 corren DENTRO del turno y de los savepoints de D-038 (`opcional`), por la ruta real contra la base de PRUEBAS (solo `inversiones_test`).
// Cuatro casos: (a) el lector corre SQL inválido sobre la MISMA transacción; (b) el motor lanza `ErrorTrabajo` dentro de `conTurno`; (c) CONTROL NEGATIVO: sin el savepoint el mismo error aborta la transacción (25P02): 500 y sin fila;
// (d) CONTROL POSITIVO: sin interruptores, todo con dato. En (a) y (b): 200, la fila se guarda, las OTRAS 7 señales siguen con valor (por HTTP y en el jsonb), `degradadas` trae UN solo «DECISION» (y no «SENALES»),
// la 8 sale SIN_DATO «NO_CALCULADA», la decisión «NO_CALCULADA» y la base queda sana (las 7 señales y el INSERT corren DESPUÉS del error: un 25P02 los habría tumbado).
// Orden de los savepoints: calendario, escenarios (NUEVO), señales, decisión. Rojo primero: hoy el motor corría dentro de la decisión y no había paso de escenarios. Datos FICTICIOS. Deja filas de simulacion_guardada (solo inserción).
import { PrismaClient } from "@prisma/client";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const sesion = vi.hoisted(() => ({ actual: null as unknown }));
const modo = vi.hoisted(() => ({ lectorSql: false, motorLanza: false, sinSavepoint: false }));
const visto = vi.hoisted(() => ({ lector: 0, motor: 0, orden: [] as string[], ocho: [] as { corrida: string; salida: { estado: string; motivoSinDato: string | null } }[] }));
vi.mock("@/auth/sesion", () => ({ exigirSesionApi: async () => sesion.actual, exigirDuenoApi: async () => sesion.actual }));
vi.mock("@/lib/db", async () => {
  const { PrismaClient: Cliente } = await import("@prisma/client");
  return { db: new Cliente() };
});
// El lector ampliado: envuelve el real; con `lectorSql` corre SQL inválido sobre la transacción que recibe (la de la foto, la misma de todo lo demás).
vi.mock("@/operar/senales-servidor/leer-escenarios", async (importar) => {
  const real = await importar<typeof import("@/operar/senales-servidor/leer-escenarios")>();
  return {
    ...real,
    leerEntradasDeEscenarios: ((...a: Parameters<typeof real.leerEntradasDeEscenarios>) => {
      visto.lector += 1;
      visto.orden.push("escenarios");
      if (modo.lectorSql) return (a[0] as unknown as { $queryRawUnsafe: (q: string) => Promise<unknown> }).$queryRawUnsafe("SELECT * FROM tabla_ficticia_que_no_existe") as never;
      return real.leerEntradasDeEscenarios(...a);
    }) as typeof real.leerEntradasDeEscenarios,
  };
});
vi.mock("@/proyecciones/simulacion", async (importar) => {
  const real = await importar<typeof import("@/proyecciones/simulacion")>();
  return {
    ...real,
    simularTrayectorias: (...a: Parameters<typeof real.simularTrayectorias>) => {
      visto.motor += 1;
      if (modo.motorLanza) throw new real.ErrorTrabajo();
      return real.simularTrayectorias(...a);
    },
  };
});
vi.mock("@/operar/senales-servidor/leer-historia", async (importar) => {
  const real = await importar<typeof import("@/operar/senales-servidor/leer-historia")>();
  return { ...real, leerCierresDeSenales: ((...a: Parameters<typeof real.leerCierresDeSenales>) => (visto.orden.push("senales"), real.leerCierresDeSenales(...a))) as typeof real.leerCierresDeSenales };
});
vi.mock("@/operar/senales/escenarios", async (importar) => {
  const real = await importar<typeof import("@/operar/senales/escenarios")>();
  return {
    ...real,
    senalEscenarios: (entrada: Parameters<typeof real.senalEscenarios>[0]) => {
      const salida = real.senalEscenarios(entrada);
      visto.ocho.push({ corrida: entrada.corrida.estado, salida });
      return salida;
    },
  };
});
vi.mock("@/operar/pantalla/simular-servidor", async (importar) => {
  const real = await importar<typeof import("@/operar/pantalla/simular-servidor")>();
  return { ...real, decisionCalculada: ((...a: Parameters<typeof real.decisionCalculada>) => (visto.orden.push("decision"), real.decisionCalculada(...a))) as typeof real.decisionCalculada };
});
// CONTROL NEGATIVO (c): `opcional` sin savepoint (traga el error pero no vuelve al punto): la misma falla deja la transacción abortada.
vi.mock("@/operar/guardadas/transaccion", async (importar) => {
  const real = await importar<typeof import("@/operar/guardadas/transaccion")>();
  return {
    ...real,
    opcional: async <T>(tx: Parameters<typeof real.opcional>[0], fn: () => Promise<T>) => {
      if (!modo.sinSavepoint) return real.opcional(tx, fn);
      try {
        return { ok: true as const, valor: await fn() };
      } catch (e) {
        return { ok: false as const, error: e instanceof Error ? e.name : "desconocido" };
      }
    },
  };
});

import { POST as simular } from "@/app/api/operar/simular/route";
import { ORIGENES_DESARROLLO } from "@/auth/origen";
import { reiniciarTurnoParaPruebas } from "@/app/proyecciones/turno";
import { reiniciarFrecuenciaSimulador } from "@/operar/pantalla/frecuencia";
import { AHORA, crearEntorno, diasHabilesHasta, type Entorno, type Especie } from "../apoyo/escenarios-dueno";

const db = new PrismaClient();
const ORIGEN = ORIGENES_DESARROLLO[0]!;
const SIETE = ["dividendo", "comision", "no-perder", "ganancia-real", "historia", "tendencia", "puntas"];
const OCHO = [...SIETE, "escenarios"];
let entorno: Entorno;
let especie: Especie;

interface Fila { readonly clave: string; readonly estado: string; readonly motivoSinDato?: string | null }
interface Http { readonly ok: boolean; readonly vista: { readonly decision: { readonly sinCifras?: string; readonly cifras?: unknown[] } }; readonly senales: { readonly lista: Fila[] } | null }
const pedir = async (): Promise<Response> => {
  reiniciarFrecuenciaSimulador();
  reiniciarTurnoParaPruebas();
  return simular(new Request(`${ORIGEN}/api/operar/simular`, {
    method: "POST", headers: { "content-type": "application/json", origin: ORIGEN },
    body: JSON.stringify({ lado: "COMPRAR", instrumentoId: especie.id, cantidad: "10", precioLimite: "2.000", comisionista: "TRII", saldoComisionista: "", precioActual: "", puntaCompra: "1.990", puntaVenta: "2.010", puntaHora: "09:45" }),
  }));
};
const filas = () => db.simulacionGuardada.count({ where: { usuarioId: entorno.duenoId } });
const ultimaFila = () => db.simulacionGuardada.findFirstOrThrow({ where: { usuarioId: entorno.duenoId }, orderBy: { numero: "desc" } });
const resultadoDe = (fila: { resultado: unknown }) => fila.resultado as { senales: { lista: Fila[] } | null; degradadas: { parte: string; error: string }[] };
const conValor = (lista: readonly Fila[]) => lista.filter((s) => s.estado !== "SIN_DATO").length;

beforeAll(async () => {
  entorno = await crearEntorno(db, "sp");
  sesion.actual = { ok: true, usuario: { id: entorno.duenoId, email: "dueno@ejemplo.invalid", rol: "DUENO" } };
  especie = await entorno.especie("S", await diasHabilesHasta(db, new Date("2027-12-30T00:00:00Z"), 300));
  await entorno.posicion(especie, 10, true); // 0 acciones hoy
}, 180_000);
afterAll(async () => {
  await entorno.limpiar();
  await db.$disconnect();
}, 120_000);
beforeEach(() => {
  vi.stubEnv("NODE_ENV", "development");
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(AHORA);
  Object.assign(modo, { lectorSql: false, motorLanza: false, sinSavepoint: false });
  Object.assign(visto, { lector: 0, motor: 0, orden: [], ocho: [] });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("(d) CONTROL POSITIVO · sin interruptores: todo con dato", () => {
  it("200, la fila se guarda, 7 señales con la 8 informativa, decisión con cifras, nada degradado, y el orden de las lecturas es escenarios → señales → decisión", async () => {
    const antes = await filas();
    const r = await pedir();
    expect(r.status).toBe(200);
    const http = (await r.json()) as Http;
    expect(http.ok).toBe(true);
    expect(await filas()).toBe(antes + 1);
    expect(visto.lector).toBe(1);
    expect(visto.motor).toBe(1);
    expect(http.vista.decision.sinCifras).toBeUndefined();
    expect(http.senales!.lista.map((s) => s.clave)).toEqual(OCHO);
    expect(http.senales!.lista.at(-1)).toMatchObject({ clave: "escenarios", estado: "INFORMATIVA", motivoSinDato: null });
    expect((resultadoDe(await ultimaFila()).senales!.lista.at(-1)), "jsonb: la 8 con valor").toMatchObject({ clave: "escenarios", estado: "INFORMATIVA" });
    expect(visto.ocho).toHaveLength(1);
    expect(visto.ocho[0]).toMatchObject({ corrida: "CORRIDA", salida: { estado: "INFORMATIVA", motivoSinDato: null } });
    expect(resultadoDe(await ultimaFila()).degradadas).toEqual([]);
    expect(visto.orden, "el paso de escenarios va ANTES de las señales y la decisión después").toEqual(["escenarios", "senales", "decision"]);
  });
});

const FALLAS = [
  ["(a) el lector corre SQL inválido sobre la MISMA transacción", "lectorSql"],
  ["(b) el motor lanza ErrorTrabajo dentro de `conTurno`", "motorLanza"],
] as const;

describe.each(FALLAS)("%s", (_nombre, interruptor) => {
  it("200, fila guardada, las otras 7 señales con valor y la 8 NO_CALCULADA (HTTP y jsonb), UN solo DECISION degradado, la 8 NO_CALCULADA y la decisión NO_CALCULADA; sin 25P02", async () => {
    modo[interruptor] = true;
    const registro = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const antes = await filas();
    const r = await pedir();
    expect(r.status).toBe(200);
    const http = (await r.json()) as Http;
    expect(http.ok).toBe(true);
    expect(visto.lector, "el camino real llegó al lector").toBe(1);
    expect(await filas()).toBe(antes + 1);
    // las 7 de la lista siguen, con valor, por HTTP y en el jsonb de la fila
    expect(http.senales).not.toBeNull();
    expect(http.senales!.lista.map((s) => s.clave)).toEqual(OCHO);
    expect(conValor(http.senales!.lista.slice(0, 7)), "HTTP: las otras 7").toBeGreaterThanOrEqual(5);
    expect(http.senales!.lista.at(-1), "HTTP: la 8").toMatchObject({ clave: "escenarios", estado: "SIN_DATO", motivoSinDato: "NO_CALCULADA" });
    const guardada = resultadoDe(await ultimaFila());
    expect(guardada.senales).not.toBeNull();
    expect(guardada.senales!.lista.map((s) => s.clave)).toEqual(OCHO);
    expect(conValor(guardada.senales!.lista.slice(0, 7)), "jsonb: las otras 7").toBeGreaterThanOrEqual(5);
    expect(guardada.senales!.lista.at(-1), "jsonb: la 8").toMatchObject({ clave: "escenarios", estado: "SIN_DATO", motivoSinDato: "NO_CALCULADA" });
    // una sola degradación: la decisión, con el nombre del error y no «SENALES»
    expect(guardada.degradadas.map((d) => d.parte)).toEqual(["DECISION"]);
    expect(JSON.stringify(guardada.degradadas)).not.toMatch(/25P02/);
    // la 8 y la decisión
    expect(visto.ocho).toHaveLength(1);
    expect(visto.ocho[0]).toMatchObject({ corrida: "FALLO", salida: { estado: "SIN_DATO", motivoSinDato: "NO_CALCULADA" } });
    expect(http.vista.decision).toEqual({ sinCifras: "NO_CALCULADA" });
    expect(registro.mock.calls.flat().join(" ")).not.toMatch(/25P02/);
    if (interruptor === "motorLanza") expect(guardada.degradadas[0]!.error).toBe("ErrorTrabajo");
  });
  it("la base sigue sana: la simulación siguiente, sin falla, sale completa (el turno se liberó y la transacción no quedó abortada)", async () => {
    modo[interruptor] = true;
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect((await pedir()).status).toBe(200);
    modo[interruptor] = false;
    const http = (await (await pedir()).json()) as Http;
    expect(http.vista.decision.sinCifras).toBeUndefined();
    expect(visto.ocho.at(-1)!.salida.estado).toBe("INFORMATIVA");
  });
});

describe("(c) CONTROL NEGATIVO · sin el savepoint (`opcional` que traga el error y no vuelve al punto)", () => {
  it("el mismo SQL inválido deja la transacción abortada (25P02): 500 «no se guardó» y SIN fila", async () => {
    modo.lectorSql = true;
    modo.sinSavepoint = true;
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const antes = await filas();
    const r = await pedir();
    expect(r.status).toBe(500);
    expect(await filas()).toBe(antes);
  });
});
