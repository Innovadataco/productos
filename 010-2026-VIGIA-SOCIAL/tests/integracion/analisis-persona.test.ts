/** R13 · la persona vigilada: cifrada, atada a su cuenta y al cliente. Nombres inventados. */
import type { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { abrirPersona, guardarPersona, leerPersona } from "@/analisis/persona";
import { abrirLlaveCliente, generarLlaveCliente } from "@/cifrado/llave-cliente";
import type { Llavero } from "@/cifrado/llavero";
import { bajaEnTransaccion } from "@/comandos/baja";
import { conMigrador } from "@/db/migrador";
import { conectar } from "./apoyo/conexiones";
import { CLIENTE_A, CLIENTE_B, comoAgente, sembrarClientes, USUARIO } from "./apoyo/gasto";
import { vaciarBase } from "./apoyo/limpieza";
import { intentar, pasarARol, sinDejarRastro } from "./apoyo/transacciones";

const LLAVERO: Llavero = { activa: "v1", claves: new Map([["v1", Buffer.alloc(32, 7)]]) };
const CUENTA = { xId: "700", usuario: "ejemplo_uno" };
const PERSONA = { alias: ["Persona Ficticia", "La Doctora Inventada"], cuentas: ["ejemplo_dos"] };

let arranque: PrismaClient;
let agente: PrismaClient;
let llave: { clienteId: string; version: number; llave: Buffer };

beforeAll(() => {
  arranque = conectar("ARRANQUE");
  agente = conectar("AGENTE");
});
beforeEach(async () => {
  await sembrarClientes(arranque);
  const { sobre, kidMaestra } = generarLlaveCliente(CLIENTE_A, 1, LLAVERO);
  await arranque.$executeRaw`INSERT INTO llave_cliente (cliente_id, version, sobre, kid_maestra)
    VALUES (${CLIENTE_A}::text::uuid, 1, ${JSON.stringify(sobre)}::text::jsonb, ${kidMaestra})`;
  llave = { clienteId: CLIENTE_A, version: 1, llave: abrirLlaveCliente(CLIENTE_A, 1, sobre, LLAVERO) };
});
afterAll(async () => {
  if (arranque) await vaciarBase(arranque);
  await Promise.all([arranque?.$disconnect(), agente?.$disconnect()]);
});

const guardar = (persona = PERSONA, cuentaXId = CUENTA.xId) =>
  conMigrador((tx) => guardarPersona(tx, { llave, cuentaXId, autorId: USUARIO, persona }));
const leer = async (conectada = CUENTA) => {
  const fila = await comoAgente(agente, CLIENTE_A)((tx) => leerPersona(tx));
  return fila && abrirPersona(fila, llave, conectada);
};

describe("guardar y leer", () => {
  test("vuelve igual, con la cuenta conectada delante", async () => {
    expect(await guardar()).toBe(1);
    expect(await leer()).toEqual({ alias: PERSONA.alias, cuentas: ["ejemplo_uno", "ejemplo_dos"] });
  });

  test("volver a cargarla la reemplaza y sube la versión", async () => {
    await guardar();
    expect(await guardar({ alias: ["Otra Ficticia"], cuentas: [] })).toBe(2);
    expect(await leer()).toEqual({ alias: ["Otra Ficticia"], cuentas: ["ejemplo_uno"] });
  });

  test("con otra cuenta conectada no vale; al volver a la misma, sí", async () => {
    await guardar();
    expect(await leer({ xId: "701", usuario: "ejemplo_otro" })).toBeNull();
    expect(await leer()).not.toBeNull();
  });

  test("sin cargar es nula, y no se carga en un cliente que no está activo", async () => {
    expect(await leer()).toBeNull();
    await conMigrador((tx) => bajaEnTransaccion(tx, CLIENTE_A));
    await expect(guardar()).rejects.toThrow(/activo/);
  });

  test("ni los nombres ni las cuentas aparecen en ninguna columna de la base", async () => {
    await guardar();
    const tablas = await arranque.$queryRaw<Array<{ t: string }>>`
      SELECT c.relname::text AS t FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r'`;
    for (const { t } of tablas) {
      const filas = await arranque.$queryRawUnsafe<Array<{ f: string }>>(`SELECT to_jsonb(x)::text AS f FROM "${t}" x`);
      const todo = filas.map((f) => f.f).join("\n");
      for (const nombre of [...PERSONA.alias, ...PERSONA.cuentas, CUENTA.usuario]) expect(todo, t).not.toContain(nombre);
    }
  });

  test("el sobre está atado a su fila: copiado a otro cliente no abre", async () => {
    await guardar();
    await arranque.$executeRawUnsafe(`INSERT INTO persona_vigilada (id, cliente_id, cuenta_x_id, version, sobre, llave_version, autor_id)
      SELECT gen_random_uuid(), '${CLIENTE_B}', cuenta_x_id, version, sobre, llave_version, autor_id FROM persona_vigilada`);
    const ajena = await comoAgente(agente, CLIENTE_B)((tx) => leerPersona(tx));
    expect(() => abrirPersona(ajena!, llave, CUENTA)).toThrow();
  });

  test("tras la baja no queda fila ni llave con que leerla", async () => {
    await guardar();
    await conMigrador((tx) => bajaEnTransaccion(tx, CLIENTE_A));
    const [f] = await arranque.$queryRaw<Array<{ personas: number; llaves: number }>>`
      SELECT (SELECT count(*)::int FROM persona_vigilada) AS personas,
             (SELECT count(*)::int FROM llave_cliente WHERE sobre IS NOT NULL) AS llaves`;
    expect(f).toEqual({ personas: 0, llaves: 0 });
  });
});

describe("de los parámetros, el migrador solo alcanza los temas", () => {
  const como = (sentencia: string) =>
    sinDejarRastro(arranque, [], async (tx) => {
      await pasarARol(tx, "vs010_migrador");
      return intentar(tx, sentencia);
    });
  const VALORES: Readonly<Record<string, string>> = { temas: "[]", zona_horaria: '"America/Bogota"', ciclo_x_dia: "1" };
  const alta = (clave: string) => `INSERT INTO parametro (cliente_id, clave, valor, version, autor_id, motivo)
    VALUES ('${CLIENTE_A}', '${clave}', '${VALORES[clave]}', 1, '${USUARIO}', 'prueba')`;

  test("escribe los temas y ninguna otra clave", async () => {
    expect(await como(alta("temas"))).toEqual({ filas: 1, error: "" });
    expect((await como(alta("zona_horaria"))).error).toMatch(/row-level security/);
    // La de solo entorno ni llega a la política: la base no la guarda.
    expect((await como(alta("ciclo_x_dia"))).error).toMatch(/no se guarda en la base/);
  });
  test("y solo ve los temas", async () => {
    for (const clave of ["temas", "zona_horaria"]) await arranque.$executeRawUnsafe(alta(clave));
    const vistas = await sinDejarRastro(arranque, [], async (tx) => {
      await pasarARol(tx, "vs010_migrador");
      return tx.$queryRawUnsafe("SELECT clave FROM parametro");
    });
    expect(vistas).toEqual([{ clave: "temas" }]);
  });
});
