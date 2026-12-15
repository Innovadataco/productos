/**
 * Reloj y temporizadores falsos para el planificador del residente: nada espera de verdad.
 * `programar(fn, ms)` devuelve la funcion que lo cancela, igual que el real que cablea el residente.
 */

const cederTurno = () => new Promise((resolver) => { setImmediate(resolver); });

/**
 * @param {number} inicio instante inicial en ms
 * @returns {{
 *   reloj: () => number, programar: (fn: () => void, ms: number) => () => void,
 *   avanzar: (ms: number) => Promise<void>, retroceder: (ms: number) => void, activos: () => number, ceder: () => Promise<void>
 * }}
 */
export function crearRelojFalso(inicio) {
  let ahora = inicio;
  let serie = 0;
  let retrocedido = 0;
  const temporizadores = [];
  const siguiente = (limite) => temporizadores
    .filter((t) => t.activo && t.en <= limite)
    .sort((a, b) => a.en - b.en || a.serie - b.serie)[0];
  return {
    reloj: () => ahora,
    programar(fn, ms) {
      const t = { fn, en: ahora + ms, serie: serie += 1, activo: true };
      temporizadores.push(t);
      return () => { t.activo = false; };
    },
    /** Avanza el reloj `ms`, disparando en orden los temporizadores que vencen y dejando que cada corrida termine. */
    async avanzar(ms) {
      const base = ahora + ms;
      const antes = retrocedido;
      // Un salto hacia atras durante la llamada mueve tambien la meta (el reloj y los temporizadores se corrieron igual).
      const meta = () => base - (retrocedido - antes);
      for (let t = siguiente(meta()); t !== undefined; t = siguiente(meta())) {
        ahora = Math.max(ahora, t.en);
        t.activo = false;
        t.fn();
        await cederTurno();
      }
      ahora = meta();
      await cederTurno();
    },
    /** El reloj de pared salta hacia atras `ms`; los temporizadores (monotonicos) siguen faltando lo mismo. */
    retroceder(ms) {
      ahora -= ms;
      retrocedido += ms;
      for (const t of temporizadores) t.en -= ms;
    },
    activos: () => temporizadores.filter((t) => t.activo).length,
    ceder: cederTurno,
  };
}
