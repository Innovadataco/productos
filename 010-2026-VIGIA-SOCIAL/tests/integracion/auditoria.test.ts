/**
 * La auditoría (solo inserción) y la entrada del administrador de IDC a un cliente, con los roles reales. C2: la huella
 * de la entrada queda confirmada antes de que empiece el trabajo. Todos los datos son inventados.
 */
import type { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { bajaEnTransaccion } from "@/comandos/baja";
import { conClienteDeAgente, type Transaccion } from "@/db/con-cliente";
import { conMigrador } from "@/db/migrador";
import { conectar } from "./apoyo/conexiones";
import { problemasDeInmutabilidad } from "./apoyo/inmutabilidad";
import { vaciarBase } from "./apoyo/limpieza";
import { fijar, huellaAlAzar, sembrarSesion, validar } from "./apoyo/sesiones";
import { intentar, pasarARol, sinDejarRastro } from "./apoyo/transacciones";
import { conCliente } from "./apoyo/web";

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

/** Lo que la app sí puede escribir: su acción, firmada por el usuario activo. */
const FIRMA_DE_FIJAR = "public.vs010_sesion_fijar_cliente(bytea, bytea, uuid)";

const definicionDe = async (funcion: string): Promise<string> => {
  const [fila] = await arranque.$queryRawUnsafe<Array<{ definicion: string }>>(
    `SELECT pg_get_functiondef('${funcion}'::regprocedure) AS definicion`,
  );
  return fila!.definicion;
};

/** La única entrada a un cliente: una sesión viva del usuario que lo elige. Falso: no entró. */
async function entrar(cliente: string, usuario: string, db: PrismaClient = app): Promise<boolean> {
  const huella = await sembrarSesion(migrador, { usuario });
  return fijar(db, huella, huellaAlAzar(), cliente);
}

const cambioDeLaApp = (cliente: string): string =>
  `INSERT INTO auditoria (cliente_id, actor_id, accion) VALUES ('${cliente}', '${MIEMBRO_DE_A}', 'CAMBIO_PARAMETRO')`;

const fijarUsuario = (tx: Transaccion, usuario: string) =>
  tx.$executeRaw`SELECT set_config('app.usuario_id', ${usuario}::text, true)`;

describe("entrada a un cliente", () => {
  test("el administrador que no es miembro entra y queda ENTRADA_ADMIN", async () => {
    expect(await entrar(CLIENTE_A, ADMIN)).toBe(true);
    expect(await huellas()).toEqual([
      { cliente: CLIENTE_A, actor: ADMIN, accion: "ENTRADA_ADMIN", en: expect.any(Date) },
    ]);
  });

  test("un miembro entra sin huella de administrador", async () => {
    expect(await entrar(CLIENTE_A, MIEMBRO_DE_A)).toBe(true);
    expect(await huellas()).toEqual([]);
  });

  test("un administrador que además es miembro entra y queda ENTRADA_ADMIN", async () => {
    await migrador.$executeRawUnsafe(`INSERT INTO administrador_idc (usuario_id) VALUES ('${MIEMBRO_DE_A}')`);
    expect(await entrar(CLIENTE_A, MIEMBRO_DE_A)).toBe(true);
    expect((await huellas()).map((h) => [h.actor, h.accion])).toEqual([[MIEMBRO_DE_A, "ENTRADA_ADMIN"]]);
  });

  test("cada elección de cliente del administrador deja su huella", async () => {
    const [primera, segunda] = [huellaAlAzar(), huellaAlAzar()];
    const inicial = await sembrarSesion(migrador, { usuario: ADMIN });
    expect(await fijar(app, inicial, primera, CLIENTE_A)).toBe(true);
    expect(await fijar(app, primera, segunda, CLIENTE_B)).toBe(true);
    expect((await huellas()).map((h) => h.cliente).sort()).toEqual([CLIENTE_A, CLIENTE_B]);
  });

  test("mutación: auditar solo a quien no es miembro deja sin huella al administrador miembro", async () => {
    const definicion = await definicionDe(FIRMA_DE_FIJAR);
    const soloNoMiembros = definicion.replace(
      "WHERE a.usuario_id = viva.de_usuario)",
      `WHERE a.usuario_id = viva.de_usuario) AND NOT EXISTS
         (SELECT 1 FROM public.usuario_cliente AS m WHERE m.cliente_id = p_cliente AND m.usuario_id = viva.de_usuario)`,
    );
    expect(soloNoMiembros).not.toBe(definicion);
    const probar = (mutaciones: string[]) =>
      sinDejarRastro(
        arranque,
        [`INSERT INTO usuario_cliente (cliente_id, usuario_id, rol) VALUES ('${CLIENTE_A}', '${ADMIN}', 'ejecutivo')`, ...mutaciones],
        async (tx) => {
          const huella = await sembrarSesion(tx, { usuario: ADMIN });
          expect(await fijar(tx, huella, huellaAlAzar(), CLIENTE_A)).toBe(true);
          return (await tx.auditoria.findMany()).map((h) => h.accion);
        },
      );
    expect(await probar([])).toEqual(["ENTRADA_ADMIN"]);
    expect(await probar([soloNoMiembros])).toEqual([]);
  });

  test.each([
    ["sin membresía ni administración", CLIENTE_A, SUELTO],
    ["miembro de otro cliente", CLIENTE_A, MIEMBRO_DE_B],
    ["dado de baja", CLIENTE_A, DE_BAJA],
  ])("un usuario %s no entra", async (_caso, cliente, usuario) => {
    expect(await entrar(cliente, usuario)).toBe(false);
    expect(await huellas()).toEqual([]);
  });

  // Quien no existe no puede tener sesión: llega con un token que no es de ninguna.
  test("un usuario que no existe no entra", async () => {
    expect(await fijar(app, huellaAlAzar(), huellaAlAzar(), CLIENTE_A)).toBe(false);
    expect(await huellas()).toEqual([]);
  });

  test("el administrador no entra a un cliente que no existe", async () => {
    expect(await entrar(uuidDe("2"), ADMIN)).toBe(false);
    expect(await huellas()).toEqual([]);
  });

  test("el agente no puede llamar a la entrada", async () => {
    await expect(entrar(CLIENTE_A, ADMIN, agente)).rejects.toThrow(/permission denied/);
  });

  test("el camino anterior ya no existe", async () => {
    await expect(app.$executeRawUnsafe(`SELECT vs010_entrar_cliente('${CLIENTE_A}', '${ADMIN}')`)).rejects.toThrow(
      /does not exist/,
    );
  });
});

describe("un cliente dado de baja", () => {
  /** La baja de verdad, con el comando: necesita que el cliente tenga una llave que destruir. */
  const darDeBaja = async (cliente: string): Promise<void> => {
    await migrador.$executeRawUnsafe(
      `INSERT INTO llave_cliente (cliente_id, version, sobre, kid_maestra) VALUES ('${cliente}', 1, '{}', 'v1')`,
    );
    await conMigrador((tx) => bajaEnTransaccion(tx, cliente));
  };

  test.each([
    ["un miembro", MIEMBRO_DE_A],
    ["el administrador", ADMIN],
  ])("no lo abre %s, y no queda ENTRADA_ADMIN", async (_quien, usuario) => {
    await darDeBaja(CLIENTE_A);
    expect(await entrar(CLIENTE_A, usuario)).toBe(false);
    expect((await huellas()).map((h) => h.accion)).toEqual(["BAJA_CLIENTE"]);
  });

  test("la baja de uno no cierra los demás", async () => {
    await darDeBaja(CLIENTE_A);
    expect(await entrar(CLIENTE_B, MIEMBRO_DE_B)).toBe(true);
    expect(await entrar(CLIENTE_B, ADMIN)).toBe(true);
    expect((await huellas()).map((h) => h.accion)).toEqual(["BAJA_CLIENTE", "ENTRADA_ADMIN"]);
  });

  test("mutación: sin mirar el estado del cliente, el administrador entra", async () => {
    const definicion = await definicionDe("public.vs010_cliente_admitido(uuid, uuid)");
    const sinEstado = definicion.replace("c.estado = 'activo'", "true");
    expect(sinEstado).not.toBe(definicion);
    const baja = `UPDATE cliente SET estado = 'baja', baja_en = now() WHERE id = '${CLIENTE_A}'`;
    const probar = (mutaciones: string[]) =>
      sinDejarRastro(arranque, [baja, ...mutaciones], async (tx) => {
        const huella = await sembrarSesion(tx, { usuario: ADMIN });
        await pasarARol(tx, "vs010_app", { usuario: ADMIN });
        return fijar(tx, huella, huellaAlAzar(), CLIENTE_A);
      });
    expect(await probar([])).toBe(false);
    expect(await probar([sinEstado])).toBe(true);
  });
});

describe("quién entra lo dice la sesión, no el usuario activo que fije la app", () => {
  /** La app presenta la huella de una sesión, con el usuario activo que se diga (o ninguno). */
  const forjar = (huella: Buffer, activo: string | null) =>
    app.$transaction(async (tx) => {
      if (activo !== null) await fijarUsuario(tx, activo);
      return fijar(tx, huella, huellaAlAzar(), CLIENTE_A);
    });

  const ACTIVOS = [
    ["con otro usuario activo", MIEMBRO_DE_A],
    ["sin usuario activo", null],
    ["con el usuario activo vacío", ""],
  ] as const;

  test.each(ACTIVOS)("%s, la huella queda a nombre del usuario de la sesión", async (_caso, activo) => {
    expect(await forjar(await sembrarSesion(migrador, { usuario: ADMIN }), activo)).toBe(true);
    expect((await huellas()).map((h) => h.actor)).toEqual([ADMIN]);
  });

  test.each([...ACTIVOS, ["haciéndose pasar por el administrador", ADMIN] as const])(
    "%s, quien no tiene derecho no entra ni deja huella",
    async (_caso, activo) => {
      expect(await forjar(await sembrarSesion(migrador, { usuario: MIEMBRO_DE_B }), activo)).toBe(false);
      expect(await huellas()).toEqual([]);
    },
  );

  test("mutación: con el usuario activo en lugar del de la sesión, la app forja una ENTRADA_ADMIN", async () => {
    const definicion = await definicionDe(FIRMA_DE_FIJAR);
    const delActivo = definicion.replaceAll("viva.de_usuario", "public.vs010_usuario_actual()");
    expect(delActivo).not.toBe(definicion);
    const actores = await sinDejarRastro(arranque, delActivo, async (tx) => {
      const huella = await sembrarSesion(tx, { usuario: MIEMBRO_DE_B });
      await pasarARol(tx, "vs010_app", { usuario: ADMIN });
      await fijar(tx, huella, huellaAlAzar(), CLIENTE_A);
      await tx.$executeRawUnsafe("RESET SESSION AUTHORIZATION");
      return (await tx.auditoria.findMany()).map((h) => h.actorId);
    });
    expect(actores).toEqual([ADMIN]);
  });
});

/**
 * Cada rol firma solo lo suyo. Devuelve lo que no cuadra: algo ajeno que entra, o lo propio que no entra. Corre en una
 * transacción del superusuario.
 */
async function problemasDeFirma(tx: Transaccion): Promise<string[]> {
  const AJENAS_A_LOS_DOS = ["ENTRADA_ADMIN", "ALTA_CLIENTE", "ALTA_USUARIO", "ALTA_ADMIN", "BAJA_CLIENTE"];
  const insertar = (accion: string, actor: string | null): string =>
    `INSERT INTO auditoria (cliente_id, accion, actor_id)
     VALUES ('${CLIENTE_A}', '${accion}', ${actor === null ? "NULL" : `'${actor}'`})`;
  const problemas: string[] = [];
  const exigir = async (caso: string, sentencia: string, entra = false): Promise<void> => {
    const { error } = await intentar(tx, sentencia);
    if (entra && error !== "") problemas.push(`no entra: ${caso}`);
    if (!entra && !/row-level security/.test(error)) problemas.push(`no lo frena la política: ${caso}`);
  };

  await pasarARol(tx, "vs010_app", { cliente: CLIENTE_A, usuario: MIEMBRO_DE_A });
  await exigir("app, lo suyo", insertar("CAMBIO_PARAMETRO", MIEMBRO_DE_A), true);
  for (const accion of [...AJENAS_A_LOS_DOS, "LECTURA_EJECUTADA"]) {
    await exigir(`app, ${accion}`, insertar(accion, MIEMBRO_DE_A));
  }
  await exigir("app, firma de otro", insertar("CAMBIO_PARAMETRO", MIEMBRO_DE_B));
  await exigir("app, sin actor", insertar("CAMBIO_PARAMETRO", null));
  await pasarARol(tx, "vs010_app", { cliente: CLIENTE_A });
  await exigir("app, sin usuario fijado", insertar("CAMBIO_PARAMETRO", null));

  await pasarARol(tx, "vs010_agente", { cliente: CLIENTE_A, usuario: MIEMBRO_DE_A });
  await exigir("agente, lo suyo", insertar("LECTURA_EJECUTADA", null), true);
  for (const accion of [...AJENAS_A_LOS_DOS, "CAMBIO_PARAMETRO"]) {
    await exigir(`agente, ${accion}`, insertar(accion, null));
  }
  await exigir("agente, firma de un usuario", insertar("LECTURA_EJECUTADA", MIEMBRO_DE_A));

  await tx.$executeRawUnsafe("RESET SESSION AUTHORIZATION");
  return problemas;
}

describe("cada rol audita solo lo suyo", () => {
  const revisar = (mutaciones: string[]) => sinDejarRastro(arranque, mutaciones, problemasDeFirma);

  /** La política de alta de la app, con la condición que se le pida. */
  const politicaDeLaApp = (condicion: string): string[] => [
    "DROP POLICY auditoria_app_alta ON auditoria",
    `CREATE POLICY auditoria_app_alta ON auditoria FOR INSERT TO vs010_app
       WITH CHECK (cliente_id = vs010_cliente_actual() AND ${condicion})`,
  ];

  test("la app y el agente insertan sus acciones y ninguna otra, sin firmar por otro", async () => {
    expect(await revisar([])).toEqual([]);
  });

  test("mutación: sin la lista de acciones, la app registra una entrada de administrador", async () => {
    const problemas = await revisar(politicaDeLaApp("actor_id = vs010_usuario_actual()"));
    expect(problemas).toContain("no lo frena la política: app, ENTRADA_ADMIN");
    expect(problemas).toContain("no lo frena la política: app, BAJA_CLIENTE");
  });

  test("mutación: sin la condición del actor, la app firma por otro", async () => {
    // «sin usuario fijado» sigue frenado: sin usuario, la app no tiene cliente.
    expect(await revisar(politicaDeLaApp("accion = 'CAMBIO_PARAMETRO'"))).toEqual([
      "no lo frena la política: app, firma de otro",
      "no lo frena la política: app, sin actor",
    ]);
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
      expect(await entrar(CLIENTE_A, ADMIN)).toBe(true);
      await conCliente(CLIENTE_A, ADMIN, trabajo, app);
    });
    expect(problemas).toEqual([]);
  });

  test("mutación: elegir y trabajar en la misma transacción pierde la huella", async () => {
    const vieja = huellaAlAzar();
    await sembrarSesion(migrador, { usuario: ADMIN, huella: vieja });
    const nueva = huellaAlAzar();
    const problemas = await problemasDeHuella((trabajo) =>
      conCliente(
        CLIENTE_A,
        ADMIN,
        async (tx) => {
          expect(await fijar(tx, vieja, nueva, CLIENTE_A)).toBe(true);
          await trabajo(tx);
        },
        app,
      ),
    );
    expect(problemas).toEqual(["el ROLLBACK borra la huella"]);
    // Y con ella se va el cambio de huella: entrada y cliente van juntos.
    expect(await validar(app, nueva)).toEqual([]);
    expect(await validar(app, vieja)).toMatchObject([{ motivo: null, cliente: null }]);
  });
});

describe("auditoría por inquilino", () => {
  test("la app lee y escribe solo la de su cliente", async () => {
    await migrador.$executeRawUnsafe(alta(CLIENTE_A));
    await migrador.$executeRawUnsafe(alta(CLIENTE_B));
    await conCliente(
      CLIENTE_A,
      MIEMBRO_DE_A,
      async (tx) => {
        expect((await tx.auditoria.findMany()).map((h) => h.clienteId)).toEqual([CLIENTE_A]);
        expect((await intentar(tx, cambioDeLaApp(CLIENTE_B))).error).toMatch(/row-level security/);
        const creada = await tx.auditoria.create({
          data: { clienteId: CLIENTE_A, actorId: MIEMBRO_DE_A, accion: "CAMBIO_PARAMETRO", detalle: { nota: "inventada" } },
        });
        expect(creada.en).toBeInstanceOf(Date);
      },
      app,
    );
    expect(await huellas()).toHaveLength(3);
  });

  test("el agente escribe la de su cliente, no la de otro, y no lee", async () => {
    await conClienteDeAgente(
      CLIENTE_A,
      async (tx) => {
        expect((await intentar(tx, alta(CLIENTE_A, "LECTURA_EJECUTADA"))).filas).toBe(1);
        expect((await intentar(tx, alta(CLIENTE_B, "LECTURA_EJECUTADA"))).error).toMatch(/row-level security/);
        expect((await intentar(tx, "SELECT * FROM auditoria")).error).toMatch(/permission denied/);
        await tx.auditoria.createMany({ data: { clienteId: CLIENTE_A, accion: "LECTURA_EJECUTADA" } });
      },
      agente,
    );
    expect(await huellas()).toHaveLength(1);
  });

  /** Lo que pasa al intentar poner la columna que solo pone la base. */
  async function ponerLoDeLaBase(tx: Transaccion): Promise<void> {
    for (const columna of ["en", "id"]) {
      const valor = columna === "en" ? "now()" : "gen_random_uuid()";
      const sentencia = `INSERT INTO auditoria (cliente_id, accion, ${columna}) VALUES ('${CLIENTE_A}', 'ALTA_USUARIO', ${valor})`;
      expect((await intentar(tx, sentencia)).error).toMatch(/permission denied/);
    }
  }

  test("vs010_app no pone la hora ni el id: los pone la base", async () => {
    await conCliente(CLIENTE_A, MIEMBRO_DE_A, ponerLoDeLaBase, app);
  });

  test("vs010_agente no pone la hora ni el id: los pone la base", async () => {
    await conClienteDeAgente(CLIENTE_A, ponerLoDeLaBase, agente);
  });

  test("la acción sale de una lista cerrada y un cliente con huella no se borra", async () => {
    const probar = (sentencia: string) => sinDejarRastro(arranque, [], (tx) => intentar(tx, sentencia));
    expect((await probar(alta(CLIENTE_A, "OTRA_COSA"))).error).toMatch(/auditoria_accion_valida/);
    const acciones = ["ENTRADA_ADMIN", "ALTA_CLIENTE", "ALTA_USUARIO", "ALTA_ADMIN", "BAJA_CLIENTE"];
    for (const accion of [...acciones, "CAMBIO_PARAMETRO", "LECTURA_EJECUTADA"]) {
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
