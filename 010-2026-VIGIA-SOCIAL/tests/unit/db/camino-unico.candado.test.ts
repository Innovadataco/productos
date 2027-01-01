/**
 * Candado de «camino único»: nadie en src/ llega a los datos de un cliente sin pasar por la sesión. Cada forma de
 * saltárselo se prueba con un archivo inventado; después se recorre el src/ real.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, test } from "vitest";
import {
  AUTORIZADOS_A_FIJAR_VARIABLES,
  AUTORIZADOS_DE_INGRESO,
  AUTORIZADOS_DE_MIRAR_SESION,
  AUTORIZADOS_DE_NOMBRAR_SESION_MIRAR,
  AUTORIZADOS_DE_SIN_RENOVAR,
  AUTORIZADOS_DE_NOMBRAR_FUNCIONES_DE_INGRESO,
  AUTORIZADOS_DE_NOMBRAR_LA_PURGA,
  AUTORIZADOS_DE_CON_CLIENTE,
  AUTORIZADOS_DE_NOMBRAR_EL_INGRESO,
  AUTORIZADOS_DE_NOMBRAR_SESION_ABRIR,
  AUTORIZADOS_DE_PRISMA,
  CARPETAS_DE_CON_CLIENTE_DE_AGENTE,
  problemasDeCaminoUnico,
  type Archivo,
} from "../../apoyo/camino-unico";
import { PLAZO_DE_TODO_SRC_MS } from "../../apoyo/plazo";

const RAIZ = fileURLToPath(new URL("../../..", import.meta.url));

const revisar = (ruta: string, contenido: string) => problemasDeCaminoUnico([{ ruta, contenido }]);

const CON_CLIENTE = /conCliente solo lo importa/;
const DE_AGENTE = /conClienteDeAgente solo lo importa/;
const MODULO_ENTERO = /módulo completo de con-cliente/;
const REEXPORTA = /reexporta/;
const NO_FIJO = /no es una cadena fija/;
const VARIABLES = /variables de la base/;
const PUERTA = /importa db\/ingreso sin estar autorizado/;
const FUNCIONES = /nombra una función de ingreso/;
const DEL_AGENTE = /importa de src\/agente\//;
const PRISMA = /db\/prisma solo lo importa/;
const PRISMA_ENTERO = /módulo completo de db\/prisma/;
const SESION_ABRIR = /nombra vs010_sesion_abrir/;
const INGRESO = /nombra el rol vs010_ingreso/;
const PURGA = /nombra vs010_cuenta_purgar/;

type Caso = [forma: string, ruta: string, contenido: string, motivo: RegExp];

function exigirUnProblema(_forma: string, ruta: string, contenido: string, motivo: RegExp): void {
  expect(revisar(ruta, contenido)).toEqual([{ ruta, linea: 1, motivo: expect.stringMatching(motivo) }]);
}

describe("quién importa conCliente y conClienteDeAgente", () => {
  test.each<Caso>([
    ["con nombre", "src/app/x.ts", 'import { conCliente } from "@/db/con-cliente";', CON_CLIENTE],
    ["con alias", "src/app/x.ts", 'import { conCliente as abrir } from "@/db/con-cliente";', CON_CLIENTE],
    ["con el nombre entre comillas", "src/app/x.ts", 'import { "conCliente" as abrir } from "@/db/con-cliente";', CON_CLIENTE],
    ["junto a un tipo", "src/app/x.ts", 'import { type Transaccion, conCliente } from "@/db/con-cliente";', CON_CLIENTE],
    ["ruta relativa", "src/app/x.ts", 'import { conCliente } from "../db/con-cliente";', CON_CLIENTE],
    ["ruta relativa en su carpeta", "src/db/x.ts", 'import { conCliente } from "./con-cliente";', CON_CLIENTE],
    ["con extensión .js", "src/db/x.ts", 'import { conCliente } from "./con-cliente.js";', CON_CLIENTE],
    ["con extensión .ts y alias", "src/app/x.ts", 'import { conCliente } from "@/db/con-cliente.ts";', CON_CLIENTE],
    ["ruta con rodeo", "src/app/x.ts", 'import { conCliente } from "@/app/../db/./con-cliente";', CON_CLIENTE],
    ["desde un .tsx", "src/app/x.tsx", 'import { conCliente } from "@/db/con-cliente";', CON_CLIENTE],
    ["desde el agente", "src/agente/x.ts", 'import { conCliente } from "@/db/con-cliente";', CON_CLIENTE],
    ["el del agente desde la web", "src/app/x.ts", 'import { conClienteDeAgente } from "@/db/con-cliente";', DE_AGENTE],
    ["el del agente desde con-sesion", "src/db/con-sesion.ts", 'import { conClienteDeAgente } from "./con-cliente";', DE_AGENTE],
    ["import * as", "src/app/x.ts", 'import * as puerta from "@/db/con-cliente";', MODULO_ENTERO],
    ["import * as en un autorizado", "src/db/con-sesion.ts", 'import * as puerta from "./con-cliente";', MODULO_ENTERO],
    ["por omisión", "src/app/x.ts", 'import puerta from "@/db/con-cliente";', MODULO_ENTERO],
    ["default con llaves", "src/app/x.ts", 'import { default as puerta } from "@/db/con-cliente";', MODULO_ENTERO],
    ["export con nombre", "src/app/x.ts", 'export { conCliente } from "@/db/con-cliente";', REEXPORTA],
    ["export con alias", "src/app/x.ts", 'export { conCliente as abrir } from "../db/con-cliente";', REEXPORTA],
    ["export desde un autorizado", "src/db/con-sesion.ts", 'export { conCliente } from "./con-cliente";', REEXPORTA],
    ["export del agente desde el agente", "src/agente/x.ts", 'export { conClienteDeAgente } from "@/db/con-cliente";', REEXPORTA],
    ["export *", "src/db/indice.ts", 'export * from "./con-cliente";', MODULO_ENTERO],
    ["export * as", "src/db/indice.ts", 'export * as puerta from "./con-cliente";', MODULO_ENTERO],
    ["import() dinámico", "src/app/x.ts", 'const m = await import("@/db/con-cliente");', MODULO_ENTERO],
    ["import() con plantilla fija", "src/app/x.ts", "const m = await import(`../db/con-cliente`);", MODULO_ENTERO],
    ["require()", "src/app/x.js", 'const m = require("@/db/con-cliente");', MODULO_ENTERO],
    ["import = require()", "src/app/x.ts", 'import m = require("@/db/con-cliente");', MODULO_ENTERO],
    ["import() con variable", "src/app/x.ts", "const m = await import(ruta);", NO_FIJO],
    ["import() con plantilla armada", "src/app/x.ts", "const m = await import(`@/db/${nombre}`);", NO_FIJO],
    ["require() con suma", "src/app/x.js", 'const m = require("@/db/" + nombre);', NO_FIJO],
  ])("ve %s", exigirUnProblema);

  test.each([
    'import { conCliente } from "./con-cliente";\nexport { conCliente };',
    'import { conCliente } from "./con-cliente";\nexport { conCliente as abrir };',
    'import { conCliente as abrir } from "./con-cliente";\nexport default abrir;',
  ])("un autorizado no lo vuelve a sacar: %s", (contenido) => {
    expect(revisar("src/db/con-sesion.ts", contenido)).toEqual([
      { ruta: "src/db/con-sesion.ts", linea: 2, motivo: expect.stringMatching(REEXPORTA) },
    ]);
  });

  test.each([
    ["comentarios que lo nombran", "src/app/x.ts", '/** Se llama dentro de `conCliente`: ver import("@/db/con-cliente"). */\n// set_config app.cliente_id\nexport const a = 1;'],
    ["import type", "src/app/x.ts", 'import type { Transaccion } from "@/db/con-cliente";'],
    ["import type de todo", "src/app/x.ts", 'import type * as tipos from "@/db/con-cliente";'],
    ["especificador type", "src/app/x.ts", 'import { type conCliente, type Transaccion } from "@/db/con-cliente";'],
    ["export type", "src/app/x.ts", 'export type { Transaccion } from "@/db/con-cliente";\nexport { type Transaccion as T } from "@/db/con-cliente";'],
    ["typeof import() en un tipo", "src/app/x.ts", 'type M = typeof import("@/db/con-cliente");'],
    ["una constante del módulo", "src/app/x.ts", 'import { PLAZO_TRANSACCION_MS } from "@/db/con-cliente";'],
    ["otro módulo con el mismo nombre", "src/app/x.ts", 'import { conCliente } from "@/app/con-cliente";'],
    ["un paquete", "src/app/x.ts", 'import * as fs from "node:fs";\nconst m = await import("next/server");'],
    ["con-sesion, autorizado", "src/db/con-sesion.ts", 'import { conCliente, type Transaccion } from "./con-cliente";'],
    ["el agente con el suyo", "src/agente/x.ts", 'import { conClienteDeAgente } from "@/db/con-cliente";'],
    ["fuera de src/", "tests/unit/x.test.ts", 'import { conCliente } from "@/db/con-cliente";\nconst s = "set_config";'],
  ])("admite %s", (_caso, ruta, contenido) => {
    expect(revisar(ruta, contenido)).toEqual([]);
  });
});

describe("quién fija las variables de la base", () => {
  test.each<Caso>([
    ["una cadena", "src/app/x.ts", 'const s = "SELECT set_config(1)";', VARIABLES],
    ["la variable del cliente", "src/app/x.ts", "const s = 'app.cliente_id';", VARIABLES],
    ["la variable del pase", "src/app/x.ts", "const s = 'app.sesion';", VARIABLES],
    ["mayúsculas", "src/app/x.ts", 'const s = "SELECT SET_CONFIG($1)";', VARIABLES],
    ["mayúsculas en la variable", "src/app/x.ts", 'const s = "App.Cliente_ID";', VARIABLES],
    ["plantilla sin huecos", "src/app/x.ts", "const s = `set_config`;", VARIABLES],
    ["plantilla, antes del hueco", "src/app/x.ts", "const s = `set_config(${a})`;", VARIABLES],
    ["plantilla, después del hueco", "src/app/x.ts", "const s = `${a} app.cliente_id`;", VARIABLES],
    ["$queryRaw", "src/app/x.ts", "await tx.$queryRaw`SELECT set_config('app.x', ${id}, true)`;", VARIABLES],
    ["Prisma.sql", "src/db/x.ts", "const q = Prisma.sql`SELECT set_config('app.x', ${id}, true)`;", VARIABLES],
    ["SET LOCAL", "src/db/x.ts", 'const s = "SET LOCAL app.usuario_id = 1";', VARIABLES],
    ["SET sin LOCAL, en minúsculas", "src/db/x.ts", 'const s = "set session app.usuario_id = 1";', VARIABLES],
    ["SET con comillas en la base", "src/db/x.ts", `const s = 'SET LOCAL "app"."usuario_id" = 1';`, VARIABLES],
    ["escape dentro de la cadena", "src/db/x.ts", 'const s = "set\\u005fconfig";', VARIABLES],
  ])("ve %s", exigirUnProblema);

  test.each([
    ["la envoltura", "src/db/con-cliente.ts", "await tx.$executeRaw`SELECT set_config('app.cliente_id', ${id}, true)`;"],
    ["otra variable o texto", "src/app/x.ts", 'const s = "app.usuario"; const t = "SET LOCAL lock_timeout = 1";'],
  ])("admite %s", (_caso, ruta, contenido) => {
    expect(revisar(ruta, contenido)).toEqual([]);
  });
});

describe("quién importa db/ingreso", () => {
  test.each<Caso>([
    ["con nombre", "src/app/x.ts", 'import { leerLlave } from "@/db/ingreso";', PUERTA],
    ["desde otro de acceso", "src/acceso/sesion.ts", 'import { leerLlave } from "@/db/ingreso";', PUERTA],
    ["desde src/db", "src/db/con-sesion.ts", 'import { leerLlave } from "./ingreso.js";', PUERTA],
    ["solo por su efecto", "src/app/x.ts", 'import "@/db/ingreso";', PUERTA],
    ["reexportado", "src/db/indice.ts", 'export * from "./ingreso";', PUERTA],
    ["con import()", "src/app/x.ts", 'const m = await import("../db/ingreso");', PUERTA],
    ["con require()", "src/app/x.js", 'const m = require("@/db/ingreso");', PUERTA],
    ["reexportado por un autorizado", "src/acceso/entrada.ts", 'export { leerLlave } from "@/db/ingreso";', REEXPORTA],
  ])("ve %s", exigirUnProblema);

  test.each(["src/acceso/registro.ts", "src/acceso/entrada.ts", "src/acceso/fallos.ts"])("admite a %s", (ruta) => {
    expect(revisar(ruta, 'import { leerLlave } from "@/db/ingreso";')).toEqual([]);
  });

  test("admite solo el tipo", () => {
    expect(revisar("src/app/x.ts", 'import type { Desenlace } from "@/db/ingreso";')).toEqual([]);
  });
});

describe("quién nombra las funciones de ingreso", () => {
  test.each([
    "vs010_enlace_mirar",
    "vs010_registro_completar",
    "vs010_llave_leer",
    "vs010_entrada_completar",
    "vs010_intento_anotar",
  ])("%s solo en db/ingreso", (funcion) => {
    const contenido = `await db.$queryRaw\`SELECT * FROM public.${funcion}(\${a})\`;`;
    exigirUnProblema("", "src/db/sesion.ts", contenido, FUNCIONES);
    exigirUnProblema("", "src/app/x.ts", `const s = "${funcion.toUpperCase()}";`, FUNCIONES);
    expect(revisar("src/db/ingreso.ts", contenido)).toEqual([]);
  });
});

describe("quién nombra la purga", () => {
  const contenido = "await tx.$queryRaw`SELECT public.vs010_cuenta_purgar()`;";

  test.each<Caso>([
    ["en otro comando de cuenta", "src/comandos/cuenta/baja.ts", contenido, PURGA],
    ["en otro purgar.ts", "src/comandos/purgar.ts", contenido, PURGA],
    ["en src/db", "src/db/sesion.ts", contenido, PURGA],
    ["en mayúsculas", "src/app/x.ts", 'const s = "VS010_CUENTA_PURGAR";', PURGA],
  ])("ve %s", exigirUnProblema);

  test.each(["src/db/ingreso.ts", "src/comandos/cuenta/purgar.ts"])("admite a %s", (ruta) => {
    expect(revisar(ruta, contenido)).toEqual([]);
  });

  test.each([
    "vs010_enlace_mirar",
    "vs010_registro_completar",
    "vs010_llave_leer",
    "vs010_entrada_completar",
    "vs010_intento_anotar",
  ])("purgar.ts no puede nombrar %s", (funcion) => {
    exigirUnProblema("", "src/comandos/cuenta/purgar.ts", `const s = "${funcion}";`, FUNCIONES);
  });

  test("purgar.ts no importa db/ingreso", () => {
    exigirUnProblema("", "src/comandos/cuenta/purgar.ts", 'import { leerLlave } from "@/db/ingreso";', PUERTA);
  });
});

describe("quién importa de src/agente/", () => {
  test.each<Caso>([
    ["con alias desde la web", "src/app/x.ts", 'import { cosa } from "@/agente/envoltura";', DEL_AGENTE],
    ["ruta relativa", "src/app/x.ts", 'import { cosa } from "../agente/envoltura";', DEL_AGENTE],
    ["la carpeta misma", "src/app/x.ts", 'import cosa from "@/agente";', DEL_AGENTE],
    ["desde src/db", "src/db/con-sesion.ts", 'import { cosa } from "../agente/envoltura";', DEL_AGENTE],
    ["desde la raíz de src", "src/instrumentation.ts", 'import { crearAgente } from "./agente/agente";', DEL_AGENTE],
    ["solo por su efecto", "src/app/x.ts", 'import "@/agente/principal";', DEL_AGENTE],
    ["reexportado", "src/db/indice.ts", 'export * from "@/agente/envoltura";', DEL_AGENTE],
    ["con import()", "src/app/x.ts", 'const m = await import("@/agente/envoltura");', DEL_AGENTE],
    ["con require()", "src/app/x.js", 'const m = require("@/agente/envoltura");', DEL_AGENTE],
    ["con un rodeo", "src/app/x.ts", 'import { cosa } from "@/app/../agente/envoltura.js";', DEL_AGENTE],
    ["desde una carpeta de nombre parecido", "src/agentes/x.ts", 'import { cosa } from "@/agente/envoltura";', DEL_AGENTE],
  ])("ve %s", exigirUnProblema);

  test.each([
    ["el agente a sí mismo", "src/agente/principal.ts", 'import { crearAgente } from "@/agente/agente";'],
    ["solo el tipo", "src/app/x.ts", 'import type { Agente } from "@/agente/agente";'],
    ["una carpeta de nombre parecido", "src/app/x.ts", 'import { cosa } from "@/agentes/cosa";'],
    ["fuera de src/", "tests/unit/x.test.ts", 'import { crearAgente } from "@/agente/agente";'],
  ])("admite %s", (_caso, ruta, contenido) => {
    expect(revisar(ruta, contenido)).toEqual([]);
  });
});

describe("quién importa el cliente de Prisma", () => {
  test.each<Caso>([
    ["con nombre y alias", "src/app/x.ts", 'import { baseDe } from "@/db/prisma";', PRISMA],
    ["con extensión .js", "src/app/x.ts", 'import { baseDe } from "@/db/prisma.js";', PRISMA],
    ["desde src/db sin estar en la lista", "src/db/otro.ts", 'import { baseDe } from "./prisma";', PRISMA],
    ["solo por su efecto", "src/app/x.ts", 'import "@/db/prisma";', PRISMA],
    ["con import()", "src/app/x.ts", 'const m = await import("@/db/prisma");', PRISMA],
    ["con require()", "src/app/x.js", 'const m = require("../db/prisma.js");', PRISMA],
    ["entero desde un autorizado", "src/db/sesion.ts", 'import * as p from "./prisma";', PRISMA_ENTERO],
    ["reexportado por un autorizado", "src/db/sesion.ts", 'export { baseDe } from "./prisma";', REEXPORTA],
    ["reexportado entero", "src/db/indice.ts", 'export * from "./prisma";', PRISMA],
  ])("ve %s", exigirUnProblema);

  test("un autorizado no lo vuelve a sacar", () => {
    const contenido = 'import { baseDe } from "./prisma";\nexport { baseDe as otra };';
    expect(revisar("src/db/sesion.ts", contenido)).toEqual([
      { ruta: "src/db/sesion.ts", linea: 2, motivo: expect.stringMatching(REEXPORTA) },
    ]);
  });

  test.each(AUTORIZADOS_DE_PRISMA)("admite a %s", (ruta) => {
    expect(revisar(ruta, 'import { baseDe } from "./prisma";')).toEqual([]);
  });
});

describe("quién nombra la apertura de sesión y el rol de ingreso", () => {
  test.each<Caso>([
    ["la función en la puerta de ingreso", "src/db/ingreso.ts", 'const s = "vs010_sesion_abrir";', SESION_ABRIR],
    ["la función en una cadena", "src/db/sesion.ts", 'const s = "SELECT vs010_sesion_abrir($1)";', SESION_ABRIR],
    ["la función en mayúsculas", "src/app/x.ts", "const s = 'public.VS010_SESION_ABRIR';", SESION_ABRIR],
    ["la función en una plantilla etiquetada", "src/db/otro.ts", "await db.$queryRaw`SELECT public.vs010_sesion_abrir(${a})`;", SESION_ABRIR],
    ["el rol", "src/db/otro.ts", 'const r = "vs010_ingreso";', INGRESO],
    ["el rol en una plantilla", "src/app/x.ts", "const s = `SET ROLE vs010_ingreso ${a}`;", INGRESO],
  ])("ve %s", exigirUnProblema);

  test.each([
    ["el rol en la puerta de ingreso", "src/db/ingreso.ts", 'const r = "vs010_ingreso";'],
    ["el rol donde se define", "src/db/comprobar-rol.ts", 'export type R = "vs010_app" | "vs010_ingreso";'],
    ["el rol donde se comprueba al arrancar", "src/db/arranque.ts", 'await baseDe("vs010_ingreso");'],
    ["un comentario", "src/app/x.ts", "// vs010_ingreso llama vs010_sesion_abrir\nexport const a = 1;"],
  ])("admite %s", (_caso, ruta, contenido) => {
    expect(revisar(ruta, contenido)).toEqual([]);
  });
});

test("las listas de autorizados son las acordadas", () => {
  expect(AUTORIZADOS_DE_PRISMA).toEqual([
    "src/db/arranque.ts",
    "src/db/clientes-de-sesion.ts",
    "src/db/con-cliente.ts",
    "src/db/ingreso.ts",
    "src/db/sesion.ts",
  ]);
  expect(AUTORIZADOS_DE_NOMBRAR_SESION_ABRIR).toEqual([]);
  expect(AUTORIZADOS_DE_NOMBRAR_EL_INGRESO).toEqual([
    "src/db/ingreso.ts",
    "src/db/comprobar-rol.ts",
    "src/db/arranque.ts",
  ]);
  expect(AUTORIZADOS_DE_CON_CLIENTE).toEqual(["src/db/con-sesion.ts"]);
  expect(CARPETAS_DE_CON_CLIENTE_DE_AGENTE).toEqual(["src/agente/"]);
  expect(AUTORIZADOS_A_FIJAR_VARIABLES).toEqual(["src/db/con-cliente.ts"]);
  expect(AUTORIZADOS_DE_INGRESO).toEqual(["src/acceso/registro.ts", "src/acceso/entrada.ts", "src/acceso/fallos.ts"]);
  expect(AUTORIZADOS_DE_NOMBRAR_FUNCIONES_DE_INGRESO).toEqual(["src/db/ingreso.ts"]);
  expect(AUTORIZADOS_DE_NOMBRAR_LA_PURGA).toEqual(["src/db/ingreso.ts", "src/comandos/cuenta/purgar.ts"]);
});

const SIN_RENOVAR = /conSesionSinRenovar solo lo importa/;
const MIRAR = /mirarSesion solo lo importa/;
const NOMBRA_MIRAR = /nombra vs010_sesion_mirar/;
const SOLO_GET = /solo puede exportar GET/;
const CON_SESION_ENTERO = /módulo completo de db\/con-sesion/;
const SESION_ENTERO = /módulo completo de db\/sesion/;
const LA_RUTA = /importa la ruta de «Ahora»/;
const RUTA_DE_AHORA = "src/app/api/ahora/route.ts";
const RENUEVA = /la ruta de «Ahora» no puede importar lo que renueva la sesión/;

describe("quién usa la sesión sin renovarla", () => {
  const importa = 'import { conSesionSinRenovar } from "@/db/con-sesion";';

  test.each<Caso>([
    ["desde otra ruta", "src/app/api/otra/route.ts", importa, SIN_RENOVAR],
    ["desde la página", "src/app/page.tsx", importa, SIN_RENOVAR],
    ["desde una ruta de nombre parecido", "src/app/api/ahora/pregunta/route.ts", importa, SIN_RENOVAR],
    ["desde un vecino de la ruta", "src/app/api/ahora/apoyo.ts", importa, SIN_RENOVAR],
    ["con alias y ruta relativa", "src/ahora/leer.ts", 'import { conSesionSinRenovar as abrir } from "../db/con-sesion.js";', SIN_RENOVAR],
    ["el módulo entero", "src/app/x.ts", 'import * as sesion from "@/db/con-sesion";', CON_SESION_ENTERO],
    ["con import()", "src/app/x.ts", 'const m = await import("@/db/con-sesion");', CON_SESION_ENTERO],
    ["reexportado", "src/db/indice.ts", 'export { conSesionSinRenovar } from "./con-sesion";', REEXPORTA],
    ["reexportado entero", "src/db/indice.ts", 'export * from "./con-sesion";', CON_SESION_ENTERO],
    ["reexportado por la ruta", RUTA_DE_AHORA, 'export { conSesionSinRenovar as GET } from "@/db/con-sesion";', REEXPORTA],
    ["la ruta con validarSesion", RUTA_DE_AHORA, 'import { validarSesion } from "@/db/sesion";', RENUEVA],
    ["la ruta con conSesion", RUTA_DE_AHORA, 'import { conSesion as abrir } from "@/db/con-sesion";', RENUEVA],
    ["la ruta con el estado de la sesión", RUTA_DE_AHORA, 'import { estadoDeSesion } from "@/acceso/sesion";', RENUEVA],
    ["la ruta con ese módulo por ruta relativa", RUTA_DE_AHORA, 'import * as s from "../../../acceso/sesion";', RENUEVA],
    ["la ruta importada desde otra", "src/app/api/otra/route.ts", 'export { GET as POST } from "../ahora/route";', LA_RUTA],
  ])("ve %s", exigirUnProblema);

  test.each([
    ["la ruta de «Ahora»", RUTA_DE_AHORA, `${importa}\nexport async function GET() { return new Response(); }`],
    ["la ruta con los errores de la sesión", RUTA_DE_AHORA, 'import { conSesionSinRenovar, SesionInvalida } from "@/db/con-sesion";'],
    ["conSesion desde otra ruta", "src/app/api/otra/route.ts", 'import { estadoDeSesion } from "@/acceso/sesion";'],
    ["su configuración de Next y sus tipos", RUTA_DE_AHORA, `${importa}\nexport const dynamic = "force-dynamic";\nexport const runtime = "nodejs", revalidate = 0;\nexport const maxDuration = 5, fetchCache = "default-no-store", preferredRegion = "auto", dynamicParams = false;\nexport type Carga = string;\nexport interface Otra { a: 1 }\nexport const GET = async () => new Response();`],
    ["conSesion desde cualquiera", "src/app/x.ts", 'import { conSesion, SesionInvalida } from "@/db/con-sesion";'],
    ["solo el tipo", "src/app/x.ts", 'import type { ContextoDeSesion } from "@/db/con-sesion";'],
  ])("admite %s", (_caso, ruta, contenido) => {
    expect(revisar(ruta, contenido)).toEqual([]);
  });

  test.each([
    "export async function POST() {}",
    "export function HEAD() {}",
    "export const PUT = 1;",
    "export const dynamic = 1, DELETE = 2;",
    "export const { GET, POST } = manejadores;",
    "export class Cosa {}",
    "export default function GET() {}",
    "export default GET;",
    "export = GET;",
    "const a = 1;\nexport { a as PATCH };",
    'export * from "./otros";',
    'export * as POST from "./otros";',
    'export { GET, POST } from "./otros";',
    "export enum Metodo { A }",
  ])("la ruta de «Ahora» no exporta otra cosa: %s", (contenido) => {
    expect(revisar(RUTA_DE_AHORA, contenido)).toEqual([
      expect.objectContaining({ ruta: RUTA_DE_AHORA, motivo: expect.stringMatching(SOLO_GET) }),
    ]);
  });
});

const ESTADO_DE_X = "src/app/api/x/estado/route.ts";

describe("la segunda ruta que no renueva: el estado de X", () => {
  const importa = 'import { conSesionSinRenovar } from "@/db/con-sesion";';
  const RENUEVA_X = /la ruta del estado de X no puede importar lo que renueva la sesión/;
  const LA_DE_X = /importa la ruta del estado de X/;

  test.each<Caso>([
    ["una tercera ruta", "src/app/api/x/empezar/route.ts", importa, SIN_RENOVAR],
    ["un vecino de la ruta", "src/app/api/x/estado/apoyo.ts", importa, SIN_RENOVAR],
    ["la ruta con conSesion", ESTADO_DE_X, 'import { conSesion } from "@/db/con-sesion";', RENUEVA_X],
    ["la ruta con lo de los POST", ESTADO_DE_X, 'import { pedir } from "@/conexion-x/servidor";', RENUEVA_X],
    ["la ruta con la comprobación que renueva", ESTADO_DE_X, 'import { sigueEnLaSesion } from "@/db/sesion";', RENUEVA_X],
    ["la ruta importada desde otra", "src/app/api/otra/route.ts", 'export { GET as POST } from "../x/estado/route";', LA_DE_X],
  ])("ve %s", exigirUnProblema);

  test("admite su GET", () => {
    expect(revisar(ESTADO_DE_X, `${importa}\nexport const GET = async () => new Response();`)).toEqual([]);
  });

  test("no exporta otro método", () => {
    expect(revisar(ESTADO_DE_X, "export async function POST() {}")).toEqual([
      expect.objectContaining({ motivo: expect.stringMatching(SOLO_GET) }),
    ]);
  });
});

describe("quién mira la sesión y nombra su función", () => {
  const importa = 'import { mirarSesion } from "@/db/sesion";';

  test.each<Caso>([
    ["desde una ruta", RUTA_DE_AHORA, importa, MIRAR],
    ["desde otro de acceso", "src/acceso/sesion.ts", importa, MIRAR],
    ["el módulo entero", "src/app/x.ts", 'import * as s from "@/db/sesion";', SESION_ENTERO],
    ["reexportado por con-sesion", "src/db/con-sesion.ts", 'export { mirarSesion } from "./sesion";', REEXPORTA],
    ["la función en otro archivo de la base", "src/db/con-sesion.ts", "const s = `SELECT vs010_sesion_mirar(${h})`;", NOMBRA_MIRAR],
    ["la función en mayúsculas", "src/app/x.ts", 'const s = "VS010_SESION_MIRAR";', NOMBRA_MIRAR],
  ])("ve %s", exigirUnProblema);

  test("con-sesion no lo vuelve a sacar", () => {
    const contenido = 'import { mirarSesion } from "./sesion";\nexport { mirarSesion as otra };';
    expect(revisar("src/db/con-sesion.ts", contenido)).toEqual([
      { ruta: "src/db/con-sesion.ts", linea: 2, motivo: expect.stringMatching(REEXPORTA) },
    ]);
  });

  test.each([
    ["con-sesion lo importa", "src/db/con-sesion.ts", 'import { mirarSesion, validarSesion } from "./sesion";'],
    ["db/sesion nombra la función", "src/db/sesion.ts", "await db.$queryRaw`SELECT * FROM public.vs010_sesion_mirar(${h})`;"],
    ["lo demás de db/sesion", "src/acceso/sesion.ts", 'import { validarSesion, cerrarSesion } from "@/db/sesion";'],
  ])("admite %s", (_caso, ruta, contenido) => {
    expect(revisar(ruta, contenido)).toEqual([]);
  });

  test("las listas son las acordadas", () => {
    expect(AUTORIZADOS_DE_SIN_RENOVAR).toEqual([RUTA_DE_AHORA, ESTADO_DE_X]);
    expect(AUTORIZADOS_DE_MIRAR_SESION).toEqual(["src/db/con-sesion.ts"]);
    expect(AUTORIZADOS_DE_NOMBRAR_SESION_MIRAR).toEqual(["src/db/sesion.ts"]);
  });
});

test("informa la línea de cada problema, en todos los archivos", () => {
  const problemas = problemasDeCaminoUnico([
    { ruta: "src/app/a.ts", contenido: '// uno\n\nimport { conCliente } from "@/db/con-cliente";' },
    { ruta: "src/app/b.ts", contenido: 'const a = 1;\nconst s = "set_config";' },
  ]);
  expect(problemas.map(({ ruta, linea }) => `${ruta}:${linea}`)).toEqual(["src/app/a.ts:3", "src/app/b.ts:2"]);
});

describe("el src/ real", () => {
  const archivos: Archivo[] = readdirSync(join(RAIZ, "src"), { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile() && /\.(?:ts|tsx|js|jsx|mjs|cjs|mts|cts)$/.test(e.name))
    .map((e) => join(e.parentPath, e.name))
    .map((ruta) => ({ ruta: relative(RAIZ, ruta), contenido: readFileSync(ruta, "utf8") }));

  test("se recorre y se lee de verdad", () => {
    expect(archivos.length).toBeGreaterThan(0);
    const envoltura = archivos.find((a) => a.ruta === "src/db/con-cliente.ts");
    expect(envoltura?.contenido).toMatch(/export async function conCliente/);
    // El mismo contenido en una ruta sin permiso debe dar problemas: prueba que el árbol real se analiza.
    expect(revisar("src/app/copia.ts", envoltura!.contenido).length).toBeGreaterThan(0);
    expect(() => problemasDeCaminoUnico(archivos)).not.toThrow();
  }, PLAZO_DE_TODO_SRC_MS);

  test("cumple el camino único", () => {
    expect(problemasDeCaminoUnico(archivos)).toEqual([]);
  }, PLAZO_DE_TODO_SRC_MS);
});

describe("lo común de las rutas de X tampoco renueva la sesión", () => {
  const COMUN = "src/conexion-x/servidor-comun.ts";

  test.each([
    'import { conSesion } from "@/db/con-sesion";',
    'import { validarSesion } from "@/db/sesion";',
    'import { sigueEnLaSesion } from "@/db/sesion";',
    'import { verSesion } from "@/acceso/sesion";',
    'import { postEmpezar } from "./servidor";',
  ])("rechaza %s", (contenido) => {
    expect(revisar(COMUN, contenido)).toHaveLength(1);
  });

  test("admite lo que no renueva y sus propias exportaciones", () => {
    const contenido = 'import { SesionInvalida } from "@/db/con-sesion";\nexport const a = SesionInvalida;';
    expect(revisar(COMUN, contenido)).toEqual([]);
  });
});
