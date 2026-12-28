// Ayudas de las pruebas del flujo de eventos (SSE): fotos inventadas, escritura atómica y un cliente que analiza el flujo.
import { request } from 'node:http';
import { rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fotoObjeto, fotoTexto } from '../esquema/apoyo.mjs';

const PASO_MS = 5;
const ESPERA_MS = 4000;
const TEXTO_GRANDE = 4000;
const EVENTOS_GRANDES = 200;

/** Vigilante que no mueve nada solo: las pruebas piden la revisión a mano (`servidor.canal.revisar()`). */
export const VIGILANTE_QUIETO = Object.freeze({ vigilar: () => ({ on() {}, close() {} }), revisionMs: 3600 * 1000 });
export const FOTO_BASE = fotoTexto();
export { fotoObjeto };

/** La foto ficticia con un cambio pequeño (la fecha del primer ítem de la BANDEJA, con su formato real), distinto por `n`. */
export const fechaCon = (n) => `01-01 ${String(Math.floor(n / 60) % 24).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`;
export const fotoCon = (n) => {
  const foto = fotoObjeto();
  foto.bandeja[0].fecha = fechaCon(n);
  return JSON.stringify(foto);
};

/**
 * Validador de prueba que acepta cualquier JSON: la foto real ya no puede pesar ~850 KB (todos los textos van en null y el validador rechaza
 * texto), asi que el caso real del tope no se alcanza; estas pruebas ejercitan el MECANISMO del canal (corte del cliente lento, delta, tope) con
 * una foto armada directo e inyectada por `canal: { validar }`.
 */
export const VALIDAR_SIN_ESQUEMA = (texto) => ({ ok: true, foto: JSON.parse(texto) });

/** Una foto de ~850 KB armada directo (NO valida para el esquema real): el maximo de eventos con un detalle de TEXTO_GRANDE caracteres que depende de `variante`. */
export function fotoGrande(variante) {
  const foto = fotoObjeto();
  const base = foto.eventos.find((e) => e.tipo === 'MENSAJE');
  foto.eventos = Array.from({ length: EVENTOS_GRANDES }, (_, i) => ({
    ...base, hora: '10:00', texto: `mensaje inventado ${i}`, detalle: `${variante}`.repeat(TEXTO_GRANDE).slice(0, TEXTO_GRANDE),
  }));
  return JSON.stringify(foto);
}

/** Escribe `foto.json` en la raíz del servidor de prueba con rename atómico (como la entrega real). */
export async function escribirFoto(t, texto) {
  const temporal = join(t.raiz, '.foto.json.tmp-prueba');
  await writeFile(temporal, texto);
  await rename(temporal, join(t.raiz, 'foto.json'));
}

const esperar = (ms) => new Promise((r) => setTimeout(r, ms));

/** Espera a que `condicion()` sea verdadera; falla con el nombre dado si pasa el plazo. */
export async function hasta(condicion, nombre, ms = ESPERA_MS) {
  const inicio = Date.now();
  while (!condicion()) {
    if (Date.now() - inicio > ms) throw new Error(`no ocurrió: ${nombre}`);
    await esperar(PASO_MS);
  }
}

function analizarBloque(bloque) {
  const evento = { evento: null, id: null, data: null };
  for (const linea of bloque.split('\n')) {
    const i = linea.indexOf(': ');
    const [nombre, valor] = i < 0 ? [linea, ''] : [linea.slice(0, i), linea.slice(i + 2)];
    if (nombre === 'event') evento.evento = valor;
    else if (nombre === 'id') evento.id = valor;
    else if (nombre === 'data') evento.data = valor;
  }
  return evento;
}

/**
 * Pide `/eventos` y devuelve la respuesta cuando llegan los encabezados. `eventos` crece con cada mensaje completo;
 * `cuerpo` es el texto crudo; `cerrado()` dice si el servidor (o `cerrar()`) cortó el flujo.
 */
export function abrirFlujo(puerto, { cookie, metodo = 'GET', cabeceras = {}, ruta = '/eventos' } = {}) {
  return new Promise((resolver, rechazar) => {
    const encabezados = { Host: 'x', ...(cookie ? { Cookie: cookie } : {}), ...cabeceras };
    const peticion = request({ host: '127.0.0.1', port: puerto, path: ruta, method: metodo, agent: false, headers: encabezados }, (res) => {
      const flujo = { estado: res.statusCode, encabezados: res.headers, crudos: res.rawHeaders, eventos: [], cuerpo: '', fin: false };
      let resto = '';
      res.setEncoding('utf8');
      res.on('data', (trozo) => {
        flujo.cuerpo += trozo;
        resto += trozo;
        for (let i = resto.indexOf('\n\n'); i >= 0; i = resto.indexOf('\n\n')) {
          flujo.eventos.push(analizarBloque(resto.slice(0, i)));
          resto = resto.slice(i + 2);
        }
      });
      res.on('error', () => {});
      res.on('close', () => { flujo.fin = true; });
      flujo.cerrado = () => flujo.fin;
      flujo.cerrar = () => peticion.destroy();
      flujo.esperarEventos = (n, ms) => hasta(() => flujo.eventos.length >= n, `${n} eventos (hay ${flujo.eventos.length})`, ms);
      flujo.esperarCierre = (ms) => hasta(() => flujo.fin, 'cierre del flujo', ms);
      resolver(flujo);
    });
    peticion.on('error', rechazar);
    peticion.end();
  });
}
