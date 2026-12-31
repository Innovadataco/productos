/** La puerta a las funciones de `vs010_ingreso`: qué se manda, cómo se estrecha y los tres desenlaces. */
import { afterEach, describe, expect, test, vi } from "vitest";
import {
  anotarIntento,
  completarEntrada,
  completarRegistro,
  esRechazoDeIngreso,
  leerLlave,
  mirarEnlaceEnBase,
  purgarCuentas,
} from "@/db/ingreso";
import { errorDePrisma } from "../../apoyo/base-de-acceso";

const HUELLA = Buffer.alloc(32, 1);
const RETO = Buffer.alloc(32, 2);
const CREDENCIAL = Buffer.alloc(32, 3);
const CLAVE = Buffer.alloc(77, 4);
const IDENTIFICADOR = Buffer.alloc(32, 5);
const SESION = Buffer.alloc(32, 6);
const VENCE = new Date("2030-01-01T08:00:00Z");

function baseCon(respuesta: unknown) {
  const llamadas: Array<{ sql: string; valores: unknown[] }> = [];
  const $queryRaw = vi.fn(async (partes: TemplateStringsArray, ...valores: unknown[]) => {
    llamadas.push({ sql: partes.join("?"), valores });
    return respuesta;
  });
  return { llamadas, db: { $queryRaw } as never };
}
const baseQueLanza = (error: unknown) => ({ $queryRaw: vi.fn(async () => Promise.reject(error)) }) as never;

const registro = {
  enlace: HUELLA,
  reto: RETO,
  retoVence: VENCE,
  credencial: CREDENCIAL,
  clavePublica: CLAVE,
  algoritmo: -7,
  contador: 9,
  identificador: IDENTIFICADOR,
  rpId: "vigia.example",
  equipo: "celular" as const,
  sincronizable: true,
  sesion: SESION,
  vidaMin: 480,
  inactividadMin: 30,
};
const entrada = {
  credencial: CREDENCIAL,
  rpId: "vigia.example",
  reto: RETO,
  retoVence: VENCE,
  contador: 9,
  sesion: SESION,
  vidaMin: 480,
  inactividadMin: 30,
};

afterEach(() => void vi.useRealTimers());

describe("qué se le manda a la base", () => {
  test("vs010_enlace_mirar", async () => {
    const { db, llamadas } = baseCon([]);
    await mirarEnlaceEnBase(HUELLA, "vigia.example", db);
    expect(llamadas[0]!.sql).toContain("public.vs010_enlace_mirar(?::bytea, ?::text)");
    expect(llamadas[0]!.valores).toEqual([HUELLA, "vigia.example"]);
  });

  test("vs010_registro_completar: catorce argumentos, en orden y con el contador como bigint", async () => {
    const { db, llamadas } = baseCon([{ vence: VENCE }]);
    await completarRegistro(registro, db);
    expect(llamadas[0]!.sql).toContain(
      "public.vs010_registro_completar(?::bytea, ?::bytea, ?::timestamptz, ?::bytea, ?::bytea, ?::integer, ?::bigint, " +
        "?::bytea, ?::text, ?::text, ?::boolean, ?::bytea, ?::integer, ?::integer)",
    );
    expect(llamadas[0]!.valores).toEqual(
      [HUELLA, RETO, VENCE, CREDENCIAL, CLAVE, -7, 9n, IDENTIFICADOR, "vigia.example", "celular", true, SESION, 480, 30],
    );
  });

  test("vs010_llave_leer", async () => {
    const { db, llamadas } = baseCon([]);
    await leerLlave(CREDENCIAL, "vigia.example", db);
    expect(llamadas[0]!.sql).toContain("public.vs010_llave_leer(?::bytea, ?::text)");
    expect(llamadas[0]!.valores).toEqual([CREDENCIAL, "vigia.example"]);
  });

  test("vs010_entrada_completar", async () => {
    const { db, llamadas } = baseCon([{ vence: VENCE }]);
    await completarEntrada(entrada, db);
    expect(llamadas[0]!.sql).toContain(
      "public.vs010_entrada_completar(?::bytea, ?::text, ?::bytea, ?::timestamptz, ?::bigint, ?::bytea, ?::integer, ?::integer)",
    );
    expect(llamadas[0]!.valores).toEqual([CREDENCIAL, "vigia.example", RETO, VENCE, 9n, SESION, 480, 30]);
  });

  test("vs010_intento_anotar, con llave o con enlace", async () => {
    const { db, llamadas } = baseCon([{ hecho: true }]);
    await anotarIntento("entrada", "contador", { credencial: CREDENCIAL }, db);
    await anotarIntento("registro", "forma", { enlace: HUELLA }, db);
    expect(llamadas[0]!.sql).toContain("public.vs010_intento_anotar(?::text, ?::text, ?::bytea, ?::bytea)");
    expect(llamadas.map((l) => l.valores)).toEqual([
      ["entrada", "contador", CREDENCIAL, null],
      ["registro", "forma", null, HUELLA],
    ]);
  });

  test("vs010_cuenta_purgar", async () => {
    const { db, llamadas } = baseCon([{ borradas: 3 }]);
    await expect(purgarCuentas(db)).resolves.toEqual({ estado: "hecho", valor: 3 });
    expect(llamadas[0]!.sql).toContain("public.vs010_cuenta_purgar()");
  });
});

describe("las respuestas buenas", () => {
  test("enlace que sirve, sin llaves todavía", async () => {
    for (const excluidas of [[], null]) {
      const { db } = baseCon([{ identificador: null, excluidas }]);
      await expect(mirarEnlaceEnBase(HUELLA, "x", db)).resolves.toEqual({
        estado: "hecho",
        valor: { identificador: null, excluidas: [] },
      });
    }
  });

  test("enlace que sirve, con llaves", async () => {
    const { db } = baseCon([{ identificador: IDENTIFICADOR, excluidas: [CREDENCIAL] }]);
    await expect(mirarEnlaceEnBase(HUELLA, "x", db)).resolves.toEqual({
      estado: "hecho",
      valor: { identificador: IDENTIFICADOR, excluidas: [CREDENCIAL] },
    });
  });

  test("sin filas, ni enlace ni llave", async () => {
    await expect(mirarEnlaceEnBase(HUELLA, "x", baseCon([]).db)).resolves.toEqual({ estado: "hecho", valor: null });
    await expect(leerLlave(CREDENCIAL, "x", baseCon([]).db)).resolves.toEqual({ estado: "hecho", valor: null });
  });

  test("la llave, con el contador convertido a número", async () => {
    const { db } = baseCon([{ clave_publica: CLAVE, contador: 41n, identificador: IDENTIFICADOR }]);
    await expect(leerLlave(CREDENCIAL, "x", db)).resolves.toEqual({
      estado: "hecho",
      valor: { clavePublica: CLAVE, contador: 41, identificador: IDENTIFICADOR },
    });
  });

  test("el vencimiento y el sí o no", async () => {
    await expect(completarRegistro(registro, baseCon([{ vence: VENCE }]).db)).resolves.toEqual({ estado: "hecho", valor: VENCE });
    await expect(completarEntrada(entrada, baseCon([{ vence: VENCE }]).db)).resolves.toEqual({ estado: "hecho", valor: VENCE });
    await expect(anotarIntento("entrada", "otro", { enlace: HUELLA }, baseCon([{ hecho: false }]).db)).resolves.toEqual({
      estado: "hecho",
      valor: false,
    });
  });
});

const LLAVE = { clave_publica: CLAVE, contador: 1n, identificador: IDENTIFICADOR };
const MIRAR = { identificador: IDENTIFICADOR, excluidas: [] };
const mirar = (db: never) => mirarEnlaceEnBase(HUELLA, "x", db);
const leer = (db: never) => leerLlave(CREDENCIAL, "x", db);
const registrar = (db: never) => completarRegistro(registro, db);
const entrar = (db: never) => completarEntrada(entrada, db);
const anotar = (db: never) => anotarIntento("entrada", "otro", { enlace: HUELLA }, db);
const purgar = (db: never) => purgarCuentas(db);

describe("una respuesta con otra forma falla cerrado", () => {
  test.each<[string, (db: never) => Promise<unknown>, unknown]>([
    ["mirar: no es lista", mirar, {}],
    ["mirar: dos filas", mirar, [MIRAR, MIRAR]],
    ["mirar: fila nula", mirar, [null]],
    ["mirar: identificador corto", mirar, [{ ...MIRAR, identificador: Buffer.alloc(31) }]],
    ["mirar: identificador texto", mirar, [{ ...MIRAR, identificador: "a".repeat(32) }]],
    ["mirar: identificador ausente", mirar, [{ excluidas: [] }]],
    ["mirar: excluidas texto", mirar, [{ ...MIRAR, excluidas: "{}" }]],
    ["mirar: excluidas ausente", mirar, [{ identificador: null }]],
    ["mirar: una excluida no es bytes", mirar, [{ ...MIRAR, excluidas: ["x"] }]],
    ["mirar: una excluida vacía", mirar, [{ ...MIRAR, excluidas: [Buffer.alloc(0)] }]],
    ["llave: sin clave", leer, [{ ...LLAVE, clave_publica: null }]],
    ["llave: clave vacía", leer, [{ ...LLAVE, clave_publica: Buffer.alloc(0) }]],
    ["llave: contador número", leer, [{ ...LLAVE, contador: 1 }]],
    ["llave: contador negativo", leer, [{ ...LLAVE, contador: -1n }]],
    ["llave: contador que no cabe", leer, [{ ...LLAVE, contador: 2n ** 60n }]],
    ["llave: identificador nulo", leer, [{ ...LLAVE, identificador: null }]],
    ["registro: sin filas", registrar, []],
    ["registro: vencimiento texto", registrar, [{ vence: "mañana" }]],
    ["registro: vencimiento nulo", registrar, [{ vence: null }]],
    ["entrada: fecha inválida", entrar, [{ vence: new Date("x") }]],
    ["anotar: texto", anotar, [{ hecho: "t" }]],
    ["anotar: sin filas", anotar, []],
    ["purgar: texto", purgar, [{ borradas: "3" }]],
    ["purgar: negativo", purgar, [{ borradas: -1 }]],
    ["purgar: sin filas", purgar, []],
  ])("%s", async (_caso, llamar, respuesta) => {
    await expect(llamar(baseCon(respuesta).db)).resolves.toEqual({ estado: "fallo", motivo: expect.any(String) });
  });
});

describe("rechazo o fallo", () => {
  const todas = [mirar, leer, registrar, entrar, anotar, purgar];

  test("V1001 en la estructura del error es un rechazo", async () => {
    for (const llamar of todas) {
      await expect(llamar(baseQueLanza(errorDePrisma("V1001")))).resolves.toEqual({ estado: "rechazo" });
    }
  });

  test.each([
    ["permiso que falta", errorDePrisma("42501", "permission denied")],
    ["V1001 solo en el texto", errorDePrisma("42501", "V1001")],
    ["un Error que dice V1001", new Error("V1001")],
    ["code V1001 suelto, sin ser de Prisma", Object.assign(new Error("x"), { code: "V1001" })],
    ["meta sin código", Object.assign(new Error("V1001"), { code: "P2010", meta: { message: "V1001" } })],
    ["otro código de Prisma con ese meta", Object.assign(new Error("x"), { code: "P2002", meta: { code: "V1001" } })],
    ["nada", undefined],
    ["nulo", null],
    ["texto", "V1001"],
  ])("%s es un fallo", async (_caso, error) => {
    expect(esRechazoDeIngreso(error)).toBe(false);
    await expect(registrar(baseQueLanza(error))).resolves.toMatchObject({ estado: "fallo" });
  });

  test("el motivo del fallo no lleva el mensaje del error", async () => {
    const error = errorDePrisma("23505", "Key (huella)=(secreto-inventado) already exists");
    const desenlace = await registrar(baseQueLanza(error));
    expect(desenlace).toEqual({ estado: "fallo", motivo: "error no previsto (PrismaClientKnownRequestError, P2010)" });
    expect(JSON.stringify(desenlace)).not.toContain("secreto-inventado");
  });

  // El límite de cada espera está en la conexión y en la base: abandonarla aquí dejaría la consulta viva sin dueño.
  test("una consulta sin terminar no se abandona: el desenlace llega cuando ella termina", async () => {
    vi.useFakeTimers();
    let soltar!: (filas: unknown) => void;
    const lenta = { $queryRaw: () => new Promise((resolver) => (soltar = resolver)) } as never;
    let desenlace: unknown;
    void mirar(lenta).then((d) => (desenlace = d));
    await vi.advanceTimersByTimeAsync(60_000);
    expect(desenlace).toBeUndefined();
    soltar([]);
    await vi.advanceTimersByTimeAsync(0);
    expect(desenlace).toEqual({ estado: "hecho", valor: null });
  });
});

describe("con el plazo de la operación vencido no se empieza una escritura", () => {
  test.each<[string, (db: never, senal: AbortSignal) => Promise<unknown>]>([
    ["completarRegistro", (db, senal) => completarRegistro(registro, db, senal)],
    ["completarEntrada", (db, senal) => completarEntrada(entrada, db, senal)],
  ])("%s", async (_nombre, llamar) => {
    const { db, llamadas } = baseCon([]);
    await expect(llamar(db, AbortSignal.abort())).resolves.toEqual({ estado: "fallo", motivo: expect.any(String) });
    expect(llamadas).toEqual([]);
  });
});
