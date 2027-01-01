/**
 * Dónde corre el recorrido: puerto 5012 y una base propia, `vigia_entrada_test`. El nombre es fijo para que nada de aquí
 * pueda tocar `vigia_dev` ni `vigia_test`. El servidor y su superusuario de arranque salen de VIGIA_URL_RECORRIDO, sin
 * omisión. La base se prepara (se BORRA y se recrea) con:
 *   DATABASE_URL_TEST="$VIGIA_URL_RECORRIDO" node scripts/integracion.mjs --solo-preparar
 * Las claves de los roles son las del entorno o las públicas de desarrollo, como en scripts/preparar-base.mjs.
 */
export const PUERTO = 5012;
export const RP_ID = "localhost";
export const ORIGEN = `http://${RP_ID}:${PUERTO}`;

const VARIABLE = "VIGIA_URL_RECORRIDO";
const BASE = "vigia_entrada_test";
const PROTOCOLOS = new Set(["postgresql:", "postgres:"]);
const HOSTS_LOCALES = new Set(["localhost", "127.0.0.1", "[::1]"]);

const ROLES = {
  app: ["vs010_app", "VIGIA_CLAVE_APP", "desarrollo-vs010-app"],
  ingreso: ["vs010_ingreso", "VIGIA_CLAVE_INGRESO", "desarrollo-vs010-ingreso"],
  migrador: ["vs010_migrador", "VIGIA_CLAVE_MIGRADOR", "desarrollo-vs010-migrador"],
} as const;

export interface BaseDelRecorrido {
  /** Usuario y clave, tal como van en una URL (codificados). */
  readonly usuario: string;
  readonly clave: string;
  /** Host, puerto, base y parámetros: lo que comparten el dueño y los roles. */
  readonly destino: string;
}

/** Ningún mensaje repite nada de la URL: trae la clave. */
function negar(motivo: string): never {
  throw new Error(`${VARIABLE} ${motivo}`);
}

function leerUrl(texto: string): URL {
  try {
    return new URL(texto);
  } catch {
    // Sin `cause`: el error de `URL` guarda el texto entero.
    return negar("no es una URL válida.");
  }
}

/** Valida la URL del superusuario de la base de prueba, sin conectarse. */
export function baseDelRecorrido(entorno: Readonly<Record<string, string | undefined>>): BaseDelRecorrido {
  const texto = entorno[VARIABLE];
  if (!texto) throw new Error(`Falta ${VARIABLE}: la URL del superusuario de arranque de la base «${BASE}».`);
  const url = leerUrl(texto);
  if (!PROTOCOLOS.has(url.protocol)) negar("debe usar el protocolo postgresql: o postgres:.");
  if (!HOSTS_LOCALES.has(url.hostname)) negar("debe apuntar a un host local (localhost, 127.0.0.1 o [::1]).");
  if (!url.username) negar("debe traer el usuario.");
  if (!url.port) negar("debe traer el puerto.");
  if (url.pathname !== `/${BASE}`) negar(`debe apuntar a la base «${BASE}», exacta.`);
  // `?host=` y otros parámetros cambian a dónde se conecta.
  const ajeno = [...url.searchParams].some(([nombre, valor]) => nombre !== "schema" || valor !== "public");
  if (ajeno) negar("trae un parámetro no permitido: solo se admite schema=public.");
  return { usuario: url.username, clave: url.password, destino: `${url.host}/${BASE}?schema=public` };
}

const DEL_ENTORNO = baseDelRecorrido(process.env);

/** El dueño de la base de pruebas: siembra y atrasa horas. */
export const URL_DEL_DUENO = `postgresql://${DEL_ENTORNO.usuario}:${DEL_ENTORNO.clave}@${DEL_ENTORNO.destino}`;

export function urlDeRol(nombre: keyof typeof ROLES): string {
  const [rol, variable, omision] = ROLES[nombre];
  return `postgresql://${rol}:${encodeURIComponent(process.env[variable] || omision)}@${DEL_ENTORNO.destino}`;
}

export function entornoDelServidor(): Record<string, string> {
  return {
    VIGIA_PUERTO: String(PUERTO),
    VIGIA_RP_ID: RP_ID,
    VIGIA_ORIGEN: ORIGEN,
    DATABASE_URL: `${urlDeRol("app")}&connection_limit=8`,
    /** Sin él, «Ahora» dice que falta configurar el cobro de X. */
    VIGIA_CICLO_X_DIA: "1",
    VIGIA_URL_INGRESO: `${urlDeRol("ingreso")}&connection_limit=8`,
    // Playwright suma process.env al del servidor: la web no recibe la URL del superusuario.
    VIGIA_URL_RECORRIDO: "",
    DATABASE_URL_TEST: "",
  };
}
