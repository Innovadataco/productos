/** Respuestas INVENTADAS de la vitrina a las preguntas del catálogo, con las cifras de los datos que se están viendo. */
import type { DatosAhora, PreguntaAhora } from "@/pantallas/contrato/ahora";

const enContra = (cantidad: number) => (cantidad === 0 ? "ninguna en contra" : `${cantidad} en contra`);

function horaPico({ horas }: DatosAhora): string {
  const pico = horas.reduce((mayor, hora) => (hora.menciones > mayor.menciones ? hora : mayor));
  const i = horas.indexOf(pico);
  const ultima = i === horas.length - 1;
  const desde = `${i}:00`;
  const hasta = ultima ? pico.etiqueta : `${i + 1}:00`;
  return `Entre las ${desde} y las ${hasta}: ${pico.menciones} menciones, ${enContra(pico.enContra)}.`;
}

function pendientes({ pendientes: { sinAnalizar, porRevisar } }: DatosAhora): string {
  if (!sinAnalizar && porRevisar === 0) return "Ahora no me falta nada por leer.";
  const faltan = sinAnalizar
    ? `Me faltan ${sinAnalizar.cantidad} por analizar; la más vieja llegó a las ${sinAnalizar.desde.etiqueta}.`
    : "No me falta ninguna por analizar.";
  if (porRevisar === 0) return faltan;
  return `${faltan} ${porRevisar === 1 ? "1 espera" : `${porRevisar} esperan`} revisión de una persona.`;
}

function tema({ horas }: DatosAhora): string {
  const total = horas.reduce((suma, hora) => suma + hora.enContra, 0);
  return total === 1 ? "Hoy va 1 mención en contra por ese tema." : `Hoy van ${total} menciones en contra por ese tema.`;
}

const PARRAFO =
  "Hoy hablaron del corte de agua en tres momentos. El primero fue temprano, con pocas menciones y casi todas preguntas. Después llegaron las quejas por los horarios y por la falta de aviso.";

/** Cinco párrafos: lo más largo que se espera que quepa en la pantalla. */
export const RESPUESTA_LARGA = Array.from({ length: 5 }, (_, i) => `${i + 1}. ${PARRAFO}`).join("\n\n");

export function responder(datos: DatosAhora, pregunta: PreguntaAhora): string {
  if (pregunta.origen === "escrita") return "Respuesta de muestra.";
  if (pregunta.opcionId === "hora-pico") return horaPico(datos);
  if (pregunta.opcionId === "pendientes") return pendientes(datos);
  return tema(datos);
}
