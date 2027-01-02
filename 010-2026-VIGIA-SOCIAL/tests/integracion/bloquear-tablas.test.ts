/**
 * Con `UPDATE`, `DELETE` o `TRUNCATE` de una tabla entera, PostgreSQL deja bloquearla toda (`LOCK TABLE`), sin mirar la
 * seguridad por fila: la web frenaba así la baja de cualquier cliente, sin sesión. Aquí se intenta, con los roles reales,
 * en todas las tablas que diga el catálogo.
 */
import type { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { conectar } from "./apoyo/conexiones";
import { intentar, pasarARol, sinDejarRastro } from "./apoyo/transacciones";

type Transaccion = Parameters<typeof intentar>[0];
const PLAZO = { timeout: 60_000 };
/** `SHARE` ya frena toda escritura; `ACCESS EXCLUSIVE`, también las lecturas. */
const FRENAN = ["SHARE", "ACCESS EXCLUSIVE"];
/** Límite escrito en AGENTS.md: son las que el agente borra. */
const DEL_AGENTE = [
  "public.analisis_mencion", "public.publicacion", "public.publicacion_huella", "public.publicacion_tercero", "public.x_intento",
];

let arranque: PrismaClient;
let web: PrismaClient;
let ingreso: PrismaClient;
let agente: PrismaClient;
let tablas: string[];

beforeAll(async () => {
  [arranque, web, ingreso, agente] = [conectar("ARRANQUE"), conectar("APP"), conectar("INGRESO"), conectar("AGENTE")];
  // De todos los esquemas, también los de PostgreSQL. Las vistas, porque bloquear una bloquea lo que lee.
  const filas = await arranque.$queryRawUnsafe<Array<{ tabla: string }>>(
    `SELECT format('%I.%I', n.nspname, c.relname) AS tabla FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE c.relkind IN ('r', 'p', 'v') AND n.nspname !~ '^pg_(toast|temp)' ORDER BY 1`);
  tablas = filas.map((f) => f.tabla);
});
afterAll(() => Promise.all([arranque, web, ingreso, agente].map((db) => db?.$disconnect())));

/** Las que esa conexión logra bloquear. Un fallo que no sea de permiso cuenta como lograda: no probaría nada. */
async function bloquea(tx: Transaccion, cuales = tablas): Promise<string[]> {
  const logradas: string[] = [];
  for (const tabla of cuales) {
    for (const modo of FRENAN) {
      const { error } = await intentar(tx, `LOCK TABLE ${tabla} IN ${modo} MODE NOWAIT`);
      if (!/permission denied/.test(error)) logradas.push(tabla);
    }
  }
  return [...new Set(logradas)];
}
const con = (db: PrismaClient) => db.$transaction((tx) => bloquea(tx), PLAZO);

describe("bloquear una tabla entera", PLAZO, () => {
  test("el catálogo da las de la aplicación", () => {
    for (const t of ["public.cliente", "public.x_intento", "public.x_autorizacion", "public.sesion"]) expect(tablas).toContain(t);
  });

  test("la web no puede con ninguna", async () => expect(await con(web)).toEqual([]));
  test("el ingreso no puede con ninguna", async () => expect(await con(ingreso)).toEqual([]));
  test("el agente puede con las que borra, y ninguna más", async () => expect(await con(agente)).toEqual(DEL_AGENTE));

  test.each([
    ["a la web le vuelve el de los intentos", "GRANT DELETE ON public.x_intento TO vs010_app", "vs010_app", "public.x_intento"],
    ["el ingreso recibe uno", "GRANT UPDATE ON public.sesion TO vs010_ingreso", "vs010_ingreso", "public.sesion"],
    ["llega por PUBLIC", "GRANT TRUNCATE ON public.cliente TO PUBLIC", "vs010_app", "public.cliente"],
    ["llega por otro rol", "GRANT vs010_agente TO vs010_app WITH INHERIT TRUE", "vs010_app", "public.publicacion"],
  ] as const)("se nota si %s", async (_caso, permiso, rol, tabla) => {
    const visto = await sinDejarRastro(arranque, permiso, async (tx) => {
      await pasarARol(tx, rol);
      return bloquea(tx, [tabla]);
    });
    expect(visto).toEqual([tabla]);
  });
});
