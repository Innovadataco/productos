#!/usr/bin/env node
// Recrea la base de PRUEBAS, crea los tres roles, migra y concede como vs010_migrador y corre las pruebas de
// integración. DATABASE_URL_TEST es el superusuario de arranque (en el CI, vigia_ci; en local, el del compose).
// BORRA la base: antes de conectar exige host local y una base «vigia…_test».
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";

const URL_LOCAL = "postgresql://vigia_dev:vigia_dev@127.0.0.1:5440/vigia_test?schema=public";
const HOSTS_LOCALES = new Set(["localhost", "127.0.0.1", "[::1]"]);
const ROL_MIGRADOR = "vs010_migrador";
const ROLES = [ROL_MIGRADOR, "vs010_app", "vs010_agente"];
const ATRIBUTOS = "LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION";

function salir(motivo) {
  console.error(`❌ ${motivo} No se toca la base.`);
  process.exit(1);
}

/** Devuelve la URL y el nombre de la base solo si es seguro borrarla. Nunca escribe la URL (lleva la clave). */
function baseDePruebas(texto) {
  let url;
  let nombre;
  try {
    url = new URL(texto);
    nombre = decodeURIComponent(url.pathname.replace(/^\//, ""));
  } catch {
    salir("DATABASE_URL_TEST no es una URL válida.");
  }
  if (!HOSTS_LOCALES.has(url.hostname)) salir(`La base de pruebas debe ser local (llegó el host «${url.hostname}»).`);
  // `?host=` y otros parámetros cambian a dónde se conecta: solo se admite `schema=public`.
  const ajenos = [...url.searchParams].filter(([clave, valor]) => clave !== "schema" || valor !== "public");
  if (ajenos.length > 0) salir(`DATABASE_URL_TEST trae un parámetro no permitido («${ajenos[0][0]}»).`);
  if (!/^[a-z0-9_]+_test$/.test(nombre)) salir("La base de pruebas debe terminar en «_test» (minúsculas, cifras y _).");
  if (!nombre.startsWith("vigia")) salir("La base de pruebas debe ser de 010 («vigia…_test»).");
  return { url, nombre };
}

function correr(comando, args, env) {
  const r = spawnSync(comando, args, { stdio: "inherit", env });
  if (r.status !== 0) process.exit(r.status ?? 1);
}

// Sin consultas de versión ni telemetría de Prisma hacia fuera.
process.env.CHECKPOINT_DISABLE = "1";

const { url, nombre } = baseDePruebas(process.env.DATABASE_URL_TEST ?? URL_LOCAL);
const { PrismaClient } = await import("@prisma/client");

/** La URL del superusuario apuntando a otra base, o la de un rol con su clave. */
function urlCon({ base = nombre, usuario, clave } = {}) {
  const otra = new URL(url);
  otra.pathname = `/${base}`;
  if (usuario) Object.assign(otra, { username: usuario, password: clave });
  return otra.toString();
}

async function comoSuperusuario(base, sentencias) {
  const db = new PrismaClient({ datasourceUrl: urlCon({ base }) });
  try {
    for (const sentencia of sentencias) await db.$executeRawUnsafe(sentencia);
  } finally {
    await db.$disconnect();
  }
}

// Claves al vuelo, en hexadecimal: viven en la memoria de este proceso y de sus hijos. No se escriben ni se muestran.
const claves = new Map(ROLES.map((rol) => [rol, randomBytes(24).toString("hex")]));

const crearRoles = ROLES.flatMap((rol) => [
  `DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '${rol}') THEN CREATE ROLE ${rol}; END IF; END $$`,
  // Siempre, también si ya existía: un rol heredado de otra corrida no conserva atributos de más.
  `ALTER ROLE ${rol} WITH ${ATRIBUTOS} PASSWORD '${claves.get(rol)}'`,
]);

await comoSuperusuario("postgres", [
  `DROP DATABASE IF EXISTS "${nombre}" WITH (FORCE)`,
  ...crearRoles,
  `CREATE DATABASE "${nombre}" OWNER ${ROL_MIGRADOR}`,
]);
await comoSuperusuario(nombre, [`ALTER SCHEMA public OWNER TO ${ROL_MIGRADOR}`]);

const urlDeRol = (rol) => urlCon({ usuario: rol, clave: claves.get(rol) });
const comoMigrador = { ...process.env, DATABASE_URL: urlDeRol(ROL_MIGRADOR) };
const prisma = "node_modules/.bin/prisma";
const privilegios = ["db", "execute", "--file", "prisma/privilegios.sql", "--schema", "prisma/schema.prisma"];

correr(prisma, ["migrate", "deploy"], comoMigrador);
// Dos veces: los privilegios deben poder correrse después de cada despliegue.
correr(prisma, privilegios, comoMigrador);
correr(prisma, privilegios, comoMigrador);

const env = {
  ...process.env,
  // Si algo usara DATABASE_URL sin querer, lo haría como la app y no como superusuario.
  DATABASE_URL: urlDeRol("vs010_app"),
  VIGIA_URL_MIGRADOR: urlDeRol(ROL_MIGRADOR),
  VIGIA_URL_APP: urlDeRol("vs010_app"),
  VIGIA_URL_AGENTE: urlDeRol("vs010_agente"),
  VIGIA_URL_ARRANQUE: urlCon(),
};
delete env.DATABASE_URL_TEST;
correr("node_modules/.bin/vitest", ["run", "--config", "vitest.integracion.config.ts"], env);
