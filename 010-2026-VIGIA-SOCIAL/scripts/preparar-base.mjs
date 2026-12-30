#!/usr/bin/env node
// Prepara una base de 010: crea o actualiza los tres roles, hace a vs010_migrador dueño de la base y de public, migra
// como él y aplica prisma/privilegios.sql. No borra nada y se puede repetir. Lo usan desarrollo (`npm run db:preparar`),
// la integración (scripts/integracion.mjs) y, en la fase F, producción.
// VIGIA_URL_PREPARAR: superusuario de arranque + base destino (por omisión, vigia_dev del compose).
// VIGIA_CLAVE_MIGRADOR, VIGIA_CLAVE_APP, VIGIA_CLAVE_AGENTE: obligatorias, salvo en local con la señal explícita
// VIGIA_ENTORNO=desarrollo (la pone `npm run db:preparar`). Sin ella falla cerrado, también en localhost.
import { spawnSync } from "node:child_process";
import { createHash, createHmac, pbkdf2Sync, randomBytes } from "node:crypto";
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
// Las claves de omisión son de DESARROLLO, públicas como las del compose: no son secretos y solo valen en local.
export const ROLES = [
  { rol: ROL_MIGRADOR, variable: "VIGIA_CLAVE_MIGRADOR", omision: "desarrollo-vs010-migrador" },
  { rol: "vs010_app", variable: "VIGIA_CLAVE_APP", omision: "desarrollo-vs010-app" },
  { rol: "vs010_agente", variable: "VIGIA_CLAVE_AGENTE", omision: "desarrollo-vs010-agente" },
];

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

async function comoSuperusuario(url, sentencias) {
  const { PrismaClient } = await import("@prisma/client");
  const db = new PrismaClient({ datasourceUrl: url });
  try {
    for (const sentencia of sentencias) await db.$executeRawUnsafe(sentencia);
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

/** `url`: superusuario de arranque y la base destino, que ya debe existir. El nombre lo valida quien llama. */
export async function prepararBase({ url, nombre, claves }) {
  // Sin consultas de versión ni telemetría de Prisma hacia fuera.
  process.env.CHECKPOINT_DISABLE = "1";

  const crearRoles = ROLES.flatMap(({ rol }) => [
    `DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '${rol}') THEN CREATE ROLE ${rol}; END IF; END $$`,
    // Siempre, también si ya existía: un rol heredado de otra corrida no conserva atributos de más.
    `ALTER ROLE ${rol} WITH ${ATRIBUTOS} PASSWORD '${verificadorScram(claves.get(rol))}'`,
  ]);
  await comoSuperusuario(urlCon(url), [
    ...crearRoles,
    `ALTER DATABASE "${nombre}" OWNER TO ${ROL_MIGRADOR}`,
    `ALTER SCHEMA public OWNER TO ${ROL_MIGRADOR}`,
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
    await prepararBase({ ...destino, claves });
  } catch (error) {
    // El mensaje de Prisma no lleva las claves; no se escribe el objeto entero.
    console.error(`❌ No se pudo preparar la base. ${error instanceof Error ? error.message : ""}`);
    process.exit(1);
  }
  console.log(`✅ Base «${destino.nombre}» preparada: roles, migraciones y privilegios.`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await principal();
