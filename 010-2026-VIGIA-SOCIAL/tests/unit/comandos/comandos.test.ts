/** Alta y baja con una transacción falsa. Contra la base real: tests/integracion/comandos.test.ts. */
import { randomBytes } from "node:crypto";
import { describe, expect, test, vi } from "vitest";
import { altaEnTransaccion, type DatosDeAlta } from "@/comandos/alta";
import { leerArgumentos } from "@/comandos/argumentos";
import { bajaEnTransaccion } from "@/comandos/baja";
import { CUENTAS_OCUPADAS } from "@/comandos/candado";
import { ErrorMostrable } from "@/errores";
import { CORREOS_INVALIDOS, CORREOS_VALIDOS } from "../../apoyo/correos";

const uuidDe = (digito: string): string => [8, 4, 4, 4, 12].map((largo) => digito.repeat(largo)).join("-");
const CLIENTE = uuidDe("c");
const llavero = { activa: "v1", claves: new Map([["v1", randomBytes(32)]]) };
const DATOS: DatosDeAlta = { nombre: "Cliente Ficticio", correo: "ejecutivo@ejemplo.example", rol: "ejecutivo" };
const MIGRADOR = { actual: "vs010_migrador", sesion: "vs010_migrador", rolsuper: false, rolbypassrls: false };

type Guion = { rol?: object; correoExiste?: boolean; vivas?: number; clientes?: number; destruidas?: number };

function transaccionFalsa({ rol = MIGRADOR, correoExiste = false, vivas = 1, clientes = 1, destruidas = vivas }: Guion = {}) {
  const sentencias: string[] = [];
  const texto = (partes: TemplateStringsArray) => partes.join("?").replace(/\s+/g, " ").trim();
  const tx = {
    $queryRaw: vi.fn(async (partes: TemplateStringsArray) => {
      const sql = texto(partes);
      if (sql.includes("pg_roles")) return [rol];
      if (sql.includes("FROM usuario")) return correoExiste ? [{ uno: 1 }] : [];
      // La comprobación de la clave tiene sus pruebas en clave.test.ts: aquí, base sin llaves ni comprobación.
      if (sql.includes("clave_maestra_comprobacion") || sql.includes("sobre IS NOT NULL")) return [];
      return [{ vivas }];
    }),
    $executeRaw: vi.fn(async (partes: TemplateStringsArray) => {
      const sql = texto(partes);
      sentencias.push(sql);
      if (sql.startsWith("UPDATE cliente")) return clientes;
      return sql.startsWith("UPDATE llave_cliente") ? destruidas : 1;
    }),
  };
  const tablas = () =>
    sentencias.filter((s) => /^(?:INSERT|UPDATE)/.test(s) && !s.includes("clave_maestra_comprobacion")).map((s) => /^(?:INSERT INTO|UPDATE) (\w+)/.exec(s)![1]);
  return { tx: tx as never, sentencias, tablas };
}

const OTROS_ROLES = [
  ["la app", { ...MIGRADOR, actual: "vs010_app", sesion: "vs010_app" }],
  ["un superusuario", { actual: "vigia_dev", sesion: "vigia_dev", rolsuper: true, rolbypassrls: true }],
  ["un superusuario que asumió el rol del migrador", { ...MIGRADOR, sesion: "vigia_dev" }],
  ["un migrador con BYPASSRLS", { ...MIGRADOR, rolbypassrls: true }],
  ["un migrador superusuario", { ...MIGRADOR, rolsuper: true }],
] as const;

describe("alta", () => {
  test("crea cliente, llave, usuario y relación, y audita cada alta", async () => {
    const { tx, tablas } = transaccionFalsa();
    const { clienteId, usuarioId } = await altaEnTransaccion(tx, DATOS, llavero);
    expect(clienteId).not.toBe(usuarioId);
    expect(tablas()).toEqual(["cliente", "llave_cliente", "usuario", "usuario_cliente", "auditoria", "auditoria"]);
  });

  test("con administrador, toma el candado de administradores antes de escribir nada", async () => {
    const con = transaccionFalsa();
    await altaEnTransaccion(con.tx, { ...DATOS, administrador: true }, llavero);
    expect(con.sentencias[0]).toBe("LOCK TABLE public.administrador_idc IN SHARE ROW EXCLUSIVE MODE");
    const sin = transaccionFalsa();
    await altaEnTransaccion(sin.tx, DATOS, llavero);
    expect(sin.sentencias.filter((s) => s.startsWith("LOCK"))).toEqual([]);
  });

  /** Anota todas las sentencias en orden y, si se pide, hace fallar una como un candado ocupado. */
  function conPasos(ocupada?: string) {
    const falsa = transaccionFalsa();
    const pasos: string[] = [];
    const anotando =
      (original: (partes: TemplateStringsArray) => Promise<unknown>) => async (partes: TemplateStringsArray) => {
        const sql = partes.join("?").replace(/\s+/g, " ").trim();
        pasos.push(sql);
        if (ocupada && sql.includes(ocupada)) {
          throw Object.assign(new Error("inventado"), { meta: { code: "55P03" } });
        }
        return original(partes);
      };
    const { $queryRaw, $executeRaw } = falsa.tx as unknown as Record<string, Parameters<typeof anotando>[0]>;
    const tx = { $queryRaw: anotando($queryRaw!), $executeRaw: anotando($executeRaw!) } as never;
    return { tx, pasos };
  }

  test("con administrador, pone el plazo antes del candado; sin él, también hay plazo", async () => {
    const con = conPasos();
    await altaEnTransaccion(con.tx, { ...DATOS, administrador: true }, llavero);
    expect(con.pasos.slice(1, 3)).toEqual([
      "SET LOCAL lock_timeout = '2s'",
      "LOCK TABLE public.administrador_idc IN SHARE ROW EXCLUSIVE MODE",
    ]);
    const sin = conPasos();
    await altaEnTransaccion(sin.tx, DATOS, llavero);
    expect(sin.pasos[1]).toBe("SET LOCAL lock_timeout = '2s'");
  });

  test.each(["LOCK TABLE", "FROM usuario", "INSERT INTO usuario (", "INSERT INTO administrador_idc"])(
    "con administrador, ocupado en «%s»: el mensaje de las cuentas",
    async (ocupada) => {
      const { tx } = conPasos(ocupada);
      await expect(altaEnTransaccion(tx, { ...DATOS, administrador: true }, llavero)).rejects.toThrow(CUENTAS_OCUPADAS);
    },
  );

  test("con administrador, además lo inscribe y lo audita", async () => {
    const { tx, tablas } = transaccionFalsa();
    await altaEnTransaccion(tx, { ...DATOS, administrador: true }, llavero);
    expect(tablas()).toEqual([
      "cliente", "llave_cliente", "usuario", "usuario_cliente", "administrador_idc", "auditoria", "auditoria", "auditoria",
    ]);
  });

  test.each([
    ["nombre vacío", { nombre: "  " }, /nombre/],
    ["nombre largo", { nombre: "x".repeat(121) }, /nombre/],
    ["correo sin arroba", { correo: "ejemplo.example" }, /correo/],
    ["correo con espacio", { correo: "a b@ejemplo.example" }, /correo/],
    ["rol vacío", { rol: "" }, /rol/],
    ["un tabulador en el nombre", { nombre: "Cliente\tFicticio" }, /caracteres de control/],
    ["un carácter de control alto en el nombre", { nombre: "Cliente\x85Ficticio" }, /caracteres de control/],
    ["un control de dirección en el nombre", { nombre: "Cliente\u202EFicticio" }, /dirección del texto/],
    ["un separador de línea en el nombre", { nombre: "Cliente\u2028Ficticio" }, /dirección del texto/],
    ["un rol fuera de la lista", { rol: "admin" }, /rol debe ser uno de: ejecutivo/],
    ["un rol con otra capitalización", { rol: "Ejecutivo" }, /rol debe ser uno de/],
    ["un salto de línea en el rol", { rol: "eje\ncutivo" }, /rol debe ser uno de/],
    ["la marca árabe de dirección en el nombre", { nombre: "Cliente\u061cFicticio" }, /dirección del texto/],
    ["la marca árabe de dirección en el correo", { correo: "a\u061cb@ejemplo.example" }, /correo/],
    ["un control de dirección en el correo", { correo: "a\u202Eb@ejemplo.example" }, /correo/],
    ["una marca de dirección en el correo", { correo: "a\u200Fb@ejemplo.example" }, /correo/],
    ["un carácter nulo en el correo", { correo: "a\x00b@ejemplo.example" }, /correo/],
    ["un correo largo", { correo: `${"a".repeat(255)}@ejemplo.example` }, /correo/],
  ])("con %s no escribe nada", async (_caso, cambio, motivo) => {
    const { tx, sentencias } = transaccionFalsa();
    await expect(altaEnTransaccion(tx, { ...DATOS, ...cambio }, llavero)).rejects.toThrow(motivo);
    expect(sentencias).toEqual([]);
  });

  test("un correo de 254 caracteres entra", async () => {
    const { tx, tablas } = transaccionFalsa();
    const dominio = "@ejemplo.example";
    const correo = `${"a".repeat(254 - dominio.length)}${dominio}`;
    await altaEnTransaccion(tx, { ...DATOS, correo }, llavero);
    expect(tablas()).toContain("usuario_cliente");
  });

  test.each(CORREOS_INVALIDOS)("con un correo $caso no escribe nada", async ({ texto }) => {
    const { tx, sentencias } = transaccionFalsa();
    await expect(altaEnTransaccion(tx, { ...DATOS, correo: texto }, llavero)).rejects.toThrow(/correo/);
    expect(sentencias).toEqual([]);
  });

  test.each(CORREOS_VALIDOS)("guarda normalizado un correo $caso", async ({ texto, ts }) => {
    const { tx } = transaccionFalsa();
    await altaEnTransaccion(tx, { ...DATOS, correo: texto }, llavero);
    const escrituras = (tx as { $executeRaw: ReturnType<typeof vi.fn> }).$executeRaw.mock.calls;
    const usuario = escrituras.find(([partes]) => String(partes[0]).includes("INSERT INTO usuario ("));
    expect(usuario?.[2]).toBe(ts);
  });

  test("con un correo que ya existe responde en genérico y no escribe", async () => {
    const { tx, sentencias } = transaccionFalsa({ correoExiste: true });
    await expect(altaEnTransaccion(tx, DATOS, llavero)).rejects.toThrow(/^No se pudo dar el alta\.$/);
    // Solo el candado y la comprobación de la clave, que la transacción deshace con el fallo.
    expect(sentencias.filter((s) => !s.includes("clave_maestra"))).toEqual([]);
  });

  test.each(OTROS_ROLES)("se niega conectado como %s", async (_caso, rol) => {
    const { tx, sentencias } = transaccionFalsa({ rol });
    await expect(altaEnTransaccion(tx, DATOS, llavero)).rejects.toThrow(/vs010_migrador/);
    expect(sentencias).toEqual([]);
  });
});

describe("baja", () => {
  test("marca el cliente, destruye todas sus llaves vivas y audita", async () => {
    const { tx, tablas, sentencias } = transaccionFalsa({ vivas: 2 });
    expect(await bajaEnTransaccion(tx, CLIENTE)).toEqual({ llavesDestruidas: 2 });
    expect(tablas()).toEqual(["cliente", "llave_cliente", "auditoria"]);
    expect(sentencias[1]).toContain("SET sobre = NULL");
  });

  test.each([
    ["no hay un cliente activo con ese id", { clientes: 0 }, /cliente activo/],
    ["no se ve ninguna llave viva", { vivas: 0 }, /llave/],
    ["queda una llave sin destruir", { vivas: 2, destruidas: 1 }, /llave/],
  ] as const)("falla si %s, y no audita", async (_caso, guion, motivo) => {
    const { tx, tablas } = transaccionFalsa(guion);
    await expect(bajaEnTransaccion(tx, CLIENTE)).rejects.toThrow(motivo);
    expect(tablas()).not.toContain("auditoria");
  });

  test("si la base la detiene por la conexión con X, el motivo se entiende", async () => {
    const { tx } = transaccionFalsa();
    const falla = vi.spyOn(tx, "$executeRaw").mockRejectedValue(new Error("P2010 vs010:x_baja: sin retirar"));
    await expect(bajaEnTransaccion(tx, CLIENTE)).rejects.toThrow(/conexión con X sin retirar/);
    falla.mockRestore();
  });

  test("con un id que no es uuid no toca la base", async () => {
    const { tx, sentencias } = transaccionFalsa();
    await expect(bajaEnTransaccion(tx, "todos")).rejects.toThrow(/uuid/);
    expect(sentencias).toEqual([]);
  });

  test.each(OTROS_ROLES)("se niega conectado como %s", async (_caso, rol) => {
    const { tx, sentencias } = transaccionFalsa({ rol });
    await expect(bajaEnTransaccion(tx, CLIENTE)).rejects.toThrow(/vs010_migrador/);
    expect(sentencias).toEqual([]);
  });
});

describe("argumentos", () => {
  const ALTA = ["alta", "--nombre", "Cliente Ficticio", "--correo", "ejecutivo@ejemplo.example", "--rol", "ejecutivo"];

  test("alta y baja", () => {
    expect(leerArgumentos(ALTA)).toEqual({ comando: "alta", datos: { ...DATOS, administrador: false } });
    expect(leerArgumentos([...ALTA, "--administrador-idc"])).toMatchObject({ datos: { administrador: true } });
    expect(leerArgumentos(["baja", "--cliente", CLIENTE])).toEqual({ comando: "baja", clienteId: CLIENTE });
  });

  test("un id que no es uuid es un error que se puede mostrar", async () => {
    const { tx } = transaccionFalsa();
    await expect(bajaEnTransaccion(tx, "todos")).rejects.toBeInstanceOf(ErrorMostrable);
    expect(() => leerArgumentos(["borrar"])).toThrow(ErrorMostrable);
  });

  test.each([
    [[]],
    [["borrar"]],
    [["alta"]],
    [["baja"]],
    [[...ALTA, "--clave", "x"]],
    [[...ALTA, "sobra"]],
    [["baja", "--cliente", CLIENTE, "--administrador-idc"]],
  ])("rechaza %o con la forma de uso", (argumentos) => {
    expect(() => leerArgumentos(argumentos)).toThrow(/Uso:/);
  });
});
