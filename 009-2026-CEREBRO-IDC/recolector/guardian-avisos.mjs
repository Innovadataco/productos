/**
 * Guardian de avisos del residente: las lineas fijas que las fuentes escriben en cada corrida (un plist
 * ausente, una transcripcion ilegible) no pueden llenar el log de launchd, que no rota. Cada linea distinta
 * pasa a lo sumo una vez por `AVISO_REPETIR_MS`; las demas solo se cuentan. Nunca se imprime lo suprimido.
 * Las lineas son un conjunto fijo y corto (constantes del codigo), asi que el registro no crece sin limite.
 */
import { AVISO_REPETIR_MS } from './constantes.mjs';

/**
 * @param {{escribir: (linea: string) => void, reloj: () => number}} deps
 * @returns {Readonly<{registrar: (linea: string) => void, suprimidas: () => number}>}
 */
export function crearGuardianAvisos({ escribir, reloj }) {
  const ultima = new Map();
  let suprimidas = 0;
  return Object.freeze({
    registrar(linea) {
      const ahora = reloj();
      const antes = ultima.get(linea);
      // `ahora < antes`: el reloj retrocedio, no se calla para siempre.
      if (antes !== undefined && ahora >= antes && ahora - antes < AVISO_REPETIR_MS) {
        suprimidas += 1;
        return;
      }
      try {
        escribir(linea);
        ultima.set(linea, ahora);
      } catch {
        // un aviso que falla no tumba la corrida
      }
    },
    suprimidas: () => suprimidas,
  });
}
