#!/usr/bin/env node
// Prepara una base de 010: crea o actualiza los cuatro roles (sin ninguna membresía), hace a vs010_migrador dueño de la base y de public, migra
// como él y aplica prisma/privilegios.sql. No borra datos, pero sí las membresías y los ajustes persistentes de los roles y los
// de la base destino. Se puede repetir. Lo usan desarrollo (`npm run db:preparar`),
// la integración (scripts/integracion.mjs) y, en la fase F, producción.
// VIGIA_URL_PREPARAR: superusuario de arranque + base destino (por omisión, vigia_dev del compose).
// VIGIA_CLAVE_MIGRADOR, VIGIA_CLAVE_APP, VIGIA_CLAVE_AGENTE, VIGIA_CLAVE_INGRESO: obligatorias, salvo en local con la
// señal explícita VIGIA_ENTORNO=desarrollo (la pone `npm run db:preparar`). Sin ella falla cerrado, también en localhost. Y antes de
// poner una clave de omisión se le pregunta al servidor si es desechable (un túnel también es «localhost»).
import { spawnSync } from "node:child_process";
import { createHash, createHmac, pbkdf2Sync, randomBytes } from "node:crypto";
import { existsSync, realpathSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const URL_DESARROLLO = "postgresql://vigia_dev:vigia_dev@127.0.0.1:5440/vigia_dev?schema=public";
const RAIZ = fileURLToPath(new URL("..", import.meta.url));
const HOSTS_LOCALES = new Set(["localhost", "127.0.0.1", "[::1]"]);
const ATRIBUTOS = "LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION";
// ASCII imprimible: así la clave se cifra igual aquí que en PostgreSQL (sin SASLprep).
const CLAVE_VALIDA = /^[\x20-\x7e]+$/;
const ITERACIONES_SCRAM = 2 ** 12;
const BYTES_DE_SAL = 16;
const BYTES_DE_RESUMEN = 32;

export const ROL_MIGRADOR = "vs010_migrador";
// Plazos de cada rol, del lado del servidor: sentencia, espera de un candado y transacción abierta sin hacer nada.
// La app y el ingreso responden a personas (cortos); el agente trabaja por lotes; el migrador corre migraciones.
// Los del ingreso van por debajo del plazo de cada operación de acceso (10 s, src/acceso/cupo.ts).
const plazos = (sentencia, candado, quieta) => ({
  statement_timeout: sentencia,
  lock_timeout: candado,
  idle_in_transaction_session_timeout: quieta,
});
const PLAZOS_APP = plazos("15s", "5s", "30s");
const PLAZOS_INGRESO = plazos("5s", "3s", "30s");
const PLAZOS_AGENTE = plazos("30s", "5s", "60s");
const PLAZOS_MIGRADOR = plazos("5min", "10s", "60s");

// Las claves de omisión son de DESARROLLO, públicas como las del compose: no son secretos y solo valen en local.
export const ROLES = [
  { rol: ROL_MIGRADOR, variable: "VIGIA_CLAVE_MIGRADOR", omision: "desarrollo-vs010-migrador", plazos: PLAZOS_MIGRADOR },
  { rol: "vs010_app", variable: "VIGIA_CLAVE_APP", omision: "desarrollo-vs010-app", plazos: PLAZOS_APP },
  { rol: "vs010_agente", variable: "VIGIA_CLAVE_AGENTE", omision: "desarrollo-vs010-agente", plazos: PLAZOS_AGENTE },
  // Solo abre sesiones: ningún permiso sobre tablas (prisma/privilegios.sql).
  { rol: "vs010_ingreso", variable: "VIGIA_CLAVE_INGRESO", omision: "desarrollo-vs010-ingreso", plazos: PLAZOS_INGRESO },
];

// Los únicos con los que se entra a un servidor desechable: el del compose local y el del CI.
const USUARIOS_DE_ARRANQUE = new Set(["vigia_dev", "vigia_ci"]);
// Las bases que trae todo PostgreSQL; las demás tienen que ser de 010.
const BASES_DEL_SERVIDOR = new Set(["postgres", "template0", "template1"]);

export function salir(motivo) {
  console.error(`❌ ${motivo} No se toca la base.`);
  process.exit(1);
}

/** Lee la URL y el nombre de la base sin conectarse. Nunca escribe la URL (lleva la clave). */
export function leerDestino(texto, variable) {
  let url;
  let nombre;
  try {
    url = new URL(texto);
    nombre = decodeURIComponent(url.pathname.replace(/^\//, ""));
  } catch {
    salir(`${variable} no es una URL válida.`);
  }
  // `?host=` y otros parámetros cambian a dónde se conecta: solo se admite `schema=public`.
  const ajenos = [...url.searchParams].filter(([clave, valor]) => clave !== "schema" || valor !== "public");
  if (ajenos.length > 0) salir(`${variable} trae un parámetro no permitido («${ajenos[0][0]}»).`);
  return { url, nombre, esLocal: HOSTS_LOCALES.has(url.hostname) };
}

/**
 * La clave de cada rol. La omisión solo vale con host local Y la señal `VIGIA_ENTORNO=desarrollo`: un túnel o el
 * propio servidor de producción también son «localhost». `NODE_ENV` no decide: puede faltar o venir heredado.
 */
export function leerClaves({ esLocal }, env) {
  const admiteOmision = esLocal && env.VIGIA_ENTORNO === "desarrollo";
  const faltan = ROLES.filter(({ variable }) => !env[variable]);
  const variables = faltan.map(({ variable }) => variable).join(", ");
  if (faltan.length > 0 && !admiteOmision) salir(`Faltan ${variables}: solo hay omisión en local con VIGIA_ENTORNO=desarrollo.`);

  const claves = new Map();
  for (const { rol, variable, omision } of ROLES) {
    const clave = env[variable] || omision;
    if (!CLAVE_VALIDA.test(clave)) salir(`${variable} solo admite caracteres ASCII imprimibles.`);
    if (!admiteOmision && clave === omision) salir(`${variable} es la omisión pública de desarrollo.`);
    claves.set(rol, clave);
  }
  if (faltan.length > 0) console.warn(`Sin ${variables}: se usa la omisión de desarrollo.`);
  return claves;
}

/** Por qué este servidor no sirve para claves públicas; nulo si sirve. `sesion` es session_user. */
export function motivoNoDesechable(sesion, bases) {
  if (!USUARIOS_DE_ARRANQUE.has(sesion)) {
    return `Con claves de omisión hay que entrar con un usuario de arranque desechable (${[...USUARIOS_DE_ARRANQUE].join(" o ")}).`;
  }
  // Sin nombrarlas: pueden decir de quién es el servidor.
  const ajenas = bases.filter((base) => !BASES_DEL_SERVIDOR.has(base) && !base.startsWith("vigia"));
  if (ajenas.length > 0) return `El servidor tiene bases ajenas a 010 (${ajenas.length}): no admite claves de omisión.`;
  return null;
}

/** Si alguna clave es la de omisión, pregunta al servidor y se niega (sin cambiar nada) si no es desechable. */
export async function exigirServidorDesechable(url, claves) {
  if (!ROLES.some(({ rol, omision }) => claves.get(rol) === omision)) return;
  const { PrismaClient } = await import("@prisma/client");
  const db = new PrismaClient({ datasourceUrl: urlCon(url, { base: "postgres" }) });
  let filas;
  try {
    filas = await db.$queryRawUnsafe("SELECT session_user::text AS sesion, datname::text AS base FROM pg_database");
  } finally {
    await db.$disconnect();
  }
  const motivo = motivoNoDesechable(filas[0]?.sesion, filas.map((fila) => fila.base));
  if (motivo) salir(motivo);
}

/** La URL del destino apuntando a otra base, o la de un rol con su clave. */
export function urlCon(url, { base, usuario, clave } = {}) {
  const otra = new URL(url);
  if (base) otra.pathname = `/${base}`;
  if (usuario) {
    otra.username = usuario;
    // El asignador de `password` no codifica «%».
    otra.password = encodeURIComponent(clave);
  }
  return otra.toString();
}

/** Verificador SCRAM-SHA-256: al servidor (y a su registro de sentencias) nunca llega la clave en claro. */
function verificadorScram(clave) {
  const sal = randomBytes(BYTES_DE_SAL);
  const salada = pbkdf2Sync(clave, sal, ITERACIONES_SCRAM, BYTES_DE_RESUMEN, "sha256");
  const firma = (texto) => createHmac("sha256", salada).update(texto).digest();
  const guardada = createHash("sha256").update(firma("Client Key")).digest("base64");
  const datos = `${ITERACIONES_SCRAM}:${sal.toString("base64")}`;
  return `SCRAM-SHA-256$${datos}$${guardada}:${firma("Server Key").toString("base64")}`;
}

/**
 * Borra los ajustes persistentes de cada rol, los del servidor y los puestos por base (`IN DATABASE`): un rol puede
 * dejarse los suyos (un plazo en cero, otro nivel de aislamiento) y `ALTER ROLE … RESET ALL` no toca los de una base.
 */
function borrarAjustes(rol) {
  return [
    `ALTER ROLE ${rol} RESET ALL`,
    `DO $$
    DECLARE fila record;
    BEGIN
      FOR fila IN SELECT d.datname FROM pg_db_role_setting s
        JOIN pg_roles r ON r.oid = s.setrole JOIN pg_database d ON d.oid = s.setdatabase
        WHERE r.rolname = '${rol}' LOOP
        EXECUTE pg_catalog.format('ALTER ROLE ${rol} IN DATABASE %I RESET ALL', fila.datname);
      END LOOP;
    END $$`,
  ];
}

/**
 * Quita todas las membresías de los roles de 010, en los dos sentidos: con una heredada de otra corrida o puesta a mano,
 * el ingreso podría hacer `SET ROLE vs010_app`. PostgreSQL 16 anota quién concedió cada una, y solo se revoca
 * nombrándolo; CASCADE arrastra lo que se concedió con su ADMIN OPTION. `%I` escapa los nombres. Si algo queda, falla.
 */
function membresiasDe(roles) {
  const lista = roles.map((rol) => `'${rol}'`).join(", ");
  return `FROM pg_auth_members a
      JOIN pg_roles r ON r.oid = a.roleid
      JOIN pg_roles m ON m.oid = a.member
      LEFT JOIN pg_roles g ON g.oid = a.grantor
    WHERE r.rolname IN (${lista}) OR m.rolname IN (${lista})`;
}

function revocarMembresias(roles) {
  const propias = membresiasDe(roles);
  return `DO $$
  DECLARE fila record;
  BEGIN
    FOR fila IN SELECT r.rolname AS rol, m.rolname AS miembro, g.rolname AS concedio ${propias} LOOP
      EXECUTE pg_catalog.format('REVOKE %I FROM %I GRANTED BY %I CASCADE', fila.rol, fila.miembro, fila.concedio);
    END LOOP;
    IF EXISTS (SELECT 1 ${propias}) THEN
      RAISE EXCEPTION 'quedan membresías en los roles de 010';
    END IF;
  END $$`;
}

/** Un rol ajeno no se nombra: puede decir de quién es el servidor. */
export function avisoDeMembresia({ rol, miembro }) {
  const nombrar = (nombre) => (ROLES.some((r) => r.rol === nombre) ? nombre : "otro rol");
  return `Se revoca la membresía: ${nombrar(rol)} de ${nombrar(miembro)}.`;
}

/** Antes de revocar se dice qué se va a quitar: Prisma no deja ver los avisos (NOTICE) del servidor. */
async function avisarMembresias(db, roles) {
  const filas = await db.$queryRawUnsafe(
    `SELECT r.rolname::text AS rol, m.rolname::text AS miembro ${membresiasDe(roles)} ORDER BY 1, 2`,
  );
  for (const fila of filas) console.warn(avisoDeMembresia(fila));
}

async function comoSuperusuario(url, pasos) {
  const { PrismaClient } = await import("@prisma/client");
  const db = new PrismaClient({ datasourceUrl: url });
  try {
    for (const paso of pasos) {
      if (typeof paso === "function") await paso(db);
      else await db.$executeRawUnsafe(paso);
    }
  } finally {
    await db.$disconnect();
  }
}

function correrPrisma(args, urlMigrador) {
  const r = spawnSync(resolve(RAIZ, "node_modules/.bin/prisma"), args, {
    cwd: RAIZ,
    stdio: "inherit",
    env: { ...process.env, DATABASE_URL: urlMigrador },
  });
  if (r.status !== 0) throw new Error(`Prisma «${args.slice(0, 2).join(" ")}» falló.`);
}

// Las que toman un candado por nombre, con sus dos firmas. PostgreSQL se las da a todos, y con una retenida se frena el
// borrado o la baja de cualquier cliente. Literales y una por sentencia: dentro de la base destino se entra como
// superusuario, y ni un bloque DO ni una lista armada con una consulta deben correr ahí.
const QUE_TOMAN_CANDADO = [
  "pg_advisory_lock(bigint)",
  "pg_advisory_lock(integer, integer)",
  "pg_advisory_lock_shared(bigint)",
  "pg_advisory_lock_shared(integer, integer)",
  "pg_try_advisory_lock(bigint)",
  "pg_try_advisory_lock(integer, integer)",
  "pg_try_advisory_lock_shared(bigint)",
  "pg_try_advisory_lock_shared(integer, integer)",
  "pg_advisory_xact_lock(bigint)",
  "pg_advisory_xact_lock(integer, integer)",
  "pg_advisory_xact_lock_shared(bigint)",
  "pg_advisory_xact_lock_shared(integer, integer)",
  "pg_try_advisory_xact_lock(bigint)",
  "pg_try_advisory_xact_lock(integer, integer)",
  "pg_try_advisory_xact_lock_shared(bigint)",
  "pg_try_advisory_xact_lock_shared(integer, integer)",
];
const CANDADOS = [
  ...QUE_TOMAN_CANDADO.map(
    (firma) =>
      `REVOKE ALL ON FUNCTION pg_catalog.${firma} FROM PUBLIC, vs010_migrador, vs010_app, vs010_agente, vs010_ingreso`,
  ),
  // La de las migraciones, los comandos y el agente; y la de sesión, que usa Prisma al migrar.
  "GRANT EXECUTE ON FUNCTION pg_catalog.pg_advisory_xact_lock(bigint) TO vs010_migrador, vs010_agente",
  "GRANT EXECUTE ON FUNCTION pg_catalog.pg_advisory_lock(bigint) TO vs010_migrador",
  // Con él, cualquiera bloquea la vista entera y cuelga a quien la lea, como un respaldo. Nadie lo usa: para eso está SET.
  "REVOKE UPDATE ON TABLE pg_catalog.pg_settings FROM PUBLIC",
];

/** `url`: superusuario de arranque y la base destino, que ya debe existir. El nombre lo valida quien llama. */
export async function prepararBase({ url, nombre, claves }) {
  // Sin consultas de versión ni telemetría de Prisma hacia fuera.
  process.env.CHECKPOINT_DISABLE = "1";

  const crearRoles = ROLES.flatMap(({ rol, plazos: plazosDeRol }) => [
    `DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '${rol}') THEN CREATE ROLE ${rol}; END IF; END $$`,
    // Siempre, también si ya existía: un rol heredado de otra corrida no conserva atributos de más.
    `ALTER ROLE ${rol} WITH ${ATRIBUTOS} PASSWORD '${verificadorScram(claves.get(rol))}'`,
    ...borrarAjustes(rol),
    ...Object.entries(plazosDeRol).map(([parametro, valor]) => `ALTER ROLE ${rol} SET ${parametro} = '${valor}'`),
  ]);
  const nombres = ROLES.map(({ rol }) => rol);
  // Los roles son del servidor, así que todo esto va desde `postgres`. En la base destino manda el migrador: puede dejarle
  // ajustes para todos los roles (solo lectura, otro `search_path`) y plantar en `public` funciones con el nombre de las
  // del sistema, y aquí se entra como superusuario.
  await comoSuperusuario(urlCon(url, { base: "postgres" }), [
    `ALTER DATABASE "${nombre}" RESET ALL`,
    ...crearRoles,
    (db) => avisarMembresias(db, nombres),
    revocarMembresias(nombres),
    `ALTER DATABASE "${nombre}" OWNER TO ${ROL_MIGRADOR}`,
  ]);
  // Lo único que hay que hacer dentro de ella: sentencias sin funciones ni consultas.
  await comoSuperusuario(urlCon(url), [
    `ALTER SCHEMA public OWNER TO ${ROL_MIGRADOR}`,
    // Todos o ninguno: cortado a la mitad, el agente se quedaría sin el suyo.
    (db) => db.$transaction(CANDADOS.map((sentencia) => db.$executeRawUnsafe(sentencia))),
  ]);

  const urlMigrador = urlCon(url, { usuario: ROL_MIGRADOR, clave: claves.get(ROL_MIGRADOR) });
  correrPrisma(["migrate", "deploy"], urlMigrador);
  correrPrisma(["db", "execute", "--file", "prisma/privilegios.sql", "--schema", "prisma/schema.prisma"], urlMigrador);
}

async function principal() {
  const destino = leerDestino(process.env.VIGIA_URL_PREPARAR || URL_DESARROLLO, "VIGIA_URL_PREPARAR");
  if (!/^vigia[a-z0-9_]*$/.test(destino.nombre)) salir("La base debe ser de 010 («vigia…»).");
  if (destino.nombre.endsWith("_test")) salir("Una base «_test» es de la integración, que la borra.");
  const claves = leerClaves(destino, process.env);
  try {
    // Sin consultas de versión ni telemetría de Prisma hacia fuera.
    process.env.CHECKPOINT_DISABLE = "1";
    await exigirServidorDesechable(destino.url, claves);
    await prepararBase({ ...destino, claves });
  } catch (error) {
    // El mensaje de Prisma no lleva las claves; no se escribe el objeto entero.
    console.error(`❌ No se pudo preparar la base. ${error instanceof Error ? error.message : ""}`);
    process.exit(1);
  }
  console.log(`✅ Base «${destino.nombre}» preparada: roles, migraciones y privilegios.`);
}

// Node resuelve los enlaces del módulo principal, así que se compara la ruta real: por un enlace también se ejecuta.
const invocado = process.argv[1];
if (invocado && existsSync(invocado) && realpathSync(invocado) === fileURLToPath(import.meta.url)) await principal();
