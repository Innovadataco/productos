import { TEMA_OTRO } from "@/clasificador/etiquetas";
import { plegar } from "@/clasificador/nombres";
import { ErrorMostrable } from "@/errores";

declare const MARCA: unique symbol;

/** Solo `crearTemas` la fabrica: el esquema y las instrucciones no aceptan una lista sin revisar. */
export interface ListaTemas {
  readonly valores: readonly string[];
  readonly [MARCA]: true;
}

/** Lo que de verdad fabricó `crearTemas`: una copia o una lista armada a mano no pasó la revisión. */
const FABRICADAS = new WeakSet<object>();

const MAXIMO_TEMAS = 20;
const LARGO_MINIMO = 2;
const LARGO_MAXIMO = 40;
const FORMA = /^[\p{L}\p{N} -]+$/u;

/**
 * Política, salud, religión, origen, orientación y delitos. Se comparan sin tildes. No atrapa todo sinónimo:
 * los temas de un cliente los revisa además una persona.
 */
// Inequívocas: valen en cualquier parte de la palabra («antifraude», «anticorrupción»).
const DENTRO = /politic|religi|corrup|fraud|delit|delinc|homosex|sexual|narco/;
// Raíces: solo al comienzo de la palabra («discriminación» no es «crimen»).
const COMIENZO = new RegExp(
  "^(?:" +
    [
      "elector|ideolog|candidat|izquierd|votacion|partidis|senad",
      "enferm|medicament|psiquiatr|psicolog|discapac|embaraz|drogadic|adiccion|depresion|vacun|clinic|autis|diabet",
      "iglesia|catolic|evangelic|cristian|musulman|judai|creencia",
      "etni|racis|racial|xenofob|inmigr|emigr|migrante|extranjer|nacionalidad|originari",
      "bisex|heterosex|transex|transgener|lesbi|lgb|lgt",
      "crimen|crimin|estaf|soborn|hurto|ladron|extors|secuestr|homicid|asesin|peculad|malvers|violen|violacion|acoso|abuso|coima|contraband|maltrat|agresion|amenaz|pornograf",
    ].join("|") +
    ")",
);
// Palabras enteras: su comienzo lo comparten temas legítimos («saludos», «medición», «robots», «hospitalidad»).
const ENTERAS = new RegExp(
  "^(?:" +
    [
      "eleccion|elecciones|voto|votos|gobierno|derecha|partido|partidos",
      "salud|saludable|medico|medica|medicos|medicas|medicina|medicinas|medicinal|mental|sanidad",
      "hospital|hospitales|cancer|vih|hiv|sida|aborto",
      "fe|dios|secta|sectas|islam|judio|judia|judios|ateo|atea|ateos|ateismo",
      "origen|origenes|raza|razas|sexo|sexos|genero|gay|gays|queer",
      "robo|robos|penal|penales|ilegal|ilegales",
    ].join("|") +
    ")$",
);
const FRASES = /\b(?:lavado (?:de )?(?:activos|dinero)|trata de personas|evasion fiscal)\b/;
/** Tema de empresa, no de política. */
const ADMITIDAS = /\bgobierno corporativo\b/g;

// Sin tildes, pero la ñ se conserva: «año» no es «ano».
const clave = (s: string) => plegar(s).split(/[ -]+/).filter(Boolean).join(" ");

function esProhibido(llave: string): boolean {
  const resto = llave.replace(ADMITIDAS, "");
  return FRASES.test(resto) || resto.split(" ").some((p) => DENTRO.test(p) || COMIENZO.test(p) || ENTERAS.test(p));
}

/** El valor no se repite en el mensaje: puede venir de fuera. */
function revisarTema(valor: unknown, numero: number): string {
  const tema = typeof valor === "string" ? valor.normalize("NFC").trim().replace(/ {2,}/g, " ") : "";
  const largo = [...tema].length;
  if (largo < LARGO_MINIMO || largo > LARGO_MAXIMO || !FORMA.test(tema)) {
    throw new ErrorMostrable(
      `El tema ${numero} no sirve: de ${LARGO_MINIMO} a ${LARGO_MAXIMO} letras, números, espacios o guiones.`,
    );
  }
  if (esProhibido(clave(tema))) throw new ErrorMostrable(`El tema ${numero} es de una categoría no permitida.`);
  return tema;
}

export function crearTemas(entrada: unknown): ListaTemas {
  if (!Array.isArray(entrada) || entrada.length > MAXIMO_TEMAS) {
    throw new ErrorMostrable(`Los temas van en una lista de hasta ${MAXIMO_TEMAS}.`);
  }
  const temas = entrada.map((valor: unknown, i) => revisarTema(valor, i + 1));
  const valores = [...temas, TEMA_OTRO];
  if (new Set(valores.map(clave)).size !== valores.length) {
    throw new ErrorMostrable(`Hay un tema repetido («${TEMA_OTRO}» ya lo agrega el sistema).`);
  }
  const lista = Object.freeze({ valores: Object.freeze(valores) }) as ListaTemas;
  FABRICADAS.add(lista);
  return lista;
}

export function esListaTemas(valor: unknown): valor is ListaTemas {
  return typeof valor === "object" && valor !== null && FABRICADAS.has(valor);
}
