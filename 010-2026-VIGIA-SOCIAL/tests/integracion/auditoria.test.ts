/**
 * La auditoría (solo inserción) y la entrada del administrador de IDC a un cliente, con los roles reales. C2: la huella
 * de la entrada queda confirmada antes de que empiece el trabajo. Todos los datos son inventados.
 */
import type { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { conCliente, type Transaccion } from "@/db/con-cliente";
import { entrarCliente } from "@/db/entrar-cliente";
import { conectar } from "./apoyo/conexiones";
import { problemasDeInmutabilidad } from "./apoyo/inmutabilidad";
import { vaciarBase } from "./apoyo/limpieza";
import { intentar, sinDejarRastro } from "./apoyo/transacciones";

const uuidDe = (digito: string): string => [8, 4, 4, 4, 12].map((largo) => digito.repeat(largo)).join("-");

const CLIENTE_A = uuidDe("c");
const CLIENTE_B = uuidDe("d");
const MIEMBRO_DE_A = uuidDe("f");
const MIEMBRO_DE_B = uuidDe("9");
const ADMIN = uuidDe("8");
const SUELTO = uuidDe("7");
const DE_BAJA = uuidDe("6");

let arranque: PrismaClient;
let migrador: PrismaClient;
let app: PrismaClient;
let agente: PrismaClient;

beforeAll(async () => {
  arranque = conectar("ARRANQUE");
  migrador = conectar("MIGRADOR");
  app = conectar("APP", 1);
  agente = conectar("AGENTE", 1);
});

beforeEach(async () => {
  await vaciarBase(arranque);
  for (const sentencia of [
    `INSERT INTO cliente (id, nombre) VALUES ('${CLIENTE_A}', 'Cliente Ficticio A'), ('${CLIENTE_B}', 'Cliente Ficticio B')`,
    `INSERT INTO usuario (id, correo) VALUES ('${MIEMBRO_DE_A}', 'a@ejemplo.example'), ('${MIEMBRO_DE_B}', 'b@ejemplo.example'),
       ('${ADMIN}', 'admin@ejemplo.example'), ('${SUELTO}', 'suelto@ejemplo.example')`,
    `INSERT INTO usuario (id, correo, estado) VALUES ('${DE_BAJA}', 'baja@ejemplo.example', 'baja')`,
    `INSERT INTO usuario_cliente (cliente_id, usuario_id, rol) VALUES ('${CLIENTE_A}', '${MIEMBRO_DE_A}', 'ejecutivo'),
       ('${CLIENTE_B}', '${MIEMBRO_DE_B}', 'ejecutivo'), ('${CLIENTE_A}', '${DE_BAJA}', 'ejecutivo')`,
    `INSERT INTO administrador_idc (usuario_id) VALUES ('${ADMIN}')`,
  ]) {
    await migrador.$executeRawUnsafe(sentencia);
  }
});

afterAll(async () => {
  if (arranque) await vaciarBase(arranque);
  await Promise.all([arranque, migrador, app, agente].map((db) => db?.$disconnect()));
});

const huellas = () =>
  arranque.$queryRaw<Array<{ cliente: string; actor: string | null; accion: string; en: Date }>>`
    SELECT cliente_id::text AS cliente, actor_id::text AS actor, accion, en FROM auditoria ORDER BY en, accion`;

const alta = (cliente: string, accion = "ALTA_USUARIO"): string =>
  `INSERT INTO auditoria (cliente_id, accion) VALUES ('${cliente}', '${accion}')`;

describe("entrada a un cliente", () => {
  test("el administrador que no es miembro entra y queda ENTRADA_ADMIN", async () => {
    await entrarCliente(CLIENTE_A, ADMIN, app);
    expect(await huellas()).toEqual([
      { cliente: CLIENTE_A, actor: ADMIN, accion: "ENTRADA_ADMIN", en: expect.any(Date) },
    ]);
  });

  test("un miembro entra sin huella de administrador, también si además es administrador", async () => {
    await entrarCliente(CLIENTE_A, MIEMBRO_DE_A, app);
    await migrador.$executeRawUnsafe(`INSERT INTO administrador_idc (usuario_id) VALUES ('${MIEMBRO_DE_A}')`);
    await entrarCliente(CLIENTE_A, MIEMBRO_DE_A, app);
    expect(await huellas()).toEqual([]);
  });

  test.each([
    ["sin membresía ni administración", CLIENTE_A, SUELTO],
    ["miembro de otro cliente", CLIENTE_A, MIEMBRO_DE_B],
    ["dado de baja", CLIENTE_A, DE_BAJA],
    ["que no existe", CLIENTE_A, uuidDe("1")],
  ])("un usuario %s no entra", async (_caso, cliente, usuario) => {
    await expect(entrarCliente(cliente, usuario, app)).rejects.toThrow(/sin derecho a entrar/);
    expect(await huellas()).toEqual([]);
  });

  test("el administrador no entra a un cliente que no existe", async () => {
    await expect(entrarCliente(uuidDe("2"), ADMIN, app)).rejects.toThrow(/foreign key/);
  });

  test("el agente no puede llamar a la entrada", async () => {
    await expect(entrarCliente(CLIENTE_A, ADMIN, agente)).rejects.toThrow(/permission denied/);
  });
});

/** Entrar y hacer un trabajo en el cliente. */
type Entrada = (trabajo: (tx: Transaccion) => Promise<void>) => Promise<void>;

/** C2: el trabajo falla y se deshace; la huella de la entrada tiene que seguir. */
async function problemasDeHuella(entrada: Entrada): Promise<string[]> {
  const fallo = new Error("el trabajo falla");
  let filas = 0;
  await expect(
    entrada(async (tx) => {
      filas = (await tx.cliente.findMany()).length;
      throw fallo;
    }),
  ).rejects.toBe(fallo);
  const problemas = filas === 1 ? [] : ["el trabajo no ve el cliente"];
  return (await huellas()).length === 1 ? problemas : [...problemas, "el ROLLBACK borra la huella"];
}

describe("C2: la huella sobrevive al ROLLBACK", () => {
  test("se audita en tx1 con COMMIT y el cliente se fija en tx2", async () => {
    const problemas = await problemasDeHuella(async (trabajo) => {
      await entrarCliente(CLIENTE_A, ADMIN, app);
      await conCliente(CLIENTE_A, trabajo, app);
    });
    expect(problemas).toEqual([]);
  });

  test("mutación: auditar y fijar en la misma transacción pierde la huella", async () => {
    const problemas = await problemasDeHuella((trabajo) =>
      conCliente(
        CLIENTE_A,
        async (tx) => {
          await tx.$executeRaw`SELECT vs010_entrar_cliente(${CLIENTE_A}::uuid, ${ADMIN}::uuid)`;
          await trabajo(tx);
        },
        app,
      ),
    );
    expect(problemas).toEqual(["el ROLLBACK borra la huella"]);
  });
});

describe("auditoría por inquilino", () => {
  test("la app lee y escribe solo la de su cliente", async () => {
    await migrador.$executeRawUnsafe(alta(CLIENTE_A));
    await migrador.$executeRawUnsafe(alta(CLIENTE_B));
    await conCliente(
      CLIENTE_A,
      async (tx) => {
        expect((await tx.auditoria.findMany()).map((h) => h.clienteId)).toEqual([CLIENTE_A]);
        expect((await intentar(tx, alta(CLIENTE_B))).error).toMatch(/row-level security/);
        const creada = await tx.auditoria.create({
          data: { clienteId: CLIENTE_A, actorId: MIEMBRO_DE_A, accion: "ALTA_USUARIO", detalle: { nota: "inventada" } },
        });
        expect(creada.en).toBeInstanceOf(Date);
      },
      app,
    );
    expect(await huellas()).toHaveLength(3);
  });

  test("el agente escribe la de su cliente, no la de otro, y no lee", async () => {
    await conCliente(
      CLIENTE_A,
      async (tx) => {
        expect((await intentar(tx, alta(CLIENTE_A))).filas).toBe(1);
        expect((await intentar(tx, alta(CLIENTE_B))).error).toMatch(/row-level security/);
        expect((await intentar(tx, "SELECT * FROM auditoria")).error).toMatch(/permission denied/);
        await tx.auditoria.createMany({ data: { clienteId: CLIENTE_A, accion: "ALTA_USUARIO" } });
      },
      agente,
    );
    expect(await huellas()).toHaveLength(1);
  });

  test.each([
    ["vs010_app", () => app],
    ["vs010_agente", () => agente],
  ])("%s no pone la hora ni el id: los pone la base", async (_rol, db) => {
    await conCliente(
      CLIENTE_A,
      async (tx) => {
        for (const columna of ["en", "id"]) {
          const valor = columna === "en" ? "now()" : "gen_random_uuid()";
          const sentencia = `INSERT INTO auditoria (cliente_id, accion, ${columna}) VALUES ('${CLIENTE_A}', 'ALTA_USUARIO', ${valor})`;
          expect((await intentar(tx, sentencia)).error).toMatch(/permission denied/);
        }
      },
      db(),
    );
  });

  test("la acción sale de una lista cerrada y un cliente con huella no se borra", async () => {
    const probar = (sentencia: string) => sinDejarRastro(arranque, [], (tx) => intentar(tx, sentencia));
    expect((await probar(alta(CLIENTE_A, "OTRA_COSA"))).error).toMatch(/auditoria_accion_valida/);
    for (const accion of ["ENTRADA_ADMIN", "ALTA_CLIENTE", "ALTA_USUARIO", "ALTA_ADMIN", "BAJA_CLIENTE"]) {
      expect((await probar(alta(CLIENTE_A, accion))).filas).toBe(1);
    }
    const borrado = await sinDejarRastro(arranque, alta(CLIENTE_B), async (tx) => {
      await tx.$executeRawUnsafe(`DELETE FROM usuario_cliente WHERE cliente_id = '${CLIENTE_B}'`);
      return intentar(tx, `DELETE FROM cliente WHERE id = '${CLIENTE_B}'`);
    });
    expect(borrado.error).toMatch(/violates foreign key constraint/);
  });
});

describe("auditoría inmutable", () => {
  const revisar = (mutaciones: string[]) =>
    sinDejarRastro(arranque, [alta(CLIENTE_A), ...mutaciones], (tx) =>
      problemasDeInmutabilidad(tx, "auditoria", "accion", CLIENTE_A),
    );

  test("UPDATE, DELETE y TRUNCATE fallan para la app, el agente, el dueño y el superusuario", async () => {
    expect(await revisar([])).toEqual([]);
  });

  test("mutación DISABLE TRIGGER: el dueño la cambia y la vacía", async () => {
    const problemas = await revisar(["ALTER TABLE auditoria DISABLE TRIGGER USER"]);
    expect(problemas).toEqual(
      expect.arrayContaining([
        "vs010_migrador: UPDATE en auditoria no lo frena lo esperado",
        "vs010_migrador: DELETE en auditoria no lo frena lo esperado",
        "vs010_migrador: TRUNCATE en auditoria no lo frena lo esperado",
        "superusuario: DELETE en auditoria no lo frena lo esperado",
      ]),
    );
  });

  test("mutación GRANT UPDATE a la app: ya no la frena el permiso", async () => {
    expect(await revisar(["GRANT UPDATE ON auditoria TO vs010_app"])).toEqual([
      "vs010_app: UPDATE en auditoria no lo frena lo esperado",
    ]);
  });
});
