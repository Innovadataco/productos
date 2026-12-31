/** F4: el adaptador de red. `fetch` es simulado y ninguna respuesta se cree sin comprobar su forma. */
import { afterEach, describe, expect, test, vi } from "vitest";
import { crearServicioHttp, PLAZO_MS } from "@/conexion/entrada/servicio-http";
import type { ServicioEntrada } from "@/pantallas/entrada/puertos";

const viva = () => new AbortController().signal;
const registro = { challenge: "reto-inventado", rp: { name: "x" }, user: { id: "u" }, pubKeyCredParams: [] };
const acceso = { challenge: "reto-inventado" };

const contesta = (cuerpo: unknown, status = 200) =>
  vi.fn<typeof fetch>(async () => new Response(typeof cuerpo === "string" ? cuerpo : JSON.stringify(cuerpo), { status }));

type Llamada = (s: ServicioEntrada, senal: AbortSignal) => Promise<unknown>;

const PASOS: Readonly<Record<string, { llamar: Llamada; ruta: string; envia: object; bueno: object }>> = {
  mirarEnlace: { llamar: (s, x) => s.mirarEnlace("c", x), ruta: "enlace", envia: { codigo: "c" }, bueno: { estado: "sirve" } },
  empezarRegistro: {
    llamar: (s, x) => s.empezarRegistro("c", x),
    ruta: "registro/empezar",
    envia: { codigo: "c" },
    bueno: { estado: "listo", opciones: registro },
  },
  terminarRegistro: {
    llamar: (s, x) => s.terminarRegistro({ id: "r" }, "celular", x),
    ruta: "registro/terminar",
    envia: { respuesta: { id: "r" }, equipo: "celular" },
    bueno: { estado: "registrado" },
  },
  empezarEntrada: { llamar: (s, x) => s.empezarEntrada(x), ruta: "entrada/empezar", envia: {}, bueno: { estado: "listo", opciones: acceso } },
  terminarEntrada: {
    llamar: (s, x) => s.terminarEntrada({ id: "r" }, x),
    ruta: "entrada/terminar",
    envia: { respuesta: { id: "r" } },
    bueno: { estado: "entro" },
  },
  elegirCliente: { llamar: (s, x) => s.elegirCliente(x), ruta: "cliente", envia: {}, bueno: { estado: "elegido" } },
  salir: { llamar: (s, x) => s.salir(x), ruta: "salir", envia: {}, bueno: { estado: "fuera" } },
};

const llamar = (paso: string, pedir: typeof fetch) => PASOS[paso].llamar(crearServicioHttp({ traer: pedir }), viva());

afterEach(() => vi.useRealTimers());

describe("lo que envía", () => {
  test.each(Object.entries(PASOS))("%s: POST con JSON a su ruta, sin `mode`", async (_, { llamar: dar, ruta, envia, bueno }) => {
    const pedir = contesta(bueno);

    expect(await dar(crearServicioHttp({ traer: pedir }), viva())).toEqual({ ok: true, ...bueno });

    const [url, opciones] = pedir.mock.calls[0];
    expect(url).toBe(`/api/acceso/${ruta}`);
    expect(opciones).toMatchObject({ method: "POST", headers: { "content-type": "application/json" } });
    expect(JSON.parse(opciones!.body as string)).toEqual(envia);
    expect(opciones).not.toHaveProperty("mode");
    // Una redirección no se sigue: el código no sale a otra dirección.
    expect(opciones).toMatchObject({ redirect: "error" });
  });
});

describe("formas que se aceptan", () => {
  test.each([
    ["mirarEnlace", "no_sirve"],
    ["empezarRegistro", "no_sirve"],
    ["terminarRegistro", "no_sirve"],
    ["terminarRegistro", "equipo_no_sirve"],
    ["terminarRegistro", "fallo"],
    ["terminarEntrada", "fallo"],
    ["elegirCliente", "sin_cliente"],
    ["elegirCliente", "varios_clientes"],
    ["elegirCliente", "sin_sesion"],
    ["elegirCliente", "no_se_pudo"],
  ])("%s: %s, sin dejar pasar campos de más", async (paso, estado) => {
    expect(await llamar(paso, contesta({ estado, nombre: "inventado" }))).toEqual({ ok: true, estado });
  });
});

describe("formas que no se creen", () => {
  const ILEGIBLE = { ok: false, falla: "ilegible" };

  test.each(Object.keys(PASOS))("%s: ni texto, ni nulo, ni lista, ni un estado de otro paso", async (paso) => {
    for (const cuerpo of ["<html>", "null", "[]", "{}", { estado: "otra_cosa" }, { estado: 1 }]) {
      expect(await llamar(paso, contesta(cuerpo))).toEqual(ILEGIBLE);
    }
  });

  test.each([
    ["empezarRegistro", undefined],
    ["empezarRegistro", "texto"],
    ["empezarRegistro", acceso],
    ["empezarRegistro", { ...registro, challenge: "" }],
    ["empezarRegistro", { ...registro, user: {} }],
    ["empezarRegistro", { ...registro, pubKeyCredParams: {} }],
    ["empezarEntrada", undefined],
    ["empezarEntrada", []],
    ["empezarEntrada", { challenge: 7 }],
  ])("%s: «listo» con opciones %j", async (paso, opciones) => {
    expect(await llamar(paso, contesta({ estado: "listo", opciones }))).toEqual(ILEGIBLE);
  });
});

describe("códigos HTTP", () => {
  test.each([
    [400, "pedido_invalido", "invalido"],
    [403, "origen_no_permitido", "rechazado"],
    [429, "ocupado", "ocupado"],
    [503, "no_disponible", "no_disponible"],
  ])("%i con «%s»: %s", async (status, estado, falla) => {
    expect(await llamar("terminarRegistro", contesta({ estado }, status))).toEqual({ ok: false, falla });
  });

  test.each([400, 403, 429, 503, 404, 500, 502, 504])("un %i que no es del servidor no se cree", async (status) => {
    expect(await llamar("terminarRegistro", contesta("<html>", status))).toEqual({ ok: false, falla: "ilegible" });
  });

  test.each([
    [400, {}],
    [403, { estado: "ocupado" }],
    [429, { error: "too many requests" }],
    [503, { estado: "fallo" }],
  ])("un %i con un JSON ajeno (%j) no asegura nada", async (status, cuerpo) => {
    expect(await llamar("terminarRegistro", contesta(cuerpo, status))).toEqual({ ok: false, falla: "ilegible" });
  });

  test("un 200 bueno con otro código no vale", async () => {
    expect(await llamar("terminarRegistro", contesta({ estado: "registrado" }, 201))).toEqual({ ok: false, falla: "ilegible" });
  });
});

describe("la red", () => {
  const SIN_RESPUESTA = { ok: false, falla: "sin_respuesta" };
  /** No contesta nunca; solo atiende a que lo corten. */
  const colgado = () =>
    vi.fn<typeof fetch>(
      (_, opciones) =>
        new Promise((_si, no) => opciones!.signal!.addEventListener("abort", () => no(new DOMException("", "AbortError")))),
    );

  test("un fetch que falla es «sin respuesta»", async () => {
    const pedir = vi.fn<typeof fetch>(async () => Promise.reject(new TypeError("inventado")));

    expect(await llamar("salir", pedir)).toEqual(SIN_RESPUESTA);
  });

  test("a los 30 segundos se corta", async () => {
    vi.useFakeTimers();
    let resultado: unknown;
    void llamar("salir", colgado()).then((r) => (resultado = r));

    await vi.advanceTimersByTimeAsync(PLAZO_MS - 1);
    expect(resultado).toBeUndefined();
    await vi.advanceTimersByTimeAsync(1);

    expect([PLAZO_MS, resultado]).toEqual([30_000, SIN_RESPUESTA]);
  });

  test("quien llama puede cortar, y no queda reloj vivo", async () => {
    vi.useFakeTimers();
    const pedir = colgado();
    const corte = new AbortController();
    const respuesta = crearServicioHttp({ traer: pedir }).salir(corte.signal);

    corte.abort();

    expect(vi.getTimerCount()).toBe(0);
    expect(await respuesta).toEqual(SIN_RESPUESTA);
  });

  test("ya cortado de antemano, no se queda esperando", async () => {
    const corte = new AbortController();
    corte.abort();

    const pedir = vi.fn<typeof fetch>(async (_, opciones) => {
      if (opciones!.signal!.aborted) throw new DOMException("", "AbortError");
      return new Response("{}");
    });

    expect(await crearServicioHttp({ traer: pedir }).salir(corte.signal)).toEqual(SIN_RESPUESTA);
  });

  test("al contestar no queda reloj vivo", async () => {
    vi.useFakeTimers();

    await llamar("salir", contesta({ estado: "fuera" }));

    expect(vi.getTimerCount()).toBe(0);
  });
});
