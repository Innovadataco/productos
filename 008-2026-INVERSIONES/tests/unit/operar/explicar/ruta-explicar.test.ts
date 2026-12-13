// La ruta /api/operar/explicar («Explicar con IA» de /operar), con la sesión, la base, la simulación, el armador y el servicio
// simulados. POST: Origin → dueño (la familia, 403) → frecuencia → cuerpo (los siete campos de la simulación y la
// `huellaCambios`) → los dos interruptores → la simulación se RECALCULA en el servidor y la huella tiene que coincidir (si
// no, 409 «vuelva a simular»: nunca se confía en el cliente) → sin puntos del después, SIN_PUNTOS → el servicio (202).
// GET ?h=<sha256>: EN_CURSO, EN_ESPERA, PUBLICADO, RECHAZADO, FALLIDO o SIN_RESULTADO; solo filas SIMULACION; sin caché.
// Datos inventados.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ORIGENES_DESARROLLO } from "@/auth/origen";
import { huellaCambios } from "@/operar/analisis/huella";
import { VIGENTE_FICTICIA } from "../../ia/config/apoyo/config.ficticio";
import { CUERPO_SIMULACION, DESAPARECE, ID_ESPECIE, NOMBRES, PAQUETE, cambio } from "./apoyo.ficticio";

const exigirDuenoApi = vi.hoisted(() => vi.fn());
const leerConfigIa = vi.hoisted(() => vi.fn());
const clienteAnalisisDelEntorno = vi.hoisted(() => vi.fn());
const simularEnServidor = vi.hoisted(() => vi.fn());
const armarSimulacion = vi.hoisted(() => vi.fn());
const findMany = vi.hoisted(() => vi.fn());
const veredicto = vi.hoisted(() => ({ actual: null as unknown }));
vi.mock("@/auth/sesion", () => ({ exigirDuenoApi }));
vi.mock("@/lib/db", () => ({ db: { soy: "la base", resumenIa: { findMany } } }));
vi.mock("@/ia/config/leer", async (original) => ({ ...(await original<typeof import("@/ia/config/leer")>()), leerConfigIa }));
vi.mock("@/ia/config/analisis-servicio", async (original) => ({ ...(await original<typeof import("@/ia/config/analisis-servicio")>()), clienteAnalisisDelEntorno }));
vi.mock("@/operar/pantalla/simular-servidor", () => ({ simularEnServidor }));
vi.mock("@/operar/pantalla/armador", () => ({ armarSimulacion }));
vi.mock("@/ia/validador/validar", async (original) => ({ ...(await original<typeof import("@/ia/validador/validar")>()), validarSalida: () => veredicto.actual }));

import { GET, POST } from "@/app/api/operar/explicar/route";
import { reiniciarFrecuenciasIa } from "@/ia/config/frecuencia";

const ORIGEN = ORIGENES_DESARROLLO[0]!;
const DUENO = { ok: true, usuario: { id: "u-dueno-4613", email: "dueno@ejemplo.invalid", rol: "DUENO" } };
const ENCENDIDA = { ...VIGENTE_FICTICIA, modo: "local", analisisDemanda: true, tareas: { ...VIGENTE_FICTICIA.tareas, SIMULACION: { activo: true, modeloLocal: "qwen2.5:14b" } } };
const CAMBIOS = [cambio(), DESAPARECE];
const HUELLA = huellaCambios(CAMBIOS);
const VIGENCIAS = new Map([["regla-1", "2027-02-03"]]);
const SIMULACION = { resultado: { ok: true }, vigencias: VIGENCIAS, analisis: { cambios: CAMBIOS, nombres: NOMBRES, versionPuntos: "puntos-v1" } };
const ESTADO_LIBRE = { enCurso: null, enEspera: null, hashEnCurso: null, hashEnEspera: null, reintentarEnS: 0, ultimo: null };

const cuerpo = (cambios: Record<string, unknown> = {}) => ({ ...CUERPO_SIMULACION, huellaCambios: HUELLA, ...cambios });
const pedir = (c: unknown, cabeceras: Record<string, string> = {}) =>
  new Request(`${ORIGEN}/api/operar/explicar`, { method: "POST", headers: { "content-type": "application/json", origin: ORIGEN, ...cabeceras }, body: typeof c === "string" ? c : JSON.stringify(c) });
const leer = (h: string | null) => new Request(`${ORIGEN}/api/operar/explicar${h === null ? "" : `?h=${h}`}`, { method: "GET" });

function servicio(pedido: unknown = { ok: true, lugar: "EN_CURSO", hash: PAQUETE.hash }, estado: unknown = { ok: true, estado: ESTADO_LIBRE }) {
  return { pedir: vi.fn(), pedirSimulacion: vi.fn(async () => pedido), estado: vi.fn(async () => estado) };
}

beforeEach(() => {
  // El «hoy» del paquete es el de Bogotá: el reloj queda en el día del paquete inventado.
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(`${PAQUETE.hoy}T15:00:00.000Z`));
  vi.stubEnv("NODE_ENV", "development");
  exigirDuenoApi.mockResolvedValue(DUENO);
  leerConfigIa.mockResolvedValue(ENCENDIDA);
  simularEnServidor.mockResolvedValue(SIMULACION);
  armarSimulacion.mockReturnValue(PAQUETE);
  clienteAnalisisDelEntorno.mockReturnValue(servicio());
  findMany.mockResolvedValue([]);
  veredicto.actual = null;
  reiniciarFrecuenciasIa();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  for (const f of [exigirDuenoApi, leerConfigIa, clienteAnalisisDelEntorno, simularEnServidor, armarSimulacion, findMany]) f.mockReset();
});

const nadaLlamado = () => {
  expect(leerConfigIa).not.toHaveBeenCalled();
  expect(simularEnServidor).not.toHaveBeenCalled();
  expect(armarSimulacion).not.toHaveBeenCalled();
  expect(clienteAnalisisDelEntorno).not.toHaveBeenCalled();
};

describe("POST · las guardas de simular", () => {
  it("otro origen: 403 sin mirar la sesión", async () => {
    const r = await POST(pedir(cuerpo(), { origin: "https://otro.ejemplo.invalid" }));
    expect(r.status).toBe(403);
    expect(exigirDuenoApi).not.toHaveBeenCalled();
    nadaLlamado();
  });

  it.each([403, 401])("la familia o sin sesión (%i): la respuesta del guardián tal cual, sin leer la configuración, la base ni el servicio", async (estado) => {
    const respuesta = new Response(JSON.stringify({ error: "x" }), { status: estado });
    exigirDuenoApi.mockResolvedValueOnce({ ok: false, respuesta });
    expect(await POST(pedir(cuerpo()))).toBe(respuesta);
    nadaLlamado();
  });

  it("un pedido cada pocos segundos por usuario: el segundo seguido es 429 con Retry-After", async () => {
    expect((await POST(pedir(cuerpo()))).status).toBe(202);
    const r = await POST(pedir(cuerpo()));
    expect(r.status).toBe(429);
    expect(Number(r.headers.get("retry-after"))).toBeGreaterThan(0);
  });

  it.each([
    ["no es JSON", "{no es json"], ["un arreglo", "[]"], ["null", "null"], ["vacío", "{}"],
    ["sin la huella", CUERPO_SIMULACION],
    ["solo la huella", { huellaCambios: HUELLA }],
    ["una clave de más", cuerpo({ lado2: "x" })],
    ["las diez claves de /simular (siete y las tres de la punta) más la huella: esta ruta exige solo siete", cuerpo({ puntaCompra: "1.295", puntaVenta: "1.305", puntaHora: "10:35" })],
    ["las tres de la punta, pero sin la huella (diez claves)", { ...CUERPO_SIMULACION, puntaCompra: "1.295", puntaVenta: "1.305", puntaHora: "10:35" }],
    ["las siete más `__proto__` y `constructor` (nueve claves de simulación y la huella)", JSON.stringify({ ...CUERPO_SIMULACION, huellaCambios: HUELLA }).replace(/}$/, ',"__proto__":"x","constructor":"y"}')],
    ["una clave repetida en el JSON (la última gana) y una de la punta de más", JSON.stringify({ ...CUERPO_SIMULACION, huellaCambios: HUELLA }).replace(/}$/, ',"lado":"VENDER","puntaCompra":"1"}')],
    ["con el paquete en el cuerpo (el servidor lo arma, el cliente no lo manda)", cuerpo({ paquete: {} })],
    ["D-038 R3 · las siete más `instanteYahoo` (ocho claves de simulación y la huella): esta ruta exige EXACTAMENTE siete", cuerpo({ instanteYahoo: "2027-03-12T15:42:00.000Z" })],
    ["la huella que no es sha256", cuerpo({ huellaCambios: "xyz" })],
    ["la huella con un número", cuerpo({ huellaCambios: 7 })],
    ["la huella en mayúsculas", cuerpo({ huellaCambios: HUELLA.toUpperCase() })],
    ["un cuerpo grande", cuerpo({ saldoComisionista: "9".repeat(2000) })],
  ])("el cuerpo %s: 400, sin caché y sin llamar a nada", async (_n, c) => {
    const r = await POST(pedir(c));
    expect(r.status).toBe(400);
    expect(r.headers.get("cache-control")).toBe("no-store");
    nadaLlamado();
  });

  it("sin content-type JSON: 400", async () => {
    expect((await POST(pedir(cuerpo(), { "content-type": "text/plain" }))).status).toBe(400);
    nadaLlamado();
  });

  it("un campo de la simulación que no se puede leer (la cantidad): 400 con los campos, sin llamar a nada", async () => {
    const r = await POST(pedir(cuerpo({ cantidad: "mucho" })));
    expect(r.status).toBe(400);
    expect(await r.json()).toMatchObject({ campos: ["cantidad"] });
    nadaLlamado();
  });
});

describe("POST · los dos interruptores (releídos en cada pedido, falla cerrada)", () => {
  it.each([
    ["sin configuración", null, 403, "ANALISIS_APAGADO"],
    ["con `analisisDemanda` apagado", { ...ENCENDIDA, analisisDemanda: false }, 403, "ANALISIS_APAGADO"],
    ["con la IA en modo apagado", { ...ENCENDIDA, modo: "apagado" }, 403, "ANALISIS_APAGADO"],
    ["con la tarea SIMULACION apagada (el valor de omisión)", { ...ENCENDIDA, tareas: { ...ENCENDIDA.tareas, SIMULACION: { activo: false, modeloLocal: null } } }, 409, "TAREA_INACTIVA"],
    ["con solo la nube (SIMULACION no va por la nube)", { ...ENCENDIDA, modo: "nube" }, 409, "TAREA_INACTIVA"],
  ])("%s: %i %s, sin recalcular la simulación ni llamar al servicio", async (_n, config, estado, codigo) => {
    leerConfigIa.mockResolvedValue(config);
    const r = await POST(pedir(cuerpo()));
    expect(r.status).toBe(estado);
    expect(await r.json()).toMatchObject({ codigo });
    expect(simularEnServidor).not.toHaveBeenCalled();
    expect(clienteAnalisisDelEntorno).not.toHaveBeenCalled();
  });
});

describe("POST · la simulación se recalcula en el servidor y la huella tiene que coincidir", () => {
  it("recalcula con la operación del cuerpo (sin la huella), para el usuario de la sesión", async () => {
    await POST(pedir(cuerpo()));
    expect(simularEnServidor).toHaveBeenCalledTimes(1);
    const [base, usuarioId, valor] = simularEnServidor.mock.calls[0]!;
    expect((base as { soy: string }).soy).toBe("la base");
    expect(usuarioId).toBe("u-dueno-4613");
    expect(valor).toMatchObject({ operacion: { instrumentoId: ID_ESPECIE, lado: "COMPRAR" }, comisionista: "TRII", saldo: null, precioActual: null });
    expect(valor).not.toHaveProperty("huellaCambios");
  });

  it("la huella distinta (la simulación cambió: otro precio, otra tarifa, otro dato): 409 «vuelva a simular», sin armar ni llamar al servicio", async () => {
    const r = await POST(pedir(cuerpo({ huellaCambios: "0".repeat(64) })));
    expect(r.status).toBe(409);
    expect(await r.json()).toEqual({ error: "La simulación cambió. Vuelva a simular.", codigo: "VUELVA_A_SIMULAR" });
    expect(armarSimulacion).not.toHaveBeenCalled();
    expect(clienteAnalisisDelEntorno).not.toHaveBeenCalled();
  });

  it("los cambios del servidor mandan: si el cliente trae la huella de otros cambios, 409 aunque la suya sea válida", async () => {
    simularEnServidor.mockResolvedValue({ ...SIMULACION, analisis: { ...SIMULACION.analisis, cambios: [cambio({ pesoEspecie: 0.5 }), DESAPARECE] } });
    expect((await POST(pedir(cuerpo()))).status).toBe(409);
    expect(armarSimulacion).not.toHaveBeenCalled();
  });

  it.each([
    ["la simulación ya no es válida (el motor da errores)", { resultado: { ok: false, errores: [] }, analisis: null }],
    ["el análisis no se pudo calcular", { resultado: { ok: true }, analisis: null }],
  ])("%s: 409 «vuelva a simular»", async (_n, simulacion) => {
    simularEnServidor.mockResolvedValue(simulacion);
    const r = await POST(pedir(cuerpo()));
    expect(r.status).toBe(409);
    expect(await r.json()).toMatchObject({ codigo: "VUELVA_A_SIMULAR" });
    expect(clienteAnalisisDelEntorno).not.toHaveBeenCalled();
  });
});

describe("POST · el paquete y el servicio", () => {
  it("el armador recibe los cambios y los nombres del servidor y el día de hoy en Bogotá; el servicio, el paquete que armó", async () => {
    const s = servicio();
    clienteAnalisisDelEntorno.mockReturnValue(s);
    const r = await POST(pedir(cuerpo()));
    expect(r.status).toBe(202);
    expect(r.headers.get("cache-control")).toBe("no-store");
    expect(await r.json()).toEqual({ estado: "ACEPTADO", lugar: "EN_CURSO", hash: PAQUETE.hash });
    expect(armarSimulacion).toHaveBeenCalledTimes(1);
    expect(armarSimulacion.mock.calls[0]![0]).toMatchObject({ cambios: CAMBIOS, nombres: NOMBRES, vigencias: VIGENCIAS, hoy: PAQUETE.hoy });
    expect(s.pedirSimulacion).toHaveBeenCalledTimes(1);
    expect(s.pedirSimulacion).toHaveBeenCalledWith(PAQUETE);
  });

  it("en espera: 202 con el lugar EN_ESPERA", async () => {
    clienteAnalisisDelEntorno.mockReturnValue(servicio({ ok: true, lugar: "EN_ESPERA", hash: PAQUETE.hash }));
    expect(await (await POST(pedir(cuerpo()))).json()).toEqual({ estado: "ACEPTADO", lugar: "EN_ESPERA", hash: PAQUETE.hash });
  });

  it("sin puntos del después (el armador no arma nada): SIN_PUNTOS, sin llamar al servicio", async () => {
    armarSimulacion.mockReturnValue(null);
    const r = await POST(pedir(cuerpo()));
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ estado: "SIN_PUNTOS" });
    expect(clienteAnalisisDelEntorno).not.toHaveBeenCalled();
  });

  it("con el armador REAL: solo puntos que desaparecen es SIN_PUNTOS (DESAPARECE no pasa por la IA) y sin llamar al servicio", async () => {
    const { armarSimulacion: real } = await vi.importActual<typeof import("@/ia/hechos/simulacion")>("@/ia/hechos/simulacion");
    armarSimulacion.mockImplementation(real);
    simularEnServidor.mockResolvedValue({ ...SIMULACION, analisis: { ...SIMULACION.analisis, cambios: [DESAPARECE] } });
    const r = await POST(pedir(cuerpo({ huellaCambios: huellaCambios([DESAPARECE]) })));
    expect(await r.json()).toEqual({ estado: "SIN_PUNTOS" });
    expect(clienteAnalisisDelEntorno).not.toHaveBeenCalled();
  });

  it("con el armador REAL: un punto que SUBE da un paquete válido de SIMULACION, que es lo que recibe el servicio", async () => {
    const { armarSimulacion: real } = await vi.importActual<typeof import("@/ia/hechos/simulacion")>("@/ia/hechos/simulacion");
    const { leerPaquete } = await import("@/ia/paquete");
    armarSimulacion.mockImplementation(real);
    const s = servicio();
    clienteAnalisisDelEntorno.mockReturnValue(s);
    const r = await POST(pedir(cuerpo()));
    expect(r.status).toBe(202);
    const [enviado] = s.pedirSimulacion.mock.calls[0] as unknown as [import("@/ia/contrato").PaqueteHechos];
    expect(enviado.tipo).toBe("SIMULACION");
    expect(enviado.hoy).toBe(PAQUETE.hoy);
    expect(leerPaquete(JSON.parse(JSON.stringify(enviado)))).toEqual(enviado);
    expect(enviado.hechos.some((h) => h.clave === "PESO_ESPECIE")).toBe(true);
    expect(enviado.hechos.map((h) => h.clave)).not.toContain("PUNTO_CONCENTRACION");
  });

  it("el armador recibe todos los cambios y decide él (la ruta no los filtra antes)", async () => {
    simularEnServidor.mockResolvedValue({ ...SIMULACION, analisis: { ...SIMULACION.analisis, cambios: [DESAPARECE] } });
    armarSimulacion.mockReturnValue(null);
    await POST(pedir(cuerpo({ huellaCambios: huellaCambios([DESAPARECE]) })));
    expect(armarSimulacion).toHaveBeenCalledTimes(1);
  });

  it("sin cliente del servicio (falta el token o la dirección no vale): 503 genérico", async () => {
    clienteAnalisisDelEntorno.mockReturnValue(null);
    const r = await POST(pedir(cuerpo()));
    expect(r.status).toBe(503);
    expect(await r.json()).toMatchObject({ codigo: "SERVICIO_NO_DISPONIBLE" });
  });

  it.each([
    [{ ok: false, motivo: "ANALISIS_APAGADO" }, 403, "ANALISIS_APAGADO", undefined],
    [{ ok: false, motivo: "TAREA_INACTIVA" }, 409, "TAREA_INACTIVA", undefined],
    [{ ok: false, motivo: "OCUPADO" }, 429, "OCUPADO", undefined],
    [{ ok: false, motivo: "ESPERA_MINIMA", reintentarEnS: 75 }, 429, "ESPERA_MINIMA", "75"],
    [{ ok: false, motivo: "SERVICIO_TOKEN" }, 503, "SERVICIO_NO_DISPONIBLE", undefined],
    [{ ok: false, motivo: "SERVICIO_NO_DISPONIBLE" }, 503, "SERVICIO_NO_DISPONIBLE", undefined],
    [{ ok: false, motivo: "RESPUESTA_INVALIDA" }, 502, "RESPUESTA_INVALIDA", undefined],
    [{ ok: false, motivo: "PAQUETE_INVALIDO" }, 500, "ERROR_INTERNO", undefined],
  ])("el servicio responde %j: %i %s", async (pedido, estado, codigo, reintento) => {
    clienteAnalisisDelEntorno.mockReturnValue(servicio(pedido));
    const r = await POST(pedir(cuerpo()));
    expect(r.status).toBe(estado);
    expect(await r.json()).toMatchObject({ codigo });
    expect(r.headers.get("retry-after") ?? undefined).toBe(reintento);
  });

  it("una excepción no sale: 500 genérico, sin el mensaje ni cifras", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    simularEnServidor.mockRejectedValue(new Error("fila con 4.613,27 y FICTICIA-A"));
    const r = await POST(pedir(cuerpo()));
    expect(r.status).toBe(500);
    expect(JSON.stringify(await r.json())).not.toContain("4.613");
    expect(error.mock.calls.flat().join(" ")).not.toContain("4.613");
  });
});

describe("GET ?h= · el estado y el resultado", () => {
  it.each([403, 401])("la familia o sin sesión (%i): la respuesta del guardián, sin leer la base ni el servicio", async (estado) => {
    const respuesta = new Response("{}", { status: estado });
    exigirDuenoApi.mockResolvedValueOnce({ ok: false, respuesta });
    expect(await GET(leer(PAQUETE.hash))).toBe(respuesta);
    expect(findMany).not.toHaveBeenCalled();
    expect(clienteAnalisisDelEntorno).not.toHaveBeenCalled();
  });

  it.each([null, "", "xyz", "A".repeat(64), `${PAQUETE.hash}0`])("un h que no es sha256 (%j): 400 sin leer nada", async (h) => {
    expect((await GET(leer(h))).status).toBe(400);
    expect(findMany).not.toHaveBeenCalled();
  });

  it("EN_CURSO: el servicio dice que corre ese hash", async () => {
    clienteAnalisisDelEntorno.mockReturnValue(servicio(undefined, { ok: true, estado: { ...ESTADO_LIBRE, enCurso: "SIMULACION", hashEnCurso: PAQUETE.hash } }));
    const r = await GET(leer(PAQUETE.hash));
    expect(r.status).toBe(200);
    expect(r.headers.get("cache-control")).toBe("no-store");
    expect(await r.json()).toEqual({ estado: "EN_CURSO" });
    expect(findMany).not.toHaveBeenCalled();
  });

  it("EN_ESPERA: el servicio dice que espera ese hash", async () => {
    clienteAnalisisDelEntorno.mockReturnValue(servicio(undefined, { ok: true, estado: { ...ESTADO_LIBRE, enCurso: "DIARIO", enEspera: "SIMULACION", hashEnEspera: PAQUETE.hash } }));
    expect(await (await GET(leer(PAQUETE.hash))).json()).toEqual({ estado: "EN_ESPERA" });
  });

  it("lo que corre es de otro hash: no es de este pedido; se lee la base", async () => {
    clienteAnalisisDelEntorno.mockReturnValue(servicio(undefined, { ok: true, estado: { ...ESTADO_LIBRE, enCurso: "SIMULACION", hashEnCurso: "9".repeat(64) } }));
    expect(await (await GET(leer(PAQUETE.hash))).json()).toEqual({ estado: "SIN_RESULTADO" });
    expect(findMany).toHaveBeenCalledTimes(1);
  });

  it("PUBLICADO: lo valida de nuevo y devuelve solo las frases, los ítems, el aviso y la hora", async () => {
    veredicto.actual = { ok: true, resumen: { frases: [{ texto: "El peso queda en 45,13 %.", citados: [] }], revisar: [{ texto: "El peso de la especie", citados: [] }], aviso: "Aviso fijo." } };
    findMany.mockResolvedValue([{ id: "f1", estado: "PUBLICADO", hechos: JSON.parse(JSON.stringify(PAQUETE)), hechosHash: PAQUETE.hash, salidaModelo: "{}", motivos: [], generadoEn: new Date("2027-03-17T15:04:00.000Z") }]);
    const r = await GET(leer(PAQUETE.hash));
    expect(r.status).toBe(200);
    expect(r.headers.get("cache-control")).toBe("no-store");
    expect(await r.json()).toEqual({ estado: "PUBLICADO", frases: ["El peso queda en 45,13 %."], revisar: ["El peso de la especie"], aviso: "Aviso fijo.", generadoEn: "2027-03-17T15:04:00.000Z" });
    expect(findMany.mock.calls[0]![0]).toMatchObject({ where: { tipo: "SIMULACION", hechosHash: PAQUETE.hash } });
  });

  it("RECHAZADO y FALLIDO: el motivo en palabras", async () => {
    findMany.mockResolvedValue([{ id: "f1", estado: "RECHAZADO", hechos: {}, hechosHash: PAQUETE.hash, salidaModelo: "x", motivos: ["ATRIBUCION"], generadoEn: new Date() }]);
    expect(await (await GET(leer(PAQUETE.hash))).json()).toEqual({ estado: "RECHAZADO", motivos: ["atribuyó el cambio a una acción, y el sistema solo describe cómo queda"] });
    findMany.mockResolvedValue([{ id: "f1", estado: "FALLIDO", hechos: {}, hechosHash: PAQUETE.hash, salidaModelo: null, motivos: ["TIEMPO_AGOTADO"], generadoEn: new Date() }]);
    expect(await (await GET(leer(PAQUETE.hash))).json()).toEqual({ estado: "FALLIDO", motivo: "la IA tardó más de lo permitido" });
  });

  it("SIN_RESULTADO: sin filas; si el servicio dice cómo terminó (se apagó mientras esperaba, o falló), se dice", async () => {
    expect(await (await GET(leer(PAQUETE.hash))).json()).toEqual({ estado: "SIN_RESULTADO" });
    clienteAnalisisDelEntorno.mockReturnValue(servicio(undefined, { ok: true, estado: { ...ESTADO_LIBRE, ultimo: { tarea: "SIMULACION", estado: "DESCARTADO", hash: PAQUETE.hash } } }));
    expect(await (await GET(leer(PAQUETE.hash))).json()).toEqual({ estado: "SIN_RESULTADO", termino: "DESCARTADO" });
    clienteAnalisisDelEntorno.mockReturnValue(servicio(undefined, { ok: true, estado: { ...ESTADO_LIBRE, ultimo: { tarea: "SIMULACION", estado: "ERROR", hash: PAQUETE.hash } } }));
    expect(await (await GET(leer(PAQUETE.hash))).json()).toEqual({ estado: "SIN_RESULTADO", termino: "ERROR" });
  });

  it("el servicio caído (o sin cliente) no impide leer el resultado de la base", async () => {
    clienteAnalisisDelEntorno.mockReturnValue(servicio(undefined, { ok: false, motivo: "SERVICIO_NO_DISPONIBLE" }));
    findMany.mockResolvedValue([{ id: "f1", estado: "FALLIDO", hechos: {}, hechosHash: PAQUETE.hash, salidaModelo: null, motivos: ["MODELO_NO_DISPONIBLE"], generadoEn: new Date() }]);
    expect((await (await GET(leer(PAQUETE.hash))).json()).estado).toBe("FALLIDO");
    clienteAnalisisDelEntorno.mockReturnValue(null);
    expect((await (await GET(leer(PAQUETE.hash))).json()).estado).toBe("FALLIDO");
  });

  it("una excepción de la base: 500 genérico, sin el mensaje", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    findMany.mockRejectedValue(new Error("fila con FICTICIA-A"));
    const r = await GET(leer(PAQUETE.hash));
    expect(r.status).toBe(500);
    expect(JSON.stringify(await r.json())).not.toContain("FICTICIA");
    expect(error.mock.calls.flat().join(" ")).not.toContain("FICTICIA");
  });
});
