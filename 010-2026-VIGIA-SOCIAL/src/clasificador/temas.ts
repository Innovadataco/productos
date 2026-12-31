import { TEMA_OTRO } from "@/clasificador/etiquetas";
import { ErrorMostrable } from "@/errores";

declare const MARCA: unique symbol;

/** Solo `crearTemas` la fabrica: el esquema y las instrucciones no aceptan una lista sin revisar. */
export interface ListaTemas {
  readonly valores: readonly string[];
  readonly [MARCA]: true;
}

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
      "elector|ideolog|candidatura|izquierd|votacion|partidis",
      "enferm|medicament|psiquiatr|psicolog|discapac|embaraz|drogadic|adiccion|depresion|vacun|clinic",
      "iglesia|catolic|evangelic|cristian|musulman|judai|creencia",
      "etni|racis|racial|xenofob|inmigr|emigr|migrante|extranjer|nacionalidad|originari",
      "bisex|heterosex|transex|transgener|lesbi|lgb|lgt",
      "crimen|crimin|estaf|soborn|hurto|ladron|extors|secuestr|homicid|asesin|peculad|malvers|violen|violacion|acoso|abuso",
    ].join("|") +
    ")",
);
// Palabras enteras: su comienzo lo comparten temas legítimos («saludos», «medición», «robots», «hospitalidad»).
const ENTERAS = new RegExp(
  "^(?:" +
    [
      "eleccion|elecciones|voto|votos|gobierno|derecha",
      "salud|saludable|medico|medica|medicos|medicas|medicina|medicinas|medicinal|mental|sanidad",
      "hospital|hospitales|cancer|vih|sida|aborto",
      "fe|dios|secta|sectas|islam|judio|judia|judios|ateo|atea|ateos|ateismo",
      "origen|origenes|raza|razas|sexo|sexos|genero|gay|gays|queer",
      "robo|robos|penal|penales|ilegal|ilegales",
    ].join("|") +
    ")$",
);
const FRASES = /\blavado de (?:activos|dinero)\b/;

const sinTildes = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
const clave = (s: string) => sinTildes(s).split(/[ -]+/).filter(Boolean).join(" ");

function esProhibido(llave: string): boolean {
  return FRASES.test(llave) || llave.split(" ").some((p) => DENTRO.test(p) || COMIENZO.test(p) || ENTERAS.test(p));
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
  return Object.freeze({ valores: Object.freeze(valores) }) as ListaTemas;
}
