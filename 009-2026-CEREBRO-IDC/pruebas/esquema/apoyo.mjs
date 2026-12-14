// Apoyo de las pruebas del esquema de 009: lee la foto ficticia y arma variantes.
// Solo datos inventados. Las pruebas pueden usar node:; sitio/esquema/ no.
import { readFileSync } from 'node:fs';

const RUTA_FOTO = new URL('../fixtures/foto.ficticio.json', import.meta.url);

/** Texto exacto de la foto ficticia de FORMA §10. */
export function fotoTexto() {
  return readFileSync(RUTA_FOTO, 'utf8');
}

/** Copia nueva (mutable) de la foto ficticia ya leída. */
export function fotoObjeto() {
  return JSON.parse(fotoTexto());
}

/**
 * Foto ficticia modificada por `cambiar` (que recibe una copia mutable) y serializada.
 * @param {(foto: any) => void} cambiar
 * @returns {string}
 */
export function conCambio(cambiar) {
  const foto = fotoObjeto();
  cambiar(foto);
  return JSON.stringify(foto);
}

/**
 * Rellena con espacios finales (JSON válido) hasta `bytes` bytes ASCII exactos.
 * @param {string} texto ASCII
 * @param {number} bytes
 * @returns {string}
 */
export function rellenarA(texto, bytes) {
  if (texto.length > bytes) throw new Error('el texto ya excede el tamaño pedido');
  return texto + ' '.repeat(bytes - texto.length);
}

/**
 * Convierte un nodo del analizador estricto en un valor de JavaScript, para comparar
 * con `JSON.parse`. `__proto__` se define como clave propia, igual que hace `JSON.parse`.
 * @param {{tipo: string}} nodo
 * @returns {unknown}
 */
export function aValor(nodo) {
  switch (nodo.tipo) {
    case 'objeto': {
      const salida = {};
      for (const [clave, hijo] of nodo.pares) {
        Object.defineProperty(salida, clave, {
          value: aValor(hijo), enumerable: true, writable: true, configurable: true,
        });
      }
      return salida;
    }
    case 'arreglo': return nodo.items.map(aValor);
    case 'numero': return Number(nodo.lexema);
    case 'nulo': return null;
    default: return nodo.valor;
  }
}

const MARCADOR = '"@@CRUDO@@"';

/**
 * Foto ficticia con un lexema JSON crudo (por ejemplo `3.0`, `1e1`, `-0`) en `ruta`,
 * algo que `JSON.stringify` no puede escribir.
 * @param {(string|number)[]} ruta
 * @param {string} lexema
 * @returns {string}
 */
export function conCrudo(ruta, lexema) {
  const texto = conCambio((f) => {
    const padre = ruta.slice(0, -1).reduce((o, k) => o[k], f);
    padre[ruta.at(-1)] = '@@CRUDO@@';
  });
  if (!texto.includes(MARCADOR)) throw new Error('marcador no plantado');
  return texto.replace(MARCADOR, lexema);
}

/**
 * Asigna `valor` en `ruta` de una copia de la foto, junto con otros cambios coherentes.
 * @param {Array<[(string|number)[], unknown]>} cambios
 * @returns {string}
 */
export function conCambios(cambios) {
  return conCambio((f) => {
    for (const [ruta, valor] of cambios) {
      ruta.slice(0, -1).reduce((o, k) => o[k], f)[ruta.at(-1)] = valor;
    }
  });
}

/** Cambios para dejar Producción coherente con `estado`, `arriba` y `total`. */
export function produccion(estado, arriba, total) {
  return [
    [['nodos', 'produccion', 'estado'], estado],
    [['nodos', 'produccion', 'arriba'], arriba],
    [['nodos', 'produccion', 'total'], total],
  ];
}
