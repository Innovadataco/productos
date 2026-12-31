/** El catálogo cerrado de preguntas sugeridas (contrato §3): aparecen solo si hay de qué hablar. */
import type { OpcionAgente, OpcionesAgente } from "@/pantallas/contrato/ahora";
import type { Resumen, TemaDeHoy } from "./resumen";
import { temasConClave } from "./temas";
import { porTema } from "./textos";

export const PREGUNTA_HORA_PICO: OpcionAgente = { id: "hora-pico", texto: "¿A qué hora hablaron más?" };
export const PREGUNTA_PENDIENTES: OpcionAgente = { id: "pendientes", texto: "¿Qué le falta por leer?" };

export const preguntaDeTema = (tema: TemaDeHoy & { readonly clave: string }): OpcionAgente => ({
  id: `tema:${tema.clave}`,
  texto: `¿Qué tanto critican ${porTema(tema.nombre)}?`,
});

/** La del tema con más críticas de hoy; con empate, el primero de la lista (la pregunta no afirma que gane). */
function deTema(r: Resumen): OpcionAgente | null {
  const conCriticas = temasConClave(r.temas).filter((t) => t.enContra > 0);
  const [mayor] = conCriticas.toSorted((a, b) => b.enContra - a.enContra);
  return mayor ? preguntaDeTema(mayor) : null;
}

export function preguntasDe(r: Resumen): OpcionesAgente {
  const { pendientes, tramos } = r;
  const opciones = [
    deTema(r),
    tramos.filter((t) => t.menciones > 0).length >= 2 ? PREGUNTA_HORA_PICO : null,
    pendientes.sinAnalizar + pendientes.porRevisar > 0 ? PREGUNTA_PENDIENTES : null,
  ].filter((o) => o !== null);
  // Tres candidatas como mucho: cabe en la tupla del contrato.
  return opciones as unknown as OpcionesAgente;
}
