/**
 * Llaves por cliente y comandos de alta y baja contra la base real, conectados como vs010_migrador (nunca el
 * superusuario, que salta la seguridad por fila y daría un verde falso). La clave maestra se genera al vuelo y los
 * datos son inventados.
 */
import { spawnSync } from "node:child_process";
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";
import type { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { abrirLlaveCliente, cifrarDato, descifrarDato } from "@/cifrado/llave-cliente";
import { altaEnTransaccion, type DatosDeAlta } from "@/comandos/alta";
import { bajaEnTransaccion } from "@/comandos/baja";
import { conClienteDeAgente, type Transaccion } from "@/db/con-cliente";
import { conMigrador } from "@/db/migrador";
import { conectar, urlDe } from "./apoyo/conexiones";
import { vaciarBase } from "./apoyo/limpieza";
import { problemasDeSeparacion, type Cifrado } from "./apoyo/separacion";
import { intentar, pasarARol, sinDejarRastro } from "./apoyo/transacciones";
import { conCliente } from "./apoyo/web";

const RAIZ = fileURLToPath(new URL("../..", import.meta.url));
const MAESTRA = randomBytes(32);
const llavero = { activa: "v1", claves: new Map([["v1", MAESTRA]]) };

const datos = (letra: string, administrador = false): DatosDeAlta => ({
  nombre: `Cliente Ficticio ${letra}`,
  correo: `${letra}@ejemplo.example`,
  rol: "ejecutivo",
  administrador,
});

/** Para correr un comando dentro de una transacción del superusuario: cambia también session_user. */
const COMO_MIGRADOR = "SET LOCAL SESSION AUTHORIZATION vs010_migrador";

let arranque: PrismaClient;
let migrador: PrismaClient;
let app: PrismaClient;
let agente: PrismaClient;
let urlAnterior: string | undefined;

beforeAll(() => {
  arranque = conectar("ARRANQUE");
  migrador = conectar("MIGRADOR");
  app = conectar("APP", 1);
  agente = conectar("AGENTE", 1);
  urlAnterior = process.env.VIGIA_URL_MIGRADOR;
});

beforeEach(async () => {
  await vaciarBase(arranque);
});

afterAll(async () => {
  process.env.VIGIA_URL_MIGRADOR = urlAnterior;
  if (arranque) await vaciarBase(arranque);
  await Promise.all([arranque, migrador, app, agente].map((db) => db?.$disconnect()));
});

const alta = (d: DatosDeAlta) => conMigrador((tx) => altaEnTransaccion(tx, d, llavero));
const baja = (cliente: string) => conMigrador((tx) => bajaEnTransaccion(tx, cliente));

type FilaDeLlave = { cliente: string; version: number; sobre: unknown; vacia: boolean; destruida: boolean };

const llaves = (cliente: string) =>
  arranque.$queryRaw<FilaDeLlave[]>`
    SELECT cliente_id::text AS cliente, version, sobre, sobre IS NULL AS vacia, destruida_en IS NOT NULL AS destruida
    FROM llave_cliente WHERE cliente_id = ${cliente}::uuid ORDER BY version`;

const abrir = async (cliente: string): Promise<Buffer> => {
  const [fila] = await llaves(cliente);
  return abrirLlaveCliente(cliente, fila!.version, fila!.sobre, llavero);
};

const estadoDe = async (cliente: string) => {
  const [fila] = await arranque.$queryRaw<Array<{ estado: string; fechada: boolean }>>`
    SELECT estado, baja_en IS NOT NULL AS fechada FROM cliente WHERE id = ${cliente}::uuid`;
  return fila;
};

const cuantas = async (tabla: string): Promise<number> => {
  const [fila] = await arranque.$queryRawUnsafe<Array<{ n: number }>>(`SELECT count(*)::int AS n FROM ${tabla}`);
  return fila!.n;
};

const TABLAS = ["cliente", "llave_cliente", "usuario", "usuario_cliente", "administrador_idc", "auditoria"];
const contenido = () => Promise.all(TABLAS.map(cuantas));

describe("alta", () => {
  test("como vs010_migrador crea cliente, llave, usuario, relación y administrador, y audita", async () => {
    const { clienteId, usuarioId } = await alta(datos("a", true));
    expect(await contenido()).toEqual([1, 1, 1, 1, 1, 3]);
    expect(await llaves(clienteId)).toMatchObject([{ version: 1, vacia: false, destruida: false }]);
    expect(await abrir(clienteId)).toHaveLength(32);
    const huellas = await arranque.$queryRaw`SELECT accion, cliente_id::text AS cliente, detalle FROM auditoria ORDER BY accion`;
    expect(huellas).toEqual([
      { accion: "ALTA_ADMIN", cliente: clienteId, detalle: { usuario_id: usuarioId } },
      { accion: "ALTA_CLIENTE", cliente: clienteId, detalle: null },
      { accion: "ALTA_USUARIO", cliente: clienteId, detalle: { usuario_id: usuarioId, rol: "ejecutivo" } },
    ]);
  });

  test("sin pedirlo no hay administrador; un correo repetido no deja nada a medias", async () => {
    await alta(datos("a"));
    expect(await contenido()).toEqual([1, 1, 1, 1, 0, 2]);
    await expect(alta(datos("a"))).rejects.toThrow(/No se pudo dar el alta/);
    expect(await contenido()).toEqual([1, 1, 1, 1, 0, 2]);
  });

  test("mutación: sin FOR INSERT del migrador en administrador_idc, el alta falla", async () => {
    await sinDejarRastro(arranque, "DROP POLICY administrador_idc_migrador_alta ON administrador_idc", async (tx) => {
      await tx.$executeRawUnsafe(COMO_MIGRADOR);
      await expect(altaEnTransaccion(tx, datos("a", true), llavero)).rejects.toThrow(/row-level security/);
    });
  });
});

const dondeDe = (clienteId: string) => ({
  clienteId,
  version: 1,
  tabla: "tabla_inventada",
  campo: "texto",
  filaId: [8, 4, 4, 4, 12].map((largo) => "2".repeat(largo)).join("-"),
});

const REAL: Cifrado = {
  cifrar: (texto, cliente, llave) => cifrarDato(texto, dondeDe(cliente), llave),
  abrir: (sobre, cliente, llave) => descifrarDato(sobre, dondeDe(cliente), llave),
};

/** El cifrado mal hecho que la revisión debe ver: AES-GCM sin AAD, que no ata el sobre a ningún cliente. */
const SIN_AAD: Cifrado = {
  cifrar(texto, _cliente, llave) {
    const iv = randomBytes(12);
    const cifrador = createCipheriv("aes-256-gcm", llave, iv, { authTagLength: 16 });
    return { iv, ct: Buffer.concat([cifrador.update(texto, "utf8"), cifrador.final()]), tag: cifrador.getAuthTag() };
  },
  abrir(sobre, _cliente, llave) {
    const { iv, ct, tag } = sobre as { iv: Buffer; ct: Buffer; tag: Buffer };
    const descifrador = createDecipheriv("aes-256-gcm", llave, iv, { authTagLength: 16 });
    descifrador.setAuthTag(tag);
    return Buffer.concat([descifrador.update(ct), descifrador.final()]).toString("utf8");
  },
};

/** Cada cliente ve su llave y solo la suya; sin cliente fijado, ninguna. */
async function problemasDeVisibilidad(tx: Transaccion, cliente: string): Promise<string[]> {
  const vistas = (await tx.llaveCliente.findMany({ select: { clienteId: true } })).map((l) => l.clienteId);
  const ajenas = vistas.some((id) => id !== cliente) ? ["lee la llave de otro cliente"] : [];
  return vistas.includes(cliente) ? ajenas : [...ajenas, "no lee la suya"];
}

describe("prueba 5: la llave de un cliente no abre lo del otro", () => {
  const dosClientes = async () => {
    const altas = [await alta(datos("a")), await alta(datos("b"))];
    const [a, b] = await Promise.all(
      altas.map(async ({ clienteId: id, usuarioId }) => ({ id, usuarioId, llave: await abrir(id) })),
    );
    return [a!, b!] as const;
  };

  test("cada uno tiene la suya, atada a su id, y solo él la lee", async () => {
    const [a, b] = await dosClientes();
    expect(problemasDeSeparacion(REAL, a, b)).toEqual([]);
    const [filaDeA] = await llaves(a.id);
    expect(() => abrirLlaveCliente(b.id, 1, filaDeA!.sobre, llavero)).toThrow(/autenticar/);
    const revisar = (tx: Transaccion) => problemasDeVisibilidad(tx, a.id);
    expect(await conCliente(a.id, a.usuarioId, revisar, app)).toEqual([]);
    expect(await conClienteDeAgente(a.id, revisar, agente)).toEqual([]);
    for (const db of [app, agente]) expect(await db.llaveCliente.findMany({ select: { clienteId: true } })).toEqual([]);
  });

  test("mutación: con la misma llave para los dos, la revisión lo ve", async () => {
    const [a, b] = await dosClientes();
    expect(problemasDeSeparacion(REAL, a, { ...b, llave: a.llave })).toContain("los dos clientes comparten llave");
  });

  test("mutación: un sobre sin AAD abre a nombre del otro cliente y la revisión lo ve", async () => {
    const [a, b] = await dosClientes();
    expect(problemasDeSeparacion(SIN_AAD, a, b)).toEqual(["el dato de uno abre a nombre del otro"]);
  });

  test("mutación USING (true) en la política de llaves: la app lee la del otro", async () => {
    const [a] = await dosClientes();
    const problemas = await sinDejarRastro(
      arranque,
      "ALTER POLICY llave_cliente_inquilino_lee ON llave_cliente USING (true)",
      async (tx) => {
        await pasarARol(tx, "vs010_app", { cliente: a.id, usuario: a.usuarioId });
        return problemasDeVisibilidad(tx, a.id);
      },
    );
    expect(problemas).toEqual(["lee la llave de otro cliente"]);
  });
});

describe("baja", () => {
  test("deja el sobre en NULL en todas las versiones, marca el cliente y lo audita; el otro queda intacto", async () => {
    const a = (await alta(datos("a"))).clienteId;
    const b = (await alta(datos("b"))).clienteId;
    await arranque.$executeRawUnsafe(
      `INSERT INTO llave_cliente (cliente_id, version, sobre, kid_maestra)
       SELECT cliente_id, 2, sobre, kid_maestra FROM llave_cliente WHERE cliente_id = '${a}'`,
    );
    const llaveDeB = await llaves(b);

    expect(await baja(a)).toEqual({ llavesDestruidas: 2 });

    const filas = await llaves(a);
    expect(filas).toMatchObject([1, 2].map((version) => ({ version, vacia: true, destruida: true })));
    for (const fila of filas) {
      expect(() => abrirLlaveCliente(a, fila.version, fila.sobre, llavero)).toThrow(/destruida/);
    }
    expect(await estadoDe(a)).toEqual({ estado: "baja", fechada: true });
    expect(await estadoDe(b)).toEqual({ estado: "activo", fechada: false });
    expect(await llaves(b)).toEqual(llaveDeB);
    const [huella] = await arranque.$queryRaw<Array<{ cliente: string; detalle: unknown }>>`
      SELECT cliente_id::text AS cliente, detalle FROM auditoria WHERE accion = 'BAJA_CLIENTE'`;
    expect(huella).toEqual({ cliente: a, detalle: { llaves_destruidas: 2 } });
  });

  test("no se repite, y un cliente que no existe da error", async () => {
    const a = (await alta(datos("a"))).clienteId;
    await baja(a);
    for (const cliente of [a, [8, 4, 4, 4, 12].map((largo) => "1".repeat(largo)).join("-")]) {
      await expect(baja(cliente)).rejects.toThrow(/cliente activo/);
    }
  });

  test("si no hay llave viva que destruir, falla y deshace también el cambio del cliente", async () => {
    const a = (await alta(datos("a"))).clienteId;
    await arranque.$executeRawUnsafe("DELETE FROM llave_cliente");
    await expect(baja(a)).rejects.toThrow(/llave/);
    expect(await estadoDe(a)).toEqual({ estado: "activo", fechada: false });
  });

  test.each([
    ["FOR SELECT en llave_cliente", "llave_cliente_migrador_lee ON llave_cliente", /llave/],
    ["FOR UPDATE en llave_cliente", "llave_cliente_migrador_baja ON llave_cliente", /llave/],
    ["FOR UPDATE en cliente", "cliente_migrador_baja ON cliente", /cliente activo/],
  ])("mutación: sin la política %s del migrador, la baja falla con error", async (_caso, politica, motivo) => {
    const a = (await alta(datos("a"))).clienteId;
    await sinDejarRastro(arranque, `DROP POLICY ${politica}`, async (tx) => {
      await tx.$executeRawUnsafe(COMO_MIGRADOR);
      await expect(bajaEnTransaccion(tx, a)).rejects.toThrow(motivo);
    });
  });

  test("ni la llave destruida revive ni la baja se revierte, tampoco para el superusuario", async () => {
    const a = (await alta(datos("a"))).clienteId;
    const [viva] = await llaves(a);
    await baja(a);
    const probar = (tx: Transaccion, sql: string) => intentar(tx, sql);
    await sinDejarRastro(arranque, [], async (tx) => {
      for (const rol of ["vs010_migrador", "superusuario"]) {
        if (rol === "superusuario") await tx.$executeRawUnsafe("RESET ROLE");
        else await tx.$executeRawUnsafe(`SET LOCAL ROLE ${rol}`);
        for (const cambio of [`sobre = '${JSON.stringify(viva!.sobre)}'`, "destruida_en = NULL"]) {
          expect((await probar(tx, `UPDATE llave_cliente SET ${cambio}`)).error).toMatch(/no revive|sin_sobre/);
        }
        for (const cambio of ["estado = 'activo'", "baja_en = NULL"]) {
          expect((await probar(tx, `UPDATE cliente SET ${cambio}`)).error).toMatch(/no se revierte/);
        }
      }
    });
  });

  test("una fila destruida no puede conservar el sobre", async () => {
    const a = (await alta(datos("a"))).clienteId;
    const { error } = await sinDejarRastro(arranque, [], (tx) => intentar(tx, "UPDATE llave_cliente SET destruida_en = now()"));
    expect(error).toMatch(/llave_cliente_destruida_sin_sobre/);
    expect(await abrir(a)).toHaveLength(32);
  });
});

describe("quién puede", () => {
  test("los mismos comandos como vs010_app fallan y no escriben nada", async () => {
    const a = (await alta(datos("a"))).clienteId;
    const antes = await contenido();
    process.env.VIGIA_URL_MIGRADOR = urlDe("APP");
    try {
      await expect(alta(datos("b"))).rejects.toThrow(/vs010_migrador/);
      await expect(baja(a)).rejects.toThrow(/vs010_migrador/);
    } finally {
      process.env.VIGIA_URL_MIGRADOR = urlAnterior;
    }
    expect(await contenido()).toEqual(antes);
    expect(await llaves(a)).toMatchObject([{ vacia: false }]);
  });

  test("con el superusuario también se niegan", async () => {
    process.env.VIGIA_URL_MIGRADOR = urlDe("ARRANQUE");
    try {
      await expect(alta(datos("a"))).rejects.toThrow(/vs010_migrador/);
    } finally {
      process.env.VIGIA_URL_MIGRADOR = urlAnterior;
    }
  });

  /** Lo que ni la app ni el agente pueden hacer con el cliente y su llave. */
  const sinEscritura = (cliente: string) => async (tx: Transaccion) => {
    for (const sql of [
      "UPDATE cliente SET estado = 'baja'",
      "UPDATE llave_cliente SET sobre = NULL",
      "DELETE FROM llave_cliente",
      `INSERT INTO llave_cliente (cliente_id, version, sobre, kid_maestra) VALUES ('${cliente}', 2, '{}', 'v1')`,
    ]) {
      expect((await intentar(tx, sql)).error).toMatch(/permission denied/);
    }
  };

  test("vs010_app no actualiza cliente ni llave_cliente, ni crea llaves", async () => {
    const { clienteId, usuarioId } = await alta(datos("a"));
    await conCliente(clienteId, usuarioId, sinEscritura(clienteId), app);
  });

  test("vs010_agente no actualiza cliente ni llave_cliente, ni crea llaves", async () => {
    const { clienteId } = await alta(datos("a"));
    await conClienteDeAgente(clienteId, sinEscritura(clienteId), agente);
  });

  test("el migrador solo actualiza las columnas de la baja", async () => {
    await alta(datos("a"));
    for (const sql of ["UPDATE cliente SET nombre = 'otro'", "UPDATE llave_cliente SET kid_maestra = 'v2'"]) {
      await expect(migrador.$executeRawUnsafe(sql)).rejects.toThrow(/permission denied/);
    }
  });
});

describe("un nombre de cliente sin caracteres de control", () => {
  test.each(["\t", "\n", "\x1b", "\x7f", "\x85"])("la base rechaza el carácter %j", async (control) => {
    const { error } = await sinDejarRastro(arranque, [], (tx) =>
      intentar(tx, `INSERT INTO cliente (nombre) VALUES ('Cliente${control}Ficticio')`),
    );
    expect(error).toMatch(/cliente_nombre_sin_control/);
  });
});

describe("un nombre de cliente sin separadores de línea ni controles de dirección", () => {
  const PROHIBIDOS = [
    "\u2028", "\u2029", "\u200E", "\u200F", "\u202A", "\u202B", "\u202C", "\u202D", "\u202E",
    "\u2066", "\u2067", "\u2068", "\u2069",
  ];
  const nombrar = (caracter: string): string => `INSERT INTO cliente (nombre) VALUES ('Cliente${caracter}Ficticio')`;
  const probar = (caracter: string, mutaciones: string[] = []) =>
    sinDejarRastro(arranque, mutaciones, (tx) => intentar(tx, nombrar(caracter)));

  test.each(PROHIBIDOS)("la base rechaza el carácter %j", async (caracter) => {
    expect((await probar(caracter)).error).toMatch(/cliente_nombre_sin_direccion/);
  });

  test("las letras con tilde y los vecinos de esos rangos sí entran", async () => {
    for (const caracter of ["ñ", "\u2027", "\u202F", "\u2065", "\u206A", "\u200D"]) {
      expect((await probar(caracter)).filas).toBe(1);
    }
  });

  test.each(["\u202E", "\u2028"])("el comando rechaza %j y no escribe nada", async (caracter) => {
    await expect(alta({ ...datos("a"), nombre: `Cliente${caracter}Ficticio` })).rejects.toThrow(/dirección del texto/);
    expect(await contenido()).toEqual([0, 0, 0, 0, 0, 0]);
  });

  // cliente_nombre_sin_marcas repite estos caracteres: para que entren hay que quitar las dos.
  test.each(["\u202E", "\u2028"])("mutación: sin los CHECK, la base admite %j", async (caracter) => {
    const sinCheck = ["cliente_nombre_sin_direccion", "cliente_nombre_sin_marcas"].map(
      (nombre) => `ALTER TABLE cliente DROP CONSTRAINT IF EXISTS ${nombre}`,
    );
    expect((await probar(caracter, sinCheck)).filas).toBe(1);
  });
});

describe("por línea de comandos", () => {
  const PLAZO_MS = 3 * 1e4;
  const correr = (argumentos: string[], url = urlAnterior) =>
    spawnSync("node_modules/.bin/tsx", ["src/comandos/principal.ts", ...argumentos], {
      cwd: RAIZ,
      encoding: "utf8",
      timeout: PLAZO_MS,
      env: {
        ...process.env,
        VIGIA_URL_MIGRADOR: url,
        VIGIA_CLAVE_MAESTRA_ACTIVA: "v1",
        VIGIA_CLAVE_MAESTRA_V1: MAESTRA.toString("base64"),
      },
    });
  const ALTA = ["alta", "--nombre", "Cliente Ficticio", "--correo", "cli@ejemplo.example", "--rol", "ejecutivo"];

  test("alta y baja, sin mostrar claves", async () => {
    const creado = correr(ALTA);
    expect(creado.status).toBe(0);
    const { clienteId } = JSON.parse(creado.stdout) as { clienteId: string };
    expect(await abrir(clienteId)).toHaveLength(32);
    const borrado = correr(["baja", "--cliente", clienteId]);
    expect([borrado.status, JSON.parse(borrado.stdout)]).toEqual([0, { llavesDestruidas: 1 }]);
    const salida = creado.stdout + creado.stderr + borrado.stdout + borrado.stderr;
    expect(salida).not.toContain(MAESTRA.toString("base64"));
    expect(salida).not.toContain(new URL(urlAnterior!).password);
  });

  test("como la app, sale con error, no escribe y no muestra la URL", async () => {
    const r = correr(ALTA, urlDe("APP"));
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/vs010_migrador/);
    expect(r.stdout + r.stderr).not.toContain("postgresql://");
    expect(await cuantas("cliente")).toBe(0);
  });

  const INCIERTO = /No se pudo confirmar el cambio; verifique el estado antes de repetir/;

  test.each([
    ["un id que no es uuid", ["baja", "--cliente", "todos"], /El id de cliente no es un uuid/, undefined],
    ["un comando desconocido", ["borrar"], /Uso:/, undefined],
    ["sin VIGIA_URL_MIGRADOR", ["baja", "--cliente", [8, 4, 4, 4, 12].map((largo) => "3".repeat(largo)).join("-")], /Falta VIGIA_URL_MIGRADOR/, ""],
    ["un nombre con un carácter de control", ["alta", "--nombre", "Cli\tente", "--correo", "x@ejemplo.example", "--rol", "ejecutivo"], /caracteres de control/, undefined],
  ])("con %s muestra su motivo", (_caso, argumentos, motivo, url) => {
    const r = correr(argumentos, url ?? urlAnterior);
    expect(r.stderr).toMatch(motivo);
    expect(r.stderr).not.toMatch(INCIERTO);
    expect(r.status).toBe(1);
  });

  test("ante un error que no es propio no asegura que nada cambió, ni muestra la URL", () => {
    // Puerto 1: no hay servidor.
    const r = correr(ALTA, "postgresql://vs010_migrador:clave-inventada@127.0.0.1:1/vigia_test");
    expect(r.stderr).toMatch(INCIERTO);
    expect(r.stderr).not.toMatch(/No se cambió nada/);
    expect(r.stdout + r.stderr).not.toContain("clave-inventada");
    expect(r.status).toBe(1);
  });
});
