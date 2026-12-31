import { nombraA, plegar, taparNombres, type Persona } from "@/clasificador/nombres";

export type { Persona };

export interface TextoLimpio {
  readonly texto: string;
  readonly usuariosIniciales: readonly string[];
  readonly mencionaALaPersona: boolean;
}

// Las expresiones arrancan en un solo punto de cada tramo (ancla o mirada atrás) para no volverse cuadráticas; lo
// comprueban las pruebas con textos adversos.

/**
 * Invisibles y de formato: parten un nombre o una «@». El unidor, el selector de variante y las etiquetas se conservan
 * solo cuando siguen a un emoji (o a la tecla de «1️⃣»).
 */
const INVISIBLES =
  /(?![\u200D\uFE0E\uFE0F\u{E0020}-\u{E007F}])[\p{Cf}\p{Default_Ignorable_Code_Point}]|(?<![\p{Extended_Pictographic}\p{Emoji_Modifier}\uFE0E\uFE0F\u{E0020}-\u{E007E}0-9#*])[\u200D\uFE0E\uFE0F\u{E0020}-\u{E007F}]/gu;
const CORCHETES =
  /([[\uFF3B\u3010\u3014\u27E6])([^[\]\uFF3B\uFF3D\u3010\u3011\u3014\u3015\u27E6\u27E7]*)([\]\uFF3D\u3011\u3015\u27E7])/gu;
const MARCADORES: ReadonlySet<string> = new Set(["persona", "cuenta", "enlace"]);

/** Lo que puede ir dentro de un enlace: se corta en espacios, comillas y cierres; un paréntesis, solo si va en pareja. */
const EN_RUTA = String.raw`(?:[^\s"'“”‘’«»<>(){}\[\]]|\([^\s()]*\))`;
/** Lo que no puede preceder a un dominio. Lo que sigue a una «@» es un usuario, no un dominio. */
const ANTES = String.raw`(?<![\p{L}\p{M}\p{N}._@\uFF20\uFE6B-])`;
const ETIQUETAS = String.raw`(?:[\p{L}\p{M}\p{N}_-]+\.)+`;
const SIN_RUTA = "com|net|org|co|io|ly|info|app|example";
const CON_RUTA = "COM|NET|ORG|CO|cl|mx|ar|pe|ec|es|us|me|tv|be|gg";

const CON_ESQUEMA = new RegExp(`(?:https?|ftp):\\/\\/${EN_RUTA}+`, "giu");
const CORREO =
  /(?<![\p{L}\p{M}\p{N}._%+\-@\uFF20\uFE6B])[\p{L}\p{M}\p{N}._%+-]+(?<!\.)[@\uFF20\uFE6B][\p{L}\p{M}\p{N}_-]+(?:\.[\p{L}\p{M}\p{N}_-]+)*/gu;
const CON_WWW = new RegExp(`(?<![\\p{L}\\p{N}])www\\.${EN_RUTA}+`, "giu");
/** Cualquier cosa con forma de dominio: solo se tapa si nombra a la persona. */
const CUALQUIER_DOMINIO = new RegExp(`${ANTES}(${ETIQUETAS})(\\p{L}{2,})([/?#]${EN_RUTA}*)?`, "gu");
/** Sin ruta, solo terminaciones conocidas y en minúscula («mal.Pero» no es un enlace). */
const DOMINIO_CONOCIDO = new RegExp(
  `${ANTES}${ETIQUETAS}(?:(?:${SIN_RUTA})(?![\\p{L}\\p{N}_-])(?:[/?#]${EN_RUTA}*)?|(?:${CON_RUTA})\\/${EN_RUTA}*)`,
  "gu",
);
/** Con otra terminación hace falta ruta, letras sin tilde y que no parezcan dos palabras («sí.no/tal»). */
const DOMINIO_CON_RUTA = new RegExp(`${ANTES}(?:[A-Za-z0-9_-]+\\.)+(?:\\p{Ll}{2,}|\\p{Lu}{2,})\\/${EN_RUTA}*`, "gu");
const PUNTUACION_FINAL: ReadonlySet<string> = new Set([".", ",", ";", ":", "!", "?", "…"]);

const INICIAL = /[\s.,;:]*[@\uFF20\uFE6B]+([\p{L}\p{M}\p{N}_]+)/uy;
const INTERIOR = /(?<![@\uFF20\uFE6B])[@\uFF20\uFE6B]+([\p{L}\p{M}\p{N}_]+)/gu;

const claveCuenta = (s: string) => s.normalize("NFKC").replace(/^@+/, "").toLowerCase();

/** Un «[persona]» escrito por un tercero no puede pasar por marcador nuestro: queda entre paréntesis. */
function neutralizarMarcadores(texto: string): string {
  return texto.replace(CORCHETES, (todo, _abre, dentro: string) =>
    MARCADORES.has(plegar(dentro).trim()) ? `(${dentro})` : todo,
  );
}

/** La puntuación pegada al final es de la frase, no del enlace. */
function marcarEnlace(enlace: string): string {
  let fin = enlace.length;
  while (fin > 0 && PUNTUACION_FINAL.has(enlace.charAt(fin - 1))) fin -= 1;
  return `[enlace]${enlace.slice(fin)}`;
}

/** Una terminación desconocida y con mayúscula inicial, sin ruta, parece el comienzo de otra frase. */
function pareceFrase(final: string, ruta: string | undefined): boolean {
  return !ruta && /^\p{Lu}\p{Ll}+$/u.test(final) && !new RegExp(`^(?:${SIN_RUTA})$`, "i").test(final);
}

/** El orden importa: un enlace puede traer «@», y un correo no se puede partir como dominio ni como «@». */
function taparEnlacesYCorreos(texto: string, persona: Persona): { readonly texto: string; readonly nombraba: boolean } {
  let nombraba = false;
  const tapar = (marcar: (hallado: string) => string) => (hallado: string) => {
    nombraba ||= nombraA(hallado, persona);
    return marcar(hallado);
  };
  const salida = texto
    .replace(CON_ESQUEMA, tapar(marcarEnlace))
    .replace(CORREO, tapar(() => "[cuenta]"))
    .replace(CON_WWW, tapar(marcarEnlace))
    .replace(CUALQUIER_DOMINIO, (todo, etiquetas: string, final: string, ruta: string | undefined) => {
      if (!nombraA(etiquetas, persona) || pareceFrase(final, ruta)) return todo;
      return tapar(marcarEnlace)(todo);
    })
    .replace(DOMINIO_CONOCIDO, tapar(marcarEnlace))
    .replace(DOMINIO_CON_RUTA, tapar(marcarEnlace));
  return { texto: salida, nombraba };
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

export function limpiarTexto(crudo: string, persona: Persona): TextoLimpio {
  const propias = new Set(persona.cuentas.map(claveCuenta));
  const visible = neutralizarMarcadores(crudo.replace(INVISIBLES, "").normalize("NFC"));
  const tapado = taparEnlacesYCorreos(visible, persona);
  const { resto, usuarios } = separarIniciales(tapado.texto);
  let mencionada = tapado.nombraba;
  const marcaDe = (usuario: string) => {
    const esPropia = propias.has(claveCuenta(usuario));
    mencionada ||= esPropia;
    return esPropia ? "[persona]" : "[cuenta]";
  };
  // Las cuentas iniciales quedan como marcas: sin ellas, «es un ladrón» parecería dirigido a la persona.
  const iniciales = usuarios.map(marcaDe).filter((marca, i, todas) => marca !== todas[i - 1]);
  const cuerpo = taparNombres(
    resto.replace(INTERIOR, (_todo, usuario: string) => marcaDe(usuario)),
    persona,
  );
  return Object.freeze({
    texto: [...iniciales, cuerpo.texto.trim()].filter(Boolean).join(" "),
    usuariosIniciales: usuarios,
    mencionaALaPersona: mencionada || cuerpo.hubo,
  });
}
