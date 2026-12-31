/**
 * El modelo local (Ollama): una sola llamada a `/api/generate` con esquema cerrado, sin reintentos ni redirecciones, con
 * plazo propio y la respuesta acotada. No escribe en el registro: la duración va en la medida.
 * Adaptado de 002-2026-PROTECCION-INFANTIL/src/lib/ai/ollama-client.ts (commit 70632f845d4d94839df2b044ec24b36bf0fdeb95).
 */
import { exigirModeloAdmitido, exigirRangos, type ConfigIa } from "./config";
import type { Peticion, Proveedor, Respuesta } from "./contrato";
import { validarDireccion } from "./direccion";
import { ErrorIa, type CodigoFallo } from "./fallos";

/** Provisional: la salida es un JSON de cuatro campos cortos. */
export const NUM_PREDICT = 256;
/** Lo que la plantilla del modelo agrega alrededor de los textos. */
export const MARGEN_PLANTILLA = 64;
export const KEEP_ALIVE = "2m";
export const MAX_BYTES_RESPUESTA = 1_048_576;

export interface DependenciasLocal {
  readonly fetch?: typeof fetch;
  /** Reloj en milisegundos; por omisión, `performance.now`. */
  readonly ahora?: () => number;
  /** Por omisión, `process.env`. */
  readonly entorno?: Readonly<Record<string, string | undefined>>;
  /** Los argumentos de Node; por omisión, `process.execArgv`. */
  readonly argumentos?: readonly string[];
}

const ARGUMENTO_DE_PROXY = /(?:^|[\s"'])--use[-_]env[-_]proxy/;

/**
 * Con el proxy del entorno activo, `fetch` manda por HTTP_PROXY hasta lo dirigido a localhost y el texto saldría de la
 * red privada. Cubre la variable NODE_USE_ENV_PROXY y el argumento --use-env-proxy (también en NODE_OPTIONS), no un
 * despachador global cambiado por código.
 */
function exigirSinProxy({ entorno = process.env, argumentos = process.execArgv }: DependenciasLocal): void {
  const porArgumento = [...argumentos, entorno.NODE_OPTIONS ?? ""].some((a) => ARGUMENTO_DE_PROXY.test(a));
  if (entorno.NODE_USE_ENV_PROXY === "1" || porArgumento) throw new ErrorIa("PROXY_NO_PERMITIDO");
}

const bytesDe = (texto: string): number => Buffer.byteLength(texto, "utf8");

/**
 * No está documentado si Ollama recorta en silencio un prompt que no cabe, y un recorte podría comerse las
 * instrucciones. El dato lo escribe un tercero: se cuenta a un token por byte, que es su tope, para que nadie pueda
 * empujarlas fuera de la ventana. Lo nuestro (sistema y esquema) va a un token por cada dos bytes: es una estimación.
 */
function exigirQueQuepa({ sistema, dato, esquema }: Peticion, contexto: number): void {
  const propios = Math.ceil((bytesDe(sistema) + bytesDe(JSON.stringify(esquema))) / 2);
  if (bytesDe(dato) + propios + NUM_PREDICT + MARGEN_PLANTILLA > contexto) throw new ErrorIa("PETICION_MUY_LARGA");
}

function cuerpoDe({ sistema, dato, esquema }: Peticion, { modelo, contexto }: ConfigIa): string {
  return JSON.stringify({
    model: modelo,
    stream: false,
    keep_alive: KEEP_ALIVE,
    format: esquema,
    system: sistema,
    prompt: dato,
    options: { temperature: 0, seed: 42, num_ctx: contexto, num_predict: NUM_PREDICT },
  });
}

function codigoDeEstado(estado: number): CodigoFallo {
  if (estado === 404) return "MODELO_NO_ENCONTRADO";
  return estado >= 500 ? "ERROR_DEL_SERVIDOR" : "PEDIDO_RECHAZADO";
}

async function leerAcotado(respuesta: Response): Promise<string> {
  if (respuesta.body === null) return "";
  const lector = respuesta.body.getReader();
  const trozos: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await lector.read();
    if (done) return Buffer.concat(trozos).toString("utf8");
    total += value.byteLength;
    if (total > MAX_BYTES_RESPUESTA) {
      // Que falle cancelar no cambia lo que pasó.
      await lector.cancel().catch(() => {});
      throw new ErrorIa("RESPUESTA_DEMASIADO_GRANDE");
    }
    trozos.push(value);
  }
}

interface Senales {
  readonly deFuera: AbortSignal;
  readonly conPlazo: AbortSignal;
}

function codigoDeCorte({ deFuera, conPlazo }: Senales): CodigoFallo {
  if (deFuera.aborted) return "CANCELADA";
  return conPlazo.aborted ? "TIEMPO_AGOTADO" : "SIN_CONEXION";
}

/** La llamada y la lectura, las dos bajo la misma señal. Nada del error original sale de aquí. */
async function traer(pedir: typeof fetch, url: URL, body: string, senales: Senales): Promise<string> {
  try {
    const respuesta = await pedir(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body,
      // Nunca se sigue: un 3xx (o la respuesta opaca) cae abajo como pedido rechazado, que no se reintenta.
      redirect: "manual",
      signal: senales.conPlazo,
    });
    if (respuesta.ok) return await leerAcotado(respuesta);
    await respuesta.body?.cancel().catch(() => {});
    throw new ErrorIa(codigoDeEstado(respuesta.status));
  } catch (error) {
    if (error instanceof ErrorIa) throw error;
    throw new ErrorIa(codigoDeCorte(senales));
  }
}

function comoObjeto(texto: string): Readonly<Record<string, unknown>> {
  try {
    const valor: unknown = JSON.parse(texto);
    if (typeof valor === "object" && valor !== null) return valor as Record<string, unknown>;
  } catch {
    // El error de JSON cita el texto recibido: se descarta.
  }
  throw new ErrorIa("RESPUESTA_INVALIDA");
}

/** Segunda defensa: si lo contado llenó la ventana, pudo haber recorte. Sin las dos cifras no se supone nada. */
function llenoElContexto({ prompt_eval_count, eval_count }: Readonly<Record<string, unknown>>, contexto: number): boolean {
  return typeof prompt_eval_count === "number" && typeof eval_count === "number" && prompt_eval_count + eval_count >= contexto;
}

/** `response` y, si viene vacía, `thinking`: comportamiento observado en PI con algunos modelos. */
function leer(texto: string, contexto: number): Respuesta {
  const cuerpo = comoObjeto(texto);
  // No está comprobado que Ollama los envíe. Si vienen con valor, el modelo corrió en otra máquina.
  if (cuerpo.remote_host || cuerpo.remote_model) throw new ErrorIa("RESPUESTA_INVALIDA");
  const salidas = [cuerpo.response, cuerpo.thinking].filter((v): v is string => typeof v === "string");
  if (salidas.length === 0) throw new ErrorIa("RESPUESTA_INVALIDA");
  const terminada = cuerpo.done === true && cuerpo.done_reason === "stop" && !llenoElContexto(cuerpo, contexto);
  const salida = salidas.map((v) => v.trim()).find((v) => v !== "") ?? "";
  return Object.freeze({ terminada, texto: terminada ? salida : "" });
}

export function crearProveedorLocal(config: ConfigIa, dependencias: DependenciasLocal = {}): Proveedor {
  exigirSinProxy(dependencias);
  // Se copian y se validan otra vez: una configuración armada a mano, o cambiada después, tampoco saca el texto.
  const fija: ConfigIa = Object.freeze({ ...config });
  exigirModeloAdmitido(fija.modelo);
  exigirRangos(fija);
  const url = new URL("/api/generate", validarDireccion(fija.direccion.href));
  const pedirRed = dependencias.fetch ?? globalThis.fetch;
  const ahora = dependencias.ahora ?? (() => performance.now());

  return Object.freeze({
    nombre: "local",
    modelo: fija.modelo,
    costoMaximo(peticion: Peticion) {
      exigirQueQuepa(peticion, fija.contexto);
      return 0;
    },
    async pedir(peticion: Peticion, senal: AbortSignal) {
      exigirQueQuepa(peticion, fija.contexto);
      if (senal.aborted) throw new ErrorIa("CANCELADA");
      const conPlazo = AbortSignal.any([senal, AbortSignal.timeout(fija.plazoMs)]);
      const inicio = ahora();
      const texto = await traer(pedirRed, url, cuerpoDe(peticion, fija), { deFuera: senal, conPlazo });
      const medida = Object.freeze({ duracionMs: Math.max(0, Math.round(ahora() - inicio)), costo: 0 });
      return Object.freeze({ respuesta: leer(texto, fija.contexto), medida });
    },
  });
}
