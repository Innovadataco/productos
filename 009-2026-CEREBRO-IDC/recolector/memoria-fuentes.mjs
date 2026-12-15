/**
 * Memoria por fuente del residente: envuelve el `REGISTRO` de `fuentes.mjs` (sin tocarlo) y devuelve un
 * `registro` que `leerFuentes({registro})` usa tal cual. Una fuente devuelve el valor guardado si no esta
 * marcada sucia y tiene menos de `LATIDO_FOTO_MS`; si no, se relee y se guarda. `estado` y `despliegues`
 * NUNCA se guardan (se leen siempre). El latido relee todo: lo mas viejo que puede salir es de un latido.
 * Quien vigila el disco marca sucia SU fuente con `marcarSucia(nombre)`.
 *
 * Lo que sirve la memoria no repite lo que ya produjo: los commits que la lectura marco `nuevo` ya dieron su
 * evento en la corrida que los leyo, y desde la cache salen como no nuevos (si no, cada corrida repetiria el
 * evento COMMIT en el estado).
 *
 * Cada fuente tiene una generacion: marcarla la sube, y lo guardado solo vale si lo leyo con la
 * generacion vigente (una marca que llega durante la lectura no se pierde).
 */
import { REGISTRO, NOMBRES_FUENTES } from './fuentes.mjs';
import { LATIDO_FOTO_MS } from './constantes.mjs';
import { congelar, ok, falla } from './resultado.mjs';

/** Fuentes que se leen en cada corrida, siempre: su disco o su proceso no se vigila bien. */
const SIEMPRE_LEIDAS = congelar(['estado', 'despliegues']);

/** Lo que cambia al servir una fuente desde la cache, por nombre de fuente. */
const AL_SERVIR = congelar({
  commits: (valor) => (Array.isArray(valor?.commits) ? congelar({ ...valor, commits: valor.commits.map((c) => ({ ...c, nuevo: false })) }) : valor),
});

/** @returns {{ok: true, valor: any}} el resultado guardado, ajustado para servirse otra vez */
const servir = (nombre, resultado) => (Object.hasOwn(AL_SERVIR, nombre) ? { ok: true, valor: AL_SERVIR[nombre](resultado.valor) } : resultado);

const esNombreConocido = (nombre) => typeof nombre === 'string' && NOMBRES_FUENTES.includes(nombre);

/**
 * @param {{registro?: ReadonlyArray<{nombre: string, leer: Function}>}} [datos]
 * @returns {{
 *   registro: ReadonlyArray<{nombre: string, leer: Function}>,
 *   marcarSucia: (nombre: string) => Readonly<{ok: true, valor: true}|{ok: false, codigo: 'FUENTE'}>,
 *   marcarTodas: () => Readonly<{ok: true, valor: true}>
 * }}
 */
export function crearMemoriaFuentes({ registro = REGISTRO } = {}) {
  const guardado = new Map();
  const generacion = new Map(NOMBRES_FUENTES.map((n) => [n, 0]));

  const envolver = (fuente) => {
    const { nombre, leer } = fuente;
    if (SIEMPRE_LEIDAS.includes(nombre) || !esNombreConocido(nombre)) return fuente;
    return Object.freeze({
      nombre,
      leer: async (config, deps, ahoraMs, previos) => {
        const previo = guardado.get(nombre);
        const edad = previo === undefined ? -1 : ahoraMs - previo.ms;
        if (previo !== undefined && previo.generacion === generacion.get(nombre) && edad >= 0 && edad < LATIDO_FOTO_MS) return servir(nombre, previo.resultado);
        const antes = generacion.get(nombre);
        guardado.delete(nombre);
        const resultado = await leer(config, deps, ahoraMs, previos);
        if (resultado?.ok === true) guardado.set(nombre, { resultado, ms: ahoraMs, generacion: antes });
        return resultado;
      },
    });
  };

  return Object.freeze({
    registro: Object.freeze(registro.map(envolver)),
    marcarSucia(nombre) {
      if (!esNombreConocido(nombre)) return falla('FUENTE');
      generacion.set(nombre, generacion.get(nombre) + 1);
      return ok(true);
    },
    marcarTodas() {
      for (const nombre of NOMBRES_FUENTES) generacion.set(nombre, generacion.get(nombre) + 1);
      return ok(true);
    },
  });
}
