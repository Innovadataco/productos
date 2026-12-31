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
/** En texto corriente se exige más que en un hashtag o un dominio: «Ana Li» está dentro de «banalidad». */
const LARGO_PARA_PEGADO = 8;
const HASHTAG = /#([\p{L}\p{N}_]+)/gu;
const MARCADOR = /\[(?:persona|cuenta|enlace)\]/g;
const APOSTROFOS = /['’‘ʼ´`′＇]/g;
/** Con esto se parte un alias (ya plegado: todo apóstrofo es «'» y todo guion «-»). */
const SEPARADORES = /[\s._'\-/+·•|*]+/;
/** Lo que puede ir entre dos palabras de un alias: los separadores y, además, comillas, paréntesis y emojis. */
const ENTRE_PALABRAS = "[\\s._'\\-/+·•|*\"“”«»()\\p{Extended_Pictographic}\\p{Emoji_Modifier}]*";
const CODIFICADO = /(?:%[0-9a-f]{2})+/gi;

export const plegar = (s: string): string =>
  s
    // Antes de NFKD, que descompone «´» en un espacio y una tilde.
    .replace(APOSTROFOS, "'")
    .normalize("NFKD")
    .replace(/\p{Pd}/gu, "-")
    .replace(/\p{Default_Ignorable_Code_Point}/gu, "")
    .toLowerCase()
    .replace(/n\u0303/g, "ñ")
    .replace(/\p{M}/gu, "");

interface Clave {
  /** Sin separadores: para buscarla pegada. */
  readonly junta: string;
  readonly patron: string;
  /** Una cuenta suelta exige que no sea parte de otro usuario: ni letra ni número al lado, salvo «_» de adorno. */
  readonly esCuenta: boolean;
  /** Letras de la cuenta tal como es, o del alias junto. */
  readonly largo: number;
  /** Nombre y apellido escritos juntos se reconocen sin límite de palabra («eljuanpérez»). */
  readonly valePegada: boolean;
}

const escapar = (s: string) => s.replace(/[\^$\\.*+?()[\]{}|/]/g, "\\$&");

function claveDeAlias(alias: string): Clave[] {
  const palabras = plegar(alias).split(SEPARADORES).filter(Boolean);
  if (palabras.length === 0) return [];
  const junta = palabras.join("");
  const valePegada = palabras.length > 1 && junta.length >= LARGO_PARA_PEGADO;
  const patron = palabras.map(escapar).join(ENTRE_PALABRAS);
  return [{ junta, patron, esCuenta: false, largo: junta.length, valePegada }];
}

/** Los «_» de la cuenta son opcionales y también pueden escribirse como espacio o punto. */
function claveDeCuenta(cuenta: string): Clave[] {
  const usuario = plegar(cuenta).replace(/^@+/, "").trim();
  const partes = usuario.split("_").filter(Boolean);
  if (partes.length === 0) return [];
  const patron = partes.map(escapar).join("[\\s._]*");
  return [{ junta: partes.join(""), patron, esCuenta: true, largo: usuario.length, valePegada: false }];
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

/** La cuenta, con sus «_» de adorno. Se miran aquí y no en el patrón, que con muchos «_» sería cuadrático. */
function tramoDeCuenta(plano: string, [inicio, fin]: Tramo): Tramo | null {
  let [desde, hasta] = [inicio, fin];
  while (plano.charAt(desde - 1) === "_") desde -= 1;
  while (plano.charAt(hasta) === "_") hasta += 1;
  const pegada = /[\p{L}\p{N}]/u;
  return pegada.test(plano.charAt(desde - 1)) || pegada.test(plano.charAt(hasta)) ? null : [desde, hasta];
}

function apariciones(p: Proyeccion, { patron, esCuenta, junta, valePegada }: Clave): Tramo[] {
  const expresion = new RegExp(patron, "gu");
  const halladas: Tramo[] = [];
  for (let m = expresion.exec(p.plano); m; m = expresion.exec(p.plano)) {
    const tramo: Tramo = [m.index, m.index + m[0].length];
    const conBordes = () => (esBorde(p, tramo[0]) && esBorde(p, tramo[1]) ? tramo : null);
    const hallado = esCuenta
      ? tramoDeCuenta(p.plano, tramo)
      : valePegada && m[0] === junta
        ? tramo
        : conBordes();
    if (hallado) halladas.push(hallado);
    else expresion.lastIndex = m.index + 1;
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
  const cuentas = clavesDeCuenta(persona).filter((c) => c.largo >= LARGO_PARA_CONTENIDO);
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

/** Los «%20» o «%C3%A9» de un enlace; lo que no sea UTF-8 válido se deja como está. */
const descodificar = (texto: string) =>
  texto.replace(CODIFICADO, (trozo) => {
    try {
      return decodeURIComponent(trozo);
    } catch {
      return trozo;
    }
  });

/** Para lo que se va a tapar entero (enlace o correo): si la nombraba, la mención no se puede perder. */
export function nombraA(fragmento: string, persona: Persona): boolean {
  const p = proyectar(descodificar(fragmento));
  const junto = p.plano.replace(/[^\p{L}\p{N}]/gu, "");
  return [...clavesDeAlias(persona), ...clavesDeCuenta(persona)].some((c) =>
    c.junta.length >= LARGO_PARA_CONTENIDO ? junto.includes(c.junta) : apariciones(p, { ...c, esCuenta: false }).length > 0,
  );
}
