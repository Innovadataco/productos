/**
 * Registro de 010: una línea JSON por evento. El destino es inyectable (por omisión, stdout).
 * Quien registra decide qué datos pasa: nunca secretos ni texto de terceros.
 */
import { NIVELES_LOG, type NivelLog } from "@/config/entorno";

type Datos = Readonly<Record<string, unknown>>;
type Anotar = (msg: string, datos?: Datos) => void;

export type Registro = Readonly<Record<NivelLog, Anotar>>;

export interface OpcionesRegistro {
  readonly nivel: NivelLog;
  readonly escribir?: (linea: string) => unknown;
}

/** Lo que JSON no sabe escribir. Se mira el valor original (`this`), antes de cualquier `toJSON`. */
function reemplazar(this: Record<string, unknown>, clave: string, valor: unknown): unknown {
  const original = this[clave];
  // Sin la pila: puede traer rutas del equipo y texto de terceros.
  if (original instanceof Error) return { name: original.name, message: original.message };
  return typeof valor === "bigint" ? valor.toString() : valor;
}

function serializar(base: Datos, datos: Datos): string {
  try {
    // Un `toJSON` en los datos sustituiría la línea entera: se descarta.
    const { toJSON: _descartado, ...propios } = datos;
    // `base` va también al final: los datos no pueden suplantar ts, nivel ni msg.
    return JSON.stringify({ ...base, ...propios, ...base }, reemplazar);
  } catch {
    // Circular u otro valor imposible: registrar nunca debe tumbar el proceso.
    return JSON.stringify({ ...base, datos: "no serializables" });
  }
}

export function crearRegistro({ nivel, escribir = (linea) => process.stdout.write(linea) }: OpcionesRegistro): Registro {
  const minimo = NIVELES_LOG.indexOf(nivel);
  const anotador = (propio: NivelLog): Anotar => (msg, datos = {}) => {
    if (NIVELES_LOG.indexOf(propio) < minimo) return;
    escribir(`${serializar({ ts: new Date().toISOString(), nivel: propio, msg }, datos)}\n`);
  };
  return Object.freeze({
    debug: anotador("debug"),
    info: anotador("info"),
    warn: anotador("warn"),
    error: anotador("error"),
  });
}
