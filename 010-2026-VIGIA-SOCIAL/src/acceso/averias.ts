import "server-only";
import { leerEntorno } from "@/config/entorno";
import { crearRegistro } from "@/registro/log";

/**
 * Lo que falla por dentro, para poder diagnosticarlo: dónde y un motivo que ya pasó por `motivoMostrable`. Nunca el
 * `message` de un error: `registro/log.ts` escribiría el que le pasen. Una línea por minuto y lugar.
 */
export type Lugar = "registro" | "entrada" | "sesion" | "purga" | "ahora" | "conexion_x" | "conexion_x_plazo";

const MINUTO_MS = 60_000;
const registro = crearRegistro({ nivel: leerEntorno(process.env).nivelLog });
const ultimaLinea = new Map<Lugar, number>();

export function registrarAveria(lugar: Lugar, motivo: string): void {
  const instante = performance.now();
  const anterior = ultimaLinea.get(lugar);
  if (anterior !== undefined && instante - anterior < MINUTO_MS) return;
  ultimaLinea.set(lugar, instante);
  registro.error("acceso: avería", { lugar, motivo });
}
