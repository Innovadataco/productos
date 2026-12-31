import { spawn } from "node:child_process";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { fileURLToPath } from "node:url";
import { inspect } from "node:util";
import { afterEach, describe, expect, it, vi } from "vitest";
import { configDesde, type ConfigIa } from "@/ia/config";
import type { Peticion } from "@/ia/contrato";
import { KEEP_ALIVE, MARGEN_PLANTILLA, MAX_BYTES_RESPUESTA, NUM_PREDICT, crearProveedorLocal } from "@/ia/local";

const RAIZ = fileURLToPath(new URL("../../..", import.meta.url));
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
    expect(init).toMatchObject({ method: "POST", redirect: "manual", headers: { "content-type": "application/json" } });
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
  // El dato largo deja la cota por encima del contexto mínimo admitido.
  const larga: Peticion = { ...peticion, dato: "d".repeat(3000) };
  const impar: Peticion = { ...larga, sistema: "abc", esquema: {} };

  it("las constantes de la cota", () => {
    expect([NUM_PREDICT, MARGEN_PLANTILLA]).toEqual([256, 64]);
  });

  it.each([larga, impar])("justo en num_ctx pasa; un token más no llama", async (p) => {
    const fetch = que(() => json(cuerpoOk()));
    await conFetch(fetch, { contexto: cota(p) }).pedir(p, sinSenal());
    const error = await errorDe(conFetch(fetch, { contexto: cota(p) - 1 }).pedir(p, sinSenal()));
    expect(error.codigo).toBe("PETICION_MUY_LARGA");
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("costoMaximo usa la misma cota: justo pasa con costo cero; un token más lanza", () => {
    const fetch = que(() => json(cuerpoOk()));
    expect(conFetch(fetch, { contexto: cota(larga) }).costoMaximo(larga)).toBe(0);
    expect(() => conFetch(fetch, { contexto: cota(larga) - 1 }).costoMaximo(larga)).toThrow(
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

  it.each([301, 302, 303, 307, 308])("no sigue una redirección %i y no la da por pasajera", async (estado) => {
    const rutas: string[] = [];
    const direccion = await efimero((pedido, respuesta) => {
      rutas.push(pedido.url ?? "");
      if (pedido.url === "/api/generate") return void respuesta.writeHead(estado, { location: "/otra" }).end();
      respuesta.end(JSON.stringify(cuerpoOk()));
    });
    const error = await errorDe(crearProveedorLocal(config({ direccion })).pedir(peticion, sinSenal()));
    expect(error.codigo).toBe("PEDIDO_RECHAZADO");
    expect(rutas).toEqual(["/api/generate"]);
  });

  it("una redirección opaca también es un pedido rechazado", async () => {
    const opaca = { ok: false, status: 0, type: "opaqueredirect", body: null } as unknown as Response;
    const error = await errorDe(conFetch(que(() => opaca)).pedir(peticion, sinSenal()));
    expect(error.codigo).toBe("PEDIDO_RECHAZADO");
  });

  const sinPoderCancelar = () => new ReadableStream({ cancel: () => Promise.reject(new Error("SECRETO")) });

  it.each([[404, "MODELO_NO_ENCONTRADO"], [500, "ERROR_DEL_SERVIDOR"]] as const)(
    "si falla cancelar el cuerpo, el estado %i no se pierde",
    async (status, codigo) => {
      const fetch = que(() => new Response(sinPoderCancelar(), { status }));
      expect((await errorDe(conFetch(fetch).pedir(peticion, sinSenal()))).codigo).toBe(codigo);
    },
  );

  it("si falla cancelar la lectura, sigue siendo demasiado grande", async () => {
    const enorme = () =>
      new Response(
        new ReadableStream({
          pull: (c) => c.enqueue(new Uint8Array(MAX_BYTES_RESPUESTA + 1)),
          cancel: () => Promise.reject(new Error("SECRETO")),
        }),
      );
    const error = await errorDe(conFetch(que(enorme)).pedir(peticion, sinSenal()));
    expect(error.codigo).toBe("RESPUESTA_DEMASIADO_GRANDE");
  });

  it("vence su propio plazo", { timeout: 4000 }, async () => {
    const error = await errorDe(conFetch(colgado, { plazoMs: 1000 }).pedir(peticion, sinSenal()));
    expect(error.codigo).toBe("TIEMPO_AGOTADO");
  });

  it("el plazo cubre también la lectura del cuerpo", { timeout: 4000 }, async () => {
    const direccion = await efimero((_p, r) => r.writeHead(200).write('{"response":'));
    const proveedor = crearProveedorLocal(config({ direccion, plazoMs: 1000 }));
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
    expect((await promesa).codigo).toBe("CANCELADA");
  });

  it("con la señal ya abortada no llama", async () => {
    const error = await errorDe(conFetch(colgado).pedir(peticion, AbortSignal.abort()));
    expect(error.codigo).toBe("CANCELADA");
    expect(colgado).not.toHaveBeenCalled();
  });
});

describe("la configuración armada a mano", () => {
  it.each([
    ["contexto", Number.NaN], ["contexto", 2047], ["contexto", 8193], ["contexto", 4096.5], ["contexto", Infinity],
    ["plazoMs", Number.NaN], ["plazoMs", 999], ["plazoMs", 300_001],
  ])("no se construye con %s = %d", (campo, valor) => {
    expect(() => crearProveedorLocal(config({ [campo]: valor }))).toThrow(
      expect.objectContaining({ codigo: "CONFIG_INVALIDA" }),
    );
  });

  it("cambiar la configuración después de construir no cambia nada", async () => {
    const fetch = que(() => json(cuerpoOk()));
    const armada = { ...configDesde({}) } as { -readonly [K in keyof ConfigIa]: ConfigIa[K] };
    const proveedor = crearProveedorLocal(armada, { fetch });
    Object.assign(armada, { modelo: "algo:cloud", contexto: Number.NaN, plazoMs: Number.NaN });
    await proveedor.pedir(peticion, sinSenal());
    const cuerpo = JSON.parse(String(fetch.mock.calls[0]![1]?.body));
    expect(cuerpo).toMatchObject({ model: "gemma2:27b", options: { num_ctx: 4096 } });
    expect(proveedor.modelo).toBe("gemma2:27b");
    expect(() => proveedor.costoMaximo({ ...peticion, dato: "d".repeat(9000) })).toThrow(
      expect.objectContaining({ codigo: "PETICION_MUY_LARGA" }),
    );
  });
});

// Que Ollama envíe estos campos no está comprobado: si vienen con valor, el modelo corrió fuera y no se usa la salida.
describe("respuesta de un modelo remoto", () => {
  it.each(["remote_host", "remote_model"])("con %s con valor es inválida", async (campo) => {
    const fetch = que(() => json(cuerpoOk({ [campo]: "algo.example" })));
    expect((await errorDe(conFetch(fetch).pedir(peticion, sinSenal()))).codigo).toBe("RESPUESTA_INVALIDA");
  });

  it.each([undefined, null, ""])("con el campo en %j sigue sirviendo", async (vacio) => {
    const fetch = que(() => json(cuerpoOk({ remote_host: vacio, remote_model: vacio })));
    expect((await conFetch(fetch).pedir(peticion, sinSenal())).respuesta.terminada).toBe(true);
  });
});

describe("el proxy del entorno", () => {
  const construir = (entorno: Record<string, string>, argumentos: readonly string[] = []) => () =>
    crearProveedorLocal(config(), { entorno, argumentos });

  it.each([
    ["la variable", { NODE_USE_ENV_PROXY: "1" }, []],
    ["el argumento", {}, ["--use-env-proxy"]],
    ["NODE_OPTIONS", { NODE_OPTIONS: "--max-old-space-size=100 --use-env-proxy" }, []],
    ["NODE_OPTIONS con guion bajo", { NODE_OPTIONS: "--use_env_proxy" }, []],
  ])("se niega a construirse si lo activa %s", (_como, entorno, argumentos) => {
    expect(construir(entorno, argumentos)).toThrow(expect.objectContaining({ codigo: "PROXY_NO_PERMITIDO" }));
  });

  it("sin activarlo se construye, aunque haya HTTP_PROXY", () => {
    expect(construir({ HTTP_PROXY: "http://proxy.example", NODE_USE_ENV_PROXY: "0" }, ["--enable-source-maps"])).not.toThrow();
  });

  /** Corre en otro proceso de Node, con un proxy de verdad que cuenta las conexiones que le llegan. */
  async function conProxy(guion: string): Promise<{ conexiones: number; salida: string }> {
    let conexiones = 0;
    const proxy = createServer((_p, r) => r.end("{}"));
    proxy.on("connection", () => (conexiones += 1));
    proxy.on("connect", (_p, socket) => socket.end("HTTP/1.1 502 Bad Gateway\r\n\r\n"));
    await new Promise<void>((listo) => proxy.listen(0, "127.0.0.1", listo));
    const url = `http://127.0.0.1:${(proxy.address() as AddressInfo).port}`;
    const env = { NODE_ENV: "test" as const, PATH: process.env.PATH, NODE_USE_ENV_PROXY: "1", HTTP_PROXY: url, http_proxy: url };
    const hijo = spawn(process.execPath, ["--import", "tsx", "--input-type=module", "-e", guion], { cwd: RAIZ, env });
    let salida = "";
    hijo.stdout.on("data", (t) => (salida += t));
    // El aviso de Node sale por el otro canal: no se mezcla con el resultado.
    hijo.stderr.resume();
    await new Promise((listo) => hijo.on("close", listo));
    proxy.closeAllConnections();
    proxy.close();
    return { conexiones, salida };
  }

  it("control: un fetch directo en ese proceso sí llega al proxy", { timeout: 20_000 }, async () => {
    const { conexiones } = await conProxy('await fetch("http://localhost:18999/control").then((r) => r.text()).catch(() => {});');
    expect(conexiones).toBeGreaterThan(0);
  });

  it("el proveedor se niega y al proxy no le llega nada", { timeout: 20_000 }, async () => {
    const guion = `
      const { configDesde } = await import("./src/ia/config.ts");
      const { crearProveedorLocal } = await import("./src/ia/local.ts");
      try {
        const p = crearProveedorLocal(configDesde({}));
        await p.pedir({ sistema: "s", dato: "d", esquema: {} }, new AbortController().signal);
        console.log("CONSTRUIDO");
      } catch (e) {
        console.log(e.codigo);
      }`;
    const { conexiones, salida } = await conProxy(guion);
    expect(salida.trim()).toBe("PROXY_NO_PERMITIDO");
    expect(conexiones).toBe(0);
  });
});
