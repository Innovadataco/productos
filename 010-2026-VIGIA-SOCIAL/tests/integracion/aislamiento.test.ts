/**
 * Aislamiento entre clientes (pruebas 1 y 3, auto-inscripción y permisos del agente), con los roles reales y con la
 * misma envoltura que usa el código. Cada revisión devuelve sus problemas: la prueba exige ninguno, y la mutación
 * (aplicada por el superusuario) exige que la misma revisión los vea. Todos los datos son inventados.
 */
import type { Prisma, PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { conCliente as conClienteDeLaWeb, conClienteDeAgente } from "@/db/con-cliente";
import { conectar } from "./apoyo/conexiones";
import { vaciarBase } from "./apoyo/limpieza";
import { altaDeLlaves, clientesVistos } from "./apoyo/permisos";
import { intentar, pasarARol, sinDejarRastro } from "./apoyo/transacciones";
import { abrirPase, conCliente } from "./apoyo/web";

const uuidDe = (digito: string): string => [8, 4, 4, 4, 12].map((largo) => digito.repeat(largo)).join("-");

const CLIENTE_A = uuidDe("c");
const CLIENTE_B = uuidDe("d");
const CLIENTE_DE_BAJA = uuidDe("e");
/** Miembro de A. */
const USUARIO_U = uuidDe("f");
/** Miembro de B. */
const USUARIO_V = uuidDe("9");
/** Sin ninguna relación: sirve para probar altas sin chocar con la clave primaria. */
const USUARIO_SUELTO = uuidDe("7");
const LARGO_MAXIMO_NOMBRE = 120;

const altaDeRelacion = (cliente: string, usuario: string): string =>
  `INSERT INTO usuario_cliente (cliente_id, usuario_id, rol) VALUES ('${cliente}', '${usuario}', 'ejecutivo')`;

let arranque: PrismaClient;
let migrador: PrismaClient;
let app: PrismaClient;
let agente: PrismaClient;

beforeAll(async () => {
  arranque = conectar("ARRANQUE");
  migrador = conectar("MIGRADOR");
  // Una sola conexión: lo que sigue a una transacción reutiliza la misma sesión.
  app = conectar("APP", 1);
  agente = conectar("AGENTE", 1);
  await vaciarBase(arranque);
  // Los datos los crea el migrador, como harán los comandos de alta.
  for (const sentencia of [
    `INSERT INTO cliente (id, nombre) VALUES ('${CLIENTE_A}', 'Cliente Ficticio A'), ('${CLIENTE_B}', 'Cliente Ficticio B')`,
    `INSERT INTO cliente (id, nombre, estado) VALUES ('${CLIENTE_DE_BAJA}', 'Cliente Ficticio C', 'baja')`,
    `INSERT INTO usuario (id, correo) VALUES ('${USUARIO_U}', 'u@ejemplo.example'),
       ('${USUARIO_V}', 'v@ejemplo.example'), ('${USUARIO_SUELTO}', 'suelto@ejemplo.example')`,
    altaDeRelacion(CLIENTE_A, USUARIO_U),
    altaDeRelacion(CLIENTE_B, USUARIO_V),
    `INSERT INTO administrador_idc (usuario_id) VALUES ('${USUARIO_U}')`,
    altaDeLlaves(CLIENTE_A, CLIENTE_B),
  ]) {
    await migrador.$executeRawUnsafe(sentencia);
  }
});

afterAll(async () => {
  await vaciarBase(arranque);
  await Promise.all([arranque, migrador, app, agente].map((db) => db?.$disconnect()));
});

/** La app no inserta relaciones ni lee `cliente`: se le deja, y se deshace, para probar la política de cada una. */
const CON_ALTA = "GRANT INSERT ON usuario_cliente TO vs010_app";
const CON_CLIENTE = "GRANT SELECT ON cliente TO vs010_app";
/** Lo único que la app lee de las relaciones. */
const RELACION = { clienteId: true, usuarioId: true } as const;

/** Lectura y alta, como la app con el cliente A fijado. */
async function problemasDeAislamiento(tx: Prisma.TransactionClient): Promise<string[]> {
  const problemas: string[] = [];
  const relaciones = await tx.usuarioCliente.findMany({ select: RELACION });
  if (!relaciones.some((r) => r.clienteId === CLIENTE_A)) problemas.push("no ve sus propias filas");
  if (relaciones.some((r) => r.clienteId !== CLIENTE_A)) problemas.push("lee relaciones de otro cliente");
  const clientes = (await tx.cliente.findMany()).map((c) => c.id);
  if (clientes.join() !== CLIENTE_A) problemas.push(`en cliente ve ${clientes.length} fila(s), no solo la suya`);
  const ajena = await intentar(tx, altaDeRelacion(CLIENTE_B, USUARIO_SUELTO));
  if (!/row-level security/.test(ajena.error)) problemas.push("inserta en otro cliente");
  const propia = await intentar(tx, altaDeRelacion(CLIENTE_A, USUARIO_SUELTO));
  if (propia.filas !== 1) problemas.push(`no puede insertar en su cliente: ${propia.error}`);
  return problemas;
}

/** UPDATE y DELETE. La app no tiene esos permisos: se le dan en una transacción que se deshace para probar la fila. */
async function problemasDeEscritura(tx: Prisma.TransactionClient): Promise<string[]> {
  const problemas: string[] = [];
  for (const [verbo, sentencia] of [
    ["UPDATE", "UPDATE usuario_cliente SET rol = 'ejecutivo' WHERE cliente_id ="],
    ["DELETE", "DELETE FROM usuario_cliente WHERE cliente_id ="],
  ] as const) {
    // Sobre filas ajenas lo correcto es 0 filas y sin error: un error del WITH CHECK ya dice que la fila se alcanzó.
    const ajena = await intentar(tx, `${sentencia} '${CLIENTE_B}'`);
    if (ajena.filas !== 0 || ajena.error !== "") problemas.push(`${verbo} alcanza filas de otro cliente`);
    if ((await intentar(tx, `${sentencia} '${CLIENTE_A}'`)).filas !== 1) problemas.push(`${verbo} no alcanza las propias`);
  }
  const mudanza = await intentar(tx, `UPDATE usuario_cliente SET cliente_id = '${CLIENTE_B}'`);
  if (!/row-level security/.test(mudanza.error)) problemas.push("mueve sus filas a otro cliente");
  return problemas;
}

const CON_ESCRITURA = "GRANT UPDATE, DELETE ON usuario_cliente TO vs010_app";

function mutado<T>(sentencias: string[], revisar: (tx: Prisma.TransactionClient) => Promise<T>, usuario = USUARIO_U) {
  return sinDejarRastro(arranque, sentencias, async (tx) => {
    await pasarARol(tx, "vs010_app", { cliente: CLIENTE_A, usuario });
    return revisar(tx);
  });
}

describe("prueba 1: un cliente no alcanza las filas de otro", () => {
  test("con el cliente A fijado, la app lee solo lo de A y crea solo en A, aun con los permisos que no tiene", async () => {
    expect(await mutado([CON_ALTA, CON_CLIENTE], problemasDeAislamiento)).toEqual([]);
  });

  test("la app no inscribe a nadie, ni en su propio cliente", async () => {
    await conCliente(
      CLIENTE_A,
      USUARIO_U,
      async (tx) => {
        expect((await intentar(tx, altaDeRelacion(CLIENTE_A, USUARIO_SUELTO))).error).toMatch(/permission denied/);
      },
      app,
    );
  });

  test("mutación: con el INSERT devuelto a la app, inscribe en su cliente", async () => {
    const { filas } = await mutado([CON_ALTA], (tx) => intentar(tx, altaDeRelacion(CLIENTE_A, USUARIO_SUELTO)));
    expect(filas).toBe(1);
  });

  test("la app no tiene UPDATE ni DELETE en usuario_cliente", async () => {
    await conCliente(
      CLIENTE_A,
      USUARIO_U,
      async (tx) => {
        for (const sentencia of ["UPDATE usuario_cliente SET rol = 'ejecutivo'", "DELETE FROM usuario_cliente"]) {
          expect((await intentar(tx, sentencia)).error).toMatch(/permission denied/);
        }
      },
      app,
    );
  });

  test("aun con UPDATE y DELETE concedidos, las filas de B no se tocan y las de A sí", async () => {
    expect(await mutado([CON_ESCRITURA], problemasDeEscritura)).toEqual([]);
  });

  test("con INSERT concedido, el alta por modelo de Prisma (con RETURNING) pasa la política en el cliente propio", async () => {
    const creada = await mutado([CON_ALTA], (tx) =>
      tx.usuarioCliente.create({
        data: { clienteId: CLIENTE_A, usuarioId: USUARIO_SUELTO, rol: "ejecutivo" },
        select: RELACION,
      }),
    );
    expect(creada.clienteId).toBe(CLIENTE_A);
  });

  test("un valor de cliente que no es uuid da error en la base, no filas (el agente, que es quien lo lee)", async () => {
    await expect(
      agente.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT set_config('app.cliente_id', ${"no-es-uuid"}::text, true)`;
        return tx.$queryRaw`SELECT vs010_cliente_actual()::text AS id`;
      }),
    ).rejects.toThrow(/invalid input syntax/);
  });

  test.each([
    ["USING (true)", "ALTER POLICY usuario_cliente_del_inquilino ON usuario_cliente USING (true)", "lee relaciones de otro cliente"],
    ["WITH CHECK (true)", "ALTER POLICY usuario_cliente_del_inquilino ON usuario_cliente WITH CHECK (true)", "inserta en otro cliente"],
    ["DISABLE ROW LEVEL SECURITY", "ALTER TABLE usuario_cliente DISABLE ROW LEVEL SECURITY", "inserta en otro cliente"],
    ["DISABLE ROW LEVEL SECURITY (lectura)", "ALTER TABLE usuario_cliente DISABLE ROW LEVEL SECURITY", "lee relaciones de otro cliente"],
    ["USING (true) en cliente", "ALTER POLICY cliente_del_inquilino ON cliente USING (true)", "en cliente ve 3 fila(s), no solo la suya"],
  ])("mutación %s: la revisión lo ve", async (_nombre, sentencia, problema) => {
    expect(await mutado([CON_ALTA, CON_CLIENTE, sentencia], problemasDeAislamiento)).toContain(problema);
  });

  test("mutación USING (true) con escritura concedida: se ven los cambios sobre filas de B", async () => {
    const problemas = await mutado(
      [CON_ESCRITURA, "ALTER POLICY usuario_cliente_del_inquilino ON usuario_cliente USING (true)"],
      problemasDeEscritura,
    );
    expect(problemas).toEqual(expect.arrayContaining(["UPDATE alcanza filas de otro cliente", "DELETE alcanza filas de otro cliente"]));
  });
});

/** C1: ver las propias relaciones (política por usuario) no permite inscribirse en otro cliente. */
async function problemasDeAutoInscripcion(tx: Prisma.TransactionClient): Promise<string[]> {
  const { error } = await intentar(tx, altaDeRelacion(CLIENTE_B, USUARIO_U));
  return /row-level security/.test(error) ? [] : ["un usuario se inscribe solo en otro cliente"];
}

describe("auto-inscripción y filas por usuario", () => {
  const comoUsuario = <T>(usuario: string, fn: (tx: Prisma.TransactionClient) => Promise<T>, cliente = CLIENTE_A) =>
    conCliente(cliente, usuario, fn, app);

  test("con cliente A y usuario U fijados, U no se agrega al cliente B, ni con INSERT concedido", async () => {
    expect(await mutado([CON_ALTA], problemasDeAutoInscripcion, USUARIO_U)).toEqual([]);
  });

  test("mutación: un WITH CHECK que acepte al propio usuario abre la auto-inscripción", async () => {
    const problemas = await mutado(
      [
        CON_ALTA,
        `ALTER POLICY usuario_cliente_del_inquilino ON usuario_cliente WITH CHECK
           (cliente_id = (SELECT vs010_cliente_actual()) OR usuario_id = (SELECT vs010_usuario_actual()))`,
      ],
      problemasDeAutoInscripcion,
      USUARIO_U,
    );
    expect(problemas).toEqual(["un usuario se inscribe solo en otro cliente"]);
  });

  test("un usuario ve además sus propias relaciones de otros clientes, sin ver las de terceros", async () => {
    // U es administrador: con el cliente B fijado ve las de B y la suya en A.
    const vistas = await comoUsuario(
      USUARIO_U,
      (tx) => tx.usuarioCliente.findMany({ select: RELACION, orderBy: { clienteId: "asc" } }),
      CLIENTE_B,
    );
    expect(vistas.map((r) => [r.clienteId, r.usuarioId])).toEqual([
      [CLIENTE_A, USUARIO_U],
      [CLIENTE_B, USUARIO_V],
    ]);
  });

  test("en usuario la app ve solo su fila, ninguna sin usuario fijado, y no escribe", async () => {
    expect((await comoUsuario(USUARIO_U, (tx) => tx.usuario.findMany({ select: { id: true } }))).map((u) => u.id)).toEqual([USUARIO_U]);
    expect(await app.usuario.findMany({ select: { id: true } })).toEqual([]);
    await expect(
      app.$executeRawUnsafe("INSERT INTO usuario (correo) VALUES ('otro@ejemplo.example')"),
    ).rejects.toThrow(/permission denied/);
  });
});

type Envoltura = Pick<PrismaClient, "$transaction">;
type Cierre = "COMMIT" | "ROLLBACK" | "error de SQL";

/** Prueba 3: después de cada transacción, la MISMA conexión no ve ninguna fila ni falla. */
async function problemasDeReutilizacion(db: PrismaClient, envoltura: Envoltura = db): Promise<string[]> {
  const sesion = async (con: Prisma.TransactionClient | PrismaClient): Promise<number> => {
    const [fila] = await con.$queryRaw<Array<{ pid: number }>>`SELECT pg_backend_pid() AS pid`;
    return fila!.pid;
  };
  const problemas: string[] = [];
  // La sesión queda abierta mientras dura la revisión: un pase pegado a la conexión tiene que notarse.
  const { pase } = await abrirPase(arranque, USUARIO_U, CLIENTE_A);
  for (const cierre of ["COMMIT", "ROLLBACK", "error de SQL"] satisfies Cierre[]) {
    let dentro = 0;
    let propias = 0;
    await conClienteDeLaWeb(
      CLIENTE_A,
      USUARIO_U,
      pase,
      async (tx) => {
        dentro = await sesion(tx);
        propias = (await clientesVistos(tx)).length;
        if (cierre === "ROLLBACK") throw new Error("deshacer");
        if (cierre === "error de SQL") await tx.$queryRawUnsafe("SELECT 1/0");
      },
      envoltura,
    ).catch((error: unknown) => {
      if (cierre === "COMMIT") throw error;
    });
    if (propias !== 1) problemas.push(`${cierre}: dentro de la envoltura no lee su fila`);
    if ((await sesion(db)) !== dentro) problemas.push(`${cierre}: la consulta siguiente usó otra conexión`);
    try {
      const fuera = (await clientesVistos(db)).length + (await db.usuarioCliente.findMany({ select: RELACION })).length;
      if (fuera > 0) problemas.push(`${cierre}: fuera de la envoltura ve ${fuera} fila(s)`);
    } catch (error) {
      problemas.push(`${cierre}: fuera de la envoltura falla: ${String(error)}`);
    }
  }
  return problemas;
}

/** La envoltura real con el `true` de su set_config cambiado por `false`, sobre el SQL que ella misma manda. */
function sinIsLocal(db: PrismaClient): Envoltura {
  const $transaction = (fn: (tx: Prisma.TransactionClient) => Promise<unknown>, opciones?: object) =>
    db.$transaction(
      (tx) =>
        fn(
          new Proxy(tx, {
            get(objetivo, propiedad) {
              if (propiedad !== "$executeRaw") return Reflect.get(objetivo, propiedad);
              return (partes: TemplateStringsArray, ...valores: unknown[]) => {
                const sql = partes.reduce((texto, parte, i) => `${texto}$${i}${parte}`);
                const cambiado = sql.replace(", true)", ", false)");
                expect(cambiado).not.toBe(sql);
                return objetivo.$executeRawUnsafe(cambiado, ...valores);
              };
            },
          }),
        ),
      opciones,
    );
  return { $transaction } as Envoltura;
}

describe("prueba 3: conexión reutilizada", () => {
  test("tras COMMIT, ROLLBACK o error, la misma conexión devuelve 0 filas", async () => {
    expect(await problemasDeReutilizacion(app)).toEqual([]);
  });

  test("mutación is_local=false: el cliente queda pegado a la conexión", async () => {
    const propia = conectar("APP", 1);
    try {
      expect(await problemasDeReutilizacion(propia, sinIsLocal(propia))).toContain(
        "COMMIT: fuera de la envoltura ve 2 fila(s)",
      );
    } finally {
      await propia.$disconnect();
    }
  });

  test("mutación sin NULLIF en el pase: la conexión reutilizada da error en vez de 0 filas", async () => {
    const [original] = await arranque.$queryRaw<Array<{ definicion: string }>>`
      SELECT pg_get_functiondef('public.vs010_sesion_del_pase()'::regprocedure) AS definicion`;
    const sinNullif = original!.definicion.replace(
      /NULLIF\((pg_catalog\.current_setting\('app\.sesion', true\)), ''\)/,
      "$1",
    );
    expect(sinNullif).not.toBe(original!.definicion);
    const propia = conectar("APP", 1);
    await arranque.$executeRawUnsafe(sinNullif);
    try {
      expect(await problemasDeReutilizacion(propia)).toContainEqual(
        expect.stringMatching(/^COMMIT: fuera de la envoltura falla: .*VS001/s),
      );
    } finally {
      await arranque.$executeRawUnsafe(original!.definicion);
      await propia.$disconnect();
    }
    expect(await problemasDeReutilizacion(app)).toEqual([]);
  });
});

async function activosVistos(con: Prisma.TransactionClient | PrismaClient): Promise<string[]> {
  const filas = await con.$queryRaw<Array<{ id: string }>>`SELECT vs010_clientes_activos()::text AS id ORDER BY 1`;
  return filas.map((f) => f.id);
}

describe("el agente", () => {
  test("lista exactamente los clientes activos, sin el de baja", async () => {
    expect(await activosVistos(agente)).toEqual([CLIENTE_A, CLIENTE_B]);
  });

  test("mutación: sin la política de lectura del migrador, la función no devuelve nada", async () => {
    const vistos = await sinDejarRastro(arranque, "DROP POLICY cliente_migrador_lee ON cliente", async (tx) => {
      await pasarARol(tx, "vs010_agente");
      return activosVistos(tx);
    });
    expect(vistos).toEqual([]);
  });

  test("la app no puede llamar a la lista de clientes activos", async () => {
    await expect(activosVistos(app)).rejects.toThrow(/permission denied/);
  });

  test.each(["cliente", "usuario", "usuario_cliente", "administrador_idc"])(
    "no puede leer %s, ni con un cliente fijado",
    async (tabla) => {
      await expect(
        conClienteDeAgente(CLIENTE_A, (tx) => tx.$queryRawUnsafe(`SELECT * FROM ${tabla}`), agente),
      ).rejects.toThrow(/permission denied/);
    },
  );
});

/** La negativa tiene que venir del permiso: si solo frenara la política, el GRANT ya estaría de más. */
async function problemasDeAlta(con: Prisma.TransactionClient, rol: string): Promise<string[]> {
  const { error } = await intentar(con, `INSERT INTO administrador_idc (usuario_id) VALUES ('${USUARIO_SUELTO}')`);
  return /permission denied/.test(error) ? [] : [`${rol} tiene INSERT en administrador_idc`];
}

describe("administrador de IDC", () => {
  test.each([
    ["vs010_app", () => app],
    ["vs010_agente", () => agente],
  ] as const)("%s no se agrega como administrador", async (rol, db) => {
    expect(await db().$transaction((tx) => problemasDeAlta(tx, rol))).toEqual([]);
  });

  test("la app no puede leer quién es administrador", async () => {
    await expect(app.$queryRawUnsafe("SELECT * FROM administrador_idc")).rejects.toThrow(/permission denied/);
  });

  test("mutación: con INSERT concedido a vs010_app, la revisión lo ve", async () => {
    const problemas = await mutado(["GRANT INSERT ON administrador_idc TO vs010_app"], (tx) =>
      problemasDeAlta(tx, "vs010_app"),
    );
    expect(problemas).toEqual(["vs010_app tiene INSERT en administrador_idc"]);
  });
});

describe("restricciones de las tablas", () => {
  const altaDeCliente = (nombre: string) => `INSERT INTO cliente (nombre) VALUES ('${nombre}')`;
  const probar = (sentencia: string) => sinDejarRastro(arranque, [], (tx) => intentar(tx, sentencia));

  test("el nombre del cliente es obligatorio y va de 1 a 120 caracteres", async () => {
    expect((await probar("INSERT INTO cliente DEFAULT VALUES")).error).toMatch(/Failing row contains/);
    for (const nombre of ["", "x".repeat(LARGO_MAXIMO_NOMBRE + 1)]) {
      expect((await probar(altaDeCliente(nombre))).error).toMatch(/cliente_nombre_valido/);
    }
    for (const nombre of ["x", "ñ".repeat(LARGO_MAXIMO_NOMBRE)]) {
      expect((await probar(altaDeCliente(nombre))).filas).toBe(1);
    }
  });

  test.each([
    ["en mayúsculas", "U2@ejemplo.example", /usuario_correo_valido/],
    ["vacío", "", /usuario_correo_forma/],
    ["repetido", "u@ejemplo.example", /already exists/],
  ])("rechaza un correo %s", async (_caso, correo, motivo) => {
    expect((await probar(`INSERT INTO usuario (correo) VALUES ('${correo}')`)).error).toMatch(motivo);
  });

  test.each([
    ["un cliente", `DELETE FROM cliente WHERE id = '${CLIENTE_A}'`],
    ["un usuario", `DELETE FROM usuario WHERE id = '${USUARIO_U}'`],
  ])("no se borra %s con relaciones (RESTRICT)", async (_caso, sentencia) => {
    expect((await probar(sentencia)).error).toMatch(/violates foreign key constraint/);
  });
});
