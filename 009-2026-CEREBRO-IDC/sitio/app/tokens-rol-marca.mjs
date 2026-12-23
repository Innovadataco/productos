// @ts-check
/**
 * Marca de «alerta nueva» en la cabecera de «Flujo · mensajes». El monitor trae un evento `CONSUMO_ANORMAL` por cada alerta de consumo; la
 * marca sale cuando hay más de los que quien lee ya vio y el flujo está plegado, y se apaga al abrirlo. El estado es de la pestaña, en memoria.
 */
import { elemento, poner, fijarClase } from './dom.mjs';

const TIPO_ALERTA = 'CONSUMO_ANORMAL';
const TEXTO_MARCA = '⚠ alerta';

/** @param {any} doc */
export function crearMarcaFlujo(doc) {
  const boton = elemento(doc, 'flujo-boton');
  const marca = elemento(doc, 'flujo-alerta');
  let presentes = 0;
  let vistas = 0;
  const pintar = () => {
    const nueva = presentes > vistas;
    poner(marca, nueva ? TEXTO_MARCA : '');
    fijarClase(marca, 'oculto', !nueva);
  };
  const abierto = () => boton.getAttribute('aria-expanded') === 'true';
  // El plegable alterna `aria-expanded` en su propio clic (se instala antes): aquí ya está el estado nuevo.
  boton.addEventListener('click', () => { if (abierto()) vistas = presentes; pintar(); });
  pintar();
  return {
    /** @param {readonly {tipo: string}[] | null | undefined} eventos `monitor.eventos` */
    actualizar(eventos) {
      presentes = (eventos ?? []).filter((e) => e.tipo === TIPO_ALERTA).length;
      vistas = abierto() ? presentes : Math.min(vistas, presentes);
      pintar();
    },
  };
}
