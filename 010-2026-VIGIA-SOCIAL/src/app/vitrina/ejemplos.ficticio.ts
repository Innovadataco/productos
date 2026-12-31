/** Datos INVENTADOS para la vitrina y las pruebas de la pantalla «Ahora». Ninguna cuenta ni cifra es real. */
import type { DatosAhora, EstadoAhora, HorasDelDia, PreguntaAhora } from "@/pantallas/contrato/ahora";

const HORAS_CALMA: HorasDelDia = [
  { id: "h-13", etiqueta: "13:00", menciones: 4, enContra: 0, nivel: "calma" },
  { id: "h-14", etiqueta: "14:00", menciones: 6, enContra: 1, nivel: "calma" },
  { id: "h-15", etiqueta: "15:20", menciones: 5, enContra: 0, nivel: "calma" },
];

export const DATOS_CALMA: DatosAhora = {
  mensaje: {
    id: "m-calma",
    texto: "La tarde va tranquila: 5 menciones sobre la feria del libro y ninguna en contra.",
    nivel: "calma",
    opciones: [
      { id: "o-feria", texto: "¿Qué dicen de la feria?" },
      { id: "o-semana", texto: "¿Cómo va mi semana?" },
    ],
  },
  horas: HORAS_CALMA,
};

export const DATOS_ALERTA: DatosAhora = {
  mensaje: {
    id: "m-alerta",
    texto: "Subieron las críticas por el corte de agua: 17 en la última hora. Conviene responder hoy.",
    nivel: "alerta",
    opciones: [
      { id: "o-piden", texto: "¿Qué están pidiendo?" },
      { id: "o-digo", texto: "¿Qué puedo decir?" },
      { id: "o-pasa", texto: "¿Desde cuándo pasa?" },
    ],
  },
  horas: [
    { id: "h-8", etiqueta: "8:00", menciones: 3, enContra: 0, nivel: "calma" },
    { id: "h-9", etiqueta: "9:10", menciones: 21, enContra: 17, nivel: "alerta" },
  ],
};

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
  "sin-datos": { tipo: "sin_datos" },
  "error-carga": { tipo: "error", operacion: "cargar" },
  "error-pregunta": { tipo: "error", operacion: "preguntar", pregunta: PREGUNTA, datos: DATOS_ALERTA },
  actualizando: { tipo: "cargando", datos: DATOS_ALERTA },
  "error-actualizar": { tipo: "error", operacion: "cargar", datos: DATOS_ALERTA },
};
