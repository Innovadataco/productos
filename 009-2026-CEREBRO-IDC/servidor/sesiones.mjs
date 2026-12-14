// Sesiones en memoria: solo se guarda el sha256 del valor; vencimiento absoluto y tope de sesiones vivas.
// El reloj por omisión es el de pared: el monótono no avanza con el Mac suspendido y alargaría la sesión.
import { createHash, randomBytes } from 'node:crypto';
import { SESION } from './constantes.mjs';

const huella = (valor) => createHash('sha256').update(valor, 'utf8').digest('hex');

/**
 * @param {{ahora?: () => number, vigenciaMs?: number, tope?: number}} [opciones] reloj inyectable (por omisión, el de pared)
 */
export function crearSesiones({ ahora = () => Date.now(), vigenciaMs = SESION.vigenciaMs, tope = SESION.tope } = {}) {
  let vivas = new Map();

  const vigentes = () => { const t = ahora(); return [...vivas].filter(([, vence]) => vence > t); };

  return Object.freeze({
    /** Crea una sesión y devuelve el valor para la cookie; al pasar el tope descarta la más vieja. */
    crear() {
      const valor = randomBytes(SESION.bytesAleatorios).toString('base64url');
      const previas = vigentes();
      vivas = new Map([...previas.slice(Math.max(0, previas.length - (tope - 1))), [huella(valor), ahora() + vigenciaMs]]);
      return valor;
    },
    existe(valor) {
      return typeof valor === 'string' && (vivas.get(huella(valor)) ?? -Infinity) > ahora();
    },
    cerrar(valor) {
      if (typeof valor !== 'string') return;
      const clave = huella(valor);
      vivas = new Map([...vivas].filter(([k]) => k !== clave));
    },
  });
}
