/** Montaje comun de las pruebas del planificador del residente (reloj falso y registro de lo ocurrido). */
import { crearBucle } from '../../../recolector/bucle.mjs';
import { SALIDAS } from '../../../recolector/config.mjs';
import { crearRelojFalso } from './reloj-falso.mjs';
import { LATIDO_FOTO_MS } from '../../../recolector/constantes.mjs';

export const T0 = Date.parse('2027-01-15T15:00:00Z');
export const FOTO_A = (generada) => Buffer.from(`${JSON.stringify({ esquema: 'cerebro-2', generada, estado: 'TRABAJANDO' })}\n`);
export const FOTO_B = (generada) => Buffer.from(`${JSON.stringify({ esquema: 'cerebro-2', generada, estado: 'EN PAUSA' })}\n`);
export const OK = Object.freeze({ ok: true, valor: true });
export const FALLA_FUENTE = Object.freeze({ ok: false, paso: 1, codigo: 'FUENTE', salida: SALIDAS.BANDEJA });

/**
 * Montaje: `recolectar` imita a la compuerta (arma unos bytes y los entrega). `guion.resultado` decide
 * que devuelve cada corrida y `guion.bytes()` que foto arma; `guion.espera` permite dejarla en vuelo.
 */
export function montar({ bytes = (ahoraMs) => FOTO_A(`g${ahoraMs}`), adelantoLatidoMs = 0 } = {}) {
  const tiempo = crearRelojFalso(T0);
  // `adelantoLatidoMs`: un setTimeout largo (el latido) puede disparar unos ms antes de lo esperado.
  const programar = (fn, ms) => tiempo.programar(fn, ms >= LATIDO_FOTO_MS / 2 ? Math.max(0, ms - adelantoLatidoMs) : ms);
  const registro = { corridas: [], escrituras: [], avisos: [], sucias: 0, enVuelo: 0, maxEnVuelo: 0 };
  const guion = { bytes, resultado: () => OK, espera: null, entregaOk: true, lanza: false, despues: null };
  const entregarReal = async (b) => {
    registro.escrituras.push({ b, ms: tiempo.reloj() });
    return guion.entregaOk ? OK : { ok: false, codigo: 'ENTREGA' };
  };
  const recolectar = async ({ ahoraMs, entregar, escribio }) => {
    registro.enVuelo += 1;
    registro.maxEnVuelo = Math.max(registro.maxEnVuelo, registro.enVuelo);
    try {
      if (guion.espera) await guion.espera;
      if (guion.lanza) throw new Error('VALOR-SECRETO');
      const r = guion.resultado();
      if (r.ok) {
        const e = await entregar(guion.bytes(ahoraMs));
        registro.corridas.push({ ahoraMs, escribio: escribio(), entrega: e });
        guion.despues?.();
        return e.ok ? r : { ok: false, paso: 4, codigo: 'ENTREGA', salida: SALIDAS.ENTREGA };
      }
      registro.corridas.push({ ahoraMs, escribio: escribio(), entrega: null });
      return r;
    } finally {
      registro.enVuelo -= 1;
    }
  };
  const bucle = crearBucle({
    recolectar,
    entregar: entregarReal,
    reloj: tiempo.reloj,
    programar,
    avisar: (linea) => { registro.avisos.push(linea); },
    marcarSucias: () => { registro.sucias += 1; },
  });
  return { tiempo, registro, guion, bucle };
}

/** Arranca y deja correr la primera corrida (en t = T0). */
export async function arrancar(m) {
  m.bucle.iniciar();
  await m.tiempo.avanzar(0);
}

