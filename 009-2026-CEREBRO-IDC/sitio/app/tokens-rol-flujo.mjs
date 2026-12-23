// @ts-check
/**
 * Las alertas de consumo anormal (`tokens.por_rol.alertas`) dentro de «Flujo · mensajes»: filas rojas ENCIMA de la lista de la foto,
 * la más nueva arriba, con la hora a la izquierda y el texto corto de la alerta («⚠ Consumo anormal · <rol> · <hh>:00 · N× su promedio»).
 * Sin alerta no hay fila y la lista se oculta. Es un módulo aparte de la lista de la foto y del mapa: solo escribe en `#flujo-alertas`.
 * La lista sale de `por_rol.alertas` (ventana de 7 dias, incluye los roles de Inversiones); la marca «⚠ alerta» sale de los eventos `CONSUMO_ANORMAL` (24 h, sin Inversiones).
 * El conteo de la cabecera de Flujo no suma estas filas: sigue siendo el de los eventos de la foto (la marca «⚠ alerta» las avisa).
 */
import { elemento, crear, poner, fijarClase } from './dom.mjs';
import { ajustar } from './tokens-paso.mjs';
import { textoAlerta } from './tokens-rol-alertas.mjs';

/** @param {string} hora AAAA-MM-DDTHH @returns {string} DD-MM HH:00 */
const horaCorta = (hora) => `${hora.slice(8, 10)}-${hora.slice(5, 7)} ${hora.slice(11)}:00`;

/** @param {any} doc */
export function crearAlertasFlujo(doc) {
  const lista = elemento(doc, 'flujo-alertas');
  const fila = () => { const li = crear(doc, 'li', ['rr-fa']); li.appendChild(crear(doc, 'span', ['rr-fa-h'])); li.appendChild(crear(doc, 'span', ['rr-fa-t'])); return li; };
  return {
    /** @param {{alertas: readonly import('./tokens-rol-alertas.mjs').Alerta[]} | null | undefined} porRol lo leído de `por_rol` (null = sin dato) */
    actualizar(porRol) {
      const alertas = [...(porRol?.alertas ?? [])].sort((x, y) => (x.hora < y.hora ? 1 : x.hora > y.hora ? -1 : 0));
      ajustar(lista, alertas.length, fila);
      alertas.forEach((a, i) => {
        const li = lista.children[i];
        poner(li.children[0], horaCorta(a.hora));
        poner(li.children[1], textoAlerta(a, true));
      });
      fijarClase(lista, 'oculto', alertas.length === 0);
    },
  };
}
