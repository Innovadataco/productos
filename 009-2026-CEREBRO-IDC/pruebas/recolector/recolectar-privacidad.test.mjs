import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { fileURLToPath } from 'node:url';
import { MINUTO_MS, HORA_MS } from '../../recolector/constantes.mjs';
import { horaBogota } from '../../recolector/tiempo.mjs';
import { conTemporal } from './apoyo/temporal.mjs';
import { entorno } from './apoyo/repo-git.mjs';
import { validarFoto as simulado } from './apoyo/validar-simulado.mjs';
import { montarEscenario, AHORA } from './apoyo/escenario.mjs';

const REAL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../recolector');

/** Textos "sensibles" armados al correr: no estan escritos en el codigo. */
function secretos() {
  const s = crypto.randomBytes(4).toString('hex');
  return {
    monto: ['7', '250', '000'].join('.'),
    persona: ['Marta', 'Ejemplo', s].join(' '),
    ruta: ['', 'Users', 'inventado', `ruta-${s}`].join('/'),
    palabra: `palabra-${s}`,
    tituloLargo: ['Informe', ...Array.from({ length: 30 }, (_, i) => `palabra-${s}-${i}`)].join(' '),
    horaMala: '9h7',
    clave: ['clave', 'SECRETA', s].join('-'),
    mensaje: ['respuesta', 'privada', s].join('-'),
  };
}

const item = (cabecera, titulo) => `- [ ] **${cabecera}** ${titulo}`;
const bandeja = (...l) => `# BANDEJA\n\n${l.join('\n')}\n`;

/** Corre la recoleccion con los modulos de `base` (el real o una copia mutada) y devuelve el texto de la foto. */
async function correrCon(base, esc) {
  const cargar = async (nombre) => import(pathToFileURL(path.join(base, nombre)).href);
  const { recolectar, dependenciasReales } = await cargar('recolectar.mjs');
  const { crearGit } = await cargar('git.mjs');
  const git = crearGit({ entorno: entorno(AHORA) });
  const deps = dependenciasReales({ config: esc.config, validarFoto: simulado, git });
  const r = await recolectar({ config: esc.config, ahoraMs: AHORA, deps });
  const texto = r.ok ? fs.readFileSync(path.join(esc.rutas.entrega, 'foto.json'), 'utf8') : '';
  return { r, texto };
}

function buscarFugas(texto, s) {
  const fragmentos = [
    s.monto, s.persona, s.persona.split(' ')[1], s.ruta, '/Users', s.palabra, s.tituloLargo, 'Informe', s.horaMala, 'sesión', 'Líder', '13-12',
  ];
  return fragmentos.filter((f) => texto.includes(f));
}

const escenarioBandeja = (d, s) => {
  const a = item(`De el Líder de Fábrica (sesión nueva) para Fábrica PI · 13-12 ${s.horaMala}`, `${s.tituloLargo} ${s.monto} ${s.ruta}`);
  const b = item(`De ${s.persona} para Líder de Fábrica · 13-12`, s.tituloLargo);
  const c = item('Para CEO IDC · 13-12', `${s.monto} ${s.ruta}`);
  return montarEscenario(d, {
    historial: [
      { texto: bandeja(a), ms: AHORA - 2 * HORA_MS },
      { texto: bandeja(a, b), ms: AHORA - HORA_MS },
      { texto: bandeja(a, b, c), ms: AHORA - 30 * MINUTO_MS },
    ],
  });
};

test('criterio 2: con una BANDEJA con monto, ruta, persona, titulo largo, rol con articulo y parentesis y hora mal escrita, la foto no contiene ninguno', async () => {
  await conTemporal(async (d) => {
    const s = secretos();
    const esc = await escenarioBandeja(d, s);
    const { r, texto } = await correrCon(REAL, esc);
    assert.equal(r.ok, true);
    assert.deepEqual(buscarFugas(texto, s), []);
    assert.deepEqual(buscarFugas(fs.readFileSync(path.join(esc.rutas.estado, 'estado.json'), 'utf8'), s), []);
  });
});

test('criterio 2: el rol con articulo y parentesis se reconoce y la hora sale del commit, no del texto', async () => {
  await conTemporal(async (d) => {
    const s = secretos();
    const esc = await escenarioBandeja(d, s);
    const { texto } = await correrCon(REAL, esc);
    const foto = JSON.parse(texto);
    const sinProducto = { repo: null, producto: null, cantidad: null };
    assert.deepEqual(foto.eventos.filter((e) => e.tipo === 'MENSAJE'), [
      { hora: horaBogota(AHORA - 30 * MINUTO_MS), tipo: 'MENSAJE', de: null, para: 'ceo_idc', ...sinProducto },
      { hora: horaBogota(AHORA - HORA_MS), tipo: 'MENSAJE', de: null, para: 'lider', ...sinProducto },
      { hora: horaBogota(AHORA - 2 * HORA_MS), tipo: 'MENSAJE', de: 'lider', para: 'fabrica_pi', ...sinProducto },
    ]);
    assert.equal(foto.cabecera.bandeja_abiertos, 3);
  });
});

test('criterio 2 (mutacion): si el recolector copiara el texto del item a un campo, la busqueda literal lo detecta', async () => {
  await conTemporal(async (d) => {
    const copia = path.join(d, 'copia-recolector');
    fs.cpSync(REAL, copia, { recursive: true });
    const archivo = path.join(copia, 'bandeja.mjs');
    const original = fs.readFileSync(archivo, 'utf8');
    const origen = 'if (conDe) return armar(conDe[1], conDe[2], conDe[3], conDe[4]);';
    assert.ok(original.includes(origen));
    const mutado = original.replace(origen, "if (conDe) return { ...armar(conDe[1], conDe[2], conDe[3], conDe[4]), de: linea.replace(/[^\\x20-\\x7e]/g, '') };");
    assert.notEqual(mutado, original);
    fs.writeFileSync(archivo, mutado);
    const s = secretos();
    const esc = await escenarioBandeja(d, s);
    const { r, texto } = await correrCon(copia, esc);
    assert.equal(r.ok, true);
    assert.ok(buscarFugas(texto, s).length > 0);
  });
});

test('criterio 3: con transcripciones y registros de sesion con contenido, la foto solo lleva estados', async () => {
  await conTemporal(async (d) => {
    const s = secretos();
    const lineas = (id, tipo, ms) => JSON.stringify({
      type: tipo, timestamp: new Date(ms).toISOString(), sessionId: id, cwd: s.ruta, uuid: s.clave,
      message: { role: tipo, content: `${s.monto} ${s.clave} ${s.mensaje} ${s.persona}` }, usage: { input_tokens: 424242 },
    });
    const esc = await montarEscenario(d, {
      sesionesLog: [
        `2027-01-15 09:00:00 ROL sesion-inventada-uno lider`,
        `2027-01-15 09:00:00 ROL sesion-inventada-dos fabrica_pi`,
        `2027-01-15 09:00:00 ROL sesion-inventada-tres desarrollo_inv`,
      ],
      transcripciones: [
        { id: 'sesion-inventada-uno', lineas: [lineas('sesion-inventada-uno', 'user', AHORA - MINUTO_MS / 2)], edadMin: 0 },
        { id: 'sesion-inventada-dos', lineas: [lineas('sesion-inventada-dos', 'assistant', AHORA - 10 * MINUTO_MS)], edadMin: 10 },
      ],
    });
    const { r, texto } = await correrCon(REAL, esc);
    assert.equal(r.ok, true);
    const foto = JSON.parse(texto);
    assert.equal(foto.nodos.lider.estado, 'TRABAJANDO');
    assert.equal(foto.nodos.fabrica_pi.estado, 'ACTIVO');
    assert.equal(foto.nodos.desarrollo_inv.estado, 'EN_PAUSA');
    assert.equal(foto.nodos.ceo_idc.estado, 'SIN_DATO');
    for (const rol of ['ceo_idc', 'lider', 'fabrica_pi', 'desarrollo_pi', 'fabrica_inv', 'desarrollo_inv', 'fabrica_cerebro', 'desarrollo_cerebro']) {
      assert.deepEqual(Object.keys(foto.nodos[rol]), ['estado'], rol);
    }
    const fragmentos = [s.monto, s.clave, s.mensaje, s.persona, s.ruta, 'sesion-inventada', '424242', 'uuid', 'cwd', 'tokens', 'content'];
    for (const f of fragmentos) assert.equal(texto.includes(f), false, f);
    assert.equal(fs.readFileSync(path.join(esc.rutas.estado, 'estado.json'), 'utf8').includes(s.clave), false);
  });
});
