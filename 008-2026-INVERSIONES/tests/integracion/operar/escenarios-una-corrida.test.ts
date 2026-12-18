// E3b (b) · B3 · I1 + U2 (de punta a punta) + el turno ocupado, por la RUTA REAL contra la base de PRUEBAS (solo `inversiones_test`).
// - I1 (D5, el hallazgo de (a)): una COMPRA con 0 acciones y 300 cierres hábiles: la línea «Con la historia…» ya NO dice «sin dato» y «Probabilidad y plazo» trae cifras (antes: «La especie no tiene cierres guardados»).
// - U2: el motor corre UNA vez por simulación del dueño (compra y venta) y la decisión recibe la MISMA corrida que la señal 8 (`toBe` sobre el `EscenariosEspecie`): no una copia recalculada.
// - Turno ocupado (1 en vuelo y 2 en espera): 0 corridas del motor, la 8 sale SIN_DATO «OCUPADO», la decisión «OCUPADO» y las otras 7 señales siguen (con valor), sin degradar nada y con la fila guardada.
// Rojo primero: la decisión leía su propia historia (`leerEntradas`, solo las especies vivas) y volvía a correr el motor. Datos FICTICIOS. Deja filas de simulacion_guardada (solo inserción: no se borran).
import { PrismaClient } from "@prisma/client";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const sesion = vi.hoisted(() => ({ actual: null as unknown }));
const visto = vi.hoisted(() => ({ motor: 0, ocho: [] as { entrada: { corrida: { estado: string; escenarios?: unknown }; orden: { lado: string } }; salida: { estado: string; motivoSinDato: string | null } }[], decision: [] as { escenarios: unknown }[] }));
vi.mock("@/auth/sesion", () => ({ exigirSesionApi: async () => sesion.actual, exigirDuenoApi: async () => sesion.actual }));
vi.mock("@/lib/db", async () => {
  const { PrismaClient: Cliente } = await import("@prisma/client");
  return { db: new Cliente() };
});
vi.mock("@/proyecciones/simulacion", async (importar) => {
  const real = await importar<typeof import("@/proyecciones/simulacion")>();
  return { ...real, simularTrayectorias: (...a: Parameters<typeof real.simularTrayectorias>) => { visto.motor += 1; return real.simularTrayectorias(...a); } };
});
vi.mock("@/operar/senales/escenarios", async (importar) => {
  const real = await importar<typeof import("@/operar/senales/escenarios")>();
  return {
    ...real,
    senalEscenarios: (entrada: Parameters<typeof real.senalEscenarios>[0]) => {
      const salida = real.senalEscenarios(entrada);
      visto.ocho.push({ entrada: entrada as never, salida });
      return salida;
    },
  };
});
vi.mock("@/operar/pantalla/simular-servidor", async (importar) => {
  const real = await importar<typeof import("@/operar/pantalla/simular-servidor")>();
  return { ...real, decisionCalculada: (...a: unknown[]) => { visto.decision.push({ escenarios: a[a.length - 1] }); return (real.decisionCalculada as (...x: unknown[]) => unknown)(...a); } };
});

import { POST as simular } from "@/app/api/operar/simular/route";
import { ORIGENES_DESARROLLO } from "@/auth/origen";
import { conTurno, reiniciarTurnoParaPruebas } from "@/app/proyecciones/turno";
import { reiniciarFrecuenciaSimulador } from "@/operar/pantalla/frecuencia";
import { AHORA, crearEntorno, diasHabilesHasta, HOY, type Entorno, type Especie } from "../apoyo/escenarios-dueno";

const db = new PrismaClient();
const ORIGEN = ORIGENES_DESARROLLO[0]!;
let entorno: Entorno;
let sin: Especie;
let con: Especie;

interface VistaHttp { readonly ok: boolean; readonly vista: { readonly decision: { readonly sinCifras?: string; readonly cifras?: { clave: string; texto: string }[]; readonly secciones?: { clave: string; filas: { texto: string }[] }[] } }; readonly senales: { readonly lista: { clave: string; estado: string; umbral?: unknown; motivoSinDato?: string | null; valor?: unknown }[] } | null }
const cuerpoDe = (instrumentoId: string, lado: "COMPRAR" | "VENDER") => ({
  lado, instrumentoId, cantidad: "10", precioLimite: "2.000", comisionista: "TRII", saldoComisionista: "", precioActual: "", puntaCompra: "1.990", puntaVenta: "2.010", puntaHora: "09:45",
});
async function pedir(cuerpo: Record<string, string>, reiniciarTurno = true): Promise<VistaHttp> {
  reiniciarFrecuenciaSimulador();
  if (reiniciarTurno) reiniciarTurnoParaPruebas();
  const r = await simular(new Request(`${ORIGEN}/api/operar/simular`, { method: "POST", headers: { "content-type": "application/json", origin: ORIGEN }, body: JSON.stringify(cuerpo) }));
  expect(r.status).toBe(200);
  return (await r.json()) as VistaHttp;
}
const ultimaFila = () => db.simulacionGuardada.findFirstOrThrow({ where: { usuarioId: entorno.duenoId }, orderBy: { numero: "desc" } });
const filas = () => db.simulacionGuardada.count({ where: { usuarioId: entorno.duenoId } });
const degradadasDe = (fila: { resultado: unknown }) => (fila.resultado as { degradadas: { parte: string }[] }).degradadas.map((d) => d.parte);

beforeAll(async () => {
  entorno = await crearEntorno(db, "uc");
  sesion.actual = { ok: true, usuario: { id: entorno.duenoId, email: "dueno@ejemplo.invalid", rol: "DUENO" } };
  const dias = await diasHabilesHasta(db, new Date("2027-12-30T00:00:00Z"), 300);
  sin = await entorno.especie("S", dias);
  con = await entorno.especie("C", dias);
  await entorno.posicion(sin, 10, true); // compra y venta cerradas: 0 acciones hoy
  await entorno.posicion(con, 100, false);
}, 180_000);
afterAll(async () => {
  await entorno.limpiar();
  await db.$disconnect();
}, 120_000);
beforeEach(() => {
  vi.stubEnv("NODE_ENV", "development");
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(AHORA);
  visto.motor = 0;
  visto.ocho = [];
  visto.decision = [];
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe("I1 · D5: la compra de una especie con 0 acciones y historia completa", () => {
  it("la línea principal dice la probabilidad (no «sin dato») y «Probabilidad y plazo» trae cifras (no «no tiene cierres guardados»)", async () => {
    const http = await pedir(cuerpoDe(sin.id, "COMPRAR"));
    expect(http.ok).toBe(true);
    const d = http.vista.decision;
    expect(d.sinCifras, "la decisión se calculó").toBeUndefined();
    const escenario = d.cifras!.find((c) => c.clave === "escenario")!.texto;
    expect(escenario).toMatch(/^Con la historia: (\d{1,2}|más de 99|menos de 1) % de estar sobre \$ [\d.,]+ en 3 meses$/);
    expect(escenario).not.toMatch(/sin dato/);
    const prob = d.secciones!.find((s) => s.clave === "probabilidad")!;
    const texto = prob.filas.map((f) => f.texto).join(" | ");
    expect(texto).not.toMatch(/no tiene cierres guardados/);
    expect(texto).toMatch(/\d+ %/);
  });
  it("y la señal 8 de esa misma simulación (0 acciones) trae su valor: la probabilidad de la decisión y la de la 8 salen de la misma corrida", async () => {
    await pedir(cuerpoDe(sin.id, "COMPRAR"));
    expect(visto.ocho).toHaveLength(1);
    expect(visto.ocho[0]!.salida.estado).toBe("INFORMATIVA");
    expect(visto.ocho[0]!.entrada.orden.lado).toBe("COMPRA");
    // B4 · y la 8 con valor llega al DTO y al jsonb guardado: los 4 plazos en orden 1, 3, 6, 12 y la compra con 0 acciones
    const http = await pedir(cuerpoDe(sin.id, "COMPRAR"));
    const enDto = http.senales!.lista.at(-1)!;
    expect(enDto).toMatchObject({ clave: "escenarios", estado: "INFORMATIVA", umbral: null, valor: { lado: "COMPRA" } });
    const plazosDto = (enDto.valor as { plazos: { meses: number; estado: string }[] }).plazos;
    expect(plazosDto.map((p) => p.meses)).toEqual([1, 3, 6, 12]);
    expect(plazosDto.find((p) => p.meses === 3)!.estado).toBe("OK");
    const guardada = (await ultimaFila()).resultado as { senales: { lista: { clave: string; estado: string; valor: unknown }[] } };
    expect(guardada.senales.lista.map((l) => l.clave).at(-1)).toBe("escenarios");
    expect(guardada.senales.lista.at(-1)).toEqual(enDto);
  });
});

describe("U2 · UNA corrida del motor por simulación, y la decisión usa la misma que la señal 8", () => {
  it.each([["COMPRAR", () => sin], ["VENDER", () => con]] as const)("%s: `simularTrayectorias` corre UNA vez y la decisión recibe, `toBe`, los escenarios que recibió la señal 8", async (lado, especie) => {
    const http = await pedir(cuerpoDe(especie().id, lado));
    expect(http.ok).toBe(true);
    expect(visto.motor, "una sola llamada al sorteo de trayectorias").toBe(1);
    expect(visto.ocho).toHaveLength(1);
    expect(visto.decision).toHaveLength(1);
    const corrida = visto.ocho[0]!.entrada.corrida;
    expect(corrida.estado).toBe("CORRIDA");
    expect(corrida.escenarios).toBeDefined();
    expect(visto.decision[0]!.escenarios).toBe(corrida.escenarios);
    expect(http.vista.decision.sinCifras).toBeUndefined();
  });
});

describe("el turno ocupado: 0 corridas, la 8 y la decisión «OCUPADO», las otras 7 siguen", () => {
  it("1 tarea en vuelo y 2 en espera (otros usuarios): la simulación del dueño no corre el motor, se guarda, y nada se degrada", async () => {
    reiniciarTurnoParaPruebas();
    let libera!: () => void;
    const retenida = new Promise<void>((r) => { libera = r; });
    const ocupantes = ["ocupante-1", "ocupante-2", "ocupante-3"].map((u) => conTurno(u, Date.now(), () => retenida));
    await new Promise((r) => setTimeout(r, 20)); // la primera toma el turno; las otras dos esperan
    const antes = await filas();
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      const http = await pedir(cuerpoDe(sin.id, "COMPRAR"), false);
      expect(http.ok).toBe(true);
      expect(visto.motor, "el motor no corrió").toBe(0);
      expect(http.vista.decision).toEqual({ sinCifras: "OCUPADO" });
      expect(visto.ocho).toHaveLength(1);
      expect(visto.ocho[0]!.salida).toMatchObject({ estado: "SIN_DATO", motivoSinDato: "OCUPADO" });
      expect(http.senales).not.toBeNull();
      const lista = http.senales!.lista;
      expect(lista).toHaveLength(8);
      expect(lista.at(-1), "la 8 va al final y dice OCUPADO también en el DTO").toMatchObject({ clave: "escenarios", estado: "SIN_DATO", motivoSinDato: "OCUPADO" });
      expect(lista.slice(0, 7).filter((s) => s.estado !== "SIN_DATO").length, "las otras 7 señales con valor").toBeGreaterThanOrEqual(5);
      expect(await filas()).toBe(antes + 1);
      expect(degradadasDe(await ultimaFila()), "OCUPADO no es una degradación").toEqual([]);
    } finally {
      libera();
      await Promise.all(ocupantes);
      vi.restoreAllMocks();
    }
  });
});
