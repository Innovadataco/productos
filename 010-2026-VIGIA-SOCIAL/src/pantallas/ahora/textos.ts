/** Todos los textos fijos de la pantalla «Ahora». Usted, español de Colombia. */
import type { AjusteIlegible, MotivoPausa, MotivoSinAnalizar, NivelAhora } from "../contrato/ahora";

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
/** Antepuesto a una frase que ya no se pudo confirmar. */
export const LO_ULTIMO = "Esto es lo último que supe.";
export const SIN_CONEXION = "Sin conexión.";
export const SIN_CONEXION_SIGO = "Sin conexión. Sigo intentando.";
const conArticulo = (hora: string) => `${/^0?1:/.test(hora) ? "la" : "las"} ${hora}`;
/** Provisional: lo confirma la Dirección. */
export const sinNoticiasDesde = (hora: string) => `Sin noticias desde ${conArticulo(hora)}`;
export const NOMBRE_DICE = "Lo que dice Vigía";
export const SALIR = "Salir";
export const SALIENDO = "Saliendo";
export const NO_SALIO = "No pude confirmar que la sesión se cerró. Toque «Salir» otra vez.";
export const SESION_CERRADA = "Su sesión se cerró.";
export const VOLVER_A_ENTRAR = "Volver a entrar";

/** Lectura y pendientes. Provisionales: los confirma la Dirección. Las horas llegan ya escritas en la zona del cliente. */
export const ATRASADA = "La lectura de X va atrasada";
export const PRIMERA_LECTURA = "Estoy leyendo X por primera vez";
export const SIN_CONECTAR = "Falta conectar su cuenta de X";
export const DESCONECTADA = "Su cuenta de X está desconectada";
export const MOTIVO_PAUSA: Readonly<Record<MotivoPausa, string>> = {
  x_no_responde: "X no responde",
  x_pide_esperar: "X pidió esperar",
  x_sin_permiso: "X quitó el permiso: hay que conectar la cuenta otra vez",
  x_sin_creditos: "Se acabaron los créditos de X",
  tope_de_gasto: "Llegué al tope de gasto en X",
  falta_configurar: "Falta completar la configuración de X",
};
/** No dicen cuál ajuste. */
export const AJUSTE_ILEGIBLE: Readonly<Record<AjusteIlegible, string>> = {
  con_valor_habitual:
    "Un ajuste de su cuenta no se puede leer. Vigía sigue funcionando con el valor habitual. Avise a IDC.",
  sin_analisis: "Un ajuste de su cuenta no se puede leer y Vigía no está analizando sus menciones. Avise a IDC.",
};
/** En cola es lo normal: no hay causa que contar. */
export const MOTIVO_SIN_ANALIZAR: Readonly<Record<MotivoSinAnalizar, string | null>> = {
  en_cola: null,
  modelo_no_responde: "El análisis no responde",
  falta_configurar: "Faltan por cargar sus nombres y temas",
};
/** «Las 15:21», pero «la 1:05». Una etiqueta que no empieza por la hora, como «ayer, 22:15», va sin artículo. */
export const respuestaDeLas = (etiqueta: string) => {
  if (!/^\d/.test(etiqueta)) return `Respuesta: ${etiqueta}`;
  return `Respuesta de ${conArticulo(etiqueta)}`;
};
export const ultimaLectura = (hora: string) => `Última lectura: ${hora}`;
export const enPausaHasta = (hora: string) => `En pausa hasta: ${hora}`;
/** Espacios que no se parten: la hora no queda sola en otro renglón. */
const enUnRenglon = (texto: string) => texto.replaceAll(" ", "\u00a0");
export const sinAnalizar = (cantidad: number, desde: string) =>
  cantidad === 1
    ? `Falta 1 mención por analizar. ${enUnRenglon(`Llegó: ${desde}`)}`
    : `Faltan ${cantidad} menciones por analizar. ${enUnRenglon(`La más vieja: ${desde}`)}`;
export const porRevisar = (cantidad: number) =>
  cantidad === 1 ? "1 mención espera la revisión de una persona" : `${cantidad} menciones esperan la revisión de una persona`;
export const vencidas = (cantidad: number) =>
  `${cantidad === 1 ? "1 mención se borró" : `${cantidad} menciones se borraron`} sin analizar o sin revisar en las últimas 24 horas`;
