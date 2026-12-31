/**
 * La configuración del modelo, desde el entorno que se le pase. Una variable vacía cuenta como ausente; una mal formada
 * falla con su nombre y sin repetir el valor.
 * Adaptado de 002-2026-PROTECCION-INFANTIL/src/lib/ai/{ollama-config,defaults}.ts
 * (commit 70632f845d4d94839df2b044ec24b36bf0fdeb95). La dirección y el plazo por omisión son los de allí.
 */
import { validarDireccion } from "./direccion";
import { ErrorIa, type VariableIa } from "./fallos";

/** A propósito no es configurable, aunque el resto lo sea: agregar un modelo es un cambio de código revisado. */
export const MODELOS_ADMITIDOS = Object.freeze(["gemma2:27b", "ornith:9b"] as const);
export type ModeloAdmitido = (typeof MODELOS_ADMITIDOS)[number];

export interface ConfigIa {
  readonly proveedor: "local";
  readonly direccion: URL;
  readonly modelo: ModeloAdmitido;
  readonly plazoMs: number;
  /** Tokens de la ventana del modelo (`num_ctx`). */
  readonly contexto: number;
}

type Entorno = Readonly<Record<string, string | undefined>>;

const DIRECCION_POR_OMISION = "http://localhost:11435";
const MODELO_POR_OMISION: ModeloAdmitido = "gemma2:27b";
/** El transporte no trae un tope propio: este es el único plazo, y cinco minutos sobran para una sola respuesta. */
const PLAZO_MS = Object.freeze({ omision: 60_000, minimo: 1_000, maximo: 300_000 });
/** El tope es bajo porque el equipo tiene la memoria limitada. */
const CONTEXTO = Object.freeze({ omision: 4_096, minimo: 2_048, maximo: 8_192 });

/**
 * Un Ollama local puede ejecutar modelos de su nube (docs.ollama.com/cloud y /faq), y entonces el texto saldría del
 * equipo aunque la dirección sea local. Las páginas no documentan cómo se reconoce el nombre: esto es una defensa por
 * nombre, detrás de la lista y sin depender de ella. La firme es apagarlo en el servidor con `OLLAMA_NO_CLOUD=1`.
 */
const DE_LA_NUBE = /cloud(:latest)?$/i;

export function rechazarModeloDeNube(modelo: string): void {
  if (DE_LA_NUBE.test(modelo)) throw new ErrorIa("CONFIG_INVALIDA", "VIGIA_IA_MODELO");
}

export function exigirModeloAdmitido(modelo: string): ModeloAdmitido {
  const admitido = MODELOS_ADMITIDOS.find((uno) => uno === modelo);
  if (admitido === undefined) throw new ErrorIa("CONFIG_INVALIDA", "VIGIA_IA_MODELO");
  rechazarModeloDeNube(admitido);
  return admitido;
}

const valorDe = (entorno: Entorno, variable: VariableIa): string | undefined => entorno[variable] || undefined;

function entero(entorno: Entorno, variable: VariableIa, limites: typeof PLAZO_MS | typeof CONTEXTO): number {
  const texto = valorDe(entorno, variable);
  if (texto === undefined) return limites.omision;
  return enRango(/^[0-9]+$/.test(texto) ? Number(texto) : Number.NaN, variable, limites);
}

function enRango(numero: number, variable: VariableIa, { minimo, maximo }: typeof PLAZO_MS | typeof CONTEXTO): number {
  if (!(Number.isInteger(numero) && numero >= minimo && numero <= maximo)) {
    throw new ErrorIa("CONFIG_INVALIDA", variable);
  }
  return numero;
}

/** Para una configuración que no salió de `configDesde`: los mismos límites. */
export function exigirRangos({ plazoMs, contexto }: Pick<ConfigIa, "plazoMs" | "contexto">): void {
  enRango(plazoMs, "VIGIA_IA_PLAZO_MS", PLAZO_MS);
  enRango(contexto, "VIGIA_IA_CONTEXTO", CONTEXTO);
}

function direccionDe(entorno: Entorno): URL {
  try {
    return validarDireccion(valorDe(entorno, "VIGIA_IA_URL") ?? DIRECCION_POR_OMISION);
  } catch {
    throw new ErrorIa("DIRECCION_NO_PERMITIDA", "VIGIA_IA_URL");
  }
}

export function configDesde(entorno: Entorno): ConfigIa {
  if ((valorDe(entorno, "VIGIA_IA_PROVEEDOR") ?? "local") !== "local") {
    throw new ErrorIa("CONFIG_INVALIDA", "VIGIA_IA_PROVEEDOR");
  }
  const modelo = exigirModeloAdmitido(valorDe(entorno, "VIGIA_IA_MODELO") ?? MODELO_POR_OMISION);
  return Object.freeze({
    proveedor: "local",
    direccion: direccionDe(entorno),
    modelo,
    plazoMs: entero(entorno, "VIGIA_IA_PLAZO_MS", PLAZO_MS),
    contexto: entero(entorno, "VIGIA_IA_CONTEXTO", CONTEXTO),
  });
}
