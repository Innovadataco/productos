/**
 * Los fallos de la puerta del modelo, en lista cerrada. El mensaje sale solo del código y del nombre de la variable:
 * ni el texto, ni la respuesta, ni la dirección, ni el cuerpo del servidor pueden colarse por un error.
 */
import { ErrorMostrable } from "@/errores";

export const CODIGOS_FALLO = Object.freeze([
  "DIRECCION_NO_PERMITIDA", "CONFIG_INVALIDA", "PETICION_MUY_LARGA", "TIEMPO_AGOTADO", "CANCELADA", "SIN_CONEXION",
  "MODELO_NO_ENCONTRADO", "PEDIDO_RECHAZADO", "ERROR_DEL_SERVIDOR", "RESPUESTA_INVALIDA",
  "RESPUESTA_DEMASIADO_GRANDE", "MONTO_INVALIDO", "RESERVA_DESCONOCIDA",
  "PROXY_NO_PERMITIDO",
] as const);
export type CodigoFallo = (typeof CODIGOS_FALLO)[number];

/** Pasajeros: el mismo pedido puede salir bien más tarde. */
export const CODIGOS_REINTENTABLES: readonly CodigoFallo[] = Object.freeze([
  "TIEMPO_AGOTADO", "SIN_CONEXION", "ERROR_DEL_SERVIDOR",
]);

export const VARIABLES_IA = Object.freeze([
  "VIGIA_IA_PROVEEDOR", "VIGIA_IA_URL", "VIGIA_IA_MODELO", "VIGIA_IA_PLAZO_MS", "VIGIA_IA_CONTEXTO",
] as const);
export type VariableIa = (typeof VARIABLES_IA)[number];

export class ErrorIa extends ErrorMostrable {
  readonly codigo: CodigoFallo;

  constructor(codigo: CodigoFallo, variable?: VariableIa) {
    // Desde JS puede llegar cualquier cosa: no se repite.
    const propio = CODIGOS_FALLO.includes(codigo) ? codigo : "RESPUESTA_INVALIDA";
    const nombre = variable && VARIABLES_IA.includes(variable) ? ` (${variable})` : "";
    super(`Fallo del modelo: ${propio}${nombre}.`);
    this.name = "ErrorIa";
    this.codigo = propio;
  }
}
