/** Parámetros versionados contra la base real: versión y autor, aislamiento y solo inserción. Datos inventados. */
import type { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { conCliente, conClienteDeAgente, type Transaccion } from "@/db/con-cliente";
import { escribirParametro, type Cambio } from "@/parametros/escribir";
import { leerParametro } from "@/parametros/leer";
import { conectar } from "./apoyo/conexiones";
import { problemasDeInmutabilidad } from "./apoyo/inmutabilidad";
import { vaciarBase } from "./apoyo/limpieza";
import { intentar, pasarARol, sinDejarRastro } from "./apoyo/transacciones";

const uuidDe = (digito: string): string => [8, 4, 4, 4, 12].map((largo) => digito.repeat(largo)).join("-");

const CLIENTE_A = uuidDe("c");
const CLIENTE_B = uuidDe("d");
const AUTOR = uuidDe("f");
const OTRO_USUARIO = uuidDe("9");
/** Administrador de IDC que no es miembro de ningún cliente. */
const ADMIN = uuidDe("8");
/** El mayor valor de la columna: con él nadie podría escribir la versión siguiente. */
const VERSION_MAXIMA = 2 ** 31 - 1;
/** Las restricciones de la tabla se prueban sin el disparador, que si no frena antes. */
const SIN_CONSECUTIVA = "ALTER TABLE parametro DISABLE TRIGGER parametro_version_consecutiva";

let arranque: PrismaClient;
let migrador: PrismaClient;
let app: PrismaClient;
let agente: PrismaClient;

beforeAll(() => {
  arranque = conectar("ARRANQUE");
  migrador = conectar("MIGRADOR");
  app = conectar("APP", 1);
  agente = conectar("AGENTE", 1);
});

beforeEach(async () => {
  await vaciarBase(arranque);
  for (const sentencia of [
    `INSERT INTO cliente (id, nombre) VALUES ('${CLIENTE_A}', 'Cliente Ficticio A'), ('${CLIENTE_B}', 'Cliente Ficticio B')`,
    `INSERT INTO usuario (id, correo) VALUES ('${AUTOR}', 'autor@ejemplo.example'), ('${OTRO_USUARIO}', 'otro@ejemplo.example'), ('${ADMIN}', 'admin@ejemplo.example')`,
    `INSERT INTO administrador_idc (usuario_id) VALUES ('${ADMIN}')`,
    // AUTOR es miembro de los dos clientes; OTRO_USUARIO, solo de B.
    `INSERT INTO usuario_cliente (cliente_id, usuario_id, rol)
     VALUES ('${CLIENTE_A}', '${AUTOR}', 'ejecutivo'), ('${CLIENTE_B}', '${AUTOR}', 'ejecutivo'),
            ('${CLIENTE_B}', '${OTRO_USUARIO}', 'ejecutivo')`,
  ]) {
    await migrador.$executeRawUnsafe(sentencia);
  }
});

afterAll(async () => {
  if (arranque) await vaciarBase(arranque);
  await Promise.all([arranque, migrador, app, agente].map((db) => db?.$disconnect()));
});

const cambio = (clienteId: string, valor: number): Cambio => ({
  clienteId,
  clave: "intervalo_lectura_min",
  valor,
  autorId: AUTOR,
  motivo: "ajuste inventado",
});

const escribir = (cliente: string, valor: number) =>
  conCliente(cliente, AUTOR, (tx) => escribirParametro(tx, cambio(cliente, valor)), app);

const vigente = (tx: Transaccion) => leerParametro(tx, "intervalo_lectura_min", {});
const leer = (cliente: string) => conCliente(cliente, AUTOR, vigente, app);

const alta = (cliente: string, version: number): string =>
  `INSERT INTO parametro (cliente_id, clave, valor, version, autor_id, motivo)
   VALUES ('${cliente}', 'intervalo_lectura_min', '8', ${version}, '${AUTOR}', 'alta inventada')`;

describe("versiones", () => {
  test("cada cambio es una versión nueva con su autor, su motivo y la hora de la base; vale la mayor", async () => {
    expect(await leer(CLIENTE_A)).toEqual({ valor: 5, origen: "omision", version: null });
    expect(await escribir(CLIENTE_A, 9)).toEqual({ version: 1 });
    expect(await escribir(CLIENTE_A, 12)).toEqual({ version: 2 });
    expect(await leer(CLIENTE_A)).toEqual({ valor: 12, origen: "base", version: 2 });
    const filas = await arranque.$queryRaw`
      SELECT version, valor, autor_id::text AS autor, motivo, creado_en IS NOT NULL AS fechada
      FROM parametro ORDER BY version`;
    expect(filas).toEqual(
      [9, 12].map((valor, i) => ({ version: i + 1, valor, autor: AUTOR, motivo: "ajuste inventado", fechada: true })),
    );
  });

  test("un texto también va y vuelve", async () => {
    await conCliente(
      CLIENTE_A,
      AUTOR,
      (tx) => escribirParametro(tx, { ...cambio(CLIENTE_A, 0), clave: "zona_horaria", valor: "Europe/Madrid" }),
      app,
    );
    expect((await conCliente(CLIENTE_A, AUTOR, (tx) => leerParametro(tx, "zona_horaria", {}), app)).valor).toBe("Europe/Madrid");
  });

  test("un valor inválido escrito en la base da error y no cae a la omisión", async () => {
    await arranque.$executeRawUnsafe(alta(CLIENTE_A, 1).replace("'8'", "'\"mucho\"'"));
    await expect(leer(CLIENTE_A)).rejects.toThrow(/versión 1/);
  });

  test("no se repite una versión ni se admite versión cero o motivo vacío, y el autor existe", async () => {
    const probar = (sentencia: string) =>
      sinDejarRastro(arranque, [alta(CLIENTE_A, 1), SIN_CONSECUTIVA], (tx) => intentar(tx, sentencia));
    expect((await probar(alta(CLIENTE_A, 1))).error).toMatch(/already exists/);
    expect((await probar(alta(CLIENTE_A, 0))).error).toMatch(/parametro_version_valida/);
    expect((await probar(alta(CLIENTE_A, 2).replace("alta inventada", ""))).error).toMatch(/parametro_motivo_valido/);
    expect((await probar(alta(CLIENTE_A, 2).replace(AUTOR, uuidDe("1")))).error).toMatch(/foreign key/);
    expect((await probar(alta(CLIENTE_B, 1))).filas).toBe(1);
  });
});

/** Inserta como la app, con el usuario activo que se diga; devuelve el error (vacío si entró). Se deshace. */
const comoApp = (sentencia: string, mutaciones: string[] = [], usuario = AUTOR) =>
  sinDejarRastro(arranque, mutaciones, async (tx) => {
    await pasarARol(tx, "vs010_app", { cliente: CLIENTE_A, usuario });
    return (await intentar(tx, sentencia)).error;
  });

describe("autor", () => {
  test("la app solo firma con el usuario activo", async () => {
    expect(await comoApp(alta(CLIENTE_A, 1))).toBe("");
    expect(await comoApp(alta(CLIENTE_A, 1), [], ADMIN)).toMatch(/row-level security/);
    expect(await comoApp(alta(CLIENTE_A, 1), [], "")).toMatch(/row-level security/);
  });

  test("escribirParametro no firma por otro que el usuario activo", async () => {
    await expect(
      conCliente(CLIENTE_A, ADMIN, (tx) => escribirParametro(tx, cambio(CLIENTE_A, 9)), app),
    ).rejects.toThrow(/row-level security/);
  });

  test("mutación: sin la condición del autor, la app firma por otro", async () => {
    const mutacion = [
      "DROP POLICY parametro_inquilino_alta ON parametro",
      "CREATE POLICY parametro_inquilino_alta ON parametro FOR INSERT TO vs010_app WITH CHECK (cliente_id = vs010_cliente_actual())",
    ];
    expect(await comoApp(alta(CLIENTE_A, 1), mutacion, ADMIN)).toBe("");
  });
});

describe("quién puede ser autor", () => {
  const firmadaPor = (autor: string): string => alta(CLIENTE_A, 1).replace(AUTOR, autor);

  test("un usuario de otro cliente, aun fijado como activo, no firma", async () => {
    expect(await comoApp(firmadaPor(OTRO_USUARIO), [], OTRO_USUARIO)).toMatch(/row-level security/);
  });

  test("un administrador de IDC que no es miembro sí firma", async () => {
    expect(await comoApp(firmadaPor(ADMIN), [], ADMIN)).toBe("");
  });

  test("escribirParametro con un autor ajeno al cliente falla y no escribe", async () => {
    const ajeno = { ...cambio(CLIENTE_A, 9), autorId: OTRO_USUARIO };
    await expect(conCliente(CLIENTE_A, AUTOR, (tx) => escribirParametro(tx, ajeno), app)).rejects.toThrow(/row-level security/);
    expect(await arranque.parametro.count()).toBe(0);
  });

  // Dos candados: vs010_cliente_actual() ya deja sin cliente al ajeno, y la política lo exige además del autor. Cada uno
  // basta solo.
  test("mutación: sin exigirlo ni en la política ni en el cliente activo, el ajeno firma", async () => {
    const clienteSinExigirlo = `CREATE OR REPLACE FUNCTION vs010_cliente_actual() RETURNS uuid LANGUAGE sql STABLE
      AS $$ SELECT NULLIF(pg_catalog.current_setting('app.cliente_id', true), '')::uuid $$`;
    const mutacion = [
      "DROP POLICY parametro_inquilino_alta ON parametro",
      `CREATE POLICY parametro_inquilino_alta ON parametro FOR INSERT TO vs010_app
         WITH CHECK (cliente_id = vs010_cliente_actual() AND autor_id = vs010_usuario_actual())`,
    ];
    expect(await comoApp(firmadaPor(OTRO_USUARIO), mutacion, OTRO_USUARIO)).toMatch(/row-level security/);
    expect(await comoApp(firmadaPor(OTRO_USUARIO), [clienteSinExigirlo], OTRO_USUARIO)).toMatch(/row-level security/);
    expect(await comoApp(firmadaPor(OTRO_USUARIO), [clienteSinExigirlo, ...mutacion], OTRO_USUARIO)).toBe("");
  });
});

describe("versión consecutiva", () => {
  test.each([2, VERSION_MAXIMA])("sin versiones previas no entra la %i: la primera es la 1", async (version) => {
    expect(await comoApp(alta(CLIENTE_A, version))).toMatch(/versión/);
  });

  test("después de la 1 entra la 2 y no se salta a otra", async () => {
    await escribir(CLIENTE_A, 9);
    expect(await comoApp(alta(CLIENTE_A, 2))).toBe("");
    expect(await comoApp(alta(CLIENTE_A, 3))).toMatch(/versión/);
    expect(await comoApp(alta(CLIENTE_A, 1))).toMatch(/versión/);
  });

  test("también al superusuario", async () => {
    const { error } = await sinDejarRastro(arranque, [], (tx) => intentar(tx, alta(CLIENTE_A, VERSION_MAXIMA)));
    expect(error).toMatch(/versión/);
  });

  test("mutación: sin el disparador, la app bloquea la clave con la versión máxima", async () => {
    expect(await comoApp(alta(CLIENTE_A, VERSION_MAXIMA), [SIN_CONSECUTIVA])).toBe("");
  });
});

/** Cada cliente ve y escribe solo lo suyo, la app y el agente. */
async function problemasDeInquilino(tx: Transaccion): Promise<string[]> {
  const filas = await tx.parametro.findMany();
  const problemas = filas.some((f) => f.clienteId === CLIENTE_A) ? [] : ["no ve lo suyo"];
  return filas.some((f) => f.clienteId !== CLIENTE_A) ? [...problemas, "ve parámetros de otro cliente"] : problemas;
}

describe("aislamiento", () => {
  beforeEach(async () => {
    await escribir(CLIENTE_A, 9);
    await escribir(CLIENTE_B, 20);
    await escribir(CLIENTE_B, 21);
  });

  test("un cliente no ve los parámetros del otro, ni la app ni el agente", async () => {
    const lecturaDeA = { valor: 9, origen: "base", version: 1 };
    expect(await conCliente(CLIENTE_A, AUTOR, problemasDeInquilino, app)).toEqual([]);
    expect(await leer(CLIENTE_A)).toEqual(lecturaDeA);
    expect(await conClienteDeAgente(CLIENTE_A, problemasDeInquilino, agente)).toEqual([]);
    expect(await conClienteDeAgente(CLIENTE_A, vigente, agente)).toEqual(lecturaDeA);
    expect(await app.parametro.findMany()).toEqual([]);
  });

  test("la app no escribe en otro cliente", async () => {
    await expect(conCliente(CLIENTE_A, AUTOR, (tx) => escribirParametro(tx, cambio(CLIENTE_B, 30)), app)).rejects.toThrow(
      /row-level security/,
    );
  });

  test("el agente no escribe", async () => {
    await expect(conClienteDeAgente(CLIENTE_A, (tx) => escribirParametro(tx, cambio(CLIENTE_A, 30)), agente)).rejects.toThrow(
      /permission denied/,
    );
  });

  test("la conexión de la app usada como si fuera el agente tampoco escribe: no ve nada", async () => {
    await expect(
      conClienteDeAgente(CLIENTE_A, (tx) => escribirParametro(tx, cambio(CLIENTE_A, 30)), app),
    ).rejects.toThrow(/row-level security/);
    expect(await arranque.parametro.count({ where: { clienteId: CLIENTE_A } })).toBe(1);
  });

  test("la app no pone la hora", async () => {
    const { error } = await conCliente(
      CLIENTE_A,
      AUTOR,
      (tx) =>
        intentar(
          tx,
          `INSERT INTO parametro (cliente_id, clave, valor, version, autor_id, motivo, creado_en)
           VALUES ('${CLIENTE_A}', 'intervalo_lectura_min', '8', 9, '${AUTOR}', 'x', now())`,
        ),
      app,
    );
    expect(error).toMatch(/permission denied/);
  });
});

describe("solo inserción", () => {
  const revisar = (mutaciones: string[]) =>
    sinDejarRastro(arranque, [alta(CLIENTE_A, 1), ...mutaciones], (tx) =>
      problemasDeInmutabilidad(tx, "parametro", "valor", CLIENTE_A),
    );

  test("UPDATE, DELETE y TRUNCATE fallan para todos", async () => {
    expect(await revisar([])).toEqual([]);
  });

  test("mutación DISABLE TRIGGER: el dueño la cambia", async () => {
    expect(await revisar(["ALTER TABLE parametro DISABLE TRIGGER USER"])).toContain(
      "vs010_migrador: UPDATE en parametro no lo frena lo esperado",
    );
  });
});
