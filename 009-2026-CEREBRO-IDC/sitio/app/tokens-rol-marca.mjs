// @ts-check
/**
 * Marca de «alerta nueva» en la cabecera de «Flujo · mensajes». El monitor trae un evento `CONSUMO_ANORMAL` por cada alerta de consumo; la
 * marca sale cuando hay alguna alerta (por su id) que quien lee aún no vio y el flujo está plegado, y se apaga al abrirlo. Se comparan ids,
 * no cuántas hay: si en un mismo sondeo expira una y llega otra, la marca sale. El estado es de la pestaña, en memoria.
 */
import { elemento, poner, fijarClase } from './dom.mjs';

const TIPO_ALERTA = 'CONSUMO_ANORMAL';
const TEXTO_MARCA = '⚠ alerta';

/** @param {any} doc */
export function crearMarcaFlujo(doc) {
  const boton = elemento(doc, 'flujo-boton');
  const marca = elemento(doc, 'flujo-alerta');
  /** @type {ReadonlySet<string>} */ let presentes = new Set();
  /** @type {ReadonlySet<string>} */ let vistas = new Set();
  const pintar = () => {
    const nueva = [...presentes].some((id) => !vistas.has(id));
    poner(marca, nueva ? TEXTO_MARCA : '');
    fijarClase(marca, 'oculto', !nueva);
  };
  const abierto = () => boton.getAttribute('aria-expanded') === 'true';
  // El plegable alterna `aria-expanded` en su propio clic (se instala antes): aquí ya está el estado nuevo.
  boton.addEventListener('click', () => { if (abierto()) vistas = new Set(presentes); pintar(); });
  pintar();
  return {
    /** @param {readonly {tipo: string, id?: string}[] | null | undefined} eventos `monitor.eventos` */
    actualizar(eventos) {
      presentes = new Set((eventos ?? []).filter((e) => e.tipo === TIPO_ALERTA).map((e) => String(e.id)));
      // Lo visto que ya expiró se olvida (la memoria no crece); con el flujo abierto todo lo presente se está viendo.
      vistas = abierto() ? new Set(presentes) : new Set([...vistas].filter((id) => presentes.has(id)));
      pintar();
    },
  };
}
