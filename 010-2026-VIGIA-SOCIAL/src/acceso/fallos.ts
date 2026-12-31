import "server-only";
import { leerEntorno } from "@/config/entorno";
import { anotarIntento } from "@/db/ingreso";
import { crearRegistro, type Registro } from "@/registro/log";
import type { MotivoDeRechazo } from "./webauthn";

/**
 * Fallos de acceso (§3.2 y §1.6): al registro solo van la operación y un motivo de lista cerrada, una línea por minuto
 * y motivo. Nunca el pedido, el reto, la llave ni el mensaje de un error. No bloquea nada.
 *
 * El fallo de una llave o un enlace que la base ya dijo que existe se anota además en ella: quien llama los entrega
 * como `conocido` solo entonces. Un fallo anónimo deja solo la línea.
 */
export type Motivo =
  | MotivoDeRechazo
  | "forma"
  | "origen"
  | "reto"
  | "enlace"
  | "llave"
  | "cupo"
  | "sin_respuesta"
  | "base"
  | "otro";

export type Fallo = Readonly<{ operacion: "registro" | "entrada"; motivo: Motivo }>;
/** Lo que el equipo presentó y puede existir en la base. Nunca se registra. */
export type Conocido = Readonly<{ credencial: Uint8Array } | { enlace: Uint8Array }>;
export type Anotar = (fallo: Fallo, conocido: Conocido) => Promise<unknown>;

/** La lista cerrada en ejecución; el tipo obliga a que esté completa. */
const MOTIVOS: Readonly<Record<Motivo, true>> = {
  configuracion: true,
  respuesta_no_valida: true,
  firma_no_valida: true,
  formato_no_admitido: true,
  origen_cruzado: true,
  identidad_no_coincide: true,
  contador: true,
  equipo_no_sirve: true,
  forma: true,
  origen: true,
  reto: true,
  enlace: true,
  llave: true,
  cupo: true,
  sin_respuesta: true,
  base: true,
  otro: true,
};
const MINUTO_MS = 60_000;

type Dependencias = Readonly<{ registro: Registro; ahora?: () => number; anotar?: Anotar }>;

export function crearRegistroDeFallos({ registro, ahora = () => performance.now(), anotar }: Dependencias) {
  /** A lo sumo una entrada por motivo de la lista: la memoria no crece con lo que llegue. */
  const ultimaLinea = new Map<Motivo, number>();

  function escribir(operacion: Fallo["operacion"], recibido: Motivo): void {
    const motivo = Object.hasOwn(MOTIVOS, recibido) ? recibido : "otro";
    const instante = ahora();
    const anterior = ultimaLinea.get(motivo);
    if (anterior !== undefined && instante - anterior < MINUTO_MS) return;
    ultimaLinea.set(motivo, instante);
    registro.warn("acceso: intento fallido", {
      operacion: operacion === "registro" ? "registro" : "entrada",
      motivo,
    });
  }

  /** Nunca lanza: un fallo al anotar no cambia la respuesta del intento. */
  return async function registrarFallo(fallo: Fallo, conocido?: Conocido, senal?: AbortSignal): Promise<void> {
    escribir(fallo.operacion, fallo.motivo);
    // Con el plazo de la operación vencido no se empieza otra escritura: queda la línea.
    if (!anotar || !conocido || senal?.aborted) return;
    try {
      await anotar(fallo, conocido);
    } catch {
      // Sin el mensaje: el de Prisma puede traer valores.
      escribir(fallo.operacion, "base");
    }
  };
}

const anotar: Anotar = async ({ operacion, motivo }, conocido) => {
  const desenlace = await anotarIntento(operacion, motivo, conocido);
  // Lanzar deja la línea de «base»; la respuesta del intento no cambia.
  if (desenlace.estado !== "hecho") throw new Error("no se anotó el intento");
};

export const registrarFallo = crearRegistroDeFallos({
  registro: crearRegistro({ nivel: leerEntorno(process.env).nivelLog }),
  anotar,
});
