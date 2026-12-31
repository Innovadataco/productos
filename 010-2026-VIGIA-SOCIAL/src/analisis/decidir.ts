/**
 * Qué se hace con lo que devolvió el clasificador. Funciones puras. Un mensaje no frena la cola: el código de error no
 * dice de quién es la culpa, así que la mención en el aire paga siempre y la sonda solo decide si el ciclo sigue.
 */
import { proximoIntento } from "@/analisis/espera";
import type { MotivoAnalisis } from "@/analisis/motivos";
import type { MotivoDescarte, MotivoSinAnalizar, Resultado } from "@/clasificador/clasificador";
import type { Clasificacion } from "@/clasificador/etiquetas";
import type { CodigoFallo } from "@/ia/fallos";

export const MAXIMO_FALLOS_PROPIOS = 3;

export type Etiquetas = Readonly<Pick<Clasificacion, "postura" | "tema" | "gravedad">>;
export type CodigoDeSondeo = CodigoFallo | MotivoDescarte | "excepcion";
export type CodigoDeParada = CodigoFallo | "sin_saldo" | "contador";

export type Decision =
  | { readonly tipo: "guardar"; readonly etiquetas: Etiquetas }
  | { readonly tipo: "sondear"; readonly codigo: CodigoDeSondeo }
  | { readonly tipo: "revisar"; readonly motivo: MotivoAnalisis }
  | { readonly tipo: "sin_texto" }
  | { readonly tipo: "sin_contexto" }
  | { readonly tipo: "soltar" }
  | { readonly tipo: "detener"; readonly codigo: CodigoDeParada };

export type DesenlaceDeFallo = Readonly<{
  mencion:
    | { readonly estado: "pendiente"; readonly fallosPropios: number; readonly proximoEn: Date }
    | { readonly estado: "por_revisar"; readonly fallosPropios: number; readonly motivo: "falla_con_este_texto" };
  ciclo: "seguir" | "parar";
}>;

type Accion = "sondear" | "no_cabe" | "sin_texto" | "soltar" | "detener";

/** Por el tipo, un código nuevo no compila hasta que aquí se diga qué se hace con él. */
const ACCION: Readonly<Record<MotivoSinAnalizar, Accion>> = Object.freeze({
  TIEMPO_AGOTADO: "sondear",
  ERROR_DEL_SERVIDOR: "sondear",
  SIN_CONEXION: "sondear",
  PEDIDO_RECHAZADO: "sondear",
  RESPUESTA_INVALIDA: "sondear",
  RESPUESTA_DEMASIADO_GRANDE: "sondear",
  PETICION_MUY_LARGA: "no_cabe",
  SIN_TEXTO: "sin_texto",
  CANCELADA: "soltar",
  MODELO_NO_ENCONTRADO: "detener",
  CONFIG_INVALIDA: "detener",
  DIRECCION_NO_PERMITIDA: "detener",
  MONTO_INVALIDO: "detener",
  RESERVA_DESCONOCIDA: "detener",
});

const sondear = (codigo: CodigoDeSondeo): Decision => Object.freeze({ tipo: "sondear", codigo });
const detener = (codigo: CodigoDeParada): Decision => Object.freeze({ tipo: "detener", codigo });
const revisar = (motivo: MotivoAnalisis): Decision => Object.freeze({ tipo: "revisar", motivo });
const simple = (tipo: "sin_texto" | "sin_contexto" | "soltar"): Decision => Object.freeze({ tipo });

function porCodigo(codigo: MotivoSinAnalizar, conContexto: boolean): Decision {
  // «SIN_TEXTO» es el único motivo que no es un código de fallo, y no llega a sondear ni a detener.
  const accion = ACCION[codigo];
  if (accion === "sondear") return sondear(codigo as CodigoFallo);
  if (accion === "detener") return detener(codigo as CodigoFallo);
  if (accion === "no_cabe") return conContexto ? simple("sin_contexto") : revisar("muy_larga");
  return simple(accion);
}

/** Campo a campo: el resultado trae usuarios que no se guardan. Con órdenes escondidas no sale etiqueta alguna. */
function porClasificacion({ postura, tema, gravedad, ordenesEscondidas }: Clasificacion): Decision {
  if (ordenesEscondidas) return revisar("ordenes_escondidas");
  return Object.freeze({ tipo: "guardar", etiquetas: Object.freeze({ postura, tema, gravedad }) });
}

export function decidir(r: Resultado | "excepcion", conContexto: boolean): Decision {
  if (r === "excepcion") return sondear("excepcion");
  switch (r.estado) {
    case "clasificada":
      return porClasificacion(r.clasificacion);
    case "descartada":
      return sondear(r.motivo);
    case "sin_saldo":
      return detener("sin_saldo");
    case "sin_analizar":
      return porCodigo(r.motivo, conContexto);
  }
}

/** `fallosPropios` es el conteo antes de este fallo, que siempre se suma. */
export function trasSonda(modeloVivo: boolean, fallosPropios: number, ahora: Date): DesenlaceDeFallo {
  if (!Number.isInteger(fallosPropios) || fallosPropios < 0 || fallosPropios >= MAXIMO_FALLOS_PROPIOS) {
    throw new RangeError("El conteo de fallos va de 0 a 2.");
  }
  const total = fallosPropios + 1;
  const mencion: DesenlaceDeFallo["mencion"] =
    total >= MAXIMO_FALLOS_PROPIOS
      ? { estado: "por_revisar", fallosPropios: total, motivo: "falla_con_este_texto" }
      : { estado: "pendiente", fallosPropios: total, proximoEn: proximoIntento(total, ahora) };
  return Object.freeze({ mencion: Object.freeze(mencion), ciclo: modeloVivo ? "seguir" : "parar" });
}
