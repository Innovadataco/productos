#!/usr/bin/env node
// Recrea la base de PRUEBAS, la prepara con scripts/preparar-base.mjs (roles, migraciones y privilegios) y corre las
// pruebas de integración. DATABASE_URL_TEST es el superusuario de arranque (en el CI, vigia_ci; en local, el del
// compose). BORRA la base: antes de conectar exige host local y una base «vigia…_test».
// Las claves de los roles NO se rotan: son las del entorno o la omisión de desarrollo, las mismas de la base de
// desarrollo (los roles son del servidor). Con `--solo-preparar` no corre las pruebas.
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import {
  exigirServidorDesechable,
  leerClaves,
  leerDestino,
  prepararBase,
  ROL_MIGRADOR,
  salir,
  urlCon,
} from "./preparar-base.mjs";

const RAIZ = fileURLToPath(new URL("..", import.meta.url));
const URL_LOCAL = "postgresql://vigia_dev:vigia_dev@127.0.0.1:5440/vigia_test?schema=public";

/** Devuelve el destino solo si es seguro borrarlo. */
function baseDePruebas(texto) {
  const destino = leerDestino(texto, "DATABASE_URL_TEST");
  const { url, nombre, esLocal } = destino;
  if (!esLocal) salir(`La base de pruebas debe ser local (llegó el host «${url.hostname}»).`);
  if (!/^[a-z0-9_]+_test$/.test(nombre)) salir("La base de pruebas debe terminar en «_test» (minúsculas, cifras y _).");
  if (!nombre.startsWith("vigia")) salir("La base de pruebas debe ser de 010 («vigia…_test»).");
  return destino;
}

const destino = baseDePruebas(process.env.DATABASE_URL_TEST ?? URL_LOCAL);
// La señal de desarrollo que exige preparar-base se pone aquí (el CI no la define) porque baseDePruebas() ya se negó a
// todo lo que no sea host local y base «vigia…_test». Un VIGIA_ENTORNO explícito manda: con otro valor, falla cerrado.
const claves = leerClaves(destino, { VIGIA_ENTORNO: "desarrollo", ...process.env });
const { url, nombre } = destino;

// Sin consultas de versión ni telemetría de Prisma hacia fuera.
process.env.CHECKPOINT_DISABLE = "1";
const { PrismaClient } = await import("@prisma/client");

// Antes de borrar nada: con claves de omisión, el servidor tiene que ser desechable.
await exigirServidorDesechable(url, claves);

const servidor = new PrismaClient({ datasourceUrl: urlCon(url, { base: "postgres" }) });
try {
  await servidor.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${nombre}" WITH (FORCE)`);
  await servidor.$executeRawUnsafe(`CREATE DATABASE "${nombre}"`);
} finally {
  await servidor.$disconnect();
}

// Dos veces: la preparación y los privilegios deben poder correrse después de cada despliegue.
await prepararBase({ url, nombre, claves });
await prepararBase({ url, nombre, claves });
if (process.argv.includes("--solo-preparar")) process.exit(0);

const urlDeRol = (rol) => urlCon(url, { usuario: rol, clave: claves.get(rol) });
const env = {
  ...process.env,
  // Si algo usara DATABASE_URL sin querer, lo haría como la app y no como superusuario.
  DATABASE_URL: urlDeRol("vs010_app"),
  VIGIA_URL_MIGRADOR: urlDeRol(ROL_MIGRADOR),
  VIGIA_URL_APP: urlDeRol("vs010_app"),
  VIGIA_URL_AGENTE: urlDeRol("vs010_agente"),
  VIGIA_URL_INGRESO: urlDeRol("vs010_ingreso"),
  VIGIA_URL_ARRANQUE: urlCon(url),
};
delete env.DATABASE_URL_TEST;
const r = spawnSync("node_modules/.bin/vitest", ["run", "--config", "vitest.integracion.config.ts"], {
  cwd: RAIZ,
  stdio: "inherit",
  env,
});
if (r.error) console.error(`❌ No se pudieron correr las pruebas: ${r.error.message}`);
process.exit(r.status ?? 1);
