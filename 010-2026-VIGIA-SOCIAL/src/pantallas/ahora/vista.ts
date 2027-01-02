/** Cálculo puro: del estado que llega a lo que se muestra. */
import type { DatosAhora, EstadoAhora, NivelAhora, OpcionAgente, RespuestaAhora } from "../contrato/ahora";
import type { EstadoEsfera } from "../esfera/tipos";
import { type Detalle, detallesDe } from "./detalles";
import * as textos from "./textos";

export interface Vista {
  readonly frase: string;
  /** Cambia solo cuando la frase es otra: con ella vuelve a entrar. */
  readonly claveFrase: string;
  readonly nivel: NivelAhora | null;
  readonly etiquetaNivel: string | null;
  readonly opciones: readonly OpcionAgente[];
  /** Cómo va la lectura y qué falta. */
  readonly detalles: readonly Detalle[];
  readonly respuesta: RespuestaAhora | null;
  /** Lo que pasa con la pregunta del usuario, aparte del mensaje actual. */
  readonly aviso: string | null;
  readonly pregunta: string | null;
  /** La frase se achica para hacer sitio a una pregunta o a un fallo. Actualizar de fondo no la cambia. */
  readonly compacto: boolean;
  readonly ocupado: boolean;
  readonly reintentar: boolean;
  readonly conDatos: boolean;
  readonly esfera: EstadoEsfera;
}

function sinDatos(frase: string, cambios: Partial<Vista> = {}): Vista {
  return {
    frase,
    claveFrase: `propio:${frase}`,
    nivel: null,
    etiquetaNivel: null,
    opciones: [],
    detalles: [],
    respuesta: null,
    aviso: null,
    pregunta: null,
    compacto: false,
    ocupado: false,
    reintentar: false,
    conDatos: false,
    esfera: "calma",
    ...cambios,
  };
}

/** Con tantos renglones debajo, la frase grande subiría hasta la esfera. */
const MUCHOS_DETALLES = 4;

function conMensaje({ mensaje, lectura, pendientes, ajuste }: DatosAhora, cambios: Partial<Vista> = {}): Vista {
  const detalles = detallesDe(lectura, pendientes, ajuste);
  return sinDatos(mensaje.texto, {
    claveFrase: `mensaje:${mensaje.id}`,
    nivel: mensaje.nivel,
    // Sin nivel no se pone ninguno por omisión: sería afirmar lo que no se sabe.
    etiquetaNivel: mensaje.nivel && textos.ETIQUETA_NIVEL[mensaje.nivel],
    opciones: mensaje.opciones,
    detalles,
    compacto: detalles.length >= MUCHOS_DETALLES,
    conDatos: true,
    esfera: mensaje.nivel ?? "calma",
    ...cambios,
  });
}

/** Con una respuesta a la vista, la frase se achica para que quepan las dos. */
const conRespuesta = (respuesta: RespuestaAhora | undefined): Partial<Vista> =>
  respuesta ? { respuesta, compacto: true } : {};

function conError(estado: Extract<EstadoAhora, { tipo: "error" }>): Vista {
  if (estado.operacion === "cargar") {
    if (!estado.datos) {
      return sinDatos(estado.sinConexion ? textos.SIN_CONEXION : textos.ERROR_CARGAR, {
        detalles: estado.desde ? [{ texto: textos.sinNoticiasDesde(estado.desde.etiqueta), motivo: true }] : [],
        reintentar: true,
      });
    }
    return conMensaje(estado.datos, {
      aviso: estado.sinConexion ? textos.SIN_CONEXION_SIGO : textos.ERROR_ACTUALIZAR,
      compacto: true,
      reintentar: true,
      respuesta: estado.respuesta ?? null,
    });
  }
  return conMensaje(estado.datos, {
    aviso: textos.ERROR_PREGUNTAR,
    compacto: true,
    pregunta: textos.citar(estado.pregunta.texto),
    reintentar: true,
  });
}

export function calcularVista(estado: EstadoAhora): Vista {
  switch (estado.tipo) {
    case "cargando":
      // Con lo último que se supo, la alerta no desaparece mientras se actualiza.
      if (estado.datos) {
        return conMensaje(estado.datos, { aviso: textos.ACTUALIZANDO, ...conRespuesta(estado.respuesta) });
      };
      return sinDatos(textos.CARGANDO, { ocupado: true, esfera: "pensando" });
    case "sin_datos":
      return sinDatos(textos.SIN_DATOS, { detalles: detallesDe(estado.lectura, undefined, estado.ajuste) });
    case "listo":
      return conMensaje(estado.datos, conRespuesta(estado.respuesta));
    case "pensando":
      return conMensaje(estado.datos, {
        aviso: textos.REVISANDO,
        compacto: true,
        pregunta: textos.citar(estado.pregunta.texto),
        ocupado: true,
        esfera: "pensando",
      });
    case "error":
      return conError(estado);
    default: {
      const imposible: never = estado;
      return imposible;
    }
  }
}

/** Lo que oye quien usa lector de pantalla: el nivel y, si algo pasa con su pregunta o ya tiene respuesta, eso; si no, el mensaje. */
export function anunciar({ etiquetaNivel, aviso, respuesta, frase }: Vista): string {
  return [etiquetaNivel, aviso ?? respuesta?.texto ?? frase].filter(Boolean).join(". ");
}
