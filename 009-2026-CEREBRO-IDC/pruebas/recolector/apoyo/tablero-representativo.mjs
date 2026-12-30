// TABLERO inventado con la FORMA del real (nada del real): filas IDC con codigos, CGR, INV con categorias, estados de las cuatro clases, «actualizado dd-mm», la hora de despliegue de [008],
// «Arranque · fase A en construccion» y «PR 3 de la fase A (...) → fase B...», enlaces, <br>, negritas, tildes, montos y numero-ano de contrato. Lo usa la prueba de igualdad de salida.
import { CABECERA } from './tablero-hostil.mjs';

const TEXTO_LARGO = 'detalle inventado que sigue y sigue sin decir nada real '.repeat(14);

export const TABLERO_REPRESENTATIVO = [
  '# TABLERO inventado',
  '',
  'Texto suelto de la primera parte, que no sale.',
  '',
  CABECERA.trimEnd(),
  '| IDC | [002] Protección Infantil inventada | 17-feb · **En pausa** (Persona) · detalle | PR 4 de la fase B (texto inventado) → fase C | 13-mar | — | [ficha](x.md) |',
  '| IDC | [006] BI de ejemplo — con detalle | 05-03 · En curso: algo largo | Hito sin forma | ~13-mar | — | [ficha](y.md) |',
  '| IDC | [007] Sitio de ejemplo | 17-02 · Cerrada: cierre de ejemplo | — | — | — | x |',
  '| IDC | [008] Inversiones inventado | En curso · 07-03 09:40 en producción abcdef0 · mas texto | PR 2 | 20-mar | — | x |',
  '| IDC | [008] Otra inventada | 28-02 07:44: en producción a1b2c3d4 (sin más) | — | — | — | x |',
  `| IDC | [009] Cerebro de ejemplo | Arranque · fase A en construcción (${TEXTO_LARGO}) · actualizado 07-03 09:40 | PR 3 de la fase A (texto inventado entre paréntesis) → fase B texto inventado, otra frase | 5-abr | — | [ficha](z.md) |`,
  '| IDC | [010] Vigía de ejemplo | Arranque · fase A en construcción | PR 1 de la fase A | — | — | x |',
  '| IDC | [010] Vigía, segunda | Arranque, fase B | PR 12 → fase C: texto inventado | — | — | x |',
  '| IDC | [TAR] Tarea de ejemplo | Máxima prioridad · 3-4 veces | Hito | 5-ene | — | x |',
  '| IDC | Fila de [008] sin código propio | En curso | — | — | — | x |',
  '| IDC | Contrato 453-2025 de ejemplo con $1.500 y 20M inventados · nota | **En producción** y cerrado | — | CONPES 2027 | — | x |',
  '| IDC | Título con [enlace](https://ejemplo.example/a) y<br>salto y `código` | Fase B en construcción · pagos por $9.876.543 | PR 7 de la fase B | 31-02 | — | x |',
  '| IDC | Título muy largo ' + 'palabra '.repeat(30) + ' final | 8-mar · Fase C | PR 9999 | 9-mar | — | x |',
  '| CGR | Estudio de ejemplo (en gestión: 099) | **En pausa** (Persona, 17-feb) · detalle | Hito de ejemplo | 13-feb | — | [ficha](x.md) |',
  '| CGR | Estudio con monto $1.500 y 20M inventados · nota | **Cerrada (17-feb): cierre de ejemplo** | — | — | — | x |',
  '| cgr | Estudio en minúscula | Sin nada reconocible | — | 10-mar | — | x |',
  '| OTRA | Area desconocida de ejemplo | En curso | — | — | — | x |',
  '| INV | Ahorro programado de ejemplo | Negocio cerrado | — | 02-mar | — | x |',
  '| INV | Ahorro de ejemplo dos | En espera de una respuesta | PR 3 | 9-feb | — | x |',
  '| INV | Portafolio demo | Arranque · fase A | PR 1 | — | — | x |',
  '| INV | Lote de prueba con retención | Análisis hecho | — | — | En espera de algo | x |',
  '| INV | Crédito ficticio A | 1-mar · en curso | — | — | — | x |',
  '| INV | Algo sin palabra clave | — | — | — | — | x |',
  '|  |  |  |  |  |  |  |',
  '',
  'Otro texto suelto entre tablas, no sale.',
  '',
  '| Otra tabla | sin columnas conocidas |',
  '| --- | --- |',
  '| a | b |',
  '',
  '| Iniciativa | Próximo hito | Área | Estado | Extra |',
  '|:---|---:|:---:|---|---|',
  '| [009] Segunda tabla inventada | PR 6 de la fase B | IDC | Arranque · fase B | z |',
  '| [006] Con pocas celdas | PR 2',
  '| [006] Con celdas de más | PR 2 | IDC | En pausa | z | y | w | v |',
].join('\n');

/** La misma, con fin de linea CRLF. */
export const TABLERO_REPRESENTATIVO_CRLF = TABLERO_REPRESENTATIVO.replaceAll('\n', '\r\n');
