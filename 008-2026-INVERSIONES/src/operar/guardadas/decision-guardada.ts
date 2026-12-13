/**
 * D-038 R8 · B2 · lo que se guarda en `resultado.decisionNoEnviada`: la decisión calculada que no cupo en la pantalla. Esa decisión no tiene cota
 * (una fila de prohibición por cada regla NINGUNA de la especie, las filas de dividendo), así que pasado el tope se guarda el marcador
 * `{ omitida: "TAMANO", bytes }` con los octetos de la completa. Lo que va a la pantalla no cambia (PASA_DEL_TOPE). Puro.
 */
import type { DecisionRespuesta } from "@/app/operar/decision/vista";
import { copiarDecision } from "./dto-dueno";
import { octetosJsonb, TOPE_DECISION_NO_ENVIADA } from "./fila";
import { aJsonGuardable } from "./json";
import type { DecisionOmitida, JsonObjeto } from "./tipos";

export function decisionParaGuardar(decision: DecisionRespuesta): DecisionRespuesta | DecisionOmitida {
  // D-039 fase 2 (DTO cerrado): lo que se guarda es la COPIA campo por campo; los octetos se miden sobre su forma de jsonb.
  const copia = copiarDecision(decision);
  const bytes = octetosJsonb(aJsonGuardable(copia) as JsonObjeto);
  return bytes > TOPE_DECISION_NO_ENVIADA ? { omitida: "TAMANO", bytes } : copia;
}
