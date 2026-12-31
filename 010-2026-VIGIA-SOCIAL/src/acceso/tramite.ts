import "server-only";
import { createHash } from "node:crypto";
import { leerConfiguracionDeAcceso } from "@/config/acceso";
import { leerDuracionDeSesion, type DuracionDeSesion } from "@/config/entorno";
import { motivoMostrable } from "@/errores";
import { registrarAveria } from "./averias";
import type { ConCupo } from "./cupo";
import { registrarFallo, type Fallo } from "./fallos";
import { origenPermitido } from "./origen";
import type { PedidoDePost } from "./pedido";
import { NO_DISPONIBLE, OCUPADO, ORIGEN_NO_PERMITIDO, PEDIDO_INVALIDO, type Rechazado } from "./rechazos";
import type { Resultado } from "./resultado";
import type { ConfiguracionDeWebauthn } from "./webauthn";

/**
 * El orden común del registro y la entrada: configuración (503), origen (403), forma del cuerpo (400), cupo (429) y
 * solo después la operación, que es la que toca la base. Nada sale como excepción.
 */
export type Entorno = Readonly<{ webauthn: ConfiguracionDeWebauthn; duracion: DuracionDeSesion }>;

/** `null` sin configuración completa y válida. */
export function entornoDeAcceso(env: Record<string, string | undefined> = process.env): Entorno | null {
  try {
    const configuracion = leerConfiguracionDeAcceso(env);
    if (configuracion.estado !== "lista") return null;
    const { rpId, origen } = configuracion;
    return Object.freeze({ webauthn: Object.freeze({ rpId, origen }), duracion: leerDuracionDeSesion(env) });
  } catch {
    return null;
  }
}

/** Lo que se guarda al gastar el reto: su SHA-256, como la del enlace y la de la sesión. */
export function huellaDeReto(reto: Uint8Array): Buffer {
  return createHash("sha256").update(reto).digest();
}

type Tramite<P, C> = Readonly<{
  operacion: Fallo["operacion"];
  leer: (cuerpo: unknown) => P | null;
  /** Sin cupo solo lo que no toca la base. */
  cupo?: ConCupo;
  /** `senal` se activa al vencer el plazo de la operación. */
  hacer: (pedido: P, entorno: Entorno, senal: AbortSignal) => Promise<Resultado<C>>;
}>;

export async function tramitar<P, C>(
  recibido: PedidoDePost,
  { operacion, leer, cupo, hacer }: Tramite<P, C>,
): Promise<Resultado<C>> {
  const rechazar = async (motivo: Fallo["motivo"], respuesta: Rechazado): Promise<Rechazado> => {
    await registrarFallo({ operacion, motivo });
    return respuesta;
  };
  try {
    const entorno = entornoDeAcceso();
    if (!entorno) return await rechazar("configuracion", NO_DISPONIBLE);
    if (!origenPermitido(recibido.origen)) return await rechazar("origen", ORIGEN_NO_PERMITIDO);
    const pedido = leer(recibido.cuerpo);
    if (pedido === null) return await rechazar("forma", PEDIDO_INVALIDO);
    if (!cupo) return await hacer(pedido, entorno, new AbortController().signal);
    const turno = await cupo((senal) => hacer(pedido, entorno, senal));
    if (turno.estado === "ocupado") return await rechazar("cupo", OCUPADO);
    if (turno.estado === "sin_respuesta") return await rechazar("sin_respuesta", NO_DISPONIBLE);
    return turno.valor;
  } catch (error) {
    registrarAveria(operacion, motivoMostrable(error));
    return rechazar("otro", NO_DISPONIBLE);
  }
}

/** La base falló o respondió otra cosa: 503, porque no se sabe qué alcanzó a hacer. */
export async function sinBase(operacion: Fallo["operacion"], motivo: string): Promise<Rechazado> {
  registrarAveria(operacion, motivo);
  await registrarFallo({ operacion, motivo: "base" });
  return NO_DISPONIBLE;
}
