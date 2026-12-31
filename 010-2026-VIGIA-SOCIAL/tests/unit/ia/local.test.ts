import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { inspect } from "node:util";
import { afterEach, describe, expect, it, vi } from "vitest";
import { configDesde, type ConfigIa } from "@/ia/config";
import type { Peticion } from "@/ia/contrato";
import { KEEP_ALIVE, MARGEN_PLANTILLA, MAX_BYTES_RESPUESTA, NUM_PREDICT, crearProveedorLocal } from "@/ia/local";

const peticion: Peticion = { sistema: "Instrucciones inventadas.", dato: '{"texto":"inventado"}', esquema: { type: "object" } };
const config = (cambios: Partial<ConfigIa> = {}): ConfigIa => ({ ...configDesde({}), ...cambios });
const sinSenal = () => new AbortController().signal;
const cuerpoOk = (cambios: Record<string, unknown> = {}) => ({ response: '{"x":1}', done: true, done_reason: "stop", ...cambios });
const json = (cuerpo: unknown, status = 200) => new Response(JSON.stringify(cuerpo), { status });
const conFetch = (fetch: typeof globalThis.fetch, cambios: Partial<ConfigIa> = {}) =>
  crearProveedorLocal(config(cambios), { fetch });
const que = (respuesta: () => Response) => vi.fn<typeof fetch>(async () => respuesta());

async function errorDe(promesa: Promise<unknown>): Promise<Error & { codigo?: string }> {
  return promesa.then(
    () => Promise.reject(new Error("no falló")),
    (error: Error) => error,
  );
}

/** Un fetch que no responde hasta que le abortan la señal. */
const colgado = vi.fn<typeof fetch>(
  (_url, init) =>
    new Promise((_resolver, rechazar) => {
      init?.signal?.addEventListener("abort", () => rechazar(new Error("abortado")), { once: true });
    }),
);

let servidor: Server | undefined;
async function efimero(atender: (pedido: IncomingMessage, respuesta: ServerResponse) => void): Promise<URL> {
  servidor = createServer(atender);
  await new Promise<void>((listo) => servidor!.listen(0, "127.0.0.1", listo));
  return new URL(`http://127.0.0.1:${(servidor.address() as AddressInfo).port}`);
}
afterEach(() => {
  servidor?.closeAllConnections();
  servidor?.close();
  servidor = undefined;
  colgado.mockClear();
});

describe("el pedido", () => {
  it("hace un solo POST a /api/generate con estas opciones", async () => {
    const fetch = que(() => json(cuerpoOk()));
    await conFetch(fetch).pedir(peticion, sinSenal());
    expect(fetch).toHaveBeenCalledTimes(1);
    const [url, init] = fetch.mock.calls[0]!;
    expect(String(url)).toBe("http://localhost:11435/api/generate");
    expect(init).toMatchObject({ method: "POST", redirect: "error", headers: { "content-type": "application/json" } });
    expect(KEEP_ALIVE).toBe("2m");
    expect(JSON.parse(String(init?.body))).toStrictEqual({
      model: "gemma2:27b",
      stream: false,
      keep_alive: "2m",
      format: { type: "object" },
      system: "Instrucciones inventadas.",
      prompt: '{"texto":"inventado"}',
      options: { temperature: 0, seed: 42, num_ctx: 4096, num_predict: 256 },
    });
  });

  it("es el proveedor local, con su modelo y costo cero", () => {
    const proveedor = crearProveedorLocal(config({ modelo: "ornith:9b" }));
    expect([proveedor.nombre, proveedor.modelo, proveedor.costoMaximo(peticion)]).toEqual(["local", "ornith:9b", 0]);
    expect(Object.isFrozen(proveedor)).toBe(true);
  });

  it("no se construye con una dirección de fuera, aunque la configuración venga armada a mano", () => {
    expect(() => crearProveedorLocal(config({ direccion: new URL("http://ejemplo.example") }))).toThrow(
      expect.objectContaining({ codigo: "DIRECCION_NO_PERMITIDA" }),
    );
  });

  it.each(["algo:cloud", "modelo-desconocido:1b"])("no se construye con %s, y no llama", (modelo) => {
    const fetch = que(() => json(cuerpoOk()));
    const armada = config({ modelo: modelo as ConfigIa["modelo"] });
    expect(() => crearProveedorLocal(armada, { fetch })).toThrow(
      expect.objectContaining({ codigo: "CONFIG_INVALIDA", message: "Fallo del modelo: CONFIG_INVALIDA (VIGIA_IA_MODELO)." }),
    );
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each(["algo:cloud", "modelo-desconocido:1b"])("desde el entorno, %s falla sin llamar", (modelo) => {
    const fetch = que(() => json(cuerpoOk()));
    expect(() => crearProveedorLocal(configDesde({ VIGIA_IA_MODELO: modelo }), { fetch })).toThrow(
      expect.objectContaining({ codigo: "CONFIG_INVALIDA" }),
    );
    expect(fetch).not.toHaveBeenCalled();
  });

  it("sin fetch inyectado usa el del sistema", async () => {
    const direccion = await efimero((_p, r) => r.end(JSON.stringify(cuerpoOk())));
    const { respuesta } = await crearProveedorLocal(config({ direccion })).pedir(peticion, sinSenal());
    expect(respuesta).toEqual({ terminada: true, texto: '{"x":1}' });
  });
});

describe("lo que cabe en el contexto", () => {
  const largo = (texto: string) => Buffer.byteLength(texto, "utf8");
  /** El dato a un token por byte; lo nuestro a la mitad; la salida y la plantilla aparte. */
  const cota = (p: Peticion) =>
    largo(p.dato) + Math.ceil((largo(p.sistema) + largo(JSON.stringify(p.esquema))) / 2) + 256 + 64;
  const impar: Peticion = { ...peticion, sistema: "abc", esquema: {} };

  it("las constantes de la cota", () => {
    expect([NUM_PREDICT, MARGEN_PLANTILLA]).toEqual([256, 64]);
  });

  it.each([peticion, impar])("justo en num_ctx pasa; un token más no llama", async (p) => {
    const fetch = que(() => json(cuerpoOk()));
    await conFetch(fetch, { contexto: cota(p) }).pedir(p, sinSenal());
    const error = await errorDe(conFetch(fetch, { contexto: cota(p) - 1 }).pedir(p, sinSenal()));
    expect(error.codigo).toBe("PETICION_MUY_LARGA");
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("costoMaximo usa la misma cota: justo pasa con costo cero; un token más lanza", () => {
    const fetch = que(() => json(cuerpoOk()));
    expect(conFetch(fetch, { contexto: cota(peticion) }).costoMaximo(peticion)).toBe(0);
    expect(() => conFetch(fetch, { contexto: cota(peticion) - 1 }).costoMaximo(peticion)).toThrow(
      expect.objectContaining({ codigo: "PETICION_MUY_LARGA" }),
    );
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each([
    ["el dato, en bytes y no en caracteres", { dato: "ñ".repeat(2000) }],
    ["el sistema, en bytes", { sistema: "ñ".repeat(4000) }],
    ["el esquema", { esquema: { description: "e".repeat(8000) } }],
  ])("cuenta %s", async (_caso, cambios) => {
    const fetch = que(() => json(cuerpoOk()));
    const error = await errorDe(conFetch(fetch).pedir({ ...peticion, ...cambios }, sinSenal()));
    expect(error.codigo).toBe("PETICION_MUY_LARGA");
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe("la respuesta", () => {
  const pedirCon = async (cuerpo: unknown) => (await conFetch(que(() => json(cuerpo))).pedir(peticion, sinSenal())).respuesta;

  it("mide la duración entera y el costo cero", async () => {
    const tiempos = [1000.2, 3500.9];
    const proveedor = crearProveedorLocal(config(), { fetch: que(() => json(cuerpoOk())), ahora: () => tiempos.shift()! });
    const { medida } = await proveedor.pedir(peticion, sinSenal());
    expect(medida).toStrictEqual({ duracionMs: 2501, costo: 0 });
  });

  it("toma response y, si viene vacía, thinking (observado en PI)", async () => {
    expect(await pedirCon(cuerpoOk({ thinking: "otro" }))).toEqual({ terminada: true, texto: '{"x":1}' });
    expect(await pedirCon(cuerpoOk({ response: "  ", thinking: ' {"y":2} ' }))).toEqual({ terminada: true, texto: '{"y":2}' });
    expect(await pedirCon(cuerpoOk({ response: undefined, thinking: "t" }))).toEqual({ terminada: true, texto: "t" });
    expect(await pedirCon(cuerpoOk({ response: "" }))).toEqual({ terminada: true, texto: "" });
  });

  it.each([
    { done_reason: "length" }, { done_reason: "load" }, { done_reason: undefined },
    { done: false }, { done: "true" }, { done: undefined },
  ])("%j no está terminada y no entrega texto", async (cambios) => {
    expect(await pedirCon(cuerpoOk(cambios))).toEqual({ terminada: false, texto: "" });
  });

  it.each([[4000, 96], [4096, 1], [5000, 10]])("con %i + %i tokens contados llenó el contexto: no terminada", async (p, e) => {
    const cuerpo = cuerpoOk({ prompt_eval_count: p, eval_count: e });
    expect(await pedirCon(cuerpo)).toEqual({ terminada: false, texto: "" });
  });

  it.each([
    { prompt_eval_count: 4000, eval_count: 95 },
    { prompt_eval_count: 9000 },
    { eval_count: 9000 },
    { prompt_eval_count: "4000", eval_count: 4000 },
    { prompt_eval_count: 4000, eval_count: null },
  ])("con %j no se inventa un corte", async (cambios) => {
    expect((await pedirCon(cuerpoOk(cambios))).terminada).toBe(true);
  });

  it.each([null, [], "hola", 7, {}, { response: 7, done: true }])("el cuerpo %j es inválido", async (cuerpo) => {
    const error = await errorDe(conFetch(que(() => json(cuerpo))).pedir(peticion, sinSenal()));
    expect(error.codigo).toBe("RESPUESTA_INVALIDA");
  });

  it.each(["esto SECRETO no es JSON", ""])("un cuerpo %j es inválido y no sale en el error", async (cuerpo) => {
    const error = await errorDe(conFetch(que(() => new Response(cuerpo))).pedir(peticion, sinSenal()));
    expect(error.codigo).toBe("RESPUESTA_INVALIDA");
    expect(inspect(error, { depth: 5 })).not.toContain("SECRETO");
    expect(error.cause).toBeUndefined();
  });

  it("una respuesta sin cuerpo es inválida", async () => {
    const error = await errorDe(conFetch(que(() => new Response(null))).pedir(peticion, sinSenal()));
    expect(error.codigo).toBe("RESPUESTA_INVALIDA");
  });

  it("corta al pasar el tope de bytes y cancela la lectura", { timeout: 2000 }, async () => {
    const cancelar = vi.fn();
    let trozos = 0;
    const enorme = () =>
      new Response(
        new ReadableStream({
          pull: (c) => (++trozos > 100 ? c.close() : c.enqueue(new Uint8Array(64 * 1024).fill(32))),
          cancel: cancelar,
        }),
      );
    const error = await errorDe(conFetch(que(enorme)).pedir(peticion, sinSenal()));
    expect(error.codigo).toBe("RESPUESTA_DEMASIADO_GRANDE");
    expect(cancelar).toHaveBeenCalled();
  });

  it("admite justo el tope de bytes", async () => {
    const base = JSON.stringify(cuerpoOk());
    const justo = base + " ".repeat(MAX_BYTES_RESPUESTA - base.length);
    const { respuesta } = await conFetch(que(() => new Response(justo))).pedir(peticion, sinSenal());
    expect(respuesta.terminada).toBe(true);
    const error = await errorDe(conFetch(que(() => new Response(`${justo} `))).pedir(peticion, sinSenal()));
    expect(error.codigo).toBe("RESPUESTA_DEMASIADO_GRANDE");
  });
});

describe("fallos de la llamada", () => {
  it.each([
    [404, "MODELO_NO_ENCONTRADO"], [400, "PEDIDO_RECHAZADO"], [429, "PEDIDO_RECHAZADO"],
    [500, "ERROR_DEL_SERVIDOR"], [503, "ERROR_DEL_SERVIDOR"],
  ])("estado %i da %s, sin el cuerpo de Ollama y sin reintentar", async (estado, codigo) => {
    const fetch = que(() => json({ error: "SECRETO del servidor" }, estado));
    const error = await errorDe(conFetch(fetch).pedir(peticion, sinSenal()));
    expect(error.codigo).toBe(codigo);
    expect(inspect(error, { depth: 5 })).not.toContain("SECRETO");
    expect(error.cause).toBeUndefined();
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("sin conexión: ni el mensaje ni la causa traen la dirección", async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(async () => {
      throw new TypeError("fetch failed", { cause: new Error("SECRETO http://localhost:11435") });
    });
    const error = await errorDe(conFetch(fetch).pedir(peticion, sinSenal()));
    expect(error.codigo).toBe("SIN_CONEXION");
    expect(inspect(error, { depth: 5 })).not.toContain("SECRETO");
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("no sigue una redirección", async () => {
    const direccion = await efimero((pedido, respuesta) => {
      if (pedido.url === "/api/generate") return void respuesta.writeHead(307, { location: "/otra" }).end();
      respuesta.end(JSON.stringify(cuerpoOk()));
    });
    const error = await errorDe(crearProveedorLocal(config({ direccion })).pedir(peticion, sinSenal()));
    expect(error.codigo).toBe("SIN_CONEXION");
  });

  it("vence su propio plazo", { timeout: 2000 }, async () => {
    const error = await errorDe(conFetch(colgado, { plazoMs: 20 }).pedir(peticion, sinSenal()));
    expect(error.codigo).toBe("TIEMPO_AGOTADO");
  });

  it("el plazo cubre también la lectura del cuerpo", { timeout: 2000 }, async () => {
    const direccion = await efimero((_p, r) => r.writeHead(200).write('{"response":'));
    const proveedor = crearProveedorLocal(config({ direccion, plazoMs: 50 }));
    expect((await errorDe(proveedor.pedir(peticion, sinSenal()))).codigo).toBe("TIEMPO_AGOTADO");
  });

  it("un corte a mitad del cuerpo es falta de conexión", async () => {
    const roto = () => new Response(new ReadableStream({ pull: (c) => c.error(new Error("SECRETO")) }));
    const error = await errorDe(conFetch(que(roto)).pedir(peticion, sinSenal()));
    expect(error.codigo).toBe("SIN_CONEXION");
    expect(inspect(error, { depth: 5 })).not.toContain("SECRETO");
  });

  it("la señal de fuera corta la llamada en curso", { timeout: 2000 }, async () => {
    const control = new AbortController();
    const promesa = errorDe(conFetch(colgado).pedir(peticion, control.signal));
    control.abort();
    expect((await promesa).codigo).toBe("TIEMPO_AGOTADO");
  });

  it("con la señal ya abortada no llama", async () => {
    const error = await errorDe(conFetch(colgado).pedir(peticion, AbortSignal.abort()));
    expect(error.codigo).toBe("TIEMPO_AGOTADO");
    expect(colgado).not.toHaveBeenCalled();
  });
});
