// R7 · POST /api/operar/simular con la vista práctica: `vista.practico` con la forma de VistaPractica (solo texto, sin ids), el tamaño de la respuesta de un caso fijo (se observa, no es un tope),
// el análisis y la huella como siempre, y si armar la vista práctica falla, `practico` va null, la simulación sigue y al registro
// solo va el nombre del error. Dobles de la sesión y la base. Datos inventados.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ORIGENES_DESARROLLO } from "@/auth/origen";
import { CONTEXTO, ESTADO, idDe, A } from "../simulador/apoyo/estado.ficticio";
import { tarifa } from "../tarifa/apoyo/tarifa.ficticio";
import { hojas } from "./apoyo/hojas";
import { cambioFicticio } from "./apoyo/entrada-vista";

const exigirSesionApi = vi.hoisted(() => vi.fn());
const leerEntradasSimulador = vi.hoisted(() => vi.fn());
const analizarSimulacion = vi.hoisted(() => vi.fn());
const armar = vi.hoisted(() => ({ falla: null as Error | null }));
vi.mock("@/auth/sesion", () => ({ exigirSesionApi, exigirDuenoApi: vi.fn() }));
const insertarSimulacion = vi.hoisted(() => vi.fn());
vi.mock("@/lib/db", async () => ({ db: (await import("../apoyo/db-transaccion")).dbFalsa() }));
vi.mock("@/operar/guardadas/guardar", () => ({ insertarSimulacion }));
vi.mock("@/operar/pantalla/leer", () => ({ leerEntradasSimulador }));
vi.mock("@/operar/pantalla/analisis", () => ({ analizarSimulacion }));
vi.mock("@/app/operar/practico/vista", async (importar) => {
  const real = await importar<typeof import("@/app/operar/practico/vista")>();
  return { ...real, aVistaPractica: (e: Parameters<typeof real.aVistaPractica>[0]) => { if (armar.falla) throw armar.falla; return real.aVistaPractica(e); } };
});

import { POST as simular } from "@/app/api/operar/simular/route";
import { reiniciarFrecuenciaSimulador } from "@/operar/pantalla/frecuencia";

const ORIGEN = ORIGENES_DESARROLLO[0]!;
// D-039 fase 2: el dueño ya no recibe la vista práctica (solo su vista reducida): esta prueba corre como la FAMILIA, que sí la recibe; lo del dueño se prueba abajo.
const FAMILIA = { ok: true, usuario: { id: "u-familia-379", email: "familia@ejemplo.invalid", rol: "FAMILIA" } };
const DUENO = { ok: true, usuario: { id: "u-dueno-4613", email: "dueno@ejemplo.invalid", rol: "DUENO" } };
const COMPARACION = {
  concentracion: { antes: null, despues: null }, volatilidad: { antes: 0.184, despues: 0.19 }, pesoOperada: { antes: 0.2113, despues: 0.2371 },
  contribucionOperada: { antes: null, despues: null }, puntos: { aparecen: [], desaparecen: [] },
};
const pedido = () =>
  new Request(`${ORIGEN}/api/operar/simular`, {
    method: "POST", headers: { "content-type": "application/json", origin: ORIGEN },
    body: JSON.stringify({ instrumentoId: idDe(A), lado: "VENDER", cantidad: "100", precioLimite: "4.613,27", comisionista: "TRII", saldoComisionista: "", precioActual: "" }),
  });
const POSICIONES = ESTADO.posiciones.map((p) => (p.instrumentoId === idDe(A) ? { ...p, costoVivoConComision: undefined, cierre: { precio: p.cierre!.precio, fecha: new Date(Date.UTC(2027, 2, 25)), fuente: "yahoo", traidoEn: new Date("2027-03-25T22:05:00.000Z") } } : p));

beforeEach(() => {
  vi.stubEnv("NODE_ENV", "development");
  armar.falla = null;
  exigirSesionApi.mockResolvedValue(FAMILIA);
  insertarSimulacion.mockResolvedValue({ numero: 7n, creadaEn: new Date("2027-03-17T20:26:00.000Z") });
  leerEntradasSimulador.mockResolvedValue({
    estado: { ...ESTADO, posiciones: POSICIONES }, contexto: { ...CONTEXTO, tarifas: { VENTA: tarifa({ lado: "VENTA" }) } },
    caja: { fechaCorte: new Date(Date.UTC(2027, 2, 12)) }, plan: { vigenteDesde: new Date(Date.UTC(2027, 0, 2)) },
  });
  analizarSimulacion.mockResolvedValue({
    comparacion: COMPARACION, escenarios: null, nombres: new Map([[idDe(A), A]]), versionPuntos: "puntos-v1",
    cambios: [cambioFicticio("PESO_ESPECIE", "BAJA", 1, 0, "ALTA")],
    especie: { datos: { estado: "HISTORIA_CORTA", dias: 90 }, proyeccion: { estado: "HISTORIA_CORTA", dias: 90 }, atrasoHabil: 1, hoyHabil: false },
  });
  reiniciarFrecuenciaSimulador();
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  for (const f of [exigirSesionApi, leerEntradasSimulador, analizarSimulacion, insertarSimulacion]) f.mockReset();
});

const cuerpo = async (r: Response) => (await r.json()) as { ok: boolean; vista: { practico: Record<string, unknown> | null; analisis: Record<string, unknown> } };

describe("POST /api/operar/simular · vista práctica", () => {
  it("trae `practico` con los bloques de la pantalla, en su orden, solo texto y marcas", async () => {
    const { vista } = await cuerpo(await simular(pedido()));
    expect(Object.keys(vista.practico!)).toEqual(["titular", "resumen", "datos", "suPlan", "dondeMirar", "riesgo", "limite", "sensibilidad", "historia", "proyeccion"]);
    expect(() => hojas(vista.practico)).not.toThrow();
    expect(vista.practico!["titular"]).toBe("Vender 100 FICTICIA-A a $ 4.613,27");
  });

  it("sin ids: ni la especie, ni la regla, ni los campos del motor llegan en `practico`", async () => {
    const { vista } = await cuerpo(await simular(pedido()));
    const texto = JSON.stringify(vista.practico);
    expect(texto).not.toContain(idDe(A));
    expect(texto).not.toMatch(/instrumentoId|reglaId|regla-interna|id-ficticia/);
  });

  it("los datos al día llevan la fuente y la hora de traída del cierre y los días hábiles", async () => {
    const { vista } = await cuerpo(await simular(pedido()));
    const datos = vista.practico!["datos"] as { linea: string; fuentes: { lineas: string[] } };
    expect(datos.linea).toBe("Precios al cierre del 25-mar-2027 (hace 1 día hábil) · Caja: certificada al 12-mar-2027");
    expect(datos.fuentes.lineas[0]).toBe("Fuente yahoo · traído el 25-mar-2027 a las 17:05");
  });

  it("observa el tamaño de la respuesta de un caso fijo (menos de 16 KiB): no es un tope del producto, que ya no lo tiene", async () => {
    const r = await simular(pedido());
    const bytes = Buffer.byteLength(JSON.stringify(await r.json()), "utf8");
    expect(bytes).toBeLessThan(16 * 1024);
  });

  it("las claves de `analisis` no cambian y «Dónde mirar» sale de los mismos cambios", async () => {
    const { vista } = await cuerpo(await simular(pedido()));
    expect(Object.keys(vista.analisis).sort()).toEqual(["aparecen", "desaparecen", "escenarios", "filas", "frases", "huellaCambios", "notaCaja", "paraRevisar", "partida", "puedeExplicar", "rotulo"]);
    expect((vista.practico!["dondeMirar"] as { items: unknown[] }).items).toHaveLength(1);
  });

  it("no hace lecturas nuevas y pide la especie al análisis", async () => {
    await simular(pedido());
    expect(leerEntradasSimulador).toHaveBeenCalledTimes(1);
    expect(analizarSimulacion).toHaveBeenCalledTimes(1);
    expect(analizarSimulacion.mock.calls[0]![1]).toMatchObject({ conEspecie: true });
  });

  it("si armar la vista práctica falla: `practico` null, la simulación sigue y al registro solo va el nombre del error", async () => {
    armar.falla = new RangeError("el saldo 4613,27 de la cuenta 379");
    const registro = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const r = await simular(pedido());
    expect(r.status).toBe(200);
    const { ok, vista } = await cuerpo(r);
    expect(ok).toBe(true);
    expect(vista.practico).toBeNull();
    expect(vista.analisis).not.toBeNull();
    const dicho = registro.mock.calls.flat().join(" ");
    expect(dicho).toContain("RangeError");
    expect(dicho).not.toMatch(/4613|379|saldo/);
  });

  it("D-039 fase 2: el dueño no pasa por la vista práctica: aunque armarla fallara, la simulación se guarda con `practica` null y sin PRACTICA degradada", async () => {
    exigirSesionApi.mockResolvedValue(DUENO);
    armar.falla = new RangeError("el saldo 4613,27 de la cuenta 379");
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const r = await simular(pedido());
    expect(r.status).toBe(200);
    const fila = insertarSimulacion.mock.calls[0]![1] as { resultado: { practica: unknown; degradadas: { parte: string }[]; tecnica: Record<string, unknown> } };
    expect(fila.resultado.practica).toBeNull();
    expect(fila.resultado.degradadas.map((d) => d.parte)).not.toContain("PRACTICA");
    expect(fila.resultado.tecnica).not.toHaveProperty("practico");
    expect(fila.resultado.tecnica).toHaveProperty("especies");
    expect((await cuerpo(r)).vista).not.toHaveProperty("practico");
  });

  it("sin el análisis (el motor falló), `practico` sigue con sus bloques y los que dependen de él lo dicen", async () => {
    analizarSimulacion.mockRejectedValue(new Error("falló"));
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { vista } = await cuerpo(await simular(pedido()));
    expect(vista.practico).not.toBeNull();
    expect((vista.practico!["riesgo"] as { lineas: string[] }).lineas).toEqual(["No se pudo calcular en esta simulación."]);
  });
});
