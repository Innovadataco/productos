/** Las dos rutas de «Ahora» con una base falsa: qué puerta usa cada una, qué recibe el lector y qué se responde. */
import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { CASOS_DEL_CONTRATO, DATOS_CALMA } from "@/app/vitrina/ejemplos.ficticio";
import * as rutaAhora from "@/app/api/ahora/route";
import * as rutaPregunta from "@/app/api/ahora/pregunta/route";
import { abrirAhora } from "@/conexion/ahora/abrir";
import * as lector from "@/conexion/ahora/lector";
import { PEDIDOS_POR_MINUTO, VENTANA_MS } from "@/conexion/ahora/tope";
import { SesionInvalida } from "@/db/con-sesion";
import * as puerta from "@/db/con-sesion";
import type { EstadoAhora, RespuestaAhora } from "@/pantallas/contrato/ahora";
import { nuevoToken } from "@/sesion/token";
import { capturarRegistro, COOKIE_DE_SESION, ORIGEN, ponerEntorno } from "../../apoyo/recorrido-de-acceso";

const TX = { soy: "la transacción" };
let usuarioId: string;
vi.mock("@/db/con-sesion", async (original) => {
  const real = await original<typeof puerta>();
  const abrir = async (_token: string, fn: (tx: unknown, contexto: unknown) => unknown) => fn(TX, { usuarioId });
  return { ...real, conSesion: vi.fn(abrir), conSesionSinRenovar: vi.fn(abrir) };
});

const AHORA = new Date("2027-01-15T20:20:00Z");
const carga = { tipo: "datos", datos: DATOS_CALMA } as const;
const respuesta = (CASOS_DEL_CONTRATO.respuesta as Extract<EstadoAhora, { tipo: "listo" }>).respuesta as RespuestaAhora;
let token: string;
let lineas: string[];

beforeEach(() => {
  vi.useFakeTimers({ now: AHORA });
  ponerEntorno();
  lineas = capturarRegistro();
  // El tope es de todo el proceso: cada prueba trae su persona.
  usuarioId = randomUUID();
  token = nuevoToken();
  vi.spyOn(lector, "leerAhora").mockResolvedValue(carga);
  vi.spyOn(lector, "responderSugerida").mockResolvedValue({ tipo: "respondida", respuesta, carga });
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

const cookie = () => ({ cookie: `${COOKIE_DE_SESION}=${token}` });
const mirar = (cabeceras: Record<string, string> = cookie(), direccion = "/api/ahora") =>
  rutaAhora.GET(new Request(`https://otro.example${direccion}`, { headers: cabeceras }));
const preguntar = (cuerpo: unknown = { opcionId: "hora-pico" }, cabeceras: Record<string, string> = {}) =>
  rutaPregunta.POST(
    new Request("https://otro.example/api/ahora/pregunta", {
      method: "POST",
      headers: { "content-type": "application/json", origin: ORIGEN, ...cookie(), ...cabeceras },
      body: JSON.stringify(cuerpo),
    }),
  );
const RUTAS: readonly [string, () => Promise<Response>, "leerAhora" | "responderSugerida"][] = [
  ["GET /api/ahora", () => mirar(), "leerAhora"],
  ["POST /api/ahora/pregunta", () => preguntar(), "responderSugerida"],
];

test("cada ruta tiene un solo método", () => {
  const metodos = (ruta: object) => Object.keys(ruta).filter((n) => /^(GET|HEAD|PUT|PATCH|DELETE|OPTIONS|POST)$/.test(n));

  expect([metodos(rutaAhora), metodos(rutaPregunta)]).toEqual([["GET"], ["POST"]]);
});

test("el GET no renueva la sesión, con ninguna marca, y la hora la pone el servidor", async () => {
  vi.mocked(puerta.conSesion).mockClear();
  const r = await mirar({ ...cookie(), "x-renovar": "1" }, "/api/ahora?renovar=1&ahora=2020-01-01");

  expect(await r.json()).toEqual({ estado: "listo", carga });
  expect(puerta.conSesionSinRenovar).toHaveBeenCalledWith(token, expect.any(Function));
  expect(puerta.conSesion).not.toHaveBeenCalled();
  expect(lector.leerAhora).toHaveBeenCalledWith(TX, { ahora: AHORA });
});

test("el POST renueva y solo pasa el id y la hora del servidor", async () => {
  vi.mocked(puerta.conSesionSinRenovar).mockClear();
  const r = await preguntar({ opcionId: "hora-pico", clienteId: "otro", ahora: "2020", texto: "¿Y?" });

  expect(await r.json()).toEqual({ estado: "respondida", respuesta, carga });
  expect(puerta.conSesion).toHaveBeenCalledWith(token, expect.any(Function));
  expect(puerta.conSesionSinRenovar).not.toHaveBeenCalled();
  expect(lector.responderSugerida).toHaveBeenCalledWith(TX, { opcionId: "hora-pico", ahora: AHORA });
});

describe.each(RUTAS)("%s", (_, llamar, nombre) => {
  test("no se guarda ni toca la cookie", async () => {
    const r = await llamar();

    expect([r.status, r.headers.get("cache-control"), r.headers.getSetCookie()]).toEqual([200, "no-store", []]);
  });

  test("sin sesión, 401; con otra falla, 503 sin su mensaje", async () => {
    vi.spyOn(lector, nombre).mockRejectedValueOnce(new SesionInvalida()).mockRejectedValueOnce(new Error("clave=secreta"));
    const [fuera, falla] = [await llamar(), await llamar()];

    expect([fuera.status, await fuera.json()]).toEqual([401, { estado: "sin_sesion" }]);
    expect([falla.status, await falla.json()]).toEqual([503, { estado: "no_disponible" }]);
  });
});

test.each<[string, unknown, Record<string, string>, number]>([
  ["origen ajeno", { opcionId: "hora-pico" }, { origin: "https://ajeno.example" }, 403],
  ["pregunta escrita", { origen: "escrita", texto: "¿Cómo voy?" }, {}, 400],
  ["un formulario", { opcionId: "hora-pico" }, { "content-type": "text/plain" }, 400],
])("el POST rechaza %s sin llegar a los datos", async (_, cuerpo, cabeceras, codigo) => {
  expect((await preguntar(cuerpo, cabeceras)).status).toBe(codigo);
  expect(lector.responderSugerida).not.toHaveBeenCalled();
});

describe("tope de pedidos por minuto y usuario", () => {
  const abrirPagina = () => abrirAhora(cookie().cookie);
  const leidas = () => vi.mocked(lector.leerAhora).mock.calls.length + vi.mocked(lector.responderSugerida).mock.calls.length;
  const gastar = async () => {
    for (let i = 0; i < PEDIDOS_POR_MINUTO; i += 3) {
      await abrirPagina();
      await mirar();
      await preguntar();
    }
  };

  test("la página y las dos rutas gastan del mismo; al pasarse no se lee nada", async () => {
    await gastar();
    expect(leidas()).toBe(PEDIDOS_POR_MINUTO);

    for (const r of [await mirar(), await preguntar()]) {
      expect([r.status, await r.json(), r.headers.get("cache-control")]).toEqual([429, { estado: "ocupado" }, "no-store"]);
    }
    expect(await abrirPagina()).toEqual({ tipo: "abierta", inicial: null });
    expect(leidas()).toBe(PEDIDOS_POR_MINUTO);
    expect(lineas.filter((linea) => linea.includes("avería"))).toEqual([]);
  });

  test("al minuto vuelve a contestar, y otra persona nunca esperó", async () => {
    await gastar();
    const primera = usuarioId;
    usuarioId = randomUUID();
    expect((await mirar()).status).toBe(200);

    usuarioId = primera;
    expect((await mirar()).status).toBe(429);
    const despues = performance.now() + VENTANA_MS;
    vi.spyOn(performance, "now").mockReturnValue(despues);

    expect((await mirar()).status).toBe(200);
  });
});
