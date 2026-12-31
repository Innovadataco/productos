/**
 * Lo que responde X, convertido en datos propios. Es un borde de confianza: de la respuesta solo se
 * copian los campos listados, uno a uno, y nunca el objeto entero.
 */
import { idEnElFuturo } from "@/x/id-futuro";
import type { JuegoNombres } from "@/x/parametros";
import { separarDestinatarios } from "@/x/texto";

interface IdentidadX {
  readonly id: string;
  readonly usuario: string;
  readonly nombre: string;
}

/** La cuenta propia, la que dio permiso. */
export interface CuentaX extends IdentidadX {
  readonly seguidores: number | null;
}

/** Un tercero: nunca lleva seguidores, biografía ni ubicación. */
export interface AutorX extends IdentidadX {
  readonly foto: string | null;
  readonly abiertaEn: Date | null;
}

export type TipoPublicacion = "original" | "respuesta" | "cita" | "republicacion";

export interface CifrasX {
  readonly vistas: number;
  readonly meGusta: number;
  readonly reposts: number;
  readonly citas: number;
  readonly respuestas: number;
}

export interface PublicacionX {
  readonly id: string;
  readonly autorId: string;
  readonly autor: AutorX | null;
  readonly conversacionId: string | null;
  readonly creadaEn: Date;
  readonly tipo: TipoPublicacion;
  /** Id de la publicación a la que responde. */
  readonly respondeA: string | null;
  readonly texto: string;
  readonly textoSinDestinatarios: string;
  readonly destinatarios: readonly string[];
  /** Nulo si no se pidieron o no llegaron completas: no es lo mismo que cero. */
  readonly cifras: CifrasX | null;
}

export type PaginaX =
  | {
      readonly valida: true;
      readonly publicaciones: readonly PublicacionX[];
      readonly descartadas: number;
      /** Cuántos `errors` acompañan a los datos; su texto es de terceros y no se arrastra. */
      readonly erroresParciales: number;
      /** El mayor id creíble de `data`: incluye lo que aquí se descarte. */
      readonly masNueva: string | null;
      /** Cuántos ids de `data` quedaron fuera de `masNueva` por traer fecha futura. */
      readonly idsFuturos: number;
      readonly siguienteToken: string | null;
    }
  | { readonly valida: false };

export interface Recibidos {
  readonly publicaciones: number;
  readonly usuarios: number;
}

type Objeto = Readonly<Record<string, unknown>>;

/**
 * Tabla única de lo que se pide. Cada campo o expansión de más puede costar: solo lo que se lee.
 * El contrato de X y sus guías nombran distinto lo mismo: se sabe pedir de las dos maneras y leer ambas.
 */
const CAMPOS = {
  tweet: {
    parametro: "tweet.fields",
    campos: ["created_at", "conversation_id", "note_tweet", "referenced_tweets", "author_id"],
    // Sin expansiones propias: `author_id` ya es un campo.
    expansiones: [],
    expansionesDeAutor: ["author_id"],
  },
  post: {
    parametro: "post.fields",
    campos: ["created_at", "conversation_id", "note_post"],
    // En este juego `author_id` solo existe como expansión y sin él la publicación se descarta: va
    // siempre, aun sin querer el autor. Eso puede traer usuarios en `includes`, y se cobran.
    expansiones: ["author_id"],
    expansionesDeAutor: [],
    // Límite: `referenced_posts` también es solo expansión y no se pide (cada publicación referida
    // cuesta). Si X no manda las referencias sin ella, con este juego todo se leerá como «original».
  },
} as const;

const CAMPOS_AUTOR = ["username", "name", "profile_image_url", "created_at"] as const;

export interface OpcionesCampos {
  readonly conAutor: boolean;
  readonly conCifras: boolean;
}

export function parametrosDeCampos(juego: JuegoNombres, { conAutor, conCifras }: OpcionesCampos): Record<string, string> {
  const { parametro, campos, expansiones, expansionesDeAutor } = CAMPOS[juego];
  const pedidas = [...expansiones, ...(conAutor ? expansionesDeAutor : [])];
  return {
    [parametro]: [...campos, ...(conCifras ? ["public_metrics"] : [])].join(","),
    ...(pedidas.length > 0 ? { expansions: pedidas.join(",") } : {}),
    ...(conAutor ? { "user.fields": CAMPOS_AUTOR.join(",") } : {}),
  };
}

/** `id`, `name` y `username` llegan siempre; lo demás hay que pedirlo. */
export function parametrosDeCuenta(): Record<string, string> {
  return { "user.fields": "public_metrics" };
}

export function parametrosDePerfil(): Record<string, string> {
  return { "user.fields": CAMPOS_AUTOR.join(",") };
}

const ID = /^[0-9]{1,19}$/;
// Los ids de X son enteros de 64 bits con signo.
const ID_MAXIMO = BigInt("9223372036854775807");
/**
 * X admite publicaciones largas de hasta 25.000 caracteres y puede entregar `&` como `&amp;`: cinco veces eso
 * (por verificar contra X). Lo que pase de aquí no es una publicación.
 */
export const LARGO_MAXIMO_TEXTO = 125_000;
// Solo ASCII visible: el cursor viaja en la URL y se guarda.
const CURSOR = /^[\x21-\x7e]+$/;
/** La documentación de X no da un máximo; este evita arrastrar y reenviar un texto sin tope. */
export const LARGO_MAXIMO_CURSOR = 2_048;
const FECHA_ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/;

const esObjeto = (valor: unknown): valor is Objeto =>
  typeof valor === "object" && valor !== null && !Array.isArray(valor);
/** Solo propiedades propias: nada heredado del prototipo pasa por dato de X. */
const campo = (valor: unknown, clave: string): unknown =>
  esObjeto(valor) && Object.hasOwn(valor, clave) ? valor[clave] : undefined;
const lista = (valor: unknown): readonly unknown[] => (Array.isArray(valor) ? valor : []);
export const esId = (valor: unknown): valor is string =>
  typeof valor === "string" && ID.test(valor) && BigInt(valor) <= ID_MAXIMO;
export const esCursor = (valor: unknown): valor is string =>
  typeof valor === "string" && valor.length <= LARGO_MAXIMO_CURSOR && CURSOR.test(valor);
const leerId = (valor: unknown): string | null => (esId(valor) ? valor : null);

function leerFecha(valor: unknown): Date | null {
  if (typeof valor !== "string" || !FECHA_ISO.test(valor)) return null;
  const fecha = new Date(valor);
  return Number.isNaN(fecha.getTime()) ? null : fecha;
}

/** La foto se acabará cargando en un navegador: solo https. */
function leerFoto(valor: unknown): string | null {
  if (typeof valor !== "string" || !URL.canParse(valor)) return null;
  const url = new URL(valor);
  return url.protocol === "https:" ? url.href : null;
}

const leerEntero = (valor: unknown): number | null =>
  typeof valor === "number" && Number.isSafeInteger(valor) && valor >= 0 ? valor : null;

/** Todas o ninguna: unas cifras a medias se leerían como completas. */
function leerCifras(valor: unknown): CifrasX | null {
  const metricas = campo(valor, "public_metrics");
  const vistas = leerEntero(campo(metricas, "impression_count"));
  const meGusta = leerEntero(campo(metricas, "like_count"));
  const reposts = leerEntero(campo(metricas, "retweet_count") ?? campo(metricas, "repost_count"));
  const citas = leerEntero(campo(metricas, "quote_count"));
  const respuestas = leerEntero(campo(metricas, "reply_count"));
  if (vistas === null || meGusta === null || reposts === null || citas === null || respuestas === null) return null;
  return { vistas, meGusta, reposts, citas, respuestas };
}

function identidadDe(valor: unknown): IdentidadX | null {
  const id = leerId(campo(valor, "id"));
  const usuario = campo(valor, "username");
  const nombre = campo(valor, "name");
  if (id === null || typeof usuario !== "string" || usuario === "" || typeof nombre !== "string") return null;
  return { id, usuario, nombre };
}

function autorDe(valor: unknown): AutorX | null {
  const identidad = identidadDe(valor);
  if (identidad === null) return null;
  return {
    ...identidad,
    foto: leerFoto(campo(valor, "profile_image_url")),
    abiertaEn: leerFecha(campo(valor, "created_at")),
  };
}

export function leerCuenta(cuerpo: unknown): CuentaX | null {
  const datos = campo(cuerpo, "data");
  const identidad = identidadDe(datos);
  if (identidad === null) return null;
  return { ...identidad, seguidores: leerEntero(campo(campo(datos, "public_metrics"), "followers_count")) };
}

export function leerPerfil(cuerpo: unknown): AutorX | null {
  return autorDe(campo(cuerpo, "data"));
}

function leerAutores(cuerpo: unknown): ReadonlyMap<string, AutorX> {
  const usuarios = lista(campo(campo(cuerpo, "includes"), "users"));
  return new Map(
    usuarios.flatMap((valor) => {
      const autor = autorDe(valor);
      return autor ? [[autor.id, autor] as const] : [];
    }),
  );
}

/** Una respuesta que además cita sigue siendo respuesta: el orden de las preguntas importa. */
function leerReferencias(valor: unknown): Pick<PublicacionX, "tipo" | "respondeA"> {
  const referencias = lista(campo(valor, "referenced_tweets") ?? campo(valor, "referenced_posts"));
  const deClase = (clase: string) => referencias.find((referencia) => campo(referencia, "type") === clase);
  const respuesta = deClase("replied_to");
  if (respuesta) return { tipo: "respuesta", respondeA: leerId(campo(respuesta, "id")) };
  // `reposted`: el nombre que usaría el juego «post» (por verificar contra X).
  if (deClase("retweeted") || deClase("reposted")) return { tipo: "republicacion", respondeA: null };
  return { tipo: deClase("quoted") ? "cita" : "original", respondeA: null };
}

/** El texto largo, si viene, es el completo; `text` llega recortado. */
function leerTexto(valor: unknown): string | null {
  const largo = campo(campo(valor, "note_tweet") ?? campo(valor, "note_post"), "text");
  const texto = typeof largo === "string" ? largo : campo(valor, "text");
  return typeof texto === "string" && texto.length <= LARGO_MAXIMO_TEXTO ? texto : null;
}

export interface OpcionesPagina {
  /** En publicaciones de terceros, falso: sus cifras no se guardan aunque X las mande. */
  readonly conCifras: boolean;
  /** Falso: el autor queda nulo aunque X mande usuarios (se cobran igual, en `contarRecibidos`). */
  readonly conAutor: boolean;
  /** Lo que se pidió por página: con más, la respuesta no es de fiar. */
  readonly maximo?: number;
  /** La hora de la lectura: un id posterior a ella no vale como el más nuevo. */
  readonly ahora: Date;
}

function publicacionDe(
  valor: unknown,
  autores: ReadonlyMap<string, AutorX>,
  { conCifras }: Pick<OpcionesPagina, "conCifras">,
): PublicacionX | null {
  const id = leerId(campo(valor, "id"));
  const autorId = leerId(campo(valor, "author_id"));
  const creadaEn = leerFecha(campo(valor, "created_at"));
  const texto = leerTexto(valor);
  if (id === null || autorId === null || creadaEn === null || texto === null) return null;
  const { tipo, respondeA } = leerReferencias(valor);
  const separado = separarDestinatarios(texto, tipo === "respuesta");
  return {
    id,
    autorId,
    autor: autores.get(autorId) ?? null,
    conversacionId: leerId(campo(valor, "conversation_id")),
    creadaEn,
    tipo,
    respondeA,
    texto,
    textoSinDestinatarios: separado.texto,
    destinatarios: separado.destinatarios,
    cifras: conCifras ? leerCifras(valor) : null,
  };
}

/**
 * El mayor id creíble de lo entregado, sirva o no su entrada, y cuántos se dejaron fuera por futuros.
 * De los datos y no de `meta.newest_id`, que no se puede contrastar.
 */
function mayorId(datos: readonly unknown[], ahora: Date): { masNueva: string | null; idsFuturos: number } {
  const ids = datos.map((valor) => leerId(campo(valor, "id"))).filter((id) => id !== null);
  const creibles = ids.filter((id) => !idEnElFuturo(id, ahora));
  const masNueva = creibles.reduce<string | null>(
    (mayor, id) => (mayor === null || BigInt(id) > BigInt(mayor) ? id : mayor),
    null,
  );
  return { masNueva, idsFuturos: ids.length - creibles.length };
}

/** Lo que vino en una página bien formada; `null` si no lo es. */
function formaDePagina(cuerpo: unknown, maximo = Infinity) {
  const meta = campo(cuerpo, "meta");
  if (!esObjeto(meta)) return null;
  const token = campo(meta, "next_token");
  if (token !== undefined && !esCursor(token)) return null;
  const datos = campo(cuerpo, "data");
  // Sin `data` solo vale si X dice que no hay nada o que sigue en otra página.
  const vaciaLegitima = datos === undefined && (campo(meta, "result_count") === 0 || token !== undefined);
  if (!Array.isArray(datos) && !vaciaLegitima) return null;
  if (lista(datos).length > maximo) return null;
  return { datos: lista(datos), token: token ?? null };
}

export function leerPagina(cuerpo: unknown, opciones: OpcionesPagina): PaginaX {
  const forma = formaDePagina(cuerpo, opciones.maximo);
  if (forma === null) return { valida: false };
  const { datos, token } = forma;
  const autores = opciones.conAutor ? leerAutores(cuerpo) : new Map<string, AutorX>();
  const leidas = datos.map((valor) => publicacionDe(valor, autores, opciones));
  const publicaciones = leidas.filter((publicacion) => publicacion !== null);
  return {
    valida: true,
    publicaciones,
    descartadas: leidas.length - publicaciones.length,
    erroresParciales: lista(campo(cuerpo, "errors")).length,
    ...mayorId(datos, opciones.ahora),
    siguienteToken: token,
  };
}

/** Qué se pidió: en una página `data` es una lista; en la lectura de un usuario, un objeto. */
export type FormaDeLectura = "pagina" | "usuario";

/** Lo que se cobra aparte tiene que venir en listas: de otra forma `contarRecibidos` no lo vería. */
function incluidosContables(incluidos: unknown): boolean {
  if (incluidos === undefined) return true;
  const esLista = (clave: string) => campo(incluidos, clave) === undefined || Array.isArray(campo(incluidos, clave));
  return esObjeto(incluidos) && ["users", "tweets", "posts"].every(esLista);
}

/** Si el cuerpo de un 2xx permite saber cuánto entregó X. `result_count`, si viene, tiene que coincidir. */
export function seSabeCuanto(cuerpo: unknown, forma: FormaDeLectura): boolean {
  if (!incluidosContables(campo(cuerpo, "includes"))) return false;
  const datos = campo(cuerpo, "data");
  // Con `username` `contarRecibidos` lo cobra como usuario; sin él no se sabe qué se entregó.
  if (forma === "usuario") return typeof campo(datos, "username") === "string";
  // Lo que el lector de páginas rechaza no se confirma: se pregunta a él mismo para que no se separen.
  if (formaDePagina(cuerpo) === null) return false;
  const cuantos = campo(campo(cuerpo, "meta"), "result_count");
  if (datos === undefined) return cuantos === 0;
  return Array.isArray(datos) && (cuantos === undefined || cuantos === datos.length);
}

/** Para el gasto: cuenta lo que X entregó, sirva o no. Ante la duda, de más. */
export function contarRecibidos(cuerpo: unknown): Recibidos {
  const datos = campo(cuerpo, "data");
  const principales = Array.isArray(datos) ? datos : datos === undefined || datos === null ? [] : [datos];
  // `/users/me` trae un usuario en `data`: se reconoce por `username`.
  const usuariosEnDatos = principales.filter((valor) => campo(valor, "username") !== undefined).length;
  const incluidos = campo(cuerpo, "includes");
  const cuantos = (clave: string) => lista(campo(incluidos, clave)).length;
  return {
    publicaciones: principales.length - usuariosEnDatos + cuantos("tweets") + cuantos("posts"),
    usuarios: usuariosEnDatos + cuantos("users"),
  };
}
