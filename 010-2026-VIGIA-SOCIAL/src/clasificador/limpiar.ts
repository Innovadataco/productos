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
 * Invisibles, de formato, sin dibujo propio y controles (salvo tabulación y saltos de línea): parten un nombre o una
 * «@». Un emoji más nuevo que el Unicode de Node también se quita. El unidor, el
 * selector de variante y las etiquetas tienen su propia regla.
 */
const INVISIBLES =
  /(?![\u200D\uFE0E\uFE0F\u{E0020}-\u{E007F}])[\p{Cf}\p{Default_Ignorable_Code_Point}\p{Zl}\p{Zp}\p{Co}\p{Cn}\p{Cs}\u{1D159}]|(?![\t\n\r])\p{Cc}/gu;
/** Un solo selector y tras su base: un pictograma, o la cifra de una tecla («1️⃣»). */
const SELECTOR_SUELTO = /(?<!\p{Extended_Pictographic})(?<![0-9#*](?=[\uFE0E\uFE0F]\u20E3))[\uFE0E\uFE0F]/gu;
/** El unidor solo une dos pictogramas; el primero puede traer su tono de piel o su selector. */
const UNIDOR_SUELTO =
  /(?<!\p{Extended_Pictographic}[\p{Emoji_Modifier}\uFE0F]{0,2})\u200D|\u200D(?!\p{Extended_Pictographic})/gu;
/** No se ven o no son letra, pero tampoco son espacio: entre nombre y apellido lo esconderían. */
const HUECOS = /[\u2800\uFFFC]/g;
/**
 * Las letras invisibles de etiqueta solo se conservan en las tres banderas de región que existen: en cualquier otro
 * sitio pueden llevar un mensaje entero que nadie ve.
 */
const LETRAS_DE_ETIQUETA =
  /(\u{1F3F4}\u{E0067}\u{E0062}(?:\u{E0065}\u{E006E}\u{E0067}|\u{E0073}\u{E0063}\u{E0074}|\u{E0077}\u{E006C}\u{E0073})\u{E007F})|[\u{E0000}-\u{E007F}]/gu;
const CORCHETES =
  /([[\uFF3B\u3010\u3014\u27E6\uFE47\uFF62])([^[\]\uFF3B\uFF3D\u3010\u3011\u3014\u3015\u27E6\u27E7\uFE47\uFE48\uFF62\uFF63]*)([\]\uFF3D\u3011\u3015\u27E7\uFE48\uFF63])/gu;
const MARCADORES: ReadonlySet<string> = new Set(["persona", "cuenta", "enlace"]);

/** Un apóstrofo seguido de letra es parte de la palabra («o'brien»), no una comilla que cierra. */
/** Sin «ʼ», que ya es letra: en dos ramas a la vez, cada una duplicaría el tiempo. */
export const APOSTROFO = "['’‘´`′＇]";
const conApostrofo = (letra: string, sigue: string) => `${letra}(?:${letra}|${APOSTROFO}(?=${sigue}))*`;
/** Lo que puede ir dentro de un enlace: se corta en espacios, comillas y cierres; un paréntesis, solo si va en pareja. */
const EN_RUTA = String.raw`(?:[^\s"'“”‘’«»<>(){}\[\]]|\([^\s()]*\)|['’‘](?=\p{L}))`;
/** Lo que no puede preceder a un dominio. Lo que sigue a una «@» es un usuario, no un dominio. */
const ANTES = String.raw`(?<![\p{L}\p{M}\p{N}._@\uFF20\uFE6B-]|[\p{L}\p{M}\p{N}_-]${APOSTROFO})`;
const ETIQUETAS = String.raw`(?:${conApostrofo(String.raw`[\p{L}\p{M}\p{N}_-]`, String.raw`\p{L}`)}\.)+`;
const SIN_RUTA = "com|net|org|co|io|ly|info|app|example";
const CON_RUTA = "COM|NET|ORG|CO|cl|mx|ar|pe|ec|es|us|me|tv|be|gg";

const CON_ESQUEMA = new RegExp(`(?:https?|ftp):\\/\\/${EN_RUTA}+`, "giu");
const CORREO = new RegExp(
  String.raw`(?<![\p{L}\p{M}\p{N}._%+\-@\uFF20\uFE6B]|[\p{L}\p{M}\p{N}._%+-]${APOSTROFO})` +
    conApostrofo(String.raw`[\p{L}\p{M}\p{N}._%+-]`, String.raw`\p{L}`) +
    String.raw`(?<!\.)[@\uFF20\uFE6B][\p{L}\p{M}\p{N}_-]+(?:\.[\p{L}\p{M}\p{N}_-]+)*`,
  "gu",
);
const CON_WWW = new RegExp(`(?<![\\p{L}\\p{N}])www\\.${EN_RUTA}+`, "giu");
/** Cualquier cosa con forma de dominio: solo se tapa si nombra a la persona. */
const CUALQUIER_DOMINIO = new RegExp(`${ANTES}(${ETIQUETAS})(\\p{L}{2,})([/?#]${EN_RUTA}*)?`, "gu");
/** Sin ruta, solo terminaciones conocidas y en minúscula («mal.Pero» no es un enlace). */
const DOMINIO_CONOCIDO = new RegExp(
  `${ANTES}${ETIQUETAS}(?:(?:${SIN_RUTA})(?![\\p{L}\\p{N}_-])(?:[/?#]${EN_RUTA}*)?|(?:${CON_RUTA})\\/${EN_RUTA}*)`,
  "gu",
);
/** Con otra terminación hace falta ruta, letras sin tilde y que no parezcan dos palabras («sí.no/tal»). */
const DOMINIO_CON_RUTA = new RegExp(
  `${ANTES}(?:${conApostrofo("[A-Za-z0-9_-]", "[A-Za-z]")}\\.)+(?:\\p{Ll}{2,}|\\p{Lu}{2,})\\/${EN_RUTA}*`,
  "gu",
);
const PUNTUACION_FINAL: ReadonlySet<string> = new Set([".", ",", ";", ":", "!", "?", "…"]);

/** El usuario y, aparte, lo que le sigue con punto o guion: «@juan.perez» puede ser el nombre escrito así. */
const USUARIO = String.raw`[@\uFF20\uFE6B]+([\p{L}\p{M}\p{N}_]+)((?:[.\p{Pd}][\p{L}\p{M}\p{N}_]+)*)`;
const INICIAL = new RegExp(String.raw`[\s.,;:]*${USUARIO}`, "uy");
const INTERIOR = new RegExp(String.raw`(?<![@\uFF20\uFE6B])${USUARIO}`, "gu");

const claveCuenta = (s: string) => s.normalize("NFKC").replace(/^@+/, "").toLowerCase();

/** Un «[persona]» escrito por un tercero queda entre paréntesis. Con letras de otro alfabeto no se reconoce. */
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

/**
 * Con lo que le sigue, el usuario escribe el nombre: entonces se va todo junto. La cuenta propia ya se reconoce sola y
 * no arrastra lo de al lado.
 */
function escribeElNombre(usuario: string, cola: string, persona: Persona): boolean {
  if (cola === "" || persona.cuentas.map(claveCuenta).includes(claveCuenta(usuario))) return false;
  return nombraA(`${usuario}${cola}`, persona);
}

interface Inicial {
  readonly usuario: string;
  readonly nombra: boolean;
}

function separarIniciales(texto: string, persona: Persona) {
  const iniciales: Inicial[] = [];
  let fin = 0;
  INICIAL.lastIndex = 0;
  for (let hallado = INICIAL.exec(texto); hallado; hallado = INICIAL.exec(texto)) {
    const [, usuario = "", cola = ""] = hallado;
    const nombra = escribeElNombre(usuario, cola, persona);
    fin = nombra ? INICIAL.lastIndex : INICIAL.lastIndex - cola.length;
    INICIAL.lastIndex = fin;
    iniciales.push({ usuario, nombra });
  }
  return { resto: texto.slice(fin), iniciales };
}

export function limpiarTexto(crudo: string, persona: Persona): TextoLimpio {
  const propias = new Set(persona.cuentas.map(claveCuenta));
  // En este orden: primero lo que sobra siempre, para que no sirva de apoyo a un selector o a un unidor.
  const sinInvisibles = crudo
    .replace(LETRAS_DE_ETIQUETA, "$1")
    .replace(HUECOS, " ")
    .replace(INVISIBLES, "")
    .replace(SELECTOR_SUELTO, "")
    .replace(UNIDOR_SUELTO, "");
  const visible = neutralizarMarcadores(sinInvisibles.normalize("NFC"));
  const tapado = taparEnlacesYCorreos(visible, persona);
  const { resto, iniciales } = separarIniciales(tapado.texto, persona);
  let mencionada = tapado.nombraba;
  const marcaDe = (usuario: string, nombra: boolean) => {
    const esPropia = nombra || propias.has(claveCuenta(usuario));
    mencionada ||= esPropia;
    return esPropia ? "[persona]" : "[cuenta]";
  };
  // Las cuentas iniciales quedan como marcas: sin ellas, «es un ladrón» parecería dirigido a la persona.
  const marcas = iniciales
    .map(({ usuario, nombra }) => marcaDe(usuario, nombra))
    // Dos iguales seguidas bastan para que se vea que eran varias.
    .filter((marca, i, todas) => marca !== todas[i - 1] || marca !== todas[i - 2]);
  const interior = resto.replace(INTERIOR, (_todo, usuario: string, cola: string) =>
    escribeElNombre(usuario, cola, persona) ? marcaDe(usuario, true) : `${marcaDe(usuario, false)}${cola}`,
  );
  const cuerpo = taparNombres(interior, persona);
  return Object.freeze({
    texto: [...marcas, cuerpo.texto.trim()].filter(Boolean).join(" "),
    usuariosIniciales: Object.freeze(iniciales.map((i) => i.usuario)),
    mencionaALaPersona: mencionada || cuerpo.hubo,
  });
}
