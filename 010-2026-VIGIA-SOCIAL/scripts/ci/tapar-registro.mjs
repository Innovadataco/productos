#!/usr/bin/env node
// Filtro del registro del CI, que es público: de la entrada estándar a la salida, línea por línea, tapa los enlaces de
// registro, las cookies de 010, la clave de las URL de base y los códigos largos en base64url.
//   npm run test:e2e 2>&1 | node scripts/ci/tapar-registro.mjs
import { once } from "node:events";
import { existsSync, realpathSync } from "node:fs";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";

const TAPADO = "[tapado]";
// Secuencias de control ANSI (colores y cursor): partirían un código en trozos cortos.
const ANSI = /\u001b\[[0-?]*[ -/]*[@-~]/g;
const ENLACE = /(primera-vez#)[A-Za-z0-9_.~%+/=-]+/g;
const COOKIE = /(__Host-vigia_[A-Za-z0-9_-]*=)[^;\s"',]+/g;
// Hasta la última arroba: una clave sin codificar puede traer otra.
const CLAVE_DE_BASE = /(postgres(?:ql)?:\/\/[^\s:/@"]*:)[^\s"]+@/g;
// 43 es lo que ocupan 32 bytes en base64url: códigos, retos y sesiones.
const CORRIDA_LARGA = /[A-Za-z0-9_-]{43,}/g;

export function tapar(linea) {
  return (
    linea
      .replace(ANSI, "")
      .replace(ENLACE, `$1${TAPADO}`)
      .replace(COOKIE, `$1${TAPADO}`)
      .replace(CLAVE_DE_BASE, `$1${TAPADO}@`)
      // Una raya de guiones no es un código.
      .replace(CORRIDA_LARGA, (corrida) => (/[A-Za-z0-9]/.test(corrida) ? TAPADO : corrida))
  );
}

async function principal() {
  for await (const linea of createInterface({ input: process.stdin, crlfDelay: Infinity })) {
    if (!process.stdout.write(`${tapar(linea)}\n`)) await once(process.stdout, "drain");
  }
}

// Node resuelve los enlaces del módulo principal, así que se compara la ruta real.
const invocado = process.argv[1];
if (invocado && existsSync(invocado) && realpathSync(invocado) === fileURLToPath(import.meta.url)) await principal();
