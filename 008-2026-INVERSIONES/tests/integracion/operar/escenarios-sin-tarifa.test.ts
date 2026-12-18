// E3b (b) · B4 · «sin tarifa vigente» por la RUTA REAL, contra la base de PRUEBAS (solo `inversiones_test`, sin DDL): con historia suficiente y SIN tarifa TRII, la señal 8 sale SIN_DATO «TARIFA»
// (no lanza), la decisión sale sin cifras por la tarifa, las otras siete señales siguen con su valor y la fila guardada trae las 8 claves (HTTP y jsonb). Pedido de Fábrica Inv.
// La tabla de tarifas es de solo inserción y otros archivos dependen de ella: este archivo NO borra ni siembra ninguna; usa un día ANTERIOR a toda tarifa TRII (2020-12-31, como
// `simulacion-tamano-portafolio.test.ts`) y lo comprueba con un conteo. `crearEntorno` siembra una tarifa propia desde 2027-01-11, que no rige ese día y que su `limpiar` retira.
// Datos FICTICIOS. Deja filas de simulacion_guardada (solo inserción: no se borran).
import { PrismaClient } from "@prisma/client";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const sesion = vi.hoisted(() => ({ actual: null as unknown }));
const visto = vi.hoisted(() => ({ ocho: [] as { estado: string; motivoSinDato: string | null }[] }));
vi.mock("@/auth/sesion", () => ({ exigirSesionApi: async () => sesion.actual, exigirDuenoApi: async () => sesion.actual }));
vi.mock("@/lib/db", async () => {
  const { PrismaClient: Cliente } = await import("@prisma/client");
  return { db: new Cliente() };
});
vi.mock("@/operar/senales/escenarios", async (importar) => {
  const real = await importar<typeof import("@/operar/senales/escenarios")>();
  return {
    ...real,
    senalEscenarios: (entrada: Parameters<typeof real.senalEscenarios>[0]) => {
      const salida = real.senalEscenarios(entrada);
      visto.ocho.push({ estado: salida.estado, motivoSinDato: salida.estado === "SIN_DATO" ? salida.motivoSinDato : null });
      return salida;
    },
  };
});

import { POST as simular } from "@/app/api/operar/simular/route";
import { ORIGENES_DESARROLLO } from "@/auth/origen";
import { reiniciarTurnoParaPruebas } from "@/app/proyecciones/turno";
import { reiniciarFrecuenciaSimulador } from "@/operar/pantalla/frecuencia";
import { crearEntorno, diasHabilesHasta, type Entorno, type Especie } from "../apoyo/escenarios-dueno";

const db = new PrismaClient();
const ORIGEN = ORIGENES_DESARROLLO[0]!;
/** Antes de toda tarifa TRII que siembre cualquier archivo (la más vieja es del 2021-03-17). */
const AHORA_SIN_TARIFA = new Date("2020-12-31T15:00:00Z");
const OCHO = ["dividendo", "comision", "no-perder", "ganancia-real", "historia", "tendencia", "puntas", "escenarios"];
let entorno: Entorno;
let sin: Especie;

interface Fila { readonly clave: string; readonly estado: string; readonly motivoSinDato?: string | null; readonly valor?: unknown }
interface Http { readonly ok: boolean; readonly vista: { readonly decision: { readonly sinCifras?: string; readonly cifras?: { clave: string; texto: string }[]; readonly secciones?: { clave: string; filas: { texto: string }[] }[] } }; readonly senales: { readonly lista: Fila[] } | null }
const pedir = async (): Promise<Http> => {
  reiniciarFrecuenciaSimulador();
  reiniciarTurnoParaPruebas();
  const r = await simular(new Request(`${ORIGEN}/api/operar/simular`, {
    method: "POST", headers: { "content-type": "application/json", origin: ORIGEN },
    body: JSON.stringify({ lado: "COMPRAR", instrumentoId: sin.id, cantidad: "10", precioLimite: "2.000", comisionista: "TRII", saldoComisionista: "", precioActual: "", puntaCompra: "1.990", puntaVenta: "2.010", puntaHora: "09:45" }),
  }));
  expect(r.status).toBe(200);
  return (await r.json()) as Http;
};
const filas = () => db.simulacionGuardada.count({ where: { usuarioId: entorno.duenoId } });
const ultimaFila = () => db.simulacionGuardada.findFirstOrThrow({ where: { usuarioId: entorno.duenoId }, orderBy: { numero: "desc" } });
const resultadoDe = (fila: { resultado: unknown }) => fila.resultado as { senales: { lista: Fila[] } | null; degradadas: { parte: string }[] };

beforeAll(async () => {
  entorno = await crearEntorno(db, "st");
  sesion.actual = { ok: true, usuario: { id: entorno.duenoId, email: "dueno@ejemplo.invalid", rol: "DUENO" } };
  // 300 cierres hábiles hasta el 30-dic-2020: la historia alcanza para los cuatro plazos del principal; solo falta la tarifa.
  sin = await entorno.especie("T", await diasHabilesHasta(db, new Date("2020-12-30T00:00:00Z"), 300));
  await entorno.posicion(sin, 10, true); // compra y venta cerradas: la especie existe para el simulador y tiene 0 acciones (la 8 no pide posición)
}, 180_000);
afterAll(async () => {
  await entorno.limpiar();
  await db.$disconnect();
}, 120_000);
beforeEach(() => {
  vi.stubEnv("NODE_ENV", "development");
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(AHORA_SIN_TARIFA);
  visto.ocho = [];
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("sin tarifa vigente, con historia suficiente: la 8 dice TARIFA y lo demás sigue", () => {
  it("200; la 8 SIN_DATO «TARIFA» (HTTP y jsonb); la decisión sale sin las cifras de la tarifa; las otras 7 señales siguen; la fila trae las 8 claves y nada se degrada", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(await db.tarifaComision.count({ where: { comisionista: "TRII", vigenteDesde: { lte: AHORA_SIN_TARIFA } } }), "ninguna tarifa TRII rige el 2020-12-31").toBe(0);
    const antes = await filas();
    const http = await pedir();
    expect(http.ok, JSON.stringify(http).slice(0, 600)).toBe(true);
    expect(await filas()).toBe(antes + 1);
    // la 8 por el camino real: salió del constructor (la validó `validarSenal`) con el motivo TARIFA, no NO_CALCULADA ni un 500
    expect(visto.ocho).toEqual([{ estado: "SIN_DATO", motivoSinDato: "TARIFA" }]);
    expect(http.senales).not.toBeNull();
    expect(http.senales!.lista.map((s) => s.clave)).toEqual(OCHO);
    expect(http.senales!.lista.at(-1)).toMatchObject({ clave: "escenarios", estado: "SIN_DATO", motivoSinDato: "TARIFA", valor: null });
    // la decisión sale (200) sin las cifras que dependen de la tarifa: sin tarifa no hay precio para no perder ni ganancia
    const d = http.vista.decision;
    expect(d.sinCifras, "la decisión sale (no «sin cifras» global): lo que depende de la tarifa dice «sin dato»").toBeUndefined();
    expect(d.cifras!.map((c) => c.clave)).toEqual(["paga", "no-perder", "escenario"]);
    for (const c of d.cifras!) expect(c.texto, c.clave).toMatch(/sin dato$/);
    expect(d.secciones!.find((x) => x.clave === "probabilidad")!.filas.map((f) => f.texto)).toEqual(["Sin dato: escenarios, sin precio de referencia para esta orden"]); // B5 · D-B5-2: la sección toma el motivo de la 8, una sola fila
    // las otras siete siguen con su valor: la 3 (no-perder) es la que dice la falta de tarifa; la 6 y la 5 traen su historia
    const otras = http.senales!.lista.slice(0, 7);
    expect(otras.map((s) => s.clave)).toEqual(OCHO.slice(0, 7));
    const porClave = Object.fromEntries(otras.map((s) => [s.clave, s]));
    expect(porClave["no-perder"]).toMatchObject({ estado: "SIN_DATO" });
    expect(porClave["tendencia"], "la 6 con su valor").toMatchObject({ estado: "INFORMATIVA" });
    expect(porClave["historia"]!.estado, "la 5 con su valor").not.toBe("SIN_DATO");
    expect(porClave["ganancia-real"], "la 4 «no aplica en compra»").toMatchObject({ estado: "INFORMATIVA" });
    // la fila guardada: las 8 claves, la 8 con TARIFA, y nada degradado (TARIFA no es una falla)
    const guardada = resultadoDe(await ultimaFila());
    expect(guardada.degradadas).toEqual([]);
    expect(guardada.senales!.lista.map((s) => s.clave)).toEqual(OCHO);
    expect(guardada.senales!.lista.at(-1)).toMatchObject({ clave: "escenarios", estado: "SIN_DATO", motivoSinDato: "TARIFA", valor: null });
    expect(guardada.senales!.lista.slice(0, 7).filter((s) => s.estado !== "SIN_DATO").length, "las otras 7 con valor en el jsonb").toBeGreaterThanOrEqual(4);
  });
});
