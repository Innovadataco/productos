/**
 * La sesión en TypeScript (abrir, validar, elegir cliente y cerrar), con una base falsa. Las funciones SQL viven en la
 * migración; aquí se prueba qué se les manda y qué se hace con lo que responden.
 */
import { createHash } from "node:crypto";
import { describe, expect, test, vi } from "vitest";
import { abrirSesion } from "@/db/abrir-sesion";
import { cerrarSesion, elegirCliente, EleccionRechazada, RespuestaDeSesionInesperada, validarSesion } from "@/db/sesion";
import { huellaDeToken, nuevoToken } from "@/sesion/token";

const uuidDe = (digito: string): string => [8, 4, 4, 4, 12].map((largo) => digito.repeat(largo)).join("-");
const USUARIO = uuidDe("f");
const CLIENTE = uuidDe("c");
const VENCE = new Date("2030-01-01T08:00:00Z");
const DURACION = { vidaMin: 480, inactividadMin: 30 };
const VIVA = { motivo: null, usuario: USUARIO, cliente: CLIENTE, vence: VENCE };
const INACTIVA = { motivo: "inactividad", usuario: null, cliente: null, vence: null };

function baseCon(filas: unknown) {
  const llamadas: Array<{ sql: string; valores: unknown[] }> = [];
  const $queryRaw = vi.fn(async (partes: TemplateStringsArray, ...valores: unknown[]) => {
    llamadas.push({ sql: partes.join("?"), valores });
    return filas;
  });
  return { llamadas, $queryRaw, db: { $queryRaw } as never };
}

const huella = (token: string) => createHash("sha256").update(token, "utf8").digest();

const MAL_FORMADOS: ReadonlyArray<[string, string]> = [
  ["vacío", ""],
  ["corto", "abc"],
  ["con un carácter de más", `${nuevoToken()}a`],
  ["con SQL", "'; DROP TABLE sesion; --"],
  ["con emojis", "🙂".repeat(43)],
  ["enorme", "a".repeat(100_000)],
  ["nulo", null as unknown as string],
  ["indefinido", undefined as unknown as string],
  ["que es un arreglo con un token", [nuevoToken()] as unknown as string],
];

/** Todo lo que un error podría acabar escribiendo en un registro. */
const volcado = (error: unknown) => {
  const e = error as Error;
  return `${e.message} ${e.stack} ${String(e.cause)} ${JSON.stringify(e)}`;
};

describe("abrirSesion", () => {
  test("manda la huella y la duración, nunca el token, y devuelve el token y el vencimiento", async () => {
    const { db, llamadas } = baseCon([{ vence: VENCE }]);

    const sesion = await abrirSesion(USUARIO, DURACION, db);

    expect(sesion).toEqual({ token: expect.any(String), venceEn: VENCE });
    expect(huellaDeToken(sesion.token)).not.toBeNull();
    expect(llamadas).toEqual([
      {
        sql: expect.stringContaining("public.vs010_sesion_abrir(?::uuid, ?::bytea, ?::integer, ?::integer)"),
        valores: [USUARIO, huella(sesion.token), 480, 30],
      },
    ]);
  });

  test("cada sesión trae un token distinto", async () => {
    const { db } = baseCon([{ vence: VENCE }]);

    const [a, b] = await Promise.all([abrirSesion(USUARIO, DURACION, db), abrirSesion(USUARIO, DURACION, db)]);

    expect(a.token).not.toBe(b.token);
  });

  test("un id de usuario que no es uuid no llega a la base", async () => {
    const { db, $queryRaw } = baseCon([{ vence: VENCE }]);

    await expect(abrirSesion("nadie", DURACION, db)).rejects.toThrow(/usuario no es un uuid/);

    expect($queryRaw).not.toHaveBeenCalled();
  });

  test.each([
    ["sin filas", []],
    ["con dos filas", [{ vence: VENCE }, { vence: VENCE }]],
    ["sin vencimiento", [{ vence: null }]],
    ["con un vencimiento que es texto", [{ vence: "mañana" }]],
  ])("falla cerrado ante una respuesta %s", async (_caso, filas) => {
    await expect(abrirSesion(USUARIO, DURACION, baseCon(filas).db)).rejects.toBeInstanceOf(RespuestaDeSesionInesperada);
  });
});

describe("validarSesion", () => {
  test("viva: usuario, cliente y vencimiento, preguntando por la huella y no por el token", async () => {
    const token = nuevoToken();
    const { db, llamadas } = baseCon([VIVA]);

    expect(await validarSesion(token, db)).toEqual({ estado: "viva", usuarioId: USUARIO, clienteId: CLIENTE, venceEn: VENCE });
    expect(llamadas).toEqual([
      { sql: expect.stringContaining("public.vs010_sesion_validar(?::bytea)"), valores: [huella(token)] },
    ]);
    expect(llamadas[0]!.sql).toMatch(/motivo, usuario::text AS usuario, cliente::text AS cliente, vence/);
  });

  test("viva sin cliente elegido", async () => {
    const { db } = baseCon([{ ...VIVA, cliente: null }]);

    expect(await validarSesion(nuevoToken(), db)).toMatchObject({ estado: "viva", clienteId: null });
  });

  test("inactiva: solo el estado, sin usuario ni cliente", async () => {
    expect(await validarSesion(nuevoToken(), baseCon([INACTIVA]).db)).toStrictEqual({ estado: "inactividad" });
  });

  test("sin filas (baja, revocada, vencida, cerrada o inventada): solo el estado", async () => {
    expect(await validarSesion(nuevoToken(), baseCon([]).db)).toStrictEqual({ estado: "invalida" });
  });

  test.each(MAL_FORMADOS)("un token %s no llega a la base y responde igual que uno inventado", async (_caso, token) => {
    const { db, $queryRaw } = baseCon([VIVA]);

    const respuesta = await validarSesion(token, db);

    expect(respuesta).toStrictEqual(await validarSesion(nuevoToken(), baseCon([]).db));
    expect($queryRaw).not.toHaveBeenCalled();
  });

  test.each([
    ["un motivo desconocido", [{ ...INACTIVA, motivo: "baja" }]],
    ["un motivo vacío", [{ ...VIVA, motivo: "" }]],
    ["sin columna de motivo", [{ usuario: USUARIO, cliente: CLIENTE, vence: VENCE }]],
    ["dos filas", [VIVA, VIVA]],
    ["viva sin usuario", [{ ...VIVA, usuario: null }]],
    ["viva con un usuario que no es uuid", [{ ...VIVA, usuario: "alguien" }]],
    ["viva con un cliente que no es uuid", [{ ...VIVA, cliente: "alguno" }]],
    ["viva sin columna de cliente", [{ motivo: null, usuario: USUARIO, vence: VENCE }]],
    ["viva sin vencimiento", [{ ...VIVA, vence: null }]],
    ["viva con una fecha inválida", [{ ...VIVA, vence: new Date("x") }]],
    ["inactiva con usuario", [{ ...INACTIVA, usuario: USUARIO }]],
    ["inactiva con cliente", [{ ...INACTIVA, cliente: CLIENTE }]],
    ["inactiva con vencimiento", [{ ...INACTIVA, vence: VENCE }]],
    ["una fila nula", [null]],
    ["algo que no es una lista", undefined],
  ])("falla cerrado ante %s, sin el token en el error", async (_caso, filas) => {
    const token = nuevoToken();

    const error = await validarSesion(token, baseCon(filas).db).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(RespuestaDeSesionInesperada);
    expect(volcado(error)).not.toContain(token);
    expect(volcado(error)).not.toContain(USUARIO);
  });

  test("un fallo de la base sale como error, no como sesión viva ni inventada", async () => {
    const token = nuevoToken();
    const db = { $queryRaw: vi.fn(async () => Promise.reject(new Error("base caída (inventado)"))) } as never;

    const error = await validarSesion(token, db).catch((e: unknown) => e);

    expect((error as Error).message).toMatch(/base caída/);
    expect(volcado(error)).not.toContain(token);
  });
});

describe("elegirCliente", () => {
  test("rota el token: manda las dos huellas y el cliente, y devuelve el token nuevo", async () => {
    const token = nuevoToken();
    const { db, llamadas } = baseCon([{ hecho: true }]);

    const elegido = await elegirCliente(token, CLIENTE, db);

    expect(elegido.token).not.toBe(token);
    expect(llamadas).toEqual([
      {
        sql: expect.stringContaining("public.vs010_sesion_fijar_cliente(?::bytea, ?::bytea, ?::uuid)"),
        valores: [huella(token), huella(elegido.token), CLIENTE],
      },
    ]);
  });

  test.each([
    ["false", [{ hecho: false }]],
    ["sin filas", []],
    ["un texto en vez de un booleano", [{ hecho: "true" }]],
    ["dos filas", [{ hecho: true }, { hecho: true }]],
  ])("con %s no entrega ningún token", async (_caso, filas) => {
    const token = nuevoToken();

    const error = await elegirCliente(token, CLIENTE, baseCon(filas).db).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(Error);
    expect(volcado(error)).not.toContain(token);
  });

  test("un false es un rechazo que no dice por qué", async () => {
    await expect(elegirCliente(nuevoToken(), CLIENTE, baseCon([{ hecho: false }]).db)).rejects.toBeInstanceOf(
      EleccionRechazada,
    );
  });

  test.each(MAL_FORMADOS)("un token %s se rechaza igual y no llega a la base", async (_caso, token) => {
    const { db, $queryRaw } = baseCon([{ hecho: true }]);

    await expect(elegirCliente(token, CLIENTE, db)).rejects.toBeInstanceOf(EleccionRechazada);

    expect($queryRaw).not.toHaveBeenCalled();
  });

  test("un id de cliente que no es uuid no llega a la base", async () => {
    const { db, $queryRaw } = baseCon([{ hecho: true }]);

    await expect(elegirCliente(nuevoToken(), "todos", db)).rejects.toThrow(/cliente no es un uuid/);

    expect($queryRaw).not.toHaveBeenCalled();
  });
});

describe("cerrarSesion", () => {
  test.each([true, false])("devuelve lo que diga la base: %s", async (hecho) => {
    const token = nuevoToken();
    const { db, llamadas } = baseCon([{ hecho }]);

    expect(await cerrarSesion(token, db)).toBe(hecho);
    expect(llamadas).toEqual([
      { sql: expect.stringContaining("public.vs010_sesion_cerrar(?::bytea)"), valores: [huella(token)] },
    ]);
  });

  test.each(MAL_FORMADOS)("un token %s da false sin llegar a la base", async (_caso, token) => {
    const { db, $queryRaw } = baseCon([{ hecho: true }]);

    expect(await cerrarSesion(token, db)).toBe(false);
    expect($queryRaw).not.toHaveBeenCalled();
  });

  test("falla cerrado ante una respuesta inesperada", async () => {
    await expect(cerrarSesion(nuevoToken(), baseCon([]).db)).rejects.toBeInstanceOf(RespuestaDeSesionInesperada);
  });
});
