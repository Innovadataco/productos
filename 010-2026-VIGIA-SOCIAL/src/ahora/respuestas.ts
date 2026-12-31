/** Las respuestas se arman con conteos. Solo se contesta lo que está en el catálogo. */
import type { LecturaAhora, OpcionAgente, RespuestaAhora } from "@/pantallas/contrato/ahora";
import { huella } from "./huella";
import { PREGUNTA_HORA_PICO, PREGUNTA_PENDIENTES, preguntaDeTema } from "./preguntas";
import { respuestaDeHoraPico } from "./respuesta-hora";
import { respuestaDePendientes } from "./respuesta-pendientes";
import { respuestaDeTema } from "./respuesta-tema";
import type { Resumen } from "./resumen";
import { temasConClave } from "./temas";
import { DE_HOY_UNA_PARTE, NADA_DE_HOY, PRIMERA_LECTURA, SIN_LEER } from "./textos";
import { diasDesde, hastaLas, momentoDe } from "./tiempo";
import { lecturaVigente } from "./vigencia";

/** Desde cuándo vale lo que se responde; `null` si la lectura está al día. */
export type Corte = { readonly en: Date; readonly hasta: string } | null;

interface Contestada {
  readonly pregunta: OpcionAgente;
  texto(corte: Corte): string;
}

function buscar(r: Resumen, opcionId: string): Contestada | null {
  if (opcionId === PREGUNTA_HORA_PICO.id) {
    return { pregunta: PREGUNTA_HORA_PICO, texto: (corte) => respuestaDeHoraPico(r, corte) };
  }
  if (opcionId === PREGUNTA_PENDIENTES.id) {
    return { pregunta: PREGUNTA_PENDIENTES, texto: (corte) => respuestaDePendientes(r, corte) };
  }
  const tema = temasConClave(r.temas).find((t) => `tema:${t.clave}` === opcionId);
  return tema ? { pregunta: preguntaDeTema(tema), texto: (corte) => respuestaDeTema(r, tema, corte) } : null;
}

export function responder(
  r: Resumen,
  { opcionId, lectura }: { readonly opcionId: string; readonly lectura: LecturaAhora },
): RespuestaAhora | null {
  const contestada = buscar(r, opcionId);
  if (!contestada) return null;
  const calculada = momentoDe(r.ahora, r.ahora, r.zona);
  const texto = textoDe(r, contestada, lecturaVigente(r, lectura));
  const { id, texto: preguntado } = contestada.pregunta;
  return {
    id: `r-${huella([id, texto, calculada.iso], 12)}`,
    pregunta: { origen: "opcion", opcionId: id, texto: preguntado },
    texto,
    calculada,
  };
}

function textoDe(r: Resumen, contestada: Contestada, lectura: LecturaAhora): string {
  if (lectura.tipo === "al_dia") return contestada.texto(null);
  if (lectura.tipo === "primera_lectura") return PRIMERA_LECTURA;
  if (!lectura.ultima) return SIN_LEER;
  const en = new Date(lectura.ultima.iso);
  const hasta = hastaLas(en, r.ahora, r.zona);
  // Lo pendiente no es por día. Lo demás es de hoy: no se fecha con una lectura de ayer.
  const terminadaAyer = diasDesde(en, r.ahora, r.zona) < 0 && contestada.pregunta !== PREGUNTA_PENDIENTES;
  if (!terminadaAyer) return contestada.texto({ en, hasta });
  return r.hoy.menciones === 0 ? `${hasta} ${NADA_DE_HOY}` : `${hasta} ${DE_HOY_UNA_PARTE}. ${contestada.texto(null)}`;
}
