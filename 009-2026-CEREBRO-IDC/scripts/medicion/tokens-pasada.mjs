/**
 * Programa hijo de la medicion de tokens: corre el contador de tokens del residente sobre una carpeta de transcripciones FICTICIAS (la primera
 * pasada y N lecturas de seguimiento, como las de cada minuto) y escribe sus tiempos en un JSON. Lo lanza `fase-tokens.mjs` bajo `/usr/bin/time`,
 * que mide el CPU y el RSS maximo de este proceso. Uso: `node tokens-pasada.mjs <proyectos> <salida.json> <seguimientos>`.
 */
import fs from 'node:fs';
import { crearContadorTokens } from '../../recolector/tokens.mjs';

const [proyectos, salida, seguimientos] = process.argv.slice(2);
const MS_POR_SEGUNDO = 10 ** 3;
const segundos = (inicio) => (performance.now() - inicio) / MS_POR_SEGUNDO;
const contador = crearContadorTokens({ proyectos, reloj: Date.now });
const t0 = performance.now();
await contador.esperarPrimeraPasada();
const primera = segundos(t0);
const lecturas = [];
for (let i = 0; i < Number(seguimientos); i += 1) {
  const t = performance.now();
  await contador.leer(Date.now(), { roles: new Map(), estado: { sesiones: {}, nombres: {} } });
  lecturas.push(segundos(t));
}
contador.detener();
const ordenadas = [...lecturas].sort((a, b) => a - b);
fs.writeFileSync(salida, JSON.stringify({ primeraPasadaS: primera, seguimientoMedianaS: ordenadas[Math.floor(ordenadas.length / 2)] ?? null, seguimientoMaxS: ordenadas.at(-1) ?? null }), { mode: 0o600 });
