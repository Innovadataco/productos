// Las dos rutas de O5 con la sesión y la base simuladas:
//  - POST /api/operar/simular: el Origin (CSRF) antes que la sesión; con sesión (el dueño o la familia: no escribe); el
//    límite por usuario (429); el cuerpo con claves exactas (400); el resultado del motor con la tarifa vigente; nunca
//    guarda; ante un error, un 500 genérico sin cifras.
//  - POST /api/operar/tarifas: solo el dueño (la familia, 403); claves exactas; el autor de la sesión; 409 si otra
//    versión entró en medio.
// Datos inventados.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ORIGENES_DESARROLLO } from "@/auth/origen";
import { ErrorTarifa } from "@/operar/tarifa/errores";
import { CONTEXTO, ESTADO, idDe, A } from "../simulador/apoyo/estado.ficticio";
import { cuerpoTarifa, tarifa } from "../tarifa/apoyo/tarifa.ficticio";
import { clavesDelPlanEn } from "@/operar/guardadas/claves-del-plan";
import { CLAVES_DEL_PORTAFOLIO, clavesDelDueno, clavesDelPortafolioEn } from "@/operar/guardadas/claves-del-portafolio";
import { ESQUEMA_RESPUESTA_DUENO } from "@/operar/guardadas/dto-dueno";
import { OPCIONES_FILA_DUENO, OPCIONES_HTTP_DUENO } from "../apoyo/esquema-dueno";

const exigirSesionApi = vi.hoisted(() => vi.fn());
const exigirDuenoApi = vi.hoisted(() => vi.fn());
const leerEntradasSimulador = vi.hoisted(() => vi.fn());
const crearVersionTarifa = vi.hoisted(() => vi.fn());
const analizarSimulacion = vi.hoisted(() => vi.fn());
const insertarSimulacion = vi.hoisted(() => vi.fn());
const COMPARACION = {
  concentracion: { antes: null, despues: null }, volatilidad: { antes: null, despues: null }, pesoOperada: { antes: 0.2113, despues: 0.2371 },
  contribucionOperada: { antes: null, despues: null }, puntos: { aparecen: [], desaparecen: [] },
};
vi.mock("@/auth/sesion", () => ({ exigirSesionApi, exigirDuenoApi }));
vi.mock("@/lib/db", async () => ({ db: (await import("../apoyo/db-transaccion")).dbFalsa() }));
vi.mock("@/operar/guardadas/guardar", () => ({ insertarSimulacion }));
// B3 · el lector ampliado de la señal 8 como doble (la base de esta prueba es falsa): la historia inventada de la especie operada.
vi.mock("@/operar/senales-servidor/leer-escenarios", async () => (await import("../apoyo/escenarios-doble.ficticio")).dobleDelLector("id-ficticia-a"));
vi.mock("@/operar/pantalla/leer", () => ({ leerEntradasSimulador }));
vi.mock("@/operar/pantalla/analisis", () => ({ analizarSimulacion }));
vi.mock("@/operar/tarifa/crear", () => ({ crearVersionTarifa }));
// E2' · las señales del dueño leen los decretos de la especie y los cierres de la base; aquí la base es falsa: dobles para esas dos lecturas, para que el camino TARIFA de la señal 2 quede probado. El camino real lo prueba la integración (senales-dueno.test.ts).
vi.mock("@/datos-oficiales/decretos/leer", async (importar) => ({ ...(await importar<typeof import("@/datos-oficiales/decretos/leer")>()), proximosPorMonedaDeEspecieEnFoto: async () => ({ pesos: [], usd: [] }) }));
vi.mock("@/operar/senales-servidor/leer-historia", () => ({ leerCierresDeSenales: async () => ({ cierres: [], noVerificados: 0 }) }));
vi.mock("@/operar/senales-servidor/leer-ventana-historia", () => ({ leerCierresDeLaVentana: async () => [] }));
// E3' T3 · doble del lector de umbrales (el ensamblador lo llama): sirve la v1 ficticia (15 días, 1 %, 2 %) por el lector REAL, así la fila va marcada. Hasta T5a la copia del DTO rechaza el umbral.
vi.mock("@/operar/senales/umbrales", async (importar) => {
  const real = await importar<typeof import("@/operar/senales/umbrales")>();
  const { lectorDeFilaFicticia } = await import("../senales/apoyo/lector-doble.ficticio");
  return { ...real, leerUmbralesSenales: async () => real.leerUmbralesSenales(lectorDeFilaFicticia()) };
});

import { POST as simular } from "@/app/api/operar/simular/route";
import { POST as guardarTarifa } from "@/app/api/operar/tarifas/route";
import { reiniciarFrecuenciaSimulador, SIMULACIONES_POR_MINUTO } from "@/operar/pantalla/frecuencia";
import { reiniciarTurnoParaPruebas } from "@/app/proyecciones/turno";
import { db } from "@/lib/db";
import type { DbFalsa } from "../apoyo/db-transaccion";

const base = db as unknown as DbFalsa;
/** El instante de la fila (UTC) y su texto en Colombia (UTC−5): 17-mar-2027 15:26. */
const CREADA_EN = new Date("2027-03-17T20:26:00.000Z");
const NO_SE_GUARDO = "La simulación no se guardó. Intente de nuevo.";
const NO_CONFIRMADO = "No se pudo confirmar si la simulación se guardó. Si la repite, quedará con otro número.";

const ORIGEN = ORIGENES_DESARROLLO[0]!;
const DUENO = { ok: true, usuario: { id: "u-dueno-4613", email: "dueno@ejemplo.invalid", rol: "DUENO" } };
const FAMILIA = { ok: true, usuario: { id: "u-familia-379", email: "familia@ejemplo.invalid", rol: "FAMILIA" } };
const pedido = (ruta: string, cuerpo: unknown, cabeceras: Record<string, string> = {}) =>
  new Request(`${ORIGEN}${ruta}`, { method: "POST", headers: { "content-type": "application/json", origin: ORIGEN, ...cabeceras }, body: typeof cuerpo === "string" ? cuerpo : JSON.stringify(cuerpo) });
const cuerpoSim = (cambios: Record<string, unknown> = {}) => ({ instrumentoId: idDe(A), lado: "COMPRAR", cantidad: "3", precioLimite: "4.613,27", comisionista: "TRII", saldoComisionista: "", precioActual: "", ...cambios });

beforeEach(() => {
  vi.stubEnv("NODE_ENV", "development");
  exigirSesionApi.mockResolvedValue(DUENO);
  exigirDuenoApi.mockResolvedValue(DUENO);
  leerEntradasSimulador.mockResolvedValue({ estado: ESTADO, contexto: { ...CONTEXTO, tarifas: { COMPRA: tarifa() } }, caja: { fechaCorte: new Date(Date.UTC(2027, 2, 12)) } });
  crearVersionTarifa.mockResolvedValue({ version: 3 });
  analizarSimulacion.mockResolvedValue({ comparacion: COMPARACION, escenarios: null, nombres: new Map([[idDe(A), A]]), cambios: [], versionPuntos: "puntos-v1" });
  insertarSimulacion.mockImplementation(async () => {
    base.sentencias.push("INSERT simulacion_guardada");
    return { numero: 123n, creadaEn: CREADA_EN };
  });
  base.sentencias.length = 0;
  base.transacciones.length = 0;
  reiniciarFrecuenciaSimulador();
  reiniciarTurnoParaPruebas(); // B3 · el paso de los escenarios toma turno en cada simulación del dueño
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  for (const f of [exigirSesionApi, exigirDuenoApi, leerEntradasSimulador, crearVersionTarifa, analizarSimulacion, insertarSimulacion]) f.mockReset();
});

describe("POST /api/operar/simular", () => {
  it("simula con la tarifa vigente, sin caché, con el comisionista del pedido", async () => {
    const r = await simular(pedido("/api/operar/simular", cuerpoSim()));
    expect(r.status).toBe(200);
    expect(r.headers.get("cache-control")).toBe("no-store");
    const cuerpo = (await r.json()) as { ok: boolean; vista: { comision: { fuente: string; valor: string } } };
    expect(cuerpo.ok).toBe(true);
    // D7 (D-039 fase 2): la comisión sale solo de la señal 2, con los centavos exactos (antes «$ 50», redondeado). La señal se lee con dobles de las dos lecturas de la base falsa.
    expect(cuerpo.vista.comision).toMatchObject({ fuente: "TARIFA", valor: "$ 49,95" });
    expect(leerEntradasSimulador).toHaveBeenCalledWith({ soy: "la base" }, expect.any(Date), "TRII");
  });

  it("candado de la forma (FAMILIA): del análisis solo llegan al navegador los campos de la vista; los cambios crudos no, y «Para revisar» solo con sus cuatro campos", async () => {
    exigirSesionApi.mockResolvedValue(FAMILIA);
    const cambio = { clave: "PESO_ESPECIE", sujeto: { tipo: "ESPECIE", instrumentoId: idDe(A) }, cambio: "SUBE", antes: { rango: "ELEVADO", importancia: "MEDIA", medido: 0.3 }, despues: { rango: "MUY_ELEVADO", importancia: "ALTA", medido: 0.45 }, importancia: "ALTA", pesoEspecie: 0.45 };
    analizarSimulacion.mockResolvedValue({ comparacion: COMPARACION, escenarios: null, nombres: new Map([[idDe(A), A]]), cambios: [cambio], versionPuntos: "puntos-v1" });
    const r = await simular(pedido("/api/operar/simular", cuerpoSim()));
    const { vista } = (await r.json()) as { vista: { analisis: Record<string, unknown> & { paraRevisar: Record<string, unknown>[] } } };
    expect(Object.keys(vista.analisis).sort()).toEqual(["aparecen", "desaparecen", "escenarios", "filas", "frases", "huellaCambios", "notaCaja", "paraRevisar", "partida", "puedeExplicar", "rotulo"]);
    expect(vista.analisis).not.toHaveProperty("cambios");
    expect(vista.analisis).not.toHaveProperty("versionPuntos");
    expect(vista.analisis.paraRevisar).toHaveLength(1);
    expect(Object.keys(vista.analisis.paraRevisar[0]!).sort()).toEqual(["frase", "importancia", "nivel", "nota"]);
    expect(vista.analisis.paraRevisar[0]).toMatchObject({ nivel: "ALTA", importancia: "Importancia alta" });
    expect(JSON.stringify(vista)).not.toContain(idDe(A));
  });

  it("D-039 · un saldo escrito se rechaza con 400 y el campo saldoComisionista, sin simular ni guardar", async () => {
    const r = await simular(pedido("/api/operar/simular", cuerpoSim({ saldoComisionista: "4.613,27" })));
    expect(r.status).toBe(400);
    expect(((await r.json()) as { campos: string[] }).campos).toEqual(["saldoComisionista"]);
    expect(leerEntradasSimulador).not.toHaveBeenCalled();
    expect(insertarSimulacion).not.toHaveBeenCalled();
  });

  it("la caja de la FAMILIA es la certificada de A&V y se rotula; el análisis sale del motor y, si falla, la simulación sigue sin él", async () => {
    exigirSesionApi.mockResolvedValue(FAMILIA);
    const r = await simular(pedido("/api/operar/simular", cuerpoSim()));
    const cuerpo = (await r.json()) as { vista: { cajaAntes: string; cajaFuente: string; analisis: { frases: string[]; filas: { antes: string }[] } | null } };
    expect(cuerpo.vista.cajaAntes).toBe("$ 37.911");
    expect(cuerpo.vista.cajaFuente).not.toMatch(/escribi/);
    expect(cuerpo.vista.analisis?.filas[0]?.antes).toBe("21,13 %");
    expect(cuerpo.vista.analisis?.frases[0]).toMatch(/^Con esta compra, FICTICIA-A pasa de 21,13 % a 23,71 %/);
    expect(analizarSimulacion).toHaveBeenCalledWith({ soy: "la base" }, expect.objectContaining({ instrumentoId: idDe(A), cantidadDespues: 1240n }));
    // La caja del simulador llega al análisis (antes, la escrita; después, con la orden y la comisión) y se rotula.
    const caja = (analizarSimulacion.mock.calls[0]![1] as { caja: { antes: { toFixed(): string }; despues: { lt(x: unknown): boolean } } }).caja;
    expect(caja.antes.toFixed()).toBe("37911.47");
    expect(caja.despues.lt(caja.antes)).toBe(true);
    expect((cuerpo.vista.analisis as unknown as { notaCaja: string }).notaCaja).toContain("antes, la certificada por Acciones & Valores");
    leerEntradasSimulador.mockResolvedValueOnce({ estado: ESTADO, contexto: CONTEXTO, caja: { fechaCorte: null } });
    const sinCertificacion = (await (await simular(pedido("/api/operar/simular", cuerpoSim()))).json()) as { vista: { analisis: { notaCaja: string } } };
    expect(sinCertificacion.vista.analisis.notaCaja).toContain("antes, 0 (no hay certificación de Acciones & Valores)");
    const registro = vi.spyOn(console, "error").mockImplementation(() => undefined);
    analizarSimulacion.mockRejectedValue(new RangeError("detalle con cifras 4613"));
    const sin = (await (await simular(pedido("/api/operar/simular", cuerpoSim()))).json()) as { ok: boolean; vista: { analisis: unknown } };
    expect(sin.ok).toBe(true);
    expect(sin.vista.analisis).toBeNull();
    expect(registro.mock.calls.flat().join(" ")).not.toContain("4613");
  });

  it("D-039 fase 2 · el DUEÑO, con la misma simulación: ni el análisis corre ni llega nada del portafolio (cuerpo y fila sin ninguna de las claves); la FAMILIA de control sí las trae", async () => {
    const dueno = (await (await simular(pedido("/api/operar/simular", cuerpoSim()))).json()) as { ok: boolean; vista: Record<string, unknown> };
    expect(dueno.ok).toBe(true);
    expect(analizarSimulacion).not.toHaveBeenCalled();
    expect(CLAVES_DEL_PORTAFOLIO.length).toBeGreaterThan(0);
    expect(clavesDelDueno(dueno, OPCIONES_HTTP_DUENO)).toEqual([]);
    expect(clavesDelPlanEn(dueno)).toEqual([]);
    expect(Object.keys(dueno.vista).sort()).toEqual(["comision", "condiciones", "decision", "especies", "notas", "tipo", "valorOrden"]);
    expect(clavesDelDueno(insertarSimulacion.mock.calls[0]![1], OPCIONES_FILA_DUENO)).toEqual([]);
    expect(clavesDelPlanEn(insertarSimulacion.mock.calls[0]![1])).toEqual([]);
    // control: la salida REAL de la familia con el mismo pedido trae claves del portafolio (el detector no está ciego)
    exigirSesionApi.mockResolvedValue(FAMILIA);
    reiniciarFrecuenciaSimulador();
    const familia = (await (await simular(pedido("/api/operar/simular", cuerpoSim()))).json()) as unknown;
    expect(clavesDelPortafolioEn(familia).length).toBeGreaterThan(0);
    // con el esquema del dueño, la respuesta de la familia da claves sobrantes y palabras prohibidas
    const contraElDueno = clavesDelPortafolioEn(familia, undefined, { esquema: ESQUEMA_RESPUESTA_DUENO });
    expect(contraElDueno.some((h) => h.startsWith("clave nueva: vista."))).toBe(true);
    expect(contraElDueno.some((h) => h.startsWith("texto: "))).toBe(true);
    expect(clavesDelPortafolioEn(familia)).toEqual(expect.arrayContaining(["tecnica.cajaAntes", "tecnica.cajaFuente", "tecnica.analisis"]));
  });

  it("con el precio actual escrito, la especie operada de la FAMILIA se valora con él, se dice en el informe y se le pasa al análisis; no se guarda", async () => {
    exigirSesionApi.mockResolvedValue(FAMILIA);
    const conFecha = { ...ESTADO, posiciones: ESTADO.posiciones.map((p) => (p.cierre === null ? p : { ...p, cierre: { ...p.cierre, fecha: new Date(Date.UTC(2027, 2, 12)) } })) };
    leerEntradasSimulador.mockResolvedValue({ estado: conFecha, contexto: { ...CONTEXTO, tarifas: { COMPRA: tarifa() } }, caja: { fechaCorte: new Date(Date.UTC(2027, 2, 12)) } });
    const r = await simular(pedido("/api/operar/simular", cuerpoSim({ precioActual: "5.000" })));
    expect(r.status).toBe(200);
    const cuerpo = (await r.json()) as { vista: { valorAccionesAntes: string; notas: string[] } };
    expect(cuerpo.vista.valorAccionesAntes).toBe("$ 6.189.438");
    expect(cuerpo.vista.notas[0]).toBe("Valorado con el precio escrito: $ 5.000 (trii Pro), no con el cierre del 12-mar-2027.");
    expect(analizarSimulacion).toHaveBeenCalledWith({ soy: "la base" }, expect.objectContaining({ precioActual: expect.objectContaining({}) }));
    expect((analizarSimulacion.mock.calls[0]![1] as { precioActual: { toFixed(): string } }).precioActual.toFixed()).toBe("5000");
    // Sin precio escrito, el análisis no recibe ninguno.
    await simular(pedido("/api/operar/simular", cuerpoSim()));
    expect((analizarSimulacion.mock.calls[1]![1] as { precioActual: unknown }).precioActual).toBeNull();
  });

  it("un precio actual inválido es 400 con su campo, sin leer la base", async () => {
    for (const malo of ["0", "-3", "abc", "1.000.001", "12,345"]) {
      const r = await simular(pedido("/api/operar/simular", cuerpoSim({ precioActual: malo })));
      expect(r.status, malo).toBe(400);
      expect(((await r.json()) as { campos: string[] }).campos).toEqual(["precioActual"]);
    }
    expect(leerEntradasSimulador).not.toHaveBeenCalled();
  });

  it("la familia también simula (no escribe nada)", async () => {
    exigirSesionApi.mockResolvedValue(FAMILIA);
    expect((await simular(pedido("/api/operar/simular", cuerpoSim()))).status).toBe(200);
  });

  it("la familia también recibe 400 con un saldo escrito (el campo ya no existe para nadie)", async () => {
    exigirSesionApi.mockResolvedValue(FAMILIA);
    const r = await simular(pedido("/api/operar/simular", cuerpoSim({ saldoComisionista: "4.613,27" })));
    expect(r.status).toBe(400);
    expect(((await r.json()) as { campos: string[] }).campos).toEqual(["saldoComisionista"]);
  });

  it("un Origin ajeno se rechaza antes de mirar la sesión", async () => {
    const r = await simular(pedido("/api/operar/simular", cuerpoSim(), { origin: "https://ajeno.invalid" }));
    expect(r.status).toBe(403);
    expect(exigirSesionApi).not.toHaveBeenCalled();
  });

  it("sin sesión, la respuesta del guardián (401)", async () => {
    exigirSesionApi.mockResolvedValue({ ok: false, respuesta: new Response(null, { status: 401 }) });
    expect((await simular(pedido("/api/operar/simular", cuerpoSim()))).status).toBe(401);
    expect(leerEntradasSimulador).not.toHaveBeenCalled();
  });

  it("claves de más, un número ilegible o un cuerpo que no es JSON: 400 sin leer la base", async () => {
    expect((await simular(pedido("/api/operar/simular", { ...cuerpoSim(), hoy: "2027-03-17" }))).status).toBe(400);
    const r = await simular(pedido("/api/operar/simular", cuerpoSim({ cantidad: "1,5" })));
    expect(r.status).toBe(400);
    expect(await r.json()).toMatchObject({ campos: ["cantidad"] });
    expect((await simular(pedido("/api/operar/simular", "{no es json"))).status).toBe(400);
    expect((await simular(pedido("/api/operar/simular", "x".repeat(2000)))).status).toBe(400);
    expect(leerEntradasSimulador).not.toHaveBeenCalled();
  });

  it("los errores del dueño vuelven con 200 y ok: false", async () => {
    const r = await simular(pedido("/api/operar/simular", cuerpoSim({ instrumentoId: "id-no-existe" })));
    expect(r.status).toBe(200);
    expect(await r.json()).toMatchObject({ ok: false });
  });

  it("pasada la cuota por minuto, 429 con Retry-After", async () => {
    for (let i = 0; i < SIMULACIONES_POR_MINUTO; i++) expect((await simular(pedido("/api/operar/simular", cuerpoSim()))).status).toBe(200);
    const r = await simular(pedido("/api/operar/simular", cuerpoSim()));
    expect(r.status).toBe(429);
    expect(Number(r.headers.get("retry-after"))).toBeGreaterThan(0);
  });

  it("un error de la base o del motor: 500 genérico, y al registro solo el nombre del error (la familia, el mensaje de siempre)", async () => {
    exigirSesionApi.mockResolvedValue(FAMILIA);
    const registro = vi.spyOn(console, "error").mockImplementation(() => undefined);
    leerEntradasSimulador.mockRejectedValue(new RangeError("valor-real-4613"));
    const r = await simular(pedido("/api/operar/simular", cuerpoSim()));
    expect(r.status).toBe(500);
    expect(await r.clone().json()).toEqual({ error: "No se pudo simular la operación. Intente de nuevo." });
    expect(JSON.stringify(await r.json())).not.toContain("4613");
    expect(registro.mock.calls.flat().join(" ")).not.toContain("valor-real");
    expect(registro.mock.calls.flat().join(" ")).toContain("RangeError");
  });
});

describe("POST /api/operar/simular · D-038: el dueño simula y guarda en la misma transacción; la familia simula sin guardar", () => {
  type Guardada = { numero: string; fecha: string; fechaHora: string };
  type Cuerpo = { ok: boolean; vista?: { decision?: unknown; condiciones?: string; practico?: unknown }; guardada?: Guardada; error?: string; errores?: string[] };
  const cuerpoDe = async (r: Response) => (await r.json()) as Cuerpo;

  it("el dueño recibe `guardada` (número, fecha y fechaHora de la fila) junto con la vista de siempre", async () => {
    const r = await simular(pedido("/api/operar/simular", cuerpoSim()));
    expect(r.status).toBe(200);
    expect(r.headers.get("cache-control")).toBe("no-store");
    const c = await cuerpoDe(r);
    expect(c.ok).toBe(true);
    expect(c.guardada).toEqual({ numero: "SIM-000123", fecha: "17-mar-2027 15:26 COT", fechaHora: "2027-03-17T15:26:00-05:00" });
    expect(c.vista).toBeDefined();
    // Contrato E2-CONTRATO §1: `senales` va al lado de `vista`.
    expect(Object.keys(c).sort()).toEqual(["guardada", "ok", "senales", "vista"]);
  });

  it("lee y calcula en la foto de solo lectura y escribe DESPUÉS, ya de lectura-escritura, en la misma transacción", async () => {
    await simular(pedido("/api/operar/simular", cuerpoSim()));
    expect(base.transacciones).toHaveLength(1);
    // Los lectores pueden repetir SET TRANSACTION READ ONLY (enSoloLectura): PostgreSQL lo acepta. Lo que importa es el orden de los extremos.
    const pasos = base.sentencias;
    expect(pasos.slice(0, 2)).toEqual(["SAVEPOINT lectura", "SET TRANSACTION READ ONLY"]);
    const volver = pasos.indexOf("ROLLBACK TO SAVEPOINT lectura");
    expect(volver).toBeGreaterThan(1);
    expect(pasos[volver - 1]).toBe("SELECT 1");
    expect(pasos.slice(volver)).toEqual(["ROLLBACK TO SAVEPOINT lectura", "INSERT simulacion_guardada"]);
    expect(pasos.filter((x) => x === "ROLLBACK TO SAVEPOINT lectura" || x === "INSERT simulacion_guardada")).toHaveLength(2);
    expect(insertarSimulacion).toHaveBeenCalledTimes(1);
    expect(insertarSimulacion.mock.calls[0]![2]).toBe("u-dueno-4613");
  });

  it("la fila trae lo que se calculó: entradas con lo recibido, el precio usado con su fuente, las versiones, las dos pestañas y la huella", async () => {
    const conFecha = { ...ESTADO, posiciones: ESTADO.posiciones.map((p) => (p.cierre === null ? p : { ...p, cierre: { ...p.cierre, fecha: new Date(Date.UTC(2027, 2, 12)) } })) };
    leerEntradasSimulador.mockResolvedValue({ estado: conFecha, contexto: { ...CONTEXTO, tarifas: { COMPRA: tarifa() } }, caja: { fechaCorte: new Date(Date.UTC(2027, 2, 12)) } });
    await simular(pedido("/api/operar/simular", cuerpoSim()));
    const fila = insertarSimulacion.mock.calls[0]![1] as Record<string, any>;
    expect(fila.entradas).toMatchObject({ instrumentoId: idDe(A), lado: "COMPRAR", cantidad: "3", comisionista: "TRII", saldo: null, precioActual: null });
    expect(fila.entradas.recibidas).toMatchObject({ cantidad: "3", precioLimite: "4.613,27", saldoComisionista: "" });
    expect(fila.precio.fuente).toBe("ULTIMO_CIERRE");
    // D-039 fase 2 · G2: la fila del dueño no cita la caja (ni certificación ni corte) y no trae el portafolio.
    expect(fila.versiones).toMatchObject({ fuenteCaja: "NO_APLICA", veredicto: "veredicto-v7", reproduccion: { semilla: expect.any(Number), trayectorias: expect.any(Number) } });
    expect(fila.versiones).not.toHaveProperty("certificacionId");
    expect(fila.versiones).not.toHaveProperty("fechaCorte");
    expect(fila.huella).toMatch(/^[0-9a-f]{64}$/);
    expect(fila.resultado.practica).toBeNull();
    expect(fila.resultado.tecnica).not.toHaveProperty("cajaAntes");
    expect(clavesDelDueno(fila, OPCIONES_FILA_DUENO)).toEqual([]);
    expect(fila.resultado.decisionEnviada).toBe(true);
    expect(fila.resultado.decisionNoEnviada).toBeNull();
  });

  it("la vista del dueño trae la línea de condiciones (especie · operación y cantidad · precio límite · precio usado con su fuente)", async () => {
    const c = await cuerpoDe(await simular(pedido("/api/operar/simular", cuerpoSim({ precioActual: "5.000" }))));
    expect(c.vista?.condiciones).toBe(`${A} · Comprar 3 acciones · precio límite $ 4.613,27 · precio usado $ 5.000 (escrito por usted en trii Pro)`);
  });

  it("la familia simula como hoy: sin `guardada`, sin transacción, sin fila y sin decisión", async () => {
    exigirSesionApi.mockResolvedValue(FAMILIA);
    const r = await simular(pedido("/api/operar/simular", cuerpoSim()));
    expect(r.status).toBe(200);
    const c = await cuerpoDe(r);
    expect(c.ok).toBe(true);
    expect(Object.keys(c).sort()).toEqual(["ok", "vista"]);
    expect(c.vista).not.toHaveProperty("decision");
    expect(c.vista).not.toHaveProperty("condiciones");
    expect(base.transacciones).toHaveLength(0);
    expect(base.sentencias).toEqual([]);
    expect(insertarSimulacion).not.toHaveBeenCalled();
  });

  it("la familia con error de formulario o con cuerpo ilegible tampoco guarda ni abre transacción", async () => {
    exigirSesionApi.mockResolvedValue(FAMILIA);
    expect((await simular(pedido("/api/operar/simular", cuerpoSim({ instrumentoId: "id-no-existe" })))).status).toBe(200);
    expect((await simular(pedido("/api/operar/simular", "{no es json"))).status).toBe(400);
    expect(base.transacciones).toHaveLength(0);
    expect(insertarSimulacion).not.toHaveBeenCalled();
  });

  it("un Origin ajeno da 403 ANTES de mirar la sesión y no abre transacción ni guarda", async () => {
    const r = await simular(pedido("/api/operar/simular", cuerpoSim(), { origin: "https://ajeno.invalid" }));
    expect(r.status).toBe(403);
    expect(exigirSesionApi).not.toHaveBeenCalled();
    expect(base.transacciones).toHaveLength(0);
    expect(insertarSimulacion).not.toHaveBeenCalled();
  });

  it("el dueño con un error de formulario: 200 {ok:false} sin fila y sin número", async () => {
    const r = await simular(pedido("/api/operar/simular", cuerpoSim({ instrumentoId: "id-no-existe" })));
    expect(r.status).toBe(200);
    const c = await cuerpoDe(r);
    expect(c).toMatchObject({ ok: false });
    expect(c).not.toHaveProperty("guardada");
    expect(insertarSimulacion).not.toHaveBeenCalled();
  });

  it("el dueño con un cuerpo malo o pasada la cuota: 400 y 429 sin abrir transacción", async () => {
    expect((await simular(pedido("/api/operar/simular", { ...cuerpoSim(), hoy: "2027-03-17" }))).status).toBe(400);
    expect(base.transacciones).toHaveLength(0);
    reiniciarFrecuenciaSimulador();
    for (let i = 0; i < SIMULACIONES_POR_MINUTO; i++) await simular(pedido("/api/operar/simular", cuerpoSim()));
    const antes = base.transacciones.length;
    expect((await simular(pedido("/api/operar/simular", cuerpoSim()))).status).toBe(429);
    expect(base.transacciones).toHaveLength(antes);
  });

  it("si la escritura falla: 500 con el mensaje exacto, SIN vista ni número, y al registro solo el nombre del error", async () => {
    const registro = vi.spyOn(console, "error").mockImplementation(() => undefined);
    insertarSimulacion.mockRejectedValue(Object.assign(new Error("DETAIL: Key (saldo)=(4613.27) la fila con 379"), { name: "PrismaClientKnownRequestError", code: "P2010" }));
    const r = await simular(pedido("/api/operar/simular", cuerpoSim()));
    expect(r.status).toBe(500);
    expect(r.headers.get("cache-control")).toBe("no-store");
    const texto = await r.text();
    expect(JSON.parse(texto)).toEqual({ error: NO_SE_GUARDO });
    expect(texto).not.toMatch(/vista|guardada|numero|SIM-/);
    const dicho = registro.mock.calls.flat().join(" ");
    expect(dicho).toContain("PrismaClientKnownRequestError");
    expect(dicho).not.toMatch(/DETAIL|4613|379|saldo/);
  });

  describe("B1 · «no se guardó» solo cuando es seguro", () => {
    /** Un `$transaction` que corre el callback hasta el final y después lanza: el COMMIT falló o se perdió la confirmación. */
    const commitQueFalla = (): void => {
      const original = base.$transaction.bind(base) as (fn: unknown, opciones: unknown) => Promise<unknown>;
      vi.spyOn(base as never, "$transaction").mockImplementation((async (fn: unknown, opciones: unknown) => {
        await original(fn, opciones);
        throw Object.assign(new Error("DETAIL: commit con saldo 4613"), { name: "PrismaClientKnownRequestError", code: "P2034" });
      }) as never);
    };

    it("el callback terminó y la transacción rechaza (COMMIT fallido): 500 con el texto de incertidumbre, sin vista ni número, y al registro solo el nombre", async () => {
      const registro = vi.spyOn(console, "error").mockImplementation(() => undefined);
      commitQueFalla();
      const r = await simular(pedido("/api/operar/simular", cuerpoSim()));
      expect(r.status).toBe(500);
      expect(r.headers.get("cache-control")).toBe("no-store");
      const texto = await r.text();
      expect(JSON.parse(texto)).toEqual({ error: NO_CONFIRMADO });
      expect(texto).not.toMatch(/vista|guardada|numero|SIM-/);
      expect(insertarSimulacion).toHaveBeenCalledTimes(1);
      const dicho = registro.mock.calls.flat().join(" ");
      expect(dicho).toContain("PrismaClientKnownRequestError");
      expect(dicho).not.toMatch(/DETAIL|4613/);
    });

    it("un error dentro del callback (el INSERT): «no se guardó», sin ambigüedad", async () => {
      vi.spyOn(console, "error").mockImplementation(() => undefined);
      insertarSimulacion.mockRejectedValue(new Error("falla el insert"));
      const r = await simular(pedido("/api/operar/simular", cuerpoSim()));
      expect(r.status).toBe(500);
      expect(await r.json()).toEqual({ error: NO_SE_GUARDO });
    });

    it("un error antes del INSERT (la lectura): «no se guardó»", async () => {
      vi.spyOn(console, "error").mockImplementation(() => undefined);
      leerEntradasSimulador.mockRejectedValue(new RangeError("lectura"));
      const r = await simular(pedido("/api/operar/simular", cuerpoSim()));
      expect(await r.json()).toEqual({ error: NO_SE_GUARDO });
    });

    it("la transacción que rechaza sin correr el callback (no abre, se agota la espera): «no se guardó»", async () => {
      vi.spyOn(console, "error").mockImplementation(() => undefined);
      vi.spyOn(base as never, "$transaction").mockRejectedValue(new Error("no abre"));
      const r = await simular(pedido("/api/operar/simular", cuerpoSim()));
      expect(await r.json()).toEqual({ error: NO_SE_GUARDO });
      expect(insertarSimulacion).not.toHaveBeenCalled();
    });

    const FALLO = "No se pudo simular la operación. Intente de nuevo.";
    it("R8b · candado: antes de entrar a guardar (la sesión lanza, aún no se sabe el rol) la ruta responde SIEMPRE FALLO, el texto de la familia", async () => {
      vi.spyOn(console, "error").mockImplementation(() => undefined);
      exigirSesionApi.mockRejectedValue(new Error("la base no responde"));
      const r = await simular(pedido("/api/operar/simular", cuerpoSim()));
      expect(r.status).toBe(500);
      expect(await r.json()).toEqual({ error: FALLO });
      expect(base.transacciones).toHaveLength(0);
    });

    it("R8b · candado: ya del dueño y dentro de guardar, ningún fallo responde FALLO (el cliente del dueño lo lee como «no se guardó»)", async () => {
      vi.spyOn(console, "error").mockImplementation(() => undefined);
      const textos: unknown[] = [];
      const corre = async () => {
        reiniciarFrecuenciaSimulador();
        const r = await simular(pedido("/api/operar/simular", cuerpoSim()));
        expect(r.status).toBe(500);
        textos.push(((await r.json()) as { error: string }).error);
      };
      leerEntradasSimulador.mockRejectedValueOnce(new RangeError("lectura"));
      await corre();
      insertarSimulacion.mockRejectedValueOnce(new Error("insert"));
      await corre();
      insertarSimulacion.mockResolvedValueOnce({ numero: 1n, creadaEn: new Date("no-es-una-fecha") });
      await corre();
      expect(textos).toHaveLength(3);
      for (const t of textos) expect(t).not.toBe(FALLO);
    });

    it("R8b · un error DESPUÉS de que la transacción resolvió (la fila existe) nunca dice «no se guardó»: incertidumbre", async () => {
      vi.spyOn(console, "error").mockImplementation(() => undefined);
      insertarSimulacion.mockResolvedValue({ numero: 123n, creadaEn: new Date("no-es-una-fecha") });
      const r = await simular(pedido("/api/operar/simular", cuerpoSim()));
      expect(r.status).toBe(500);
      expect(await r.json()).toEqual({ error: NO_CONFIRMADO });
    });

    it("la familia no cambia: un fallo es «No se pudo simular la operación», nunca el texto del dueño", async () => {
      vi.spyOn(console, "error").mockImplementation(() => undefined);
      exigirSesionApi.mockResolvedValue(FAMILIA);
      leerEntradasSimulador.mockRejectedValue(new RangeError("lectura"));
      const r = await simular(pedido("/api/operar/simular", cuerpoSim()));
      expect(r.status).toBe(500);
      expect(await r.json()).toEqual({ error: "No se pudo simular la operación. Intente de nuevo." });
    });
  });

  it("si falla la lectura del dueño (la base o el motor): también 500 «no se guardó», sin fila", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    leerEntradasSimulador.mockRejectedValue(new RangeError("valor-real-4613"));
    const r = await simular(pedido("/api/operar/simular", cuerpoSim()));
    expect(r.status).toBe(500);
    expect(await r.json()).toEqual({ error: NO_SE_GUARDO });
    expect(insertarSimulacion).not.toHaveBeenCalled();
  });

  it("si el cálculo da un valor que no cabe en la fila (error de forma): 500 sin fila", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    // una especie de 65 caracteres pasa el contrato de la ruta (64) solo si el id es válido; aquí se fuerza un nemotécnico vacío
    leerEntradasSimulador.mockResolvedValue({ estado: { ...ESTADO, posiciones: ESTADO.posiciones.map((p) => ({ ...p, nemotecnico: "" })) }, contexto: { ...CONTEXTO, tarifas: { COMPRA: tarifa() } }, caja: { fechaCorte: null } });
    const r = await simular(pedido("/api/operar/simular", cuerpoSim()));
    expect(r.status).toBe(500);
    expect(await r.json()).toEqual({ error: NO_SE_GUARDO });
    expect(insertarSimulacion).not.toHaveBeenCalled();
  });

  it("D-039 fase 2 · el análisis ya no corre para el dueño: aunque el motor fallaría, la simulación se guarda y la fila no lo cita como degradado", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    analizarSimulacion.mockRejectedValue(new RangeError("detalle con cifras 4613"));
    const c = await cuerpoDe(await simular(pedido("/api/operar/simular", cuerpoSim())));
    expect(c.ok).toBe(true);
    expect(c.guardada?.numero).toBe("SIM-000123");
    expect(analizarSimulacion).not.toHaveBeenCalled();
    const fila = insertarSimulacion.mock.calls[0]![1] as { resultado: { degradadas: { parte: string; error: string }[] } };
    expect(fila.resultado.degradadas.map((d) => d.parte)).not.toContain("ANALISIS");
    expect(fila.resultado.degradadas.map((d) => d.parte)).not.toContain("PRACTICA");
    expect(JSON.stringify(fila.resultado.degradadas)).not.toMatch(/4613|detalle|cifras/);
  });
});

describe("POST /api/operar/tarifas", () => {
  it("el dueño guarda una versión nueva; el autor sale de la sesión", async () => {
    const r = await guardarTarifa(pedido("/api/operar/tarifas", cuerpoTarifa()));
    expect(r.status).toBe(201);
    expect(await r.json()).toEqual({ version: 3 });
    expect(crearVersionTarifa).toHaveBeenCalledWith({ soy: "la base" }, expect.objectContaining({ comisionista: "TRII", porcentaje: "0.2731" }), { autorId: DUENO.usuario.id, ultimaEsperada: 2 });
  });

  it("la familia recibe la respuesta del guardián (403) y nada se guarda", async () => {
    exigirDuenoApi.mockResolvedValue({ ok: false, respuesta: new Response(null, { status: 403 }) });
    expect((await guardarTarifa(pedido("/api/operar/tarifas", cuerpoTarifa()))).status).toBe(403);
    expect(crearVersionTarifa).not.toHaveBeenCalled();
  });

  it("un Origin ajeno: 403 antes del guardián", async () => {
    expect((await guardarTarifa(pedido("/api/operar/tarifas", cuerpoTarifa(), { origin: "https://ajeno.invalid" }))).status).toBe(403);
    expect(exigirDuenoApi).not.toHaveBeenCalled();
  });

  it("datos inválidos: 400 con los campos; cuerpo ilegible: 400", async () => {
    const r = await guardarTarifa(pedido("/api/operar/tarifas", cuerpoTarifa({ porcentaje: "101" })));
    expect(r.status).toBe(400);
    expect(await r.json()).toMatchObject({ campos: [{ campo: "porcentaje", codigo: "PORCENTAJE_INVALIDO" }] });
    expect((await guardarTarifa(pedido("/api/operar/tarifas", "{"))).status).toBe(400);
    expect(crearVersionTarifa).not.toHaveBeenCalled();
  });

  it("otra versión en medio: 409; un autor que no existe: 403; otro error: 500 genérico", async () => {
    crearVersionTarifa.mockRejectedValueOnce(new ErrorTarifa("TARIFA_CAMBIO"));
    const r = await guardarTarifa(pedido("/api/operar/tarifas", cuerpoTarifa()));
    expect(r.status).toBe(409);
    expect(await r.json()).toMatchObject({ campos: [{ campo: "versionBase", codigo: "TARIFA_CAMBIO" }] });
    crearVersionTarifa.mockRejectedValueOnce(new ErrorTarifa("AUTOR_INEXISTENTE"));
    expect((await guardarTarifa(pedido("/api/operar/tarifas", cuerpoTarifa()))).status).toBe(403);
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    crearVersionTarifa.mockRejectedValueOnce(new Error("valor-real-4613"));
    const r500 = await guardarTarifa(pedido("/api/operar/tarifas", cuerpoTarifa()));
    expect(r500.status).toBe(500);
    expect(JSON.stringify(await r500.json())).not.toContain("4613");
  });
});
