/**
 * `crearGeneradorNube`: la puerta nube con el cliente del SDK inyectado (un doble), sin red ni llave real.
 * - Apagada sin llave: PUERTA_APAGADA sin construir el cliente.
 * - La llamada exacta (cuerpo y opciones), y el `model` y el `usage` leídos.
 * - Los errores, traducidos sin rechazar nunca.
 * Sin control de gasto (D-032): no hay tope, lectura del gasto ni reserva (ver sin-gasto.candado y generador-sin-gasto).
 */
import { APIError, APIUserAbortError } from "@anthropic-ai/sdk";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PedidoGeneracion, ResultadoGeneracion } from "@/ia/generador";
import { CODIGOS_APAGADO_NUBE, LlaveNube, type ConfigNube } from "@/ia/nube/config";
import { crearGeneradorNube, type DependenciasNube } from "@/ia/nube/generador-nube";
import { MODELO_NUBE, armarCuerpoNube } from "@/ia/nube/peticion";
import { generarConPuertas } from "@/ia/puertas";
import { LIMITE_FICTICIO_MS } from "../apoyo/pedido.ficticio";
import { crearClienteDoble, type ConductaCliente } from "./apoyo/cliente-doble";
import { LLAVE_FICTICIA, MENSAJE_DEL_PROVEEDOR, SALIDA_FICTICIA, cuerpoErrorFicticio, mensajeFicticio, pedidoFicticio } from "./apoyo/datos.ficticio";
import { fetchProhibido } from "./apoyo/fetch-falso";

const LLAVE = LlaveNube.desdeTexto(LLAVE_FICTICIA) as LlaveNube;
const configLista = (): ConfigNube => ({ lista: true, llave: LLAVE });
const viva = (): AbortSignal => new AbortController().signal;

function armadoDe(pedido: PedidoGeneracion) {
  const armado = armarCuerpoNube(pedido);
  if (!armado.ok) throw new Error(armado.detalle);
  return armado;
}

interface Montaje {
  readonly generador: ReturnType<typeof crearGeneradorNube>;
  readonly doble: ReturnType<typeof crearClienteDoble>;
}

function montar(config: ConfigNube, conducta: ConductaCliente = () => Promise.resolve(mensajeFicticio()), extra: Partial<DependenciasNube> = {}): Montaje {
  const doble = crearClienteDoble(conducta);
  const generador = crearGeneradorNube(config, { crearCliente: doble.crearCliente, ...extra });
  return { generador, doble };
}

const generar = (m: Montaje, pedido: PedidoGeneracion = pedidoFicticio().pedido, senal: AbortSignal = viva()): Promise<ResultadoGeneracion> => m.generador.generar(pedido, senal);
const fallo = (motivo: string, detalle: string) => ({ ok: false, puerta: "nube", motivo, detalle });

beforeEach(() => {
  vi.stubGlobal("fetch", fetchProhibido());
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("apagada: sin intentar nada", () => {
  it.each(CODIGOS_APAGADO_NUBE.filter((c) => c !== "CLIENTE_NO_CONSTRUIDO"))("configuración no lista (%s) → PUERTA_APAGADA, sin cliente", async (detalle) => {
    const m = montar({ lista: false, detalle });
    expect(await generar(m)).toEqual(fallo("PUERTA_APAGADA", detalle));
    expect(m.doble.construcciones()).toHaveLength(0);
    expect(m.doble.llamadas()).toHaveLength(0);
  });

  it.each([
    ["una llave imitada", { lista: true, llave: { revelar: (): string => LLAVE_FICTICIA } }, "LLAVE_INVALIDA"],
    ["una configuración nula", null, "SIN_LLAVE"],
    ["un detalle que no es de la lista", { lista: false, detalle: "FICTICIA_ALFA" }, "SIN_LLAVE"],
  ])("%s → PUERTA_APAGADA · %s", async (_caso, config, detalle) => {
    const m = montar(config as unknown as ConfigNube);
    expect(await generar(m)).toEqual(fallo("PUERTA_APAGADA", detalle));
    expect(m.doble.construcciones()).toHaveLength(0);
  });

  it("si el SDK no se deja construir → PUERTA_APAGADA · CLIENTE_NO_CONSTRUIDO", async () => {
    const generador = crearGeneradorNube(configLista(), { crearCliente: () => { throw new Error(LLAVE_FICTICIA); } });
    const resultado = await generador.generar(pedidoFicticio().pedido, viva());
    expect(resultado).toEqual(fallo("PUERTA_APAGADA", "CLIENTE_NO_CONSTRUIDO"));
    expect(JSON.stringify(resultado)).not.toContain(LLAVE_FICTICIA);
  });

  it("el generador es de la puerta nube, congelado, con solo puerta y generar", () => {
    const { generador } = montar({ lista: false, detalle: "SIN_LLAVE" });
    expect(generador.puerta).toBe("nube");
    expect(Object.keys(generador).sort()).toEqual(["generar", "puerta"]);
    expect(Object.isFrozen(generador)).toBe(true);
    expect(JSON.stringify(montar(configLista()).generador)).toBe('{"puerta":"nube"}');
  });

  it("por generarConPuertas, sin llave: FALLO con PUERTA_APAGADA · SIN_LLAVE", async () => {
    const { paquete, pedido } = pedidoFicticio();
    const m = montar({ lista: false, detalle: "SIN_LLAVE" });
    expect(await generarConPuertas([m.generador], "nube", pedido, paquete)).toEqual({ estado: "FALLO", ok: false, fallos: [fallo("PUERTA_APAGADA", "SIN_LLAVE")] });
  });
});

describe("la llamada y la respuesta", () => {
  it("construye el cliente UNA vez, con la llave y el fetch base, y llama con el cuerpo armado y las opciones exactas", async () => {
    const fetchBase = vi.fn() as unknown as typeof fetch;
    const m = montar(configLista(), undefined, { fetch: fetchBase });
    const { pedido } = pedidoFicticio();
    const senal = viva();
    await m.generador.generar(pedido, senal);
    await m.generador.generar(pedido, senal);
    expect(m.doble.construcciones()).toHaveLength(1);
    const [construccion] = m.doble.construcciones();
    expect(LlaveNube.es(construccion?.llave)).toBe(true);
    expect(construccion?.llave.revelar()).toBe(LLAVE_FICTICIA);
    expect(construccion?.fetchBase).toBe(fetchBase);
    const [llamada] = m.doble.llamadas();
    expect(llamada?.cuerpo).toEqual(armadoDe(pedido).cuerpo);
    expect(llamada?.opciones).toEqual({ signal: senal, timeout: LIMITE_FICTICIO_MS, maxRetries: 0 });
    expect(llamada?.opciones.signal).toBe(senal);
  });

  it("sin fetch inyectado, el fetch base es el global", () => {
    const m = montar(configLista());
    expect(m.doble.construcciones()[0]?.fetchBase).toBe(globalThis.fetch);
  });

  it("el éxito trae la salida, el modelo, el model de la respuesta, los tokens de usage y la latencia del reloj", async () => {
    const tiempos = [1000, 1317];
    const m = montar(configLista(), () => Promise.resolve(mensajeFicticio({ model: "claude-opus-5-5-ficticio" })), { ahora: () => tiempos.shift() ?? 0 });
    expect(await generar(m)).toEqual({
      ok: true, puerta: "nube", salidaCruda: SALIDA_FICTICIA, modelo: MODELO_NUBE, modeloDigest: "claude-opus-5-5-ficticio", latenciaMs: 317, tokensEntrada: 5561, tokensSalida: 379,
    });
  });

  it("una respuesta que no es un Message → ERROR_PROVEEDOR · RESPUESTA_INVALIDA", async () => {
    const m = montar(configLista(), () => Promise.resolve("texto plano"));
    expect(await generar(m)).toEqual(fallo("ERROR_PROVEEDOR", "RESPUESTA_INVALIDA"));
  });
});

describe("la señal, antes de llamar", () => {
  it("con la señal ya abortada: TIEMPO_AGOTADO · ABORTADO, sin llamar", async () => {
    const m = montar(configLista());
    expect(await generar(m, pedidoFicticio().pedido, AbortSignal.abort())).toEqual(fallo("TIEMPO_AGOTADO", "ABORTADO"));
    expect(m.doble.llamadas()).toHaveLength(0);
  });
});

describe("una señal que no es AbortSignal (defecto del llamador)", () => {
  it("ERROR_PROVEEDOR · EXCEPCION_INTERNA, sin rechazar, y la fila sigue", async () => {
    const m = montar(configLista());
    expect(await m.generador.generar(pedidoFicticio().pedido, undefined as unknown as AbortSignal)).toEqual(fallo("ERROR_PROVEEDOR", "EXCEPCION_INTERNA"));
    expect(await generar(m)).toMatchObject({ ok: true });
  });
});

describe("un pedido que no debe salir: falla sin llamada", () => {
  const base = (): PedidoGeneracion => pedidoFicticio().pedido;
  it.each([
    ["PEDIDO_INVALIDO", (p: PedidoGeneracion) => ({ ...p, limiteMs: 0 })],
    ["VISTA_NO_CIEGA", (p: PedidoGeneracion) => ({ ...p, vista: { ...p.vista, hoy: "x" } })],
    ["ESQUEMA_NO_ADMITIDO", (p: PedidoGeneracion) => ({ ...p, esquemaSalida: { type: "object", properties: { frases: {} } } })],
  ])("%s", async (detalle, mutar) => {
    const m = montar(configLista());
    expect(await generar(m, mutar(base()) as unknown as PedidoGeneracion)).toEqual(fallo("ERROR_PROVEEDOR", detalle));
    expect(m.doble.llamadas()).toHaveLength(0);
  });
});

describe("los errores del cliente, sin rechazar nunca", () => {
  const deEstado = (estado: number, tipo: string): APIError => APIError.generate(estado, cuerpoErrorFicticio(tipo), undefined, new Headers());

  it.each([
    ["un 529 rechazado", () => Promise.reject(deEstado(529, "overloaded_error")), "MODELO_NO_DISPONIBLE", "SOBRECARGA"],
    ["un 401 rechazado", () => Promise.reject(deEstado(401, "authentication_error")), "ERROR_PROVEEDOR", "NO_AUTORIZADO"],
    ["un aborto", () => Promise.reject(new APIUserAbortError()), "TIEMPO_AGOTADO", "ABORTADO"],
    ["una excepción en la llamada misma", () => { throw new Error(`${MENSAJE_DEL_PROVEEDOR} ${LLAVE_FICTICIA}`); }, "ERROR_PROVEEDOR", "EXCEPCION_INTERNA"],
  ])("%s → %s · %s", async (_caso, conducta, motivo, detalle) => {
    const m = montar(configLista(), conducta);
    const resultado = await generar(m);
    expect(resultado).toEqual(fallo(motivo, detalle));
    expect(JSON.stringify(resultado)).not.toContain(LLAVE_FICTICIA);
    expect(JSON.stringify(resultado)).not.toContain("secreto");
  });
});
