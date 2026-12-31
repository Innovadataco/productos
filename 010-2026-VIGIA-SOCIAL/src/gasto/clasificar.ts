/** De un error de la lectura al evento de la pausa: puro. Quien llama vuelve a lanzar lo neutro y lo interno. */
import * as x from "@/x/errores";
import type { Evento } from "./pausa";

export interface DatosDelError {
  readonly ahora: Date;
  /** Espera cuando la cuenta de X no deja leer. */
  readonly esperaCuentaMin: number;
  /** Con cursor, un rechazo lo trata el recorrido (se tira el cursor) y no cuenta como falla. */
  readonly conCursor: boolean;
}

/** Todos piden que alguien revise la autorización. */
const SIN_AUTORIZACION = [
  x.ErrorXSinPermiso,
  x.ErrorXTokenNoAceptado,
  x.ErrorXAutorizacionCaducada,
  x.ErrorXAutorizacionRechazada,
  x.ErrorXPermisosIndebidos,
  x.ErrorXCanjeIncompleto,
  x.ErrorXRenovacionIncompleta,
  x.ErrorXResultadoIncierto,
];

const NEUTRO: Evento = Object.freeze({ tipo: "neutro" });

type MotivoFalla = Extract<Evento, { tipo: "falla" }>["motivo"];
type MotivoEspera = Extract<Evento, { tipo: "espera" }>["motivo"];

const falla = (motivo: MotivoFalla): Evento => Object.freeze({ tipo: "falla", motivo });
const espera = (motivo: MotivoEspera, hasta: Date): Evento => Object.freeze({ tipo: "espera", motivo, hasta });

export function validarEsperaCuenta(minutos: number): void {
  if (!Number.isInteger(minutos) || minutos <= 0) {
    throw new RangeError("La espera de la cuenta debe ser un entero mayor que cero");
  }
}

export function clasificar(error: unknown, d: DatosDelError): Evento {
  validarEsperaCuenta(d.esperaCuentaMin);
  const trasEsperar = () => new Date(d.ahora.getTime() + d.esperaCuentaMin * 60_000);
  // Lo que no es de X (la base, un fallo nuestro) puede llegar con la página ya pagada: cuenta para la pausa.
  if (!(error instanceof x.ErrorX)) return falla("interno");
  if (error instanceof x.ErrorXNoDisponible) return falla("caida");
  if (error instanceof x.ErrorXRespuestaInvalida) return falla("respuesta_invalida");
  if (error instanceof x.ErrorXPeticionRechazada) return d.conCursor ? NEUTRO : falla("rechazo");
  if (error instanceof x.ErrorXLimite) return espera("limite", error.volverEn);
  if (error instanceof x.ErrorXSinCreditos) return espera("sin_creditos", trasEsperar());
  if (SIN_AUTORIZACION.some((clase) => error instanceof clase)) return espera("sin_permiso", trasEsperar());
  return NEUTRO;
}
