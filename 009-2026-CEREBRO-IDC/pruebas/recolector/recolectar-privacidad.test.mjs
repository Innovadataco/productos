/**
 * Decision del dueno (ESPECIFICACION v0.19): la foto lleva el contenido real, sin filtro de
 * privacidad, SALVO el texto de los mensajes entre sesiones (SESION_MSG), que no sale (orden de Dirección, 17-12).
 * Lo que SI vale y fijan estas pruebas: esquema cerebro-2, foto.json en modo 600, el texto de la BANDEJA y la
 * ultima accion de las sesiones llegan tal cual dentro de los topes, y el estado en disco no guarda texto de la BANDEJA. Datos inventados: el repo es publico.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { MINUTO_MS, HORA_MS } from '../../recolector/constantes.mjs';
import { horaBogota } from '../../recolector/tiempo.mjs';
import { recolectar, dependenciasReales } from '../../recolector/recolectar.mjs';
import { crearGit } from '../../recolector/git.mjs';
import { conTemporal } from './apoyo/temporal.mjs';
import { entorno } from './apoyo/repo-git.mjs';
import { validarFoto as simulado } from './apoyo/validar-simulado.mjs';
import { montarEscenario, AHORA } from './apoyo/escenario.mjs';

const TOPE_TITULO = 300;

/** Textos inventados, armados al correr con un sufijo al azar. */
function textos() {
  const s = crypto.randomBytes(4).toString('hex');
  return {
    monto: ['7', '250', '000'].join('.'),
    persona: ['Marta', 'Ejemplo', s].join(' '),
    ruta: ['', 'Users', 'inventado', `ruta-${s}`].join('/'),
    tituloLargo: ['Informe', ...Array.from({ length: 30 }, (_, i) => `palabra-${s}-${i}`)].join(' '),
    horaMala: '9h7',
    cuerpo: `detalle-${s} con tilde: acción`,
    mensaje: ['respuesta', 'larga', s].join('-'),
    s,
  };
}

const item = (cabecera, titulo, cuerpo = '') => `- [ ] **${cabecera}** ${titulo}${cuerpo === '' ? '' : `\n  ${cuerpo}`}`;
const bandeja = (...l) => `# BANDEJA\n\n${l.join('\n')}\n`;
const git = crearGit({ entorno: entorno(AHORA) });

async function correr(esc) {
  const deps = dependenciasReales({ config: esc.config, validarFoto: simulado, git });
  const r = await recolectar({ config: esc.config, ahoraMs: AHORA, deps });
  const texto = r.ok ? fs.readFileSync(path.join(esc.rutas.entrega, 'foto.json'), 'utf8') : '';
  return { r, texto, foto: r.ok ? JSON.parse(texto) : null };
}

const escenarioBandeja = (d, t) => {
  const a = item(`De el Líder de Fábrica (sesión nueva) para Fábrica PI · 13-12 ${t.horaMala}`, `${t.tituloLargo} ${t.monto} ${t.ruta}`);
  const b = item(`De ${t.persona} para Líder de Fábrica · 13-12`, t.tituloLargo);
  const c = item('Para CEO IDC · 13-12', `${t.monto} ${t.ruta}`, t.cuerpo);
  return montarEscenario(d, {
    historial: [
      { texto: bandeja(a), ms: AHORA - 2 * HORA_MS },
      { texto: bandeja(a, b), ms: AHORA - HORA_MS },
      { texto: bandeja(a, b, c), ms: AHORA - 30 * MINUTO_MS },
    ],
  });
};

test('contenido: foto.json es cerebro-2, modo 600, y la BANDEJA llega con su texto y su cuerpo tal cual', async () => {
  await conTemporal(async (d) => {
    const t = textos();
    const esc = await escenarioBandeja(d, t);
    const { r, foto, texto } = await correr(esc);
    assert.equal(r.ok, true);
    assert.equal(foto.esquema, 'cerebro-2');
    assert.equal(fs.statSync(path.join(esc.rutas.entrega, 'foto.json')).mode & 0o777, 0o600);
    assert.equal(foto.cabecera.bandeja_abiertos, 3);
    assert.equal(foto.bandeja.length, 3);
    const ceo = foto.bandeja.find((i) => i.para === 'ceo_idc');
    assert.equal(ceo.titulo, `${t.monto} ${t.ruta}`);
    assert.equal(ceo.cuerpo, t.cuerpo);
    assert.equal(ceo.de, null);
    const largo = foto.bandeja.find((i) => i.para === 'fabrica_pi');
    assert.equal(largo.de, 'lider');
    assert.equal(largo.titulo.length, TOPE_TITULO);
    assert.ok(largo.titulo.endsWith('…'));
    assert.ok(largo.titulo.startsWith(`${t.horaMala} Informe palabra-`), 'la hora mal escrita no es una hora: queda en el titulo');
    assert.ok(texto.includes(t.monto) && texto.includes(t.ruta) && texto.includes('acción'));
  });
});

test('contenido: los eventos MENSAJE llevan texto y detalle, el rol con articulo y parentesis se reconoce y la hora sale del commit', async () => {
  await conTemporal(async (d) => {
    const t = textos();
    const esc = await escenarioBandeja(d, t);
    const { foto } = await correr(esc);
    const sinProducto = { repo: null, producto: null, cantidad: null, para_nombre: null, herramienta: null, objetivo: null };
    const corto = `${t.tituloLargo.slice(0, TOPE_TITULO - 1)}…`;
    assert.deepEqual(foto.eventos.filter((e) => e.tipo === 'MENSAJE'), [
      { hora: horaBogota(AHORA - 30 * MINUTO_MS), tipo: 'MENSAJE', de: null, para: 'ceo_idc', ...sinProducto, texto: `${t.monto} ${t.ruta}`, detalle: t.cuerpo },
      { hora: horaBogota(AHORA - HORA_MS), tipo: 'MENSAJE', de: null, para: 'lider', ...sinProducto, texto: corto, detalle: null },
      { hora: horaBogota(AHORA - 2 * HORA_MS), tipo: 'MENSAJE', de: 'lider', para: 'fabrica_pi', ...sinProducto, texto: `${t.horaMala} ${t.tituloLargo} ${t.monto} ${t.ruta}`.slice(0, TOPE_TITULO - 1) + '…', detalle: null },
    ]);
  });
});

test('contenido: estado.json no guarda el texto de la BANDEJA ni de las sesiones, solo lo que ya llevaba la foto de eventos', async () => {
  await conTemporal(async (d) => {
    const t = textos();
    const esc = await escenarioBandeja(d, t);
    assert.equal((await correr(esc)).r.ok, true);
    const estado = fs.readFileSync(path.join(esc.rutas.estado, 'estado.json'), 'utf8');
    assert.equal(estado.includes(t.cuerpo), false);
    assert.equal(estado.includes(t.persona), false);
  });
});

const linea = (id, tipo, ms, bloques) => JSON.stringify({
  type: tipo, timestamp: new Date(ms).toISOString(), sessionId: id, message: { role: tipo, content: bloques },
});

test('contenido: las sesiones aportan SESION_MSG solo como flecha (sin el texto del mensaje) y la ultima accion de cada rol; los estados siguen igual', async () => {
  await conTemporal(async (d) => {
    const t = textos();
    const esc = await montarEscenario(d, {
      sesionesLog: [
        '2027-01-15 09:00:00 ROL sesion-inventada-uno lider',
        '2027-01-15 09:00:00 ROL sesion-inventada-dos fabrica_pi',
        '2027-01-15 09:00:00 ROL sesion-inventada-tres desarrollo_inv',
      ],
      transcripciones: [
        { id: 'sesion-inventada-uno', lineas: [linea('sesion-inventada-uno', 'assistant', AHORA - MINUTO_MS / 2, [{ type: 'text', text: `haciendo ${t.mensaje}` }])], edadMin: 0 },
        {
          id: 'sesion-inventada-dos',
          lineas: [linea('sesion-inventada-dos', 'assistant', AHORA - 10 * MINUTO_MS, [{ type: 'tool_use', name: 'SendMessage', input: { to: 'Líder de Fábrica', message: t.mensaje } }])],
          edadMin: 10,
        },
      ],
    });
    const { r, foto } = await correr(esc);
    assert.equal(r.ok, true);
    assert.equal(foto.nodos.lider.estado, 'TRABAJANDO');
    assert.equal(foto.nodos.fabrica_pi.estado, 'ACTIVO');
    assert.equal(foto.nodos.desarrollo_inv.estado, 'EN_PAUSA');
    assert.equal(foto.nodos.ceo_idc.estado, 'SIN_DATO');
    assert.equal(foto.nodos.lider.ultima_texto, `haciendo ${t.mensaje}`);
    assert.equal(foto.nodos.lider.ultima_hora, horaBogota(AHORA - MINUTO_MS / 2));
    const msg = foto.eventos.filter((e) => e.tipo === 'SESION_MSG');
    assert.equal(msg.length, 1);
    assert.deepEqual([msg[0].de, msg[0].para, msg[0].texto, msg[0].detalle, msg[0].hora], ['fabrica_pi', 'lider', null, null, horaBogota(AHORA - 10 * MINUTO_MS)]);
    assert.equal(JSON.stringify(msg).includes(t.mensaje), false, 'el texto del mensaje no esta en el SESION_MSG');
    assert.ok(foto.eventos.some((e) => e.tipo === 'SESION' && e.de === 'lider' && e.texto === `haciendo ${t.mensaje}`));
  });
});
