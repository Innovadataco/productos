/** Todos los textos fijos de la pantalla «Ahora». Usted, español de Colombia. */
import type { NivelAhora } from "../contrato/ahora";

export const TITULO = "Vigía Social";

export const ETIQUETA_NIVEL: Readonly<Record<NivelAhora, string>> = {
  calma: "En calma",
  alerta: "En alerta",
};

export const CARGANDO = "Estoy leyendo lo que dicen de usted.";
export const SIN_DATOS = "Todavía no tengo menciones para mostrarle.";
export const REVISANDO = "Estoy revisando su pregunta.";
export const ERROR_CARGAR = "No pude cargar la información.";
export const ERROR_PREGUNTAR = "No pude responder su pregunta.";
export const REINTENTAR = "Intentar otra vez";

export const citar = (texto: string) => `«${texto}»`;
export const ETIQUETA_CAMPO = "Pregúntele lo que quiera";
export const ENVIAR = "Enviar";
export const NOMBRE_BARRA = "Partes";
export const PARTE_AHORA = "Ahora";
export const ACTUALIZANDO = "Estoy actualizando la información.";
export const ERROR_ACTUALIZAR = "No pude actualizar la información.";
export const NOMBRE_DICE = "Lo que dice Vigía";
