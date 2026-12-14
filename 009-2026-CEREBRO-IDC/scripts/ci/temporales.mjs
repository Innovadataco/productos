// Carpetas temporales de las pruebas de CI: se crean con un nombre único por proceso
// (`cerebro-<etiqueta>-<pid>-XXXXXX` en os.tmpdir()), se borran al final y, si después de borrar
// queda alguna carpeta de este proceso, `cerrar()` lanza: una prueba que filtra temporales da rojo.
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/** Carpetas `cerebro-*` de este proceso que existen ahora en os.tmpdir(). */
export function propiasEnTmp() {
  return readdirSync(tmpdir()).filter((n) => n.startsWith('cerebro-') && n.includes(`-${process.pid}-`));
}

/** Registro de temporales de un archivo de pruebas: `crear(etiqueta)` y `cerrar()` (en `after()`). */
export function crearTemporales() {
  const creados = [];
  return {
    crear(etiqueta) {
      const dir = mkdtempSync(join(tmpdir(), `cerebro-${etiqueta}-${process.pid}-`));
      creados.push(dir);
      return dir;
    },
    cerrar() {
      for (const dir of creados) rmSync(dir, { recursive: true, force: true });
      const restantes = propiasEnTmp();
      for (const nombre of restantes) rmSync(join(tmpdir(), nombre), { recursive: true, force: true });
      if (restantes.length > 0) throw new Error(`quedaron ${restantes.length} temporal(es) sin borrar: ${restantes.join(', ')}`);
    },
  };
}
