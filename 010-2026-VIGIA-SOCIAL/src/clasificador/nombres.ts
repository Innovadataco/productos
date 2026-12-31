/**
 * Encuentra a la persona vigilada dentro de un texto. Se coteja sobre una proyección (NFKC, sin tildes, sin mayúsculas
 * y sin invisibles; la ñ se conserva) y se reemplaza sobre el texto original.
 *
 * Límites que no se resuelven: letras parecidas de otro alfabeto, apodos que no estén en los alias, nombres de terceros
 * escritos en claro, y un alias que además es palabra corriente («Luz»), que se tapa siempre.
 */

export interface Persona {
  readonly alias: readonly string[];
  readonly cuentas: readonly string[];
}

/** Desde este largo, un nombre se reconoce aunque venga pegado dentro de un hashtag o un dominio. */
const LARGO_PARA_CONTENIDO = 5;
const HASHTAG = /#([\p{L}\p{N}_]+)/gu;
const MARCADOR = /\[(?:persona|cuenta|enlace)\]/g;
const SEPARADORES = /[\s._-]+/;

export const plegar = (s: string): string =>
  s
    .normalize("NFKD")
    .replace(/\p{Default_Ignorable_Code_Point}/gu, "")
    .toLowerCase()
    .replace(/n\u0303/g, "ñ")
    .replace(/\p{M}/gu, "");

interface Clave {
  /** Sin separadores: para buscarla pegada. */
  readonly junta: string;
  readonly patron: string;
  /** Una cuenta suelta exige que no sea parte de otro usuario: ni letra, ni número, ni «_» al lado. */
  readonly esCuenta: boolean;
}

const escapar = (s: string) => s.replace(/[\^$\\.*+?()[\]{}|/]/g, "\\$&");

function claveDeAlias(alias: string): Clave[] {
  const palabras = plegar(alias).split(SEPARADORES).filter(Boolean);
  if (palabras.length === 0) return [];
  return [{ junta: palabras.join(""), patron: palabras.map(escapar).join("[\\s._-]*"), esCuenta: false }];
}

function claveDeCuenta(cuenta: string): Clave[] {
  const usuario = plegar(cuenta).replace(/^@+/, "").trim();
  if (usuario === "") return [];
  return [{ junta: usuario.replace(/_/g, ""), patron: escapar(usuario), esCuenta: true }];
}

const clavesDeAlias = (p: Persona) => p.alias.flatMap(claveDeAlias);
const clavesDeCuenta = (p: Persona) => p.cuentas.flatMap(claveDeCuenta);

/** El texto plegado y, por cada unidad suya, de qué tramo del original salió. */
interface Proyeccion {
  readonly original: string;
  readonly plano: string;
  readonly desde: readonly number[];
  readonly hasta: readonly number[];
}

function proyectar(original: string): Proyeccion {
  const trozos: string[] = [];
  const desde: number[] = [];
  const hasta: number[] = [];
  let posicion = 0;
  for (const letra of original) {
    const fin = posicion + letra.length;
    const plegada = plegar(letra);
    // Lo que no deja rastro (una tilde suelta, un invisible) se va con la letra anterior.
    if (plegada === "" && hasta.length > 0) hasta[hasta.length - 1] = fin;
    for (let i = 0; i < plegada.length; i++) {
      desde.push(posicion);
      hasta.push(fin);
    }
    trozos.push(plegada);
    posicion = fin;
  }
  return { original, plano: trozos.join(""), desde, hasta };
}

const letraEn = (p: Proyeccion, k: number): string => {
  const inicio = p.desde[k];
  return inicio === undefined ? "" : String.fromCodePoint(p.original.codePointAt(inicio) ?? 0).normalize("NFKC");
};

/** Límite de palabra: algo que no es letra a un lado, o el salto de minúscula a mayúscula («ElPérez», «ELPérez»). */
function esBorde(p: Proyeccion, k: number): boolean {
  if (k <= 0 || k >= p.plano.length) return true;
  if (p.desde[k - 1] === p.desde[k]) return false;
  if (!/\p{L}/u.test(p.plano.charAt(k - 1)) || !/\p{L}/u.test(p.plano.charAt(k))) return true;
  const [antes, aqui] = [letraEn(p, k - 1), letraEn(p, k)];
  if (!/^\p{Lu}/u.test(aqui)) return false;
  return /^\p{Ll}/u.test(antes) || (/^\p{Lu}/u.test(antes) && /^\p{Ll}/u.test(letraEn(p, k + 1)));
}

type Tramo = readonly [inicio: number, fin: number];

function apariciones(p: Proyeccion, { patron, esCuenta }: Clave): Tramo[] {
  const expresion = new RegExp(patron, "gu");
  const deUsuario = (letra: string) => /[\p{L}\p{N}_]/u.test(letra);
  const halladas: Tramo[] = [];
  for (let m = expresion.exec(p.plano); m; m = expresion.exec(p.plano)) {
    const [inicio, fin] = [m.index, m.index + m[0].length];
    const sirve = esCuenta
      ? !deUsuario(p.plano.charAt(inicio - 1)) && !deUsuario(p.plano.charAt(fin))
      : esBorde(p, inicio) && esBorde(p, fin);
    if (sirve) halladas.push([inicio, fin]);
    else expresion.lastIndex = inicio + 1;
  }
  return halladas;
}

/** Un hashtag que nombra a la persona se tapa entero: el resto del hashtag también habla de ella. */
function hashtagsQueNombran(p: Proyeccion, claves: readonly Clave[], halladas: readonly Tramo[]): Tramo[] {
  return [...p.plano.matchAll(HASHTAG)].flatMap((m): Tramo[] => {
    const [inicio, fin] = [m.index, m.index + m[0].length];
    const junto = (m[1] ?? "").replace(/_/g, "");
    const nombra =
      claves.some((c) => c.junta.length >= LARGO_PARA_CONTENIDO && junto.includes(c.junta)) ||
      halladas.some(([a, b]) => a > inicio && b <= fin);
    return nombra ? [[inicio, fin]] : [];
  });
}

function unir(tramos: readonly Tramo[]): Tramo[] {
  const unidos: Tramo[] = [];
  for (const [inicio, fin] of [...tramos].sort((a, b) => a[0] - b[0] || b[1] - a[1])) {
    const previo = unidos.at(-1);
    if (previo && inicio < previo[1]) unidos[unidos.length - 1] = [previo[0], Math.max(previo[1], fin)];
    else unidos.push([inicio, fin]);
  }
  return unidos;
}

/** Cambia por «[persona]» los alias y la cuenta propia escrita sin «@»; los marcadores ya puestos no se tocan. */
export function taparNombres(texto: string, persona: Persona): { readonly texto: string; readonly hubo: boolean } {
  const cuentas = clavesDeCuenta(persona).filter((c) => c.patron.length >= LARGO_PARA_CONTENIDO);
  const claves = [...clavesDeAlias(persona), ...cuentas];
  const p = proyectar(texto);
  const halladas = claves.flatMap((c) => apariciones(p, c));
  const marcadores = [...p.plano.matchAll(MARCADOR)].map((m): Tramo => [m.index, m.index + m[0].length]);
  const tramos = unir([...halladas, ...hashtagsQueNombran(p, claves, halladas)]).filter(
    ([a, b]) => !marcadores.some(([c, d]) => a < d && b > c),
  );
  let salida = "";
  let copiado = 0;
  for (const [a, b] of tramos) {
    salida += `${texto.slice(copiado, p.desde[a])}[persona]`;
    copiado = p.hasta[b - 1] ?? texto.length;
  }
  return { texto: salida + texto.slice(copiado), hubo: tramos.length > 0 };
}

/** Para lo que se va a tapar entero (enlace o correo): si la nombraba, la mención no se puede perder. */
export function nombraA(fragmento: string, persona: Persona): boolean {
  const p = proyectar(fragmento);
  const junto = p.plano.replace(/[^\p{L}\p{N}]/gu, "");
  return [...clavesDeAlias(persona), ...clavesDeCuenta(persona)].some((c) =>
    c.junta.length >= LARGO_PARA_CONTENIDO ? junto.includes(c.junta) : apariciones(p, { ...c, esCuenta: false }).length > 0,
  );
}
