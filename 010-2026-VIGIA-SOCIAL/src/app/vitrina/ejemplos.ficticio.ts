/** Datos INVENTADOS para la vitrina y las pruebas de la pantalla «Ahora». Ninguna cuenta ni cifra es real. */
import { CALMA_SIN_NOTICIAS_MS, envejecer } from "@/conexion/ahora/controlador";
import type {
  DatosAhora,
  EstadoAhora,
  HorasDelDia,
  MensajeAgente,
  Momento,
  PendientesAhora,
  PreguntaAhora,
  TramoHora,
} from "@/pantallas/contrato/ahora";

/** De «H:MM» del 15-01-2027 en una zona a cinco horas de UTC. Sirve hasta las 18:59. */
function momento(etiqueta: string): Momento {
  const [hora, minutos] = etiqueta.split(":");
  return { iso: `2027-01-15T${String(Number(hora) + 5).padStart(2, "0")}:${minutos}:00Z`, etiqueta };
}

type Cifras = readonly [menciones: number, enContra: number, sinAnalizar?: number];

interface Niveles {
  readonly alerta?: readonly number[];
  readonly sinNivel?: readonly number[];
}

/** De la medianoche a `ahora`: lo que no se da va en cero, y en calma si no se marca otra cosa. */
function dia(ahora: string, conMenciones: Readonly<Record<number, Cifras>>, niveles: Niveles = {}): HorasDelDia {
  const actual = Number(ahora.split(":")[0]);
  const tramo = (hora: number): TramoHora => {
    const [menciones, enContra, sinAnalizar = 0] = conMenciones[hora] ?? [0, 0];
    const nivel = niveles.sinNivel?.includes(hora) ? null : niveles.alerta?.includes(hora) ? "alerta" : "calma";
    const etiqueta = hora === actual ? ahora : `${hora}:00`;
    return { id: `h-${hora}`, etiqueta, menciones, enContra, sinAnalizar, nivel };
  };
  return [tramo(0), ...Array.from({ length: actual }, (_, i) => tramo(i + 1))];
}

interface Base {
  readonly mensaje: MensajeAgente;
  readonly horas: HorasDelDia;
  readonly lectura?: DatosAhora["lectura"];
  readonly pendientes?: Partial<PendientesAhora>;
}

/** Al día en la última hora y sin pendientes, salvo que se diga. */
function datos({ mensaje, horas, lectura, pendientes }: Base): DatosAhora {
  const ahora = horas[horas.length - 1]!.etiqueta;
  return {
    mensaje,
    horas,
    lectura: lectura ?? { tipo: "al_dia", ultima: momento(ahora) },
    pendientes: { sinAnalizar: null, porRevisar: 0, vencidas: 0, ...pendientes },
  };
}

const TEMA_AGUA = { id: "tema:corte-de-agua", texto: "¿Qué tanto critican por el corte de agua?" } as const;
const TEMA_PUENTE = { id: "tema:obra-del-puente", texto: "¿Qué tanto critican por la obra del puente?" } as const;
const HORA_PICO = { id: "hora-pico", texto: "¿A qué hora hablaron más?" } as const;
const PENDIENTES = { id: "pendientes", texto: "¿Qué le falta por leer?" } as const;

const TRANQUILO = "Va tranquilo: 5 menciones en la última hora y ninguna en contra.";

export const DATOS_CALMA: DatosAhora = datos({
  mensaje: {
    id: "m-calma",
    texto: TRANQUILO,
    nivel: "calma",
    opciones: [HORA_PICO],
  },
  horas: dia("15:20", { 9: [4, 0], 15: [5, 0] }),
});

export const DATOS_ALERTA: DatosAhora = datos({
  mensaje: {
    id: "m-alerta",
    texto: "Subieron las críticas: 17 cuentas en contra en la última hora, la mayoría por el corte de agua.",
    nivel: "alerta",
    opciones: [TEMA_AGUA, HORA_PICO, PENDIENTES],
  },
  horas: dia("9:10", { 8: [3, 0], 9: [21, 17] }, { alerta: [9] }),
  pendientes: { porRevisar: 2 },
});

const PREGUNTA: PreguntaAhora = { origen: "escrita", texto: "¿Qué le respondo a @cuenta_ejemplo?" };

export const NOMBRES_ESCENARIO = [
  "calma",
  "alerta",
  "pensando",
  "cargando",
  "sin-datos",
  "error-carga",
  "error-pregunta",
  "actualizando",
  "error-actualizar",
] as const;

export type NombreEscenario = (typeof NOMBRES_ESCENARIO)[number];

export const ESCENARIOS: Readonly<Record<NombreEscenario, EstadoAhora>> = {
  calma: { tipo: "listo", datos: DATOS_CALMA },
  alerta: { tipo: "listo", datos: DATOS_ALERTA },
  pensando: { tipo: "pensando", pregunta: PREGUNTA, datos: DATOS_ALERTA },
  cargando: { tipo: "cargando" },
  "sin-datos": { tipo: "sin_datos", lectura: { tipo: "sin_conectar", ultima: null } },
  "error-carga": { tipo: "error", operacion: "cargar" },
  "error-pregunta": { tipo: "error", operacion: "preguntar", pregunta: PREGUNTA, datos: DATOS_ALERTA },
  actualizando: { tipo: "cargando", datos: DATOS_ALERTA },
  "error-actualizar": { tipo: "error", operacion: "cargar", datos: DATOS_ALERTA },
};

const TARDE_TRANQUILA = dia("15:20", { 9: [4, 0], 15: [5, 0] });

const listo = (base: Base): EstadoAhora => ({ tipo: "listo", datos: datos(base) });

const RESPONDIDA = {
  datos: datos({
    mensaje: { id: "m-respondida", texto: TRANQUILO, nivel: "calma", opciones: [TEMA_AGUA, HORA_PICO] },
    horas: dia("15:20", { 9: [21, 17], 12: [3, 0], 15: [5, 0] }, { alerta: [9] }),
  }),
  respuesta: {
    id: "r-hora-pico",
    pregunta: { origen: "opcion", opcionId: HORA_PICO.id, texto: HORA_PICO.texto },
    texto: "Entre las 9:00 y las 10:00: 21 menciones, 17 en contra.",
    calculada: momento("15:21"),
  },
} as const;

/** Los casos del contrato que no están arriba. */
export const NOMBRES_CASO = [
  "alerta-sin-subir",
  "gravedad-alta",
  "sin-menciones",
  "sin-analizar",
  "sin-analizar-sin-nivel",
  "por-revisar",
  "vencidas",
  "falta-configurar",
  "pausa",
  "pausa-por-gasto",
  "atrasada",
  "desconectada",
  "desconectada-en-alerta",
  "primera-lectura",
  "respuesta",
  "recarga-fallida-con-respuesta",
] as const;

export type NombreCaso = (typeof NOMBRES_CASO)[number];

export const CASOS_DEL_CONTRATO: Readonly<Record<NombreCaso, EstadoAhora>> = {
  "alerta-sin-subir": listo({
    mensaje: {
      id: "m-sin-subir",
      texto: "17 cuentas en contra en la última hora, la mayoría por el corte de agua.",
      nivel: "alerta",
      opciones: [TEMA_AGUA, HORA_PICO],
    },
    // A las 10:10, los últimos 60 minutos son casi todos del tramo de las 9: el de las 10 va en calma.
    horas: dia("10:10", { 9: [30, 22], 10: [4, 3] }, { alerta: [9] }),
  }),
  "gravedad-alta": listo({
    mensaje: {
      id: "m-gravedad",
      texto: "Hoy llegó 1 mención de gravedad alta, a las 11:20, por la obra del puente. En la última hora, ninguna en contra.",
      nivel: "calma",
      opciones: [TEMA_PUENTE, HORA_PICO],
    },
    horas: dia("14:05", { 11: [3, 1], 14: [2, 0] }),
  }),
  "sin-menciones": listo({
    mensaje: { id: "m-sin-menciones", texto: "Hoy no ha llegado ninguna mención.", nivel: "calma", opciones: [] },
    horas: dia("8:30", {}),
  }),
  "sin-analizar": listo({
    mensaje: {
      id: "m-sin-analizar",
      texto: "Van 5 menciones en la última hora, ninguna en contra entre las 3 que ya analicé.",
      nivel: "calma",
      opciones: [HORA_PICO, PENDIENTES],
    },
    horas: dia("15:20", { 11: [4, 0], 14: [3, 0, 2], 15: [3, 0] }),
    pendientes: { sinAnalizar: { cantidad: 2, desde: momento("14:50"), motivo: "en_cola" } },
  }),
  "sin-analizar-sin-nivel": listo({
    mensaje: {
      id: "m-sin-nivel",
      texto: "Llegaron 16 menciones en la última hora y me faltan 14 por analizar.",
      nivel: null,
      opciones: [HORA_PICO, PENDIENTES],
    },
    horas: dia("9:55", { 8: [2, 0], 9: [15, 0, 14] }, { sinNivel: [9] }),
    pendientes: { sinAnalizar: { cantidad: 14, desde: momento("9:40"), motivo: "en_cola" } },
  }),
  "por-revisar": listo({
    mensaje: { id: "m-por-revisar", texto: TRANQUILO, nivel: "calma", opciones: [HORA_PICO, PENDIENTES] },
    horas: TARDE_TRANQUILA,
    pendientes: { porRevisar: 2 },
  }),
  vencidas: listo({
    mensaje: { id: "m-vencidas", texto: TRANQUILO, nivel: "calma", opciones: [HORA_PICO] },
    horas: TARDE_TRANQUILA,
    pendientes: { vencidas: 4 },
  }),
  "falta-configurar": listo({
    mensaje: {
      id: "m-configurar",
      texto: "Hoy llegaron 6 menciones y todavía no puedo analizarlas.",
      nivel: null,
      opciones: [HORA_PICO, PENDIENTES],
    },
    horas: dia("10:30", { 8: [2, 0, 2], 10: [4, 0, 4] }, { sinNivel: [8, 10] }),
    pendientes: { sinAnalizar: { cantidad: 6, desde: momento("8:15"), motivo: "falta_configurar" } },
  }),
  pausa: listo({
    mensaje: {
      id: "m-pausa",
      texto: "Hasta las 11:05 iban 8 menciones hoy, 1 en contra.",
      nivel: null,
      opciones: [HORA_PICO],
    },
    horas: dia("11:20", { 8: [3, 0], 9: [4, 1], 10: [1, 0] }, { sinNivel: [11] }),
    lectura: { tipo: "en_pausa", motivo: "x_no_responde", ultima: momento("11:05"), hasta: momento("11:35") },
  }),
  "pausa-por-gasto": listo({
    mensaje: {
      id: "m-gasto",
      texto: "Hasta las 16:40 iban 12 menciones hoy, 3 en contra.",
      nivel: null,
      opciones: [HORA_PICO],
    },
    horas: dia("18:00", { 9: [5, 1], 12: [4, 2], 16: [3, 0] }, { sinNivel: [16, 17, 18] }),
    lectura: {
      tipo: "en_pausa",
      motivo: "tope_de_gasto",
      ultima: momento("16:40"),
      hasta: { iso: "2027-02-01T05:00:00Z", etiqueta: "1 de febrero" },
    },
  }),
  atrasada: listo({
    mensaje: {
      id: "m-atrasada",
      texto: "Hasta las 13:10 iban 6 menciones hoy, ninguna en contra.",
      nivel: null,
      opciones: [HORA_PICO],
    },
    horas: dia("14:30", { 10: [4, 0], 12: [2, 0] }, { sinNivel: [13, 14] }),
    lectura: { tipo: "atrasada", ultima: momento("13:10") },
  }),
  desconectada: listo({
    mensaje: {
      id: "m-desconectada",
      texto: "Hasta las 14:25 iban 9 menciones hoy, 2 en contra.",
      nivel: null,
      opciones: [HORA_PICO],
    },
    horas: dia("16:00", { 9: [5, 1], 14: [4, 1] }, { sinNivel: [14, 15, 16] }),
    lectura: { tipo: "sin_conectar", ultima: momento("14:25") },
  }),
  "desconectada-en-alerta": listo({
    mensaje: {
      id: "m-desconectada-alerta",
      texto: "Hasta las 14:25 iban 17 cuentas en contra en la última hora, la mayoría por el corte de agua.",
      nivel: "alerta",
      opciones: [TEMA_AGUA, HORA_PICO],
    },
    horas: dia("14:40", { 13: [14, 11], 14: [9, 7] }, { alerta: [13], sinNivel: [14] }),
    lectura: { tipo: "sin_conectar", ultima: momento("14:25") },
  }),
  "primera-lectura": { tipo: "sin_datos", lectura: { tipo: "primera_lectura" } },
  respuesta: { tipo: "listo", ...RESPONDIDA },
  "recarga-fallida-con-respuesta": { tipo: "error", operacion: "cargar", ...RESPONDIDA },
};

/** Sin noticias del servidor por más de 5 minutos: «En calma» ya no se sostiene. Al volver a la página, y tras fallar. */
const NOMBRES_SIN_NOTICIAS = ["al-volver", "sin-noticias"] as const;
type NombreSinNoticias = (typeof NOMBRES_SIN_NOTICIAS)[number];
const VIEJOS = envejecer(DATOS_CALMA, CALMA_SIN_NOTICIAS_MS);
const SIN_NOTICIAS: Readonly<Record<NombreSinNoticias, EstadoAhora>> = {
  "al-volver": { tipo: "listo", datos: VIEJOS },
  "sin-noticias": { tipo: "error", operacion: "cargar", datos: VIEJOS },
};

/** Lo que más fuerza la pantalla: sin red, cifras de 5 dígitos, el tema más largo que admite la base y otro día. */
export const NOMBRES_BORDE = ["sin-conexion", "sin-conexion-larga", "sin-respuesta-larga", "cifras-grandes", "tema-largo", "cambio-de-dia"] as const;
export type NombreBorde = (typeof NOMBRES_BORDE)[number];
export const LARGO_MAXIMO_DE_TEMA = 40;
export const TEMA_LARGO = "la demora en la reparación del acueducto";
export const BORDES: Readonly<Record<NombreBorde, EstadoAhora>> = {
  "sin-conexion": { tipo: "error", operacion: "cargar", datos: VIEJOS, sinConexion: true },
  "sin-conexion-larga": { tipo: "error", operacion: "cargar", sinConexion: true, desde: momento("14:25") },
  "sin-respuesta-larga": { tipo: "error", operacion: "cargar", desde: momento("14:25") },
  "cifras-grandes": listo({
    mensaje: {
      id: "m-grandes",
      texto: "Subieron las críticas: 12480 cuentas en contra en la última hora, la mayoría por el corte de agua.",
      nivel: "alerta",
      opciones: [TEMA_AGUA, HORA_PICO, PENDIENTES],
    },
    horas: dia("15:20", { 14: [20350, 9120, 10240], 15: [18760, 12480, 10110] }, { alerta: [15] }),
    pendientes: { sinAnalizar: { cantidad: 20350, desde: momento("14:05"), motivo: "en_cola" }, porRevisar: 10240, vencidas: 10110 },
  }),
  "tema-largo": listo({
    mensaje: {
      id: "m-tema-largo",
      texto: `Subieron las críticas: 17 cuentas en contra en la última hora, la mayoría por ${TEMA_LARGO}.`,
      nivel: "alerta",
      opciones: [{ id: "tema:largo", texto: `¿Qué tanto critican por ${TEMA_LARGO}?` }, HORA_PICO],
    },
    horas: dia("15:20", { 15: [23, 17] }, { alerta: [15] }),
  }),
  "cambio-de-dia": listo({
    mensaje: { id: "m-otro-dia", texto: "Hoy no ha llegado ninguna mención.", nivel: null, opciones: [] },
    horas: dia("0:10", {}, { sinNivel: [0] }),
    lectura: { tipo: "atrasada", ultima: { iso: "2027-01-15T03:15:00Z", etiqueta: "ayer, 22:15" } },
  }),
};

/** Todo lo que la vitrina sabe mostrar. */
export type NombreVitrina = NombreEscenario | NombreCaso | NombreSinNoticias | NombreBorde;
export const NOMBRES_VITRINA: readonly NombreVitrina[] = [
  ...NOMBRES_ESCENARIO,
  ...NOMBRES_CASO,
  ...NOMBRES_SIN_NOTICIAS,
  ...NOMBRES_BORDE,
];
export const VITRINA: Readonly<Record<NombreVitrina, EstadoAhora>> = {
  ...ESCENARIOS,
  ...CASOS_DEL_CONTRATO,
  ...SIN_NOTICIAS,
  ...BORDES,
};
