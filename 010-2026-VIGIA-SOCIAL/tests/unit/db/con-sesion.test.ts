/** `conSesion`, con una base falsa: el usuario y el cliente salen de la sesión, y nunca de quien llama. */
import { describe, expect, test, vi } from "vitest";
import { conSesion, conSesionSinRenovar, SesionInvalida, SesionSinCliente } from "@/db/con-sesion";
import { RespuestaDeSesionInesperada } from "@/db/sesion";
import { nuevoToken } from "@/sesion/token";

const uuidDe = (digito: string): string => [8, 4, 4, 4, 12].map((largo) => digito.repeat(largo)).join("-");
const USUARIO = uuidDe("f");
const CLIENTE = uuidDe("c");
const AJENO = uuidDe("e");
const VIVA = { motivo: null, usuario: USUARIO, cliente: CLIENTE, vence: new Date("2030-01-01T08:00:00Z") };
const INACTIVA = { motivo: "inactividad", usuario: null, cliente: null, vence: null };

function baseCon(filas: unknown) {
  const pasos: string[] = [];
  const tx = {
    $executeRaw: vi.fn(async (partes: TemplateStringsArray, ...valores: unknown[]) => {
      pasos.push(`${/app\.\w+/.exec(partes.join("?"))![0]}=${valores.join(",")}`);
      return 1;
    }),
  };
  const $queryRaw = vi.fn(async () => {
    pasos.push("validar");
    return filas;
  });
  const $transaction = vi.fn(async (fn: (t: typeof tx) => Promise<unknown>) => {
    pasos.push("BEGIN");
    const resultado = await fn(tx);
    pasos.push("COMMIT");
    return resultado;
  });
  return { pasos, tx, $queryRaw, $transaction, db: { $queryRaw, $transaction } as never };
}

const nunca = () => vi.fn(async () => "no llega");

describe("conSesion", () => {
  test("valida antes y fuera de la transacción, y abre con el usuario y el cliente de la sesión", async () => {
    const { db, pasos, tx } = baseCon([VIVA]);

    const resultado = await conSesion(
      nuevoToken(),
      async (recibida) => {
        expect(recibida).toBe(tx);
        pasos.push("función");
        return "listo";
      },
      { base: db },
    );

    expect(resultado).toBe("listo");
    expect(pasos).toEqual([
      "validar",
      "BEGIN",
      `app.cliente_id=${CLIENTE}`,
      `app.usuario_id=${USUARIO}`,
      "función",
      "COMMIT",
    ]);
  });

  test("ignora un usuario y un cliente que ponga quien llama", async () => {
    const { db, pasos } = baseCon([VIVA]);
    const colado = { base: db, clienteId: AJENO, usuarioId: AJENO };

    await (conSesion as (...args: unknown[]) => Promise<unknown>)(nuevoToken(), async () => 1, colado, AJENO);

    expect(pasos).toContain(`app.cliente_id=${CLIENTE}`);
    expect(pasos).toContain(`app.usuario_id=${USUARIO}`);
    expect(pasos.join(" ")).not.toContain(AJENO);
  });

  test("la función recibe con quién trabaja: congelado y tomado de la sesión, no de quien llama", async () => {
    const { db } = baseCon([VIVA]);
    const llamar = conSesion as (...args: unknown[]) => Promise<unknown>;
    let recibido: unknown;

    await llamar(nuevoToken(), async (_tx: unknown, contexto: unknown) => (recibido = contexto), {
      base: db,
      contexto: { usuarioId: AJENO, clienteId: AJENO },
    });

    expect(recibido).toStrictEqual({ usuarioId: USUARIO, clienteId: CLIENTE });
    expect(Object.isFrozen(recibido)).toBe(true);
  });

  test("sin cliente en la sesión lanza SesionSinCliente, aunque quien llama ofrezca uno", async () => {
    const { db, $transaction } = baseCon([{ ...VIVA, cliente: null }]);
    const fn = nunca();
    const llamar = conSesion as (...args: unknown[]) => Promise<unknown>;

    await expect(llamar(nuevoToken(), fn, { base: db, clienteId: AJENO }, AJENO)).rejects.toBeInstanceOf(SesionSinCliente);

    expect($transaction).not.toHaveBeenCalled();
    expect(fn).not.toHaveBeenCalled();
  });

  test.each([
    ["inactiva", [INACTIVA]],
    ["sin filas", []],
  ])("una sesión %s lanza SesionInvalida y no abre nada", async (_caso, filas) => {
    const { db, $transaction } = baseCon(filas);
    const token = nuevoToken();
    const fn = nunca();

    const error = await conSesion(token, fn, { base: db }).catch((e: unknown) => e as Error);

    expect(error).toBeInstanceOf(SesionInvalida);
    expect(`${(error as Error).stack} ${JSON.stringify(error)}`).not.toContain(token);
    expect($transaction).not.toHaveBeenCalled();
    expect(fn).not.toHaveBeenCalled();
  });

  test("la inactiva, la que no está y un token mal formado dan exactamente el mismo error", async () => {
    const errores = await Promise.all(
      [
        conSesion(nuevoToken(), nunca(), { base: baseCon([INACTIVA]).db }),
        conSesion(nuevoToken(), nunca(), { base: baseCon([]).db }),
        conSesion("mal formado", nunca(), { base: baseCon([VIVA]).db }),
      ].map((intento) => intento.catch((e: unknown) => [(e as Error).name, (e as Error).message])),
    );

    expect(new Set(errores.map((e) => JSON.stringify(e))).size).toBe(1);
  });

  test("una respuesta inesperada falla cerrado", async () => {
    const { db, $transaction } = baseCon([{ ...VIVA, usuario: null }]);

    await expect(conSesion(nuevoToken(), nunca(), { base: db })).rejects.toBeInstanceOf(RespuestaDeSesionInesperada);

    expect($transaction).not.toHaveBeenCalled();
  });

  test("el error de la función sale tal cual", async () => {
    const fallo = new Error("fallo inventado");

    await expect(conSesion(nuevoToken(), async () => Promise.reject(fallo), { base: baseCon([VIVA]).db })).rejects.toBe(fallo);
  });
});

/** La base falsa de arriba solo entiende `set_config`: esta anota la sentencia entera. */
function baseQueMira(filas: unknown) {
  const pasos: string[] = [];
  const tx = {
    $executeRaw: vi.fn(async (partes: TemplateStringsArray) => {
      pasos.push(partes.join("?"));
      return 1;
    }),
  };
  const $queryRaw = vi.fn(async (partes: TemplateStringsArray) => {
    pasos.push(/vs010_sesion_\w+/.exec(partes.join("?"))![0]);
    return filas;
  });
  const $transaction = vi.fn(async (fn: (t: typeof tx) => Promise<unknown>) => fn(tx));
  return { pasos, $transaction, db: { $queryRaw, $transaction } as never };
}

describe("conSesionSinRenovar", () => {
  test("mira en vez de validar y deja la transacción en solo lectura antes de la función", async () => {
    const { db, pasos } = baseQueMira([VIVA]);

    const contexto = await conSesionSinRenovar(
      nuevoToken(),
      async (_tx, recibido) => {
        pasos.push("función");
        return recibido;
      },
      { base: db },
    );

    expect(contexto).toStrictEqual({ usuarioId: USUARIO, clienteId: CLIENTE });
    expect(pasos).toEqual([
      "vs010_sesion_mirar",
      expect.stringContaining("app.cliente_id"),
      expect.stringContaining("app.usuario_id"),
      "SET TRANSACTION READ ONLY",
      "función",
    ]);
  });

  test.each([
    ["inactiva", [INACTIVA], SesionInvalida],
    ["sin filas", [], SesionInvalida],
    ["sin cliente", [{ ...VIVA, cliente: null }], SesionSinCliente],
  ])("una sesión %s no abre nada", async (_caso, filas, error) => {
    const { db, $transaction } = baseQueMira(filas);
    const fn = nunca();

    await expect(conSesionSinRenovar(nuevoToken(), fn, { base: db })).rejects.toBeInstanceOf(error);

    expect($transaction).not.toHaveBeenCalled();
    expect(fn).not.toHaveBeenCalled();
  });
});
