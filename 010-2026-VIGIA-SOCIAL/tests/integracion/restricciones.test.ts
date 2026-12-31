/**
 * Las restricciones que repiten en la base lo que valida el código (roles de cliente, correo y caracteres no admitidos): se
 * compara el CHECK publicado con lo que arma TypeScript y se prueba cada rechazo. Todo corre en transacciones que se
 * deshacen. Datos inventados.
 */
import type { Prisma, PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { FUENTE_FORMA_CORREO } from "@/validacion/correo";
import { LARGO_MAXIMO_ROL, ROLES_CLIENTE } from "@/validacion/rol";
import { CARACTER_NO_ADMITIDO, CLASE_SQL_NO_ADMITIDA, LARGO_MAXIMO_CORREO } from "@/validacion/texto";
import { CORREOS_INVALIDOS, CORREOS_VALIDOS } from "../apoyo/correos";
import { conectar } from "./apoyo/conexiones";
import { intentar, sinDejarRastro } from "./apoyo/transacciones";

const uuidDe = (digito: string): string => [8, 4, 4, 4, 12].map((largo) => digito.repeat(largo)).join("-");
const CLIENTE = uuidDe("c");
const USUARIO = uuidDe("f");
/** La marca árabe de dirección. */
const MARCA_ARABE = String.fromCharCode(0x061c);
const DOMINIO = "@ejemplo.example";

let arranque: PrismaClient;

beforeAll(() => {
  arranque = conectar("ARRANQUE");
});

afterAll(async () => {
  await arranque?.$disconnect();
});

const SEMILLA = [
  `INSERT INTO cliente (id, nombre) VALUES ('${CLIENTE}', 'Cliente Ficticio de restricciones')`,
  `INSERT INTO usuario (id, correo) VALUES ('${USUARIO}', 'restricciones@ejemplo.example')`,
];

/** Como el migrador (las restricciones valen para todos; así además se ve que su alta sigue permitida). */
const probar = (sentencia: string, mutaciones: string[] = []) =>
  sinDejarRastro(arranque, [...SEMILLA, ...mutaciones], async (tx) => {
    await tx.$executeRawUnsafe("SET LOCAL ROLE vs010_migrador");
    return intentar(tx, sentencia);
  });

const conRol = (rol: string): string =>
  `INSERT INTO usuario_cliente (cliente_id, usuario_id, rol) VALUES ('${CLIENTE}', '${USUARIO}', '${rol}')`;
const conCorreo = (correo: string): string => `INSERT INTO usuario (correo) VALUES ('${correo}')`;
const conNombre = (nombre: string): string => `INSERT INTO cliente (nombre) VALUES ('${nombre}')`;

const sin = (tabla: string, restriccion: string): string => `ALTER TABLE ${tabla} DROP CONSTRAINT ${restriccion}`;

async function definicion(db: Prisma.TransactionClient | PrismaClient, nombre: string): Promise<string> {
  const filas = await db.$queryRaw<Array<{ texto: string }>>`
    SELECT pg_get_constraintdef(oid) AS texto FROM pg_constraint
    WHERE conname = ${nombre} AND connamespace = 'public'::regnamespace`;
  return filas[0]?.texto ?? "";
}

/** Lo que no cuadra entre los CHECK publicados y el código. */
async function problemasDeParidad(
  db: PrismaClient,
  roles: readonly string[] = ROLES_CLIENTE,
  clase: string = CLASE_SQL_NO_ADMITIDA,
): Promise<string[]> {
  const esperadas = {
    cliente_nombre_sin_marcas: `CHECK ((nombre !~ '${clase}'::text))`,
    usuario_correo_forma: `CHECK (((char_length(correo) <= ${LARGO_MAXIMO_CORREO}) AND ((correo COLLATE "C") ~ '${FUENTE_FORMA_CORREO}'::text)))`,
    usuario_cliente_rol_forma: `CHECK (((char_length(rol) <= ${LARGO_MAXIMO_ROL}) AND (rol !~ '${clase}'::text)))`,
  };
  const problemas: string[] = [];
  for (const [nombre, esperada] of Object.entries(esperadas)) {
    if ((await definicion(db, nombre)) !== esperada) problemas.push(`${nombre} no coincide con el código`);
  }
  const lista = await definicion(db, "usuario_cliente_rol_lista");
  const enLaBase = [...lista.matchAll(/'([^']*)'::text/g)].map((m) => m[1]!).sort();
  if (!lista.startsWith("CHECK ((rol = ") || enLaBase.join() !== [...roles].sort().join()) {
    problemas.push("usuario_cliente_rol_lista no coincide con ROLES_CLIENTE");
  }
  return problemas;
}

describe("paridad entre el código y los CHECK", () => {
  test("los CHECK de roles y de caracteres son exactamente los que arma el código", async () => {
    expect(await problemasDeParidad(arranque)).toEqual([]);
  });

  test("mutación: un rol que solo está en TypeScript se ve", async () => {
    expect(await problemasDeParidad(arranque, [...ROLES_CLIENTE, "solo_en_ts"])).toContain(
      "usuario_cliente_rol_lista no coincide con ROLES_CLIENTE",
    );
  });

  test("mutación: quitar la marca árabe de un lado se ve", async () => {
    const recortada = CLASE_SQL_NO_ADMITIDA.replace(String.raw`\u061c`, "");
    expect(recortada).not.toBe(CLASE_SQL_NO_ADMITIDA);
    expect(await problemasDeParidad(arranque, ROLES_CLIENTE, recortada)).toEqual([
      "cliente_nombre_sin_marcas no coincide con el código",
      "usuario_cliente_rol_forma no coincide con el código",
    ]);
  });
});

describe("rol de cliente: lista cerrada", () => {
  test.each(ROLES_CLIENTE)("la base admite %s", async (rol) => {
    expect((await probar(conRol(rol))).filas).toBe(1);
  });

  test.each(["admin", "Ejecutivo", "ejecutivo ", ""])("la base rechaza el rol %j", async (rol) => {
    expect((await probar(conRol(rol))).error).toMatch(/usuario_cliente_rol_/);
  });

  test("mutación: sin el CHECK de la lista, entra otro rol", async () => {
    const mutacion = [sin("usuario_cliente", "usuario_cliente_rol_lista")];
    expect((await probar(conRol("admin"), mutacion)).filas).toBe(1);
  });

  test.each([
    ["de 41 caracteres", "r".repeat(LARGO_MAXIMO_ROL + 1)],
    ["con un salto de línea", "eje\ncutivo"],
    ["con la marca árabe", `eje${MARCA_ARABE}cutivo`],
  ])("sin la lista, la forma sigue frenando un rol %s", async (_caso, rol) => {
    const mutacion = [sin("usuario_cliente", "usuario_cliente_rol_lista")];
    expect((await probar(conRol(rol), mutacion)).error).toMatch(/usuario_cliente_rol_forma/);
  });
});

describe("correo", () => {
  const largo = (total: number): string => `${"a".repeat(total - DOMINIO.length)}${DOMINIO}`;

  test("de 254 caracteres entra y de 255 no", async () => {
    expect((await probar(conCorreo(largo(LARGO_MAXIMO_CORREO)))).filas).toBe(1);
    expect((await probar(conCorreo(largo(LARGO_MAXIMO_CORREO + 1)))).error).toMatch(/usuario_correo_forma/);
  });

  test.each(["sin-arroba.example", "a@@ejemplo.example", "a@b@ejemplo.example"])(
    "exige exactamente una arroba: %s no entra",
    async (correo) => {
      expect((await probar(conCorreo(correo))).error).toMatch(/usuario_correo_forma/);
    },
  );

  test.each(["\t", "\n", " ", "\x7f", "\x85", "\u200b", "\u200f", "\u202e", "\u2066", MARCA_ARABE])(
    "rechaza el carácter %j",
    async (caracter) => {
      expect((await probar(conCorreo(`a${caracter}b${DOMINIO}`))).error).toMatch(/usuario_correo_forma/);
    },
  );

  test("mutación: sin el CHECK, entra la marca árabe", async () => {
    const mutacion = [sin("usuario", "usuario_correo_forma")];
    expect((await probar(conCorreo(`a${MARCA_ARABE}b${DOMINIO}`), mutacion)).filas).toBe(1);
  });

  test("usuario ya no guarda ninguna clave: estas son sus columnas", async () => {
    const columnas = await arranque.$queryRaw<Array<{ columna: string }>>`
      SELECT column_name::text AS columna FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'usuario' ORDER BY 1`;
    expect(columnas.map((c) => c.columna)).toEqual(["correo", "creado_en", "estado", "id"]);
  });
});

describe("paridad del correo entre TypeScript y la base", () => {
  /** El texto va como parámetro: nada de él se interpreta como SQL. */
  const insertarCrudo = async (texto: string): Promise<string> =>
    sinDejarRastro(arranque, [], async (tx) => {
      await tx.$executeRawUnsafe("SET LOCAL ROLE vs010_migrador");
      try {
        await tx.$executeRaw`INSERT INTO usuario (correo) VALUES (${texto})`;
        return "";
      } catch (error) {
        return String(error);
      }
    });

  // El carácter nulo no lo admite PostgreSQL en un `text`: la base lo frena antes de llegar al CHECK, con otro error.
  const motivoDe = (texto: string): RegExp =>
    texto.includes("\x00") ? /invalid byte sequence|0x00/ : /usuario_correo_(forma|valido)/;

  test.each([...CORREOS_VALIDOS, ...CORREOS_INVALIDOS])("$caso: la base responde lo esperado", async ({ texto, base }) => {
    const error = await insertarCrudo(texto);
    if (base) expect(error).toBe("");
    else expect(error).toMatch(motivoDe(texto));
  });

  test.each(CORREOS_VALIDOS)("$caso: lo que devuelve la función entra en la base", async ({ ts }) => {
    expect(await insertarCrudo(ts!)).toBe("");
  });

  test("la expresión del CHECK es la del código, carácter por carácter", async () => {
    const texto = await definicion(arranque, "usuario_correo_forma");
    expect(/~ '([^']*)'::text/.exec(texto)?.[1]).toBe(FUENTE_FORMA_CORREO);
  });

  const HASTA_ASCII = 127;
  // Controles C1, espacio de no separación, letras con tilde y parecidas, invisibles, de dirección y fuera del BMP.
  const NO_ASCII = [
    0x80, 0x85, 0x9f, 0xa0, 0xad, 0xe9, 0x0130, 0x0430, 0x061c, 0x200b, 0x200e, 0x2028, 0x202e, 0x2060, 0x212a,
    0xfeff, 0xff20, 0x1f600,
  ];
  /** El carácter de código `g` en la parte local, al principio y al final (donde `^` y `$` cuentan). */
  const POSICIONES = [
    ["en medio", "'a' || chr(g) || '@b'", (c: string) => `a${c}@b`],
    ["al principio", "chr(g) || 'a@b'", (c: string) => `${c}a@b`],
    ["al final", "'a@b' || chr(g)", (c: string) => `a@b${c}`],
  ] as const;

  // El nulo (código 0) queda fuera: PostgreSQL no lo admite en un `text`, así que no hay nada que comparar.
  test.each(POSICIONES)("un carácter %s: el CHECK publicado y la expresión admiten los mismos códigos", async (_p, sql, ts) => {
    const codigos = [...Array.from({ length: HASTA_ASCII }, (_, i) => i + 1), ...NO_ASCII];
    // Se evalúa el CHECK tal como está publicado, no una copia de la expresión.
    const condicion = (await definicion(arranque, "usuario_correo_forma")).replace(/^CHECK /, "");
    const filas = await arranque.$queryRawUnsafe<Array<{ codigo: number }>>(
      `SELECT g AS codigo FROM unnest(ARRAY[${codigos.join(",")}]::int[]) AS g
       CROSS JOIN LATERAL (SELECT ${sql} AS correo) AS t WHERE ${condicion} ORDER BY 1`,
    );
    const forma = new RegExp(FUENTE_FORMA_CORREO);
    const enTs = codigos.filter((c) => forma.test(ts(String.fromCodePoint(c))));
    expect(filas.map((f) => f.codigo)).toEqual(enTs);
    expect(enTs.length).toBeGreaterThan(0);
  });
});

describe("nombre del cliente", () => {
  test("rechaza la marca árabe de dirección", async () => {
    expect((await probar(conNombre(`Cliente${MARCA_ARABE}Ficticio`))).error).toMatch(/cliente_nombre_sin_marcas/);
  });

  test("sus vecinos sí entran", async () => {
    for (const codigo of [0x061b, 0x061d]) {
      expect((await probar(conNombre(`Cliente${String.fromCharCode(codigo)}Ficticio`))).filas).toBe(1);
    }
  });

  test("mutación: sin el CHECK, entra la marca árabe", async () => {
    const mutacion = [sin("cliente", "cliente_nombre_sin_marcas")];
    expect((await probar(conNombre(`Cliente${MARCA_ARABE}Ficticio`), mutacion)).filas).toBe(1);
  });
});

describe("la misma lista en la base y en el código", () => {
  /** Recorre hasta pasado el último rango; el nulo y los sustitutos no pueden ir en un texto de la base. */
  const HASTA = 0x20ff;

  test("el CHECK y la expresión de TypeScript rechazan exactamente los mismos caracteres", async () => {
    const filas = await arranque.$queryRawUnsafe<Array<{ codigo: number }>>(
      `SELECT g::int AS codigo FROM generate_series(1, ${HASTA}) AS g WHERE chr(g) ~ '${CLASE_SQL_NO_ADMITIDA}' ORDER BY 1`,
    );
    const enTs = Array.from({ length: HASTA }, (_, i) => i + 1).filter((c) =>
      CARACTER_NO_ADMITIDO.test(String.fromCharCode(c)),
    );
    expect(filas.map((f) => f.codigo)).toEqual(enTs);
    expect(enTs).toContain(MARCA_ARABE.charCodeAt(0));
  });
});
