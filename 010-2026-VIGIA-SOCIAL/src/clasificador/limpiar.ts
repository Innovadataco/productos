export interface Persona {
  readonly alias: readonly string[];
  readonly cuentas: readonly string[];
}
export interface TextoLimpio {
  readonly texto: string;
  readonly usuariosIniciales: readonly string[];
  readonly mencionaALaPersona: boolean;
}

// Toda expresión de aquí arranca en un solo punto de cada tramo (ancla o mirada atrás): sin retroceso cuadrático.

/** Invisibles que partirían un nombre o una «@». El unidor de emojis (U+200D) solo se quita entre letras. */
const INVISIBLES = /[\u00AD\u200B\u200C\u200E\u200F\u202A-\u202E\u2060\u2066-\u2069\uFEFF]|(?<=\p{L})\u200D(?=\p{L})/gu;
const CORCHETES = /([[\uFF3B\u3010\u3014\u27E6])([^[\]\uFF3B\uFF3D\u3010\u3011\u3014\u3015\u27E6\u27E7]{0,30})([\]\uFF3D\u3011\u3015\u27E7])/gu;
const MARCADORES: ReadonlySet<string> = new Set(["persona", "cuenta", "enlace"]);

const CON_ESQUEMA = /(?:https?|ftp):\/\/\S+/giu;
const CORREO = /(?<![\p{L}\p{M}\p{N}._%+-])[\p{L}\p{M}\p{N}._%+-]+(?<!\.)[@\uFF20][\p{L}\p{M}\p{N}-]+(?:\.[\p{L}\p{M}\p{N}-]+)+/gu;
const CON_WWW = /(?<![\p{L}\p{N}])www\.\S+/giu;
/**
 * Sin ruta, solo terminaciones conocidas y en minúscula («mal.Pero» no es un enlace); con ruta, cualquiera.
 * Lo que sigue a una «@» es un usuario, no un dominio.
 */
const DOMINIO =
  /(?<![\p{L}\p{M}\p{N}._@\uFF20-])(?:[\p{L}\p{M}\p{N}_-]+\.)+(?:(?:com|net|org|co|io|ly|info|app|example)(?![\p{L}\p{N}_-])(?:[/?#]\S*)?|\p{L}{2,}\/\S*)/gu;
const PUNTUACION_FINAL: ReadonlySet<string> = new Set([".", ",", ";", ":", "!", "?", ")", "]", "}", "»", "\"", "'", "…", "”"]);

const INICIAL = /[\s.,;:]*[@\uFF20]+([\p{L}\p{M}\p{N}_]+)/uy;
const INTERIOR = /(?<![@\uFF20])[@\uFF20]+([\p{L}\p{M}\p{N}_]+)/gu;

const claveCuenta = (s: string) => s.normalize("NFKC").replace(/^@+/, "").toLowerCase();
const plegar = (s: string) => s.normalize("NFKD").replace(/\p{M}/gu, "").trim().toLowerCase();

/** Un «[persona]» escrito por un tercero no puede pasar por marcador nuestro: queda entre paréntesis. */
function neutralizarMarcadores(texto: string): string {
  return texto.replace(CORCHETES, (todo, _abre, dentro: string) =>
    MARCADORES.has(plegar(dentro)) ? `(${dentro})` : todo,
  );
}

/** La puntuación pegada al final es de la frase, no del enlace. */
function marcarEnlace(enlace: string): string {
  let fin = enlace.length;
  while (fin > 0 && PUNTUACION_FINAL.has(enlace.charAt(fin - 1))) fin -= 1;
  return `[enlace]${enlace.slice(fin)}`;
}

/** El orden importa: un enlace puede traer «@», y un correo no se puede partir como dominio ni como «@». */
function taparEnlacesYCorreos(texto: string): string {
  return texto
    .replace(CON_ESQUEMA, marcarEnlace)
    .replace(CORREO, "[cuenta]")
    .replace(CON_WWW, marcarEnlace)
    .replace(DOMINIO, marcarEnlace);
}

function separarIniciales(texto: string): { readonly resto: string; readonly usuarios: readonly string[] } {
  const usuarios: string[] = [];
  let fin = 0;
  INICIAL.lastIndex = 0;
  for (let hallado = INICIAL.exec(texto); hallado; hallado = INICIAL.exec(texto)) {
    usuarios.push(hallado[1] ?? "");
    fin = INICIAL.lastIndex;
  }
  return { resto: texto.slice(fin), usuarios: Object.freeze(usuarios) };
}

/** El alias ya plegado, con las tildes del texto admitidas tras cada letra y cualquier espacio entre palabras. */
function patronDeAlias(alias: string): string {
  return alias
    .split(/\s+/)
    .map((palabra) => [...palabra].map((c) => `${c.replace(/[\^$\\.*+?()[\]{}|/]/g, "\\$&")}\\p{M}*`).join(""))
    .join("\\s+");
}

/** Los marcadores propios van primero en la alternativa: un alias como «cuenta» no los daña. */
function taparAlias(texto: string, alias: readonly string[]): { readonly texto: string; readonly hubo: boolean } {
  const plegados = alias.map(plegar).filter((a) => a !== "");
  if (plegados.length === 0) return { texto, hubo: false };
  const ordenados = [...plegados].sort((a, b) => b.length - a.length).map(patronDeAlias);
  const patron = new RegExp(
    `(\\[(?:persona|cuenta|enlace)\\])|(?<![\\p{L}\\p{M}\\p{N}_])(?:${ordenados.join("|")})(?![\\p{L}\\p{N}_])`,
    "giu",
  );
  let hubo = false;
  const salida = texto.normalize("NFD").replace(patron, (todo, marcador: string | undefined) => {
    if (marcador) return todo;
    hubo = true;
    return "[persona]";
  });
  return { texto: salida.normalize("NFC"), hubo };
}

export function limpiarTexto(crudo: string, persona: Persona): TextoLimpio {
  const propias = new Set(persona.cuentas.map(claveCuenta));
  const visible = neutralizarMarcadores(crudo.replace(INVISIBLES, "").normalize("NFC"));
  const { resto, usuarios } = separarIniciales(taparEnlacesYCorreos(visible));
  let mencionada = usuarios.some((u) => propias.has(claveCuenta(u)));
  const sinCuentas = resto.replace(INTERIOR, (_todo, usuario: string) => {
    const esPropia = propias.has(claveCuenta(usuario));
    mencionada ||= esPropia;
    return esPropia ? "[persona]" : "[cuenta]";
  });
  const { texto, hubo } = taparAlias(sinCuentas, persona.alias);
  return Object.freeze({ texto: texto.trim(), usuariosIniciales: usuarios, mencionaALaPersona: mencionada || hubo });
}
