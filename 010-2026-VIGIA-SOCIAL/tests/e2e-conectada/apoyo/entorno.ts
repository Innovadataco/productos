/**
 * Dónde corre el recorrido: puerto 5012 y una base propia, `vigia_entrada_test`, en vs-010-db. El nombre es fijo para
 * que nada de aquí pueda tocar `vigia_dev` ni `vigia_test`. Se prepara (se BORRA y se recrea) con:
 *   DATABASE_URL_TEST='postgresql://vigia_dev:vigia_dev@127.0.0.1:5440/vigia_entrada_test?schema=public' \
 *     node scripts/integracion.mjs --solo-preparar
 * Las claves de los roles son las del entorno o las públicas de desarrollo, como en scripts/preparar-base.mjs.
 */
export const PUERTO = 5012;
export const RP_ID = "localhost";
export const ORIGEN = `http://${RP_ID}:${PUERTO}`;
const BASE = "127.0.0.1:5440/vigia_entrada_test?schema=public";

const ROLES = {
  app: ["vs010_app", "VIGIA_CLAVE_APP", "desarrollo-vs010-app"],
  ingreso: ["vs010_ingreso", "VIGIA_CLAVE_INGRESO", "desarrollo-vs010-ingreso"],
  migrador: ["vs010_migrador", "VIGIA_CLAVE_MIGRADOR", "desarrollo-vs010-migrador"],
} as const;

/** El dueño de la base de pruebas, con su clave pública de desarrollo: siembra y atrasa horas. */
export const URL_DEL_DUENO = `postgresql://vigia_dev:vigia_dev@${BASE}`;

export function urlDeRol(nombre: keyof typeof ROLES): string {
  const [rol, variable, omision] = ROLES[nombre];
  return `postgresql://${rol}:${encodeURIComponent(process.env[variable] || omision)}@${BASE}`;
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
  };
}
