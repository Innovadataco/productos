/**
 * Instantanea de una carpeta: cada entrada con tipo, tamano, mtime exacto
 * (nanosegundos) y sha256 del contenido. Sirve para probar que algo no cambia
 * ni un byte ni un mtime (criterio 7), con prueba por mutacion.
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

/**
 * @param {string} raiz
 * @returns {Record<string, string>} ruta relativa -> descripcion
 */
export function instantanea(raiz) {
  const salida = {};
  const recorrer = (rel) => {
    const abs = path.join(raiz, rel);
    const st = fs.lstatSync(abs, { bigint: true });
    const base = `${st.isDirectory() ? 'd' : st.isSymbolicLink() ? 'l' : 'f'}|${st.size}|${st.mtimeNs}`;
    if (st.isDirectory()) {
      salida[rel || '.'] = base;
      for (const nombre of fs.readdirSync(abs).sort()) recorrer(path.join(rel, nombre));
    } else {
      const hash = st.isSymbolicLink() ? '' : crypto.createHash('sha256').update(fs.readFileSync(abs)).digest('hex');
      salida[rel] = `${base}|${hash}`;
    }
  };
  recorrer('');
  return salida;
}
