/**
 * `cuenta:alta-admin` y `cuenta:acceso` con una base simulada: guarda filas, confirma al terminar la transacción y
 * hace esperar el candado de administradores. Contra la base real: tests/integracion/cuenta-comandos.test.ts.
 */
import { describe, expect, test, vi } from "vitest";
import { leerArgumentos } from "@/comandos/argumentos";
import { CUENTAS_OCUPADAS } from "@/comandos/candado";
import { crearAcceso } from "@/comandos/cuenta/acceso";
import { altaAdminEnTransaccion, type DatosDeAltaAdmin } from "@/comandos/cuenta/alta-admin";
import type { Transaccion } from "@/db/con-cliente";
import { ErrorMostrable } from "@/errores";
import { huellaDeToken } from "@/sesion/token";

const uuidDe = (digito: string): string => [8, 4, 4, 4, 12].map((largo) => digito.repeat(largo)).join("-");
const MIGRADOR = { actual: "vs010_migrador", sesion: "vs010_migrador", rolsuper: false, rolbypassrls: false };
const VENCE = new Date("2031-05-04T10:30:00.000Z");
const ORIGEN = "http://localhost:5011";
const ENTORNO = { VIGIA_RP_ID: "localhost", VIGIA_ORIGEN: ORIGEN };

type Usuario = { id: string; correo: string; estado: "activo" | "baja"; admin: boolean };
const persona = (digito: string, nombre: string, cambios: Partial<Usuario> = {}): Usuario => ({
  id: uuidDe(digito),
  correo: `${nombre}@ejemplo.example`,
  estado: "activo",
  admin: false,
  ...cambios,
});
const ADMIN = persona("a", "operadora", { admin: true });
const COMUN = persona("b", "comun");
const DE_BAJA = persona("c", "retirada", { estado: "baja" });
const ADMIN_DE_BAJA = persona("d", "exoperadora", { estado: "baja", admin: true });

/** `vivas`: llaves sin revocar de la persona. `ocupada`: la sentencia que la contenga falla como un candado ocupado. */
type Opciones = { rol?: object; fallaAlConfirmar?: Error; vence?: unknown; vivas?: number; ocupada?: string };

function baseSimulada(iniciales: Usuario[], { rol = MIGRADOR, fallaAlConfirmar, vence = VENCE, vivas = 0, ocupada }: Opciones = {}) {
  const usuarios = iniciales.map((u) => ({ ...u }));
  const auditoria: Array<{ usuario: string; actor: string | null; accion: string }> = [];
  const enlaces: Array<{ usuario: string; huella: Buffer; actor: string }> = [];
  const sucesos: string[] = [];
  const sentencias: string[] = [];
  let cola: Promise<void> = Promise.resolve();

  async function transaccion<T>(fn: (tx: Transaccion) => Promise<T>): Promise<T> {
    const pendientes: Array<() => void> = [];
    let soltar: (() => void) | undefined;
    const texto = (partes: TemplateStringsArray) => {
      const sql = partes.join("?").replace(/\s+/g, " ").trim();
      sentencias.push(sql);
      if (ocupada && sql.includes(ocupada)) {
        throw Object.assign(new Error("candado ocupado (inventado)"), { meta: { code: "55P03" } });
      }
      return sql;
    };
    const tx = {
      $queryRaw: async (partes: TemplateStringsArray, ...valores: unknown[]) => {
        await Promise.resolve();
        const sql = texto(partes);
        if (sql.includes("pg_roles")) return [rol];
        if (sql.includes("vs010_enlace_crear")) {
          const [usuario, huella, actor] = valores as [string, Buffer, string];
          pendientes.push(() => enlaces.push({ usuario, huella, actor }));
          return [{ vence }];
        }
        if (sql.startsWith("SET LOCAL")) return [];
        if (sql.includes("FROM llave_acceso")) return [{ vivas: valores[0] === COMUN.id ? vivas : 0 }];
        if (sql.includes("count(*)")) return [{ n: usuarios.filter((u) => u.admin && u.estado === "activo").length }];
        const hallado = usuarios.find((u) => u.correo === valores[0]);
        if (!hallado) return [];
        if (sql.includes("JOIN administrador_idc") && !hallado.admin) return [];
        if (sql.includes("u.estado = 'activo'") && hallado.estado !== "activo") return [];
        return [{ id: hallado.id, estado: hallado.estado, admin: hallado.admin }];
      },
      $executeRaw: async (partes: TemplateStringsArray, ...valores: unknown[]) => {
        await Promise.resolve();
        const sql = texto(partes);
        if (sql.startsWith("LOCK TABLE public.administrador_idc IN SHARE ROW EXCLUSIVE MODE")) {
          const anterior = cola;
          cola = new Promise<void>((resolver) => (soltar = resolver));
          await anterior;
          return 0;
        }
        const [primero, segundo] = valores as string[];
        if (sql.startsWith("INSERT INTO usuario ")) {
          pendientes.push(() => usuarios.push({ id: primero!, correo: segundo!, estado: "activo", admin: false }));
        } else if (sql.startsWith("INSERT INTO administrador_idc")) {
          pendientes.push(() => (usuarios.find((u) => u.id === primero)!.admin = true));
        } else if (sql.startsWith("INSERT INTO auditoria_cuenta (usuario_id, actor_id, accion)")) {
          const accion = /'([A-Z_]+)'/.exec(sql)![1]!;
          pendientes.push(() => auditoria.push({ usuario: primero!, actor: segundo ?? null, accion }));
        } else {
          throw new Error(`sentencia no prevista: ${sql}`);
        }
        return 1;
      },
    };
    try {
      const resultado = await fn(tx as unknown as Transaccion);
      if (fallaAlConfirmar) throw fallaAlConfirmar;
      pendientes.forEach((aplicar) => aplicar());
      sucesos.push("confirmada");
      return resultado;
    } finally {
      soltar?.();
    }
  }
  const admins = () => usuarios.filter((u) => u.admin).map((u) => u.correo);
  return { transaccion: vi.fn(transaccion) as typeof transaccion, usuarios, auditoria, enlaces, sucesos, sentencias, admins };
}

type Base = ReturnType<typeof baseSimulada>;
const altaAdmin = (base: Base, datos: DatosDeAltaAdmin) =>
  base.transaccion((tx) => altaAdminEnTransaccion(tx, datos));
const fallo = (promesa: Promise<unknown>): Promise<string> =>
  promesa.then(
    () => "no falló",
    (error: unknown) => {
      expect(error).toBeInstanceOf(ErrorMostrable);
      return (error as Error).message;
    },
  );

describe("argumentos", () => {
  test("alta-admin, con y sin operador", () => {
    expect(leerArgumentos(["alta-admin", "--correo", "a@ejemplo.example"])).toEqual({
      comando: "alta-admin",
      datos: { correo: "a@ejemplo.example", operador: undefined },
    });
    expect(leerArgumentos(["alta-admin", "--correo", "a@ejemplo.example", "--operador", "b@ejemplo.example"])).toEqual({
      comando: "alta-admin",
      datos: { correo: "a@ejemplo.example", operador: "b@ejemplo.example" },
    });
  });

  test("acceso exige el operador", () => {
    expect(leerArgumentos(["acceso", "--correo", "a@ejemplo.example", "--operador", "b@ejemplo.example"])).toEqual({
      comando: "acceso",
      datos: { correo: "a@ejemplo.example", operador: "b@ejemplo.example" },
    });
    expect(() => leerArgumentos(["acceso", "--correo", "a@ejemplo.example"])).toThrow(/Uso:/);
  });

  test.each([
    ["alta-admin"],
    ["acceso", "--operador", "b@ejemplo.example"],
    ["alta-admin", "--correo", "a@ejemplo.example", "--rol", "ejecutivo"],
    ["acceso", "--correo", "a@ejemplo.example", "--operador", "b@ejemplo.example", "--codigo", "x"],
  ])("rechaza %j", (...args) => expect(() => leerArgumentos(args)).toThrow(/Uso:/));

  test("el uso anuncia los comandos de cuenta", () => {
    for (const comando of ["alta-admin", "acceso", "llaves", "revocar-llaves", "baja-cuenta", "purgar"]) {
      expect(() => leerArgumentos([])).toThrow(new RegExp(`\n  ${comando} --`));
    }
    expect(() => leerArgumentos([])).toThrow("(--llave <id> | --todas)");
  });

  const CUENTA = ["--correo", "a@ejemplo.example", "--operador", "b@ejemplo.example"];
  const DATOS = { correo: "a@ejemplo.example", operador: "b@ejemplo.example" };

  test("llaves, baja-cuenta y purgar", () => {
    expect(leerArgumentos(["llaves", ...CUENTA])).toEqual({ comando: "llaves", datos: DATOS });
    expect(leerArgumentos(["baja-cuenta", ...CUENTA])).toEqual({ comando: "baja-cuenta", datos: DATOS });
    expect(leerArgumentos(["purgar", "--operador", DATOS.operador])).toEqual({
      comando: "purgar",
      datos: { operador: DATOS.operador },
    });
  });

  test("revocar-llaves con una llave o con todas", () => {
    expect(leerArgumentos(["revocar-llaves", ...CUENTA, "--todas"])).toStrictEqual({
      comando: "revocar-llaves",
      datos: DATOS,
    });
    expect(leerArgumentos(["revocar-llaves", ...CUENTA, "--llave", uuidDe("e")])).toStrictEqual({
      comando: "revocar-llaves",
      datos: { ...DATOS, llave: uuidDe("e") },
    });
    // Un texto vacío no es «todas»: lo rechaza el comando como id mal escrito.
    expect(leerArgumentos(["revocar-llaves", ...CUENTA, "--llave="])).toMatchObject({ datos: { llave: "" } });
  });

  test.each([
    ["revocar-llaves", ...CUENTA],
    ["revocar-llaves", ...CUENTA, "--todas", "--llave", uuidDe("e")],
    ["revocar-llaves", ...CUENTA, "--llave"],
    ["revocar-llaves", "--correo", DATOS.correo, "--todas"],
    ["llaves", "--correo", DATOS.correo],
    ["llaves", ...CUENTA, "--todas"],
    ["baja-cuenta", "--operador", DATOS.operador],
    ["baja-cuenta", ...CUENTA, "--llave", uuidDe("e")],
    ["purgar"],
    ["purgar", ...CUENTA],
    ["purgar", "--operador", DATOS.operador, "sobra"],
  ])("rechaza %j", (...args) => expect(() => leerArgumentos(args)).toThrow(/Uso:/));

  // Sin esto gana la última y se revoca solo parte de lo pedido.
  test.each([
    ["revocar-llaves", ...CUENTA, "--llave", uuidDe("e"), "--llave", uuidDe("f")],
    ["llaves", ...CUENTA, "--correo", "c@ejemplo.example"],
    ["revocar-llaves", ...CUENTA, "--todas", "--todas"],
  ])("rechaza una opción repetida: %j", (...args) => expect(() => leerArgumentos(args)).toThrow(/Uso:/));
});

describe("cuenta:alta-admin", () => {
  test("sin ningún administrador activo crea el usuario sin operador y lo audita sin actor", async () => {
    const base = baseSimulada([ADMIN_DE_BAJA]);
    const { usuarioId } = await altaAdmin(base, { correo: " Nueva@Ejemplo.Example " });
    expect(base.usuarios.at(-1)).toEqual({ id: usuarioId, correo: "nueva@ejemplo.example", estado: "activo", admin: true });
    expect(base.auditoria).toEqual([{ usuario: usuarioId, actor: null, accion: "ALTA_ADMIN" }]);
  });

  test("asciende a un usuario activo y el operador queda como actor", async () => {
    const base = baseSimulada([ADMIN, COMUN]);
    expect(await altaAdmin(base, { correo: COMUN.correo, operador: "Operadora@ejemplo.example" })).toEqual({
      usuarioId: COMUN.id,
      llavesRevocadas: 0,
    });
    expect(base.admins()).toEqual([ADMIN.correo, COMUN.correo]);
    expect(base.usuarios).toHaveLength(2);
    expect(base.auditoria).toEqual([{ usuario: COMUN.id, actor: ADMIN.id, accion: "ALTA_ADMIN" }]);
  });

  test("quien ya es administrador se queda igual, sin otra línea de auditoría", async () => {
    const base = baseSimulada([ADMIN]);
    expect(await altaAdmin(base, { correo: ADMIN.correo, operador: ADMIN.correo })).toEqual({ usuarioId: ADMIN.id });
    expect(base.auditoria).toEqual([]);
  });

  test("al ascender dice cuántas llaves vivas tenía, contadas antes de insertar y con la fila tomada", async () => {
    const base = baseSimulada([ADMIN, COMUN], { vivas: 2 });
    expect(await altaAdmin(base, { correo: COMUN.correo, operador: ADMIN.correo })).toEqual({
      usuarioId: COMUN.id,
      llavesRevocadas: 2,
    });
    const posicion = (texto: string) => base.sentencias.findIndex((sql) => sql.includes(texto));
    expect(posicion("FOR NO KEY UPDATE")).toBeLessThan(posicion("FROM llave_acceso"));
    expect(posicion("FROM llave_acceso")).toBeLessThan(posicion("INSERT INTO administrador_idc"));
    expect(base.sentencias[posicion("FROM llave_acceso")]).toContain("revocada_en IS NULL");
  });

  test("a quien ya es administrador no le cuenta llaves", async () => {
    const base = baseSimulada([ADMIN], { vivas: 2 });
    await altaAdmin(base, { correo: ADMIN.correo, operador: ADMIN.correo });
    expect(base.sentencias.filter((sql) => sql.includes("llave_acceso"))).toEqual([]);
  });

  test("pone el plazo antes del candado de la tabla", async () => {
    const base = baseSimulada([]);
    await altaAdmin(base, { correo: "a@ejemplo.example" });
    expect(base.sentencias.slice(1, 3)).toEqual([
      "SET LOCAL lock_timeout = '2s'",
      "LOCK TABLE public.administrador_idc IN SHARE ROW EXCLUSIVE MODE",
    ]);
  });

  test.each([
    "LOCK TABLE",
    "JOIN administrador_idc AS a ON a.usuario_id = u.id WHERE u.correo",
    "FOR NO KEY UPDATE",
    "INSERT INTO administrador_idc",
  ])("ocupado en «%s»: el mensaje de las cuentas y nada cambia", async (ocupada) => {
    const base = baseSimulada([ADMIN, COMUN], { ocupada });
    expect(await fallo(altaAdmin(base, { correo: COMUN.correo, operador: ADMIN.correo }))).toBe(CUENTAS_OCUPADAS);
    expect(base.admins()).toEqual([ADMIN.correo]);
    expect(base.auditoria).toEqual([]);
  });

  test("con un administrador activo, sin operador no hace nada", async () => {
    const base = baseSimulada([ADMIN, COMUN]);
    expect(await fallo(altaAdmin(base, { correo: COMUN.correo }))).toMatch(/--operador/);
    expect(base.admins()).toEqual([ADMIN.correo]);
    expect(base.auditoria).toEqual([]);
  });

  test.each([
    ["no es administrador", COMUN.correo],
    ["está de baja", ADMIN_DE_BAJA.correo],
    ["no existe", "nadie@ejemplo.example"],
    ["viene vacío", ""],
  ])("rechaza un operador que %s", async (_caso, operador) => {
    const base = baseSimulada([ADMIN, COMUN, ADMIN_DE_BAJA]);
    await fallo(altaAdmin(base, { correo: "nueva@ejemplo.example", operador }));
    expect(base.usuarios).toHaveLength(3);
    expect(base.auditoria).toEqual([]);
  });

  test("tampoco sin administradores se acepta un operador que no lo es", async () => {
    const base = baseSimulada([COMUN]);
    await fallo(altaAdmin(base, { correo: "nueva@ejemplo.example", operador: COMUN.correo }));
    expect(base.admins()).toEqual([]);
  });

  test("a un usuario de baja no lo asciende, y el mensaje no dice que existe", async () => {
    const base = baseSimulada([ADMIN, DE_BAJA]);
    const mensaje = await fallo(altaAdmin(base, { correo: DE_BAJA.correo, operador: ADMIN.correo }));
    expect(mensaje).toBe("No se pudo completar el alta de administrador.");
    expect(base.admins()).toEqual([ADMIN.correo]);
  });

  test("dos primeros administradores a la vez: entra uno solo", async () => {
    const base = baseSimulada([]);
    const resultados = await Promise.allSettled(
      ["primera", "segunda"].map((nombre) => altaAdmin(base, { correo: `${nombre}@ejemplo.example` })),
    );
    expect(resultados.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
    expect(base.admins()).toHaveLength(1);
  });

  test("con otro rol de base se niega", async () => {
    const base = baseSimulada([], { rol: { ...MIGRADOR, actual: "vs010_app" } });
    expect(await fallo(altaAdmin(base, { correo: "a@ejemplo.example" }))).toMatch(/vs010_migrador/);
    expect(base.usuarios).toEqual([]);
  });

  test("un correo sin forma no llega a la base", async () => {
    const base = baseSimulada([]);
    await fallo(altaAdmin(base, { correo: "sin-arroba" }));
    expect(base.usuarios).toEqual([]);
  });
});

describe("cuenta:acceso", () => {
  const DATOS = { correo: COMUN.correo, operador: ADMIN.correo };

  function montar(opciones: Opciones & { env?: Record<string, string | undefined> } = {}) {
    const base = baseSimulada([ADMIN, COMUN, DE_BAJA, ADMIN_DE_BAJA], opciones);
    const salida: string[] = [];
    const escribir = vi.fn((texto: string) => {
      base.sucesos.push("impreso");
      salida.push(texto);
    });
    const correr = (datos = DATOS) =>
      crearAcceso(datos, { env: opciones.env ?? ENTORNO, transaccion: base.transaccion, escribir });
    return { base, salida, escribir, correr };
  }
  const codigoDe = (salida: string) => /#([A-Za-z0-9_-]+)/.exec(salida)![1]!;

  test("imprime el enlace una sola vez, después de confirmar, y dice cuándo vence", async () => {
    const { base, salida, correr } = montar();
    await correr();
    expect(base.sucesos).toEqual(["confirmada", "impreso"]);
    const todo = salida.join("");
    expect(todo.split(`${ORIGEN}/primera-vez#`)).toHaveLength(2);
    expect(todo).toContain(VENCE.toISOString());
    expect(base.enlaces).toEqual([{ usuario: COMUN.id, huella: huellaDeToken(codigoDe(todo)), actor: ADMIN.id }]);
    expect(codigoDe(todo)).toHaveLength(43);
  });

  test("cada vez es un código distinto y a la base va solo su huella", async () => {
    const { base, salida, correr } = montar();
    await correr();
    await correr();
    const [uno, dos] = salida.map(codigoDe);
    expect(uno).not.toBe(dos);
    expect(JSON.stringify(base.enlaces)).not.toContain(uno);
  });

  test("si la confirmación falla no imprime nada y el error no trae el código", async () => {
    const { base, escribir, correr } = montar({ fallaAlConfirmar: new Error("conexión caída (inventado)") });
    await expect(correr()).rejects.toThrow("conexión caída (inventado)");
    expect(escribir).not.toHaveBeenCalled();
    expect(base.enlaces).toEqual([]);
  });

  test("si la base no devuelve un vencimiento, falla dentro de la transacción y no imprime", async () => {
    const { base, escribir, correr } = montar({ vence: null });
    await expect(correr()).rejects.toThrow(ErrorMostrable);
    expect(escribir).not.toHaveBeenCalled();
    expect(base.sucesos).toEqual([]);
  });

  test.each([
    ["VIGIA_RP_ID", { VIGIA_ORIGEN: ORIGEN }],
    ["VIGIA_ORIGEN", { VIGIA_RP_ID: "localhost" }],
    ["VIGIA_ORIGEN", { VIGIA_RP_ID: "localhost", VIGIA_ORIGEN: "http://vigia.example" }],
  ])("sin %s válida no toca la base", async (variable, env) => {
    const { base, escribir, correr } = montar({ env });
    expect(await fallo(correr())).toContain(variable);
    expect(base.transaccion).not.toHaveBeenCalled();
    expect(escribir).not.toHaveBeenCalled();
  });

  test.each([
    ["no es administrador", COMUN.correo],
    ["está de baja", ADMIN_DE_BAJA.correo],
    ["no existe", "nadie@ejemplo.example"],
  ])("rechaza un operador que %s", async (_caso, operador) => {
    const { base, escribir, correr } = montar();
    await fallo(correr({ correo: COMUN.correo, operador }));
    expect(base.enlaces).toEqual([]);
    expect(escribir).not.toHaveBeenCalled();
  });

  test("un correo que no existe y uno de baja dan el mismo mensaje, sin decir nada del correo", async () => {
    const { escribir, correr } = montar();
    const mensajes = await Promise.all(
      ["nadie@ejemplo.example", DE_BAJA.correo].map((correo) => fallo(correr({ correo, operador: ADMIN.correo }))),
    );
    expect(mensajes).toEqual(["No se pudo crear el enlace.", "No se pudo crear el enlace."]);
    expect(escribir).not.toHaveBeenCalled();
  });

  test("pone el plazo antes del candado de la tabla", async () => {
    const { base, correr } = montar();
    await correr();
    expect(base.sentencias.slice(1, 3)).toEqual([
      "SET LOCAL lock_timeout = '2s'",
      "LOCK TABLE public.administrador_idc IN SHARE ROW EXCLUSIVE MODE",
    ]);
  });

  test.each(["LOCK TABLE", "JOIN administrador_idc", "FOR NO KEY UPDATE", "vs010_enlace_crear"])(
    "ocupado en «%s»: el mensaje de las cuentas y nada impreso",
    async (ocupada) => {
      const { base, escribir, correr } = montar({ ocupada });
      expect(await fallo(correr())).toBe(CUENTAS_OCUPADAS);
      expect(base.enlaces).toEqual([]);
      expect(escribir).not.toHaveBeenCalled();
    },
  );

  test("con otro rol de base se niega", async () => {
    const { correr } = montar({ rol: { ...MIGRADOR, sesion: "vigia_dev" } });
    expect(await fallo(correr())).toMatch(/vs010_migrador/);
  });
});
