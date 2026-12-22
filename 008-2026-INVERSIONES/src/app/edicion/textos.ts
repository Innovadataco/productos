/**
 * Los textos del área de edición (fase B, PR-B), en un solo lugar y con pruebas (tests/unit/edicion/textos.test.ts):
 * cada código del dominio del plan y del borde con su mensaje (la prueba los lee del código), las etiquetas de los
 * campos, los avisos de cada estado y el pie. Para el dueño, sin comandos. El sistema registra lo que el dueño decide
 * y no recomienda comprar ni vender. Puro: lo importan el servidor y los formularios de cliente.
 */
import type { AccionPlan, CondicionRegla } from "@prisma/client";
import { textoAccionRegla, textoCondicion } from "../_plan/textos";
import type { CampoConError } from "./tipos";

export { fecha } from "../tablero/formato";

/** /edicion · el índice de la configuración (frente menu-configuracion): cada entrada con su línea de para qué sirve. */
export const TEXTOS_CONFIGURACION = {
  TITULO: "Configuración",
  ENTRADAS: [
    { clave: "ia", texto: "Configuración de la IA", href: "/edicion/ia", para: "Qué modelo usa cada tarea de la IA, local o en la nube, y el tope mensual de gasto de la nube." },
    { clave: "tarifas", texto: "Tarifas de comisión", href: "/edicion/tarifas", para: "La tarifa real de cada casa de bolsa, por lado, que usa el simulador «¿Y si…?» de Operar." },
    { clave: "alertas", texto: "Alertas", href: "/edicion/alertas", para: "Cuándo avisa el sistema: los umbrales de cada alerta (cerca del nivel, movimiento del día, caída del portafolio, dato viejo y fecha ex) y cuáles están encendidas." },
    { clave: "senales", texto: "Señales del simulador", href: "/edicion/senales", para: "Cuándo avisan las señales del simulador de Operar: los umbrales del dividendo, de la comisión, de la historia del precio y de las puntas. Cada cambio es una versión nueva y la anterior queda en la historia." },
    { clave: "decretos", texto: "Decretos de dividendos", href: "/edicion/decretos", para: "Los decretos de dividendo por especie, con sus cuotas, la referencia oficial y el historial de cada versión; anular una cuota exige su nota." },
    { clave: "mi-plan", texto: "Mi plan", href: "/mi-plan", para: "El plan en sus palabras: una fila por especie con lo que está permitido y hasta cuándo, y las reglas generales. Nada se guarda hasta que usted pulse «Guardar»; cada guardado es una versión nueva y la anterior queda en la historia." },
  ],
} as const;

export const PIE_EDICION =
  "El sistema registra lo que usted decide; no recomienda comprar ni vender. Nada se edita ni se borra: un cambio es una versión nueva o una corrección, y lo anterior queda en la historia.";

export const MENSAJES: Readonly<Record<string, string>> = {
  // Del borde (lectura del formulario)
  FORMATO_INVALIDO: "El formulario llegó incompleto o con un dato que no se puede leer. Vuelva a cargar la página.",
  ID_INVALIDO: "Elija una opción de la lista.",
  NIVEL_NO_RECONOCIDO: "Escríbalo como en la ficha: 1.234,5 (millones con M: 7,3 M).",
  CANTIDAD_NO_RECONOCIDA: "Escriba un número entero de acciones, sin decimales: 3.172.",
  REGLAS_DEMASIADAS: "Son demasiadas reglas para una sola versión.",
  ORDEN_CON_CORRECCION: "Una corrección no lleva orden: las órdenes de la decisión anterior pasan solas a la corrección.",
  // De las validaciones del dominio (las mismas del importador)
  DATOS_INVALIDOS: "Revise los datos marcados.",
  VACIO: "Falta este dato.",
  DEMASIADO_LARGO: "Es demasiado largo: hasta 2.000 caracteres.",
  FECHA_INVALIDA: "No es una fecha válida.",
  FECHA_FUTURA: "Una decisión ya ocurrió: su fecha es hoy o antes.",
  VIGENCIA_DEMASIADO_LEJANA: "La fecha está a más de un año: revísela (la vigencia no puede retroceder después).",
  SIN_REGLAS: "La versión necesita al menos una regla.",
  CONDICION_INVALIDA: "Elija una condición de la lista.",
  ACCION_INVALIDA: "Elija una acción de la lista.",
  NIVEL_FALTA: "Esta condición necesita un nivel.",
  PROHIBICION_CON_CONDICION: "«No comprar», «no vender» y «no tocar» rigen siempre: la condición debe ser «Sin condición».",
  NIVEL_SOBRA: "Esta condición no lleva nivel: déjelo vacío.",
  NIVEL_INVALIDO: "El nivel debe ser mayor que cero, con hasta 14 enteros y 6 decimales.",
  CANTIDAD_INVALIDA: "La cantidad debe ser mayor que cero y no tan grande.",
  CANTIDAD_FALTA: "«No actuar» se mide sobre una cantidad: escríbala.",
  PLAZO_ANTES_DE_LA_VIGENCIA: "El plazo es anterior a la fecha desde la que rige la versión.",
  EXCEPCION_SIN_REGLA: "Una excepción cita la regla de la que se aparta.",
  // De la base y de la cadena
  AUTOR_NO_AUTORIZADO: "Solo el dueño puede guardar cambios.",
  INSTRUMENTO_INEXISTENTE: "Esa especie no está registrada.",
  SIN_PLAN: "No hay una versión del plan vigente en esa fecha.",
  REGLA_INEXISTENTE: "Esa regla no existe.",
  REGLA_DE_OTRA_VERSION: "Esa regla no es de la versión del plan vigente en la fecha de la decisión.",
  REGLA_DE_OTRA_ESPECIE: "Esa regla es de otra especie.",
  ACCION_DISTINTA_SIN_EXCEPCION: "La decisión se aparta de la acción de la regla: márquela como excepción o cite otra regla.",
  DECISION_INEXISTENTE: "Esa decisión no existe.",
  DECISION_REEMPLAZADA: "Esa decisión ya se corrigió: use la corrección.",
  DECISION_YA_REEMPLAZADA: "Esa decisión ya se corrigió mientras editaba. Vuelva a cargar la página.",
  ORDEN_INEXISTENTE: "Esa orden no existe.",
  ORDEN_NO_APROBADA: "Esa orden no quedó aprobada en Trii.",
  NO_ACTUAR_SIN_ORDEN: "«No actuar» no lleva orden.",
  ESPECIE_DISTINTA: "La orden es de otra especie.",
  LADO_DISTINTO: "La orden no es del lado de la decisión (compra o venta).",
  ORDEN_ANTERIOR_A_LA_DECISION: "La orden es anterior a la decisión.",
  ORDEN_YA_ENLAZADA: "Esa orden ya tiene su decisión registrada.",
  YA_ENLAZADA_A_ESA_DECISION: "Esa orden ya está enlazada a esta decisión.",
  ENLACE_YA_REEMPLAZADO: "Ese enlace cambió mientras editaba. Vuelva a cargar la página.",
  PLAN_CAMBIO: "Mientras editaba se guardó otra versión del plan. Vuelva a cargar la página para partir de ella.",
  PLAN_PROGRAMADO: "Hay una versión del plan programada que todavía no rige: «Mi plan» no guarda hasta su fecha. Para cambiarla use el editor técnico del plan.",
  CONDICIONAL_FUERA_DE_FILA: "Esta acción tiene reglas que una fila no puede mostrar y que chocarían con su «No» o su «solo si». Esas reglas solo se editan en el editor técnico del plan.",
  ESPECIE_SOLO_TECNICO: "Esta acción tiene reglas que solo se editan en el editor técnico del plan: «Mi plan» no la guarda.",
  ESPECIE_REPETIDA: "Esa especie está repetida en el pedido: cada fila debe ser de una especie distinta. Vuelva a cargar la página.",
  PLAN_SIN_NINGUNA: "Con esto el plan entero quedaría sin ninguna regla, y una versión necesita al menos una. Elija «No», «solo si» o escriba una nota para poder guardar.",
  FILA_POR_DEFINIR: "Esta parte quedó «por definir»: elija Sí o No, o la fecha, antes de guardar.",
  VIGENCIA_RETROCEDE: "La fecha es anterior a la de la última versión: la vigencia no retrocede.",
  // De la conexión
  SESION_VENCIDA: "La sesión venció. Ingrese de nuevo.",
  DEMASIADAS: "Demasiadas solicitudes. Espere un momento e intente de nuevo.",
  ORDEN_SIN_ELEGIR: "Elija la orden de Trii que ejecutó esta decisión.",
  SIN_ORDENES_POSIBLES: "No hay órdenes de Trii que quepan en esta decisión: aprobadas, sin decisión, de la misma especie y lado, y no anteriores a ella.",
  DESCONOCIDO: "No se pudo guardar. Intente de nuevo.",
  // /edicion/alertas
  FUERA_DE_RANGO: "Está fuera del rango permitido (mire la ayuda del campo).",
  DEBE_SER_ENTERO: "Escriba un número entero, sin decimales.",
  DECIMALES_DE_MAS: "Escriba hasta 2 decimales.",
  AUTOR_INEXISTENTE: "Solo el dueño puede guardar cambios.",
  UMBRAL_CAMBIO: "Mientras editaba se guardó otra versión. Vuelva a cargar la página.",
  // /edicion/decretos (las reglas son las del CSV de decretos: src/datos-oficiales/decretos/filas.ts)
  NUMERO_FORMATO: "Escriba el valor como en la ficha: 44 o 1.234,5 (hasta 6 decimales).",
  NUMERO_PRECISION: "El valor admite hasta 6 decimales.",
  NUMERO_RANGO: "El valor es demasiado grande.",
  VALOR_NO_POSITIVO: "El valor debe ser mayor que cero.",
  FECHA_FORMATO: "Elija la fecha en el calendario.",
  FECHA_ANUNCIO_FUTURA: "El anuncio ya ocurrió: su fecha es hoy o antes.",
  FECHAS_INCOHERENTES: "Deben cumplirse anuncio, fecha ex y fecha de pago, en ese orden o iguales.",
  MONEDA_NO_ADMITIDA: "Solo se registran decretos en pesos (COP) o en dólares (USD).",
  FORMA_NO_ADMITIDA: "Solo se registran decretos en dinero.",
  ANULADA_FORMATO: "Ese dato de la anulación no se puede leer. Vuelva a cargar la página.",
  REFERENCIA_NO_OFICIAL: "Use una página (https) de la SFC, de la BVC o del emisor de la especie, o el radicado de la SFC como sfc:radicado.",
  REFERENCIA_FUERA_DEL_EMISOR: "La referencia no es una página de la SFC, de la BVC ni del emisor de esta especie. Use una página del emisor de la especie o una de la SFC o la BVC.",
  EMISOR_SIN_DOMINIO: "El dominio del emisor de esta especie falta o no es válido: use una página de la SFC o de la BVC, o el radicado sfc:radicado.",
  NOTA_LARGA: "La nota admite hasta 500 caracteres.",
  NOTA_OBLIGATORIA: "Anular una cuota exige una nota que explique por qué.",
  NOTA_SOLO_ANULADA: "Solo la anulación de una cuota lleva su propia nota.",
  NEMOTECNICO_FORMATO: "Elija una especie de la lista.",
  TIPO_DESCONOCIDO: "Elija ordinario o extraordinario.",
  CUOTA_FORMATO: "La cuota es un número de 1 a 12.",
  CUOTA_RANGO: "La cuota va de 1 a 12.",
  CUOTAS_VACIAS: "Agregue al menos una cuota.",
  CUOTAS_DEMASIADAS: "Un decreto lleva hasta 12 cuotas.",
  DECRETO_REPETIDO: "Esa cuota está repetida.",
  ESPECIE_NO_REGISTRADA: "Esa especie no es una acción registrada.",
  ESPECIE_AMBIGUA: "Ese nombre corresponde a dos especies distintas: no se puede elegir.",
  ANULACION_SIN_DECRETO: "No hay un decreto registrado de esa cuota que anular.",
  MONEDA_MEZCLADA: "Las cuotas de un mismo decreto van todas en la misma moneda: otras cuotas ya guardadas están en otra. Cambie la moneda de todas.",
  CONFLICTO_CONCURRENTE: "Mientras editaba se guardó otra versión de este decreto. Vuelva a cargar la página.",
  CLAVE_OCUPADA: "Esa versión del decreto quedó bloqueada por un registro que no corresponde: no se puede guardar desde aquí.",
  CADENA_ROTA: "Las versiones guardadas de este decreto no son consistentes: no se puede guardar desde aquí.",
  ESPECIE_SIN_ELEGIR: "Elija la especie.",
  CUOTA_SIN_ELEGIR: "Elija la cuota que va a anular.",
};

export const ETIQUETAS_CAMPO: Readonly<Record<string, string>> = {
  // Las de /edicion/alertas (iguales a ETIQUETAS_ALERTAS de alertas/textos-alertas.ts; una prueba lo exige).
  alertaNivelCruzadoActiva: "Avisar cuando el precio cruza el nivel de una regla del plan",
  alertaCercaActiva: "Avisar cuando el precio se acerca al nivel de una regla",
  alertaCercaPct: "Distancia al nivel (%)",
  alertaMovimientoActiva: "Avisar cuando una especie se mueve en el día",
  alertaMovimientoPct: "Movimiento del día (%)",
  alertaCaidaActiva: "Avisar cuando el valor del portafolio baja en el día",
  alertaCaidaPct: "Caída del portafolio (%)",
  alertaDatoViejoActiva: "Avisar cuando un dato lleva tiempo sin renovarse",
  alertaDatoViejoMin: "Minutos sin renovarse",
  alertaExActiva: "Avisar de la fecha ex de un dividendo",
  alertaExDiasHabiles: "Días hábiles de anticipación",
  // Las de /edicion/senales (iguales a ETIQUETAS_SENALES de senales/textos-senales.ts; una prueba lo exige).
  dividendoDiasAviso: "Dividendo: días de aviso antes de la fecha ex (días)",
  comisionPctAviso: "Comisión: peso sobre el valor de la orden (%)",
  historiaDistanciaPctAviso: "Historia: distancia al máximo o al mínimo de 52 semanas (%)",
  puntasDiferenciaPctAviso: "Puntas: diferencia entre compra y venta (%)",
  puntasBandaPct: "Puntas: banda alrededor del precio de trii (%)",
  puntasBandaToleranciaPct: "Puntas: tolerancia para coincidir con un límite de la banda (%)",
  // Las de /edicion/decretos (los campos de cada cuota, «cuotaN.campo», salen por mensajeDeCampo).
  especie: "Especie",
  tipo: "Tipo",
  fechaAnuncio: "Fecha de anuncio",
  moneda: "Moneda",
  referencia: "Referencia oficial",
  nota: "Nota",
  cuotas: "Cuotas",
  "cuota.valorPorAccion": "Valor por acción",
  "cuota.fechaEx": "Fecha ex",
  "cuota.fechaPago": "Fecha de pago",
  "cuota.nota": "Nota de anulación",
  "cuota.cuota": "Número de cuota",
  "cuota.anulada": "Anulación",
  "cuota.versionBase": "Versión de partida",
  vigenteDesde: "Rige desde",
  motivo: "Motivo",
  versionBase: "Versión de partida",
  reglas: "Reglas",
  instrumentoId: "Especie",
  condicion: "Condición",
  nivel: "Nivel",
  accion: "Acción",
  cantidad: "Cantidad",
  plazoHasta: "Plazo hasta",
  detalle: "Detalle",
  fechaDecision: "Fecha de la decisión",
  reglaId: "Regla que cita",
  excepcion: "Excepción",
  ordenId: "Orden de Trii",
  decisionId: "Decisión",
  corrige: "Decisión que corrige",
  // «Mi plan» (POST /api/plan/mi-plan): los campos de la fila y de los generales.
  "filas[0].comprar": "Comprar",
  "filas[0].vender": "Vender",
  "filas[0].hasta": "Hasta",
  "filas[0].nota": "Nota corta",
  "filas[0].soloSi": "Condición para vender",
  "filas[0].soloSi.nivel": "Nivel",
  "filas[0].soloSi.cantidad": "Cuántas acciones",
  "filas[0].soloSi.texto": "Su condición",
  "generales.minimo": "Mínimo por orden",
  "generales.excepciones": "Excepciones",
};

export const TEXTOS_ESTADO = {
  SIN_PLAN: "Todavía no hay un plan: cree la primera versión antes de registrar decisiones.",
  CORRECCION_INVALIDA: "Esa decisión no existe o ya se corrigió: solo se corrige la vigente.",
  NO_EXISTE: "No hay una decisión con ese identificador.",
  REEMPLAZADA: "Esa decisión ya se corrigió: las órdenes se enlazan a la corrección.",
  NO_ACTUAR: "«No actuar» no tiene órdenes que enlazar.",
} as const;

export const TEXTOS_PLAN = {
  TITULO: "Nueva versión del plan",
  INTRO: "La versión nueva es la foto completa del plan desde su fecha: reemplaza entera a la anterior, que queda en la historia.",
  PRIMERA: "Todavía no hay un plan: esta será la primera versión.",
  BOTON: "Guardar la versión nueva",
  AGREGAR: "Agregar una regla",
  PORTAFOLIO: "Portafolio (todas las especies)",
  AYUDA_NIVEL: "Como en la ficha: 1.234,5 · millones con M: 7,3 M. Solo con las condiciones que lo llevan.",
  AYUDA_CANTIDAD: "Opcional. Entero: 3.172.",
  AYUDA_PLAZO: "Opcional.",
  AYUDA_VIGENCIA: "No puede ser anterior a la última versión.",
  OBLIGATORIOS: "Los campos sin «opcional» son obligatorios.",
  FECHA_PASADA: "Esa fecha ya pasó: la versión regirá también hacia atrás desde ella.",
  PLAZO_VENCIDO: "Su plazo es anterior a la fecha de la versión: quítela o cambie el plazo (la regla vencida queda en la versión anterior).",
  ENVIANDO: "Guardando la versión…",
  RESUMEN: "Revise estos datos",
} as const;

export const TEXTOS_DECISION = {
  TITULO: "Registrar una decisión",
  TITULO_CORRECCION: "Corregir una decisión",
  INTRO: "Qué decidió, por qué y con qué regla. «No actuar» también se registra y se mide.",
  BOTON: "Registrar la decisión",
  BOTON_CORRECCION: "Registrar la corrección",
  SIN_REGLA: "Sin regla citada",
  SIN_ORDEN: "Sin orden (se puede enlazar después)",
  NO_ACTUAR_SIN_ORDEN: "«No actuar» no lleva orden.",
  AYUDA_REGLA: "Opcional. Las de la versión vigente en la fecha de la decisión, de esa especie o del portafolio.",
  AYUDA_EXCEPCION: "Elija primero una regla que citar: la excepción se aparta de ella.",
  AYUDA_ORDEN: "Órdenes aprobadas de Trii sin decisión, de esa especie y lado, desde la fecha de la decisión.",
  AYUDA_CANTIDAD: "Obligatoria en «no actuar». Entero: 3.172.",
  CORRECCION: "La decisión anterior queda en la historia; sus órdenes pasan a esta corrección.",
  ENVIANDO: "Registrando la decisión…",
} as const;

export const TEXTOS_ENLACE = {
  TITULO: "Enlazar una orden de Trii",
  INTRO: "La orden que ejecutó esta decisión. Cambiar un enlace ya hecho no se hace desde aquí.",
  BOTON: "Enlazar la orden",
  ELIJA: "Elija la orden",
  ENVIANDO: "Enlazando la orden…",
} as const;

const ACCIONES_DECISION: Readonly<Record<AccionPlan, string>> = {
  COMPRAR: "Comprar", VENDER: "Vender", NO_ACTUAR: "No actuar", NO_COMPRAR: "No comprar", NO_VENDER: "No vender", NO_TOCAR: "No tocar",
};
export const textoAccionDecisionCorta = (a: AccionPlan): string => ACCIONES_DECISION[a];

export const CONDICIONES: readonly CondicionRegla[] = ["NINGUNA", "CIERRE_BAJO", "CIERRE_SOBRE", "MONTO_ORDEN_BAJO", "LIBRE"];
/** Las acciones de una REGLA del plan: la compra y la venta, «no actuar» (sin efecto en el veredicto) y las tres por lado. */
export const ACCIONES: readonly AccionPlan[] = ["COMPRAR", "VENDER", "NO_ACTUAR", "NO_COMPRAR", "NO_VENDER", "NO_TOCAR"];
/** Las acciones por lado: rigen siempre, así que su condición es «Sin condición». */
export const ACCIONES_POR_LADO: ReadonlySet<AccionPlan> = new Set<AccionPlan>(["NO_COMPRAR", "NO_VENDER", "NO_TOCAR"]);
/** Las de una DECISIÓN: las tres por lado son reglas, no decisiones. */
export const ACCIONES_DE_DECISION: readonly AccionPlan[] = ["COMPRAR", "VENDER", "NO_ACTUAR"];
/** Las condiciones que no llevan nivel (la regla del dominio, src/plan/validar.ts). */
export const SIN_NIVEL: ReadonlySet<CondicionRegla> = new Set<CondicionRegla>(["NINGUNA", "LIBRE"]);
export { textoAccionRegla, textoCondicion };

export const mensajeDeError = (codigo: string): string => MENSAJES[codigo] ?? MENSAJES["DESCONOCIDO"]!;

/** «Se quitó la regla 2. Quedan 3 reglas.»: lo que anuncia la región de estado al quitar una regla. */
export function textoReglaQuitada(numero: number, quedan: number): string {
  const resto = quedan === 0 ? "No queda ninguna regla." : quedan === 1 ? "Queda 1 regla." : `Quedan ${quedan} reglas.`;
  return `Se quitó la regla ${numero}. ${resto}`;
}

const CAMPO_DE_REGLA = /^reglas\[(\d+)\](?:\.(\w+))?$/;
const CAMPO_DE_CUOTA = /^cuota(\d+)\.(\w+)$/;

/** «Regla 3 · Nivel: …», «Motivo: …» o, para todo el pedido, solo el mensaje. */
export function mensajeDeCampo(e: CampoConError): string {
  const mensaje = mensajeDeError(e.codigo);
  const regla = CAMPO_DE_REGLA.exec(e.campo);
  if (regla) return regla[2] ? `Regla ${Number(regla[1]) + 1} · ${ETIQUETAS_CAMPO[regla[2]] ?? regla[2]}: ${mensaje}` : `Regla ${Number(regla[1]) + 1}: ${mensaje}`;
  const cuota = CAMPO_DE_CUOTA.exec(e.campo);
  if (cuota) return `Cuota ${cuota[1]} · ${ETIQUETAS_CAMPO[`cuota.${cuota[2]}`] ?? cuota[2]}: ${mensaje}`;
  const etiqueta = ETIQUETAS_CAMPO[e.campo];
  return etiqueta ? `${etiqueta}: ${mensaje}` : mensaje;
}
