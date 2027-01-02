/** Los clientes de Prisma por rol: se crean y se comprueban al primer uso. Con un Prisma falso, sin conexiones. */
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

const creados: Array<{ url: string; $connect: ReturnType<typeof vi.fn>; $queryRaw: ReturnType<typeof vi.fn>; $disconnect: ReturnType<typeof vi.fn> }> = [];
/** El rol que «contesta» la base a cada cliente nuevo, en orden. Un Error: la base no responde. */
let respuestas: Array<string | Error> = [];

const NO_CONSTRUYE = "no construye";
let codigoAlConstruir: string | undefined;
/** Si se pone, abrir la conexión falla así. */
let falloAlConectar: Error | undefined;

vi.mock("@prisma/client", () => ({
  PrismaClient: class {
    constructor({ datasourceUrl }: { datasourceUrl: string }) {
      const respuesta = respuestas.shift() ?? new Error("sin respuesta preparada");
      if (respuesta === NO_CONSTRUYE) {
        throw Object.assign(new Error(`URL ilegible: ${datasourceUrl}`), { errorCode: codigoAlConstruir });
      }
      const cliente = {
        url: datasourceUrl,
        $connect: vi.fn(async () => {
          if (falloAlConectar) throw falloAlConectar;
        }),
        $queryRaw: vi.fn(async () => {
          if (respuesta instanceof Error) throw respuesta;
          return [{ sesion: respuesta, actual: respuesta, superusuario: false, salta: false, membresias: false, candados: false }];
        }),
        $disconnect: vi.fn(async () => {}),
      };
      creados.push(cliente);
      return cliente;
    }
  },
}));

const URL_DE_DATOS = "postgresql://u:clave-inventada@127.0.0.1:1/vigia_test";
const URL_DE_INGRESO = "postgresql://i:clave-de-ingreso@127.0.0.1:1/vigia_test";
const uuidDe = (digito: string): string => [8, 4, 4, 4, 12].map((largo) => digito.repeat(largo)).join("-");

beforeEach(() => {
  vi.stubEnv("DATABASE_URL", URL_DE_DATOS);
  vi.stubEnv("VIGIA_URL_INGRESO", URL_DE_INGRESO);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
  creados.length = 0;
  respuestas = [];
  codigoAlConstruir = undefined;
  falloAlConectar = undefined;
});

const cargar = async () => (await import("@/db/prisma")).baseDe;

describe("baseDe", () => {
  test.each([
    ["vs010_app", URL_DE_DATOS],
    ["vs010_agente", URL_DE_DATOS],
    ["vs010_ingreso", URL_DE_INGRESO],
  ] as const)("%s se conecta con su variable y comprueba el rol antes de entregar el cliente", async (rol, url) => {
    respuestas = [rol];
    const baseDe = await cargar();

    const db = await baseDe(rol);

    expect(db).toBe(creados[0]);
    expect(creados[0]!.url.split("?")[0]).toBe(url);
    expect(creados[0]!.$queryRaw).toHaveBeenCalledOnce();
  });

  test.each([
    ["vs010_ingreso", { connect_timeout: "3", pool_timeout: "4", socket_timeout: "7", pgbouncer: "true" }],
    ["vs010_app", { socket_timeout: "20", pgbouncer: "true" }],
    ["vs010_agente", { socket_timeout: "20" }],
  ] as const)("%s: los límites de la conexión van en la URL y mandan sobre lo que ella traiga", async (rol, limites) => {
    respuestas = [rol];
    vi.stubEnv("DATABASE_URL", `${URL_DE_DATOS}?schema=public`);
    vi.stubEnv("VIGIA_URL_INGRESO", `${URL_DE_INGRESO}?schema=public&socket_timeout=600`);
    const baseDe = await cargar();

    await baseDe(rol);

    const puestos = Object.fromEntries(new URL(creados[0]!.url).searchParams);
    const traia = rol === "vs010_ingreso" ? { socket_timeout: "600" } : {};
    expect(puestos).toEqual({ schema: "public", ...traia, ...limites });
  });

  test.each(["vs010_app", "vs010_ingreso"] as const)(
    "%s no deja sentencias preparadas aunque la URL diga pgbouncer=false",
    async (rol) => {
      respuestas = [rol];
      vi.stubEnv("DATABASE_URL", `${URL_DE_DATOS}?pgbouncer=false`);
      vi.stubEnv("VIGIA_URL_INGRESO", `${URL_DE_INGRESO}?pgbouncer=false`);
      const baseDe = await cargar();

      await baseDe(rol);

      expect(new URL(creados[0]!.url).searchParams.getAll("pgbouncer")).toEqual(["true"]);
    },
  );

  test("una URL ilegible falla nombrando el rol, sin la URL", async () => {
    vi.stubEnv("VIGIA_URL_INGRESO", "clave-inventada sin forma");
    respuestas = ["vs010_ingreso"];
    const baseDe = await cargar();

    const error = await baseDe("vs010_ingreso").catch((e: unknown) => e as Error);

    expect((error as Error).message).toContain("vs010_ingreso");
    expect((error as Error).message).not.toContain("clave-inventada");
  });

  test("comprueba una vez y reutiliza el cliente, también con pedidos simultáneos", async () => {
    respuestas = ["vs010_app"];
    const baseDe = await cargar();

    const [a, b] = await Promise.all([baseDe("vs010_app"), baseDe("vs010_app")]);

    expect(await baseDe("vs010_app")).toBe(a);
    expect(b).toBe(a);
    expect(creados).toHaveLength(1);
    expect(creados[0]!.$queryRaw).toHaveBeenCalledOnce();
  });

  test("la memoria es por rol: el ya comprobado no vale para otro", async () => {
    respuestas = ["vs010_app", "vs010_app"];
    const baseDe = await cargar();
    await baseDe("vs010_app");

    await expect(baseDe("vs010_agente")).rejects.toThrow(/vs010_agente/);
  });

  test.each([
    ["el rol es otro", "vs010_agente"],
    ["la base no responde", new Error(`sin conexión con ${URL_DE_DATOS}`)],
  ])("si %s: desconecta, no lo recuerda y el error no lleva la URL ni la clave", async (_caso, respuesta) => {
    respuestas = [respuesta, "vs010_app"];
    const baseDe = await cargar();

    const error = await baseDe("vs010_app").catch((e: unknown) => e as Error);

    expect((error as Error).message).toMatch(/vs010_app/);
    expect((error as Error).message).not.toMatch(/clave-inventada|postgresql:/);
    expect(creados[0]!.$disconnect).toHaveBeenCalledOnce();
    expect(await baseDe("vs010_app")).toBe(creados[1]);
  });

  test("si además falla al desconectar, sale el error del rol", async () => {
    respuestas = ["vs010_agente"];
    const baseDe = await cargar();
    const intento = baseDe("vs010_app");
    creados[0]!.$disconnect.mockRejectedValueOnce(new Error("al desconectar"));

    await expect(intento).rejects.toThrow(/vs010_app/);
  });

  test.each([
    ["vs010_app", "DATABASE_URL"],
    ["vs010_agente", "DATABASE_URL"],
    ["vs010_ingreso", "VIGIA_URL_INGRESO"],
  ] as const)("%s sin %s falla nombrando la variable y el rol, y no crea cliente", async (rol, variable) => {
    vi.stubEnv(variable, "");
    const baseDe = await cargar();

    await expect(baseDe(rol)).rejects.toThrow(new RegExp(`${variable}.*${rol}`));
    expect(creados).toHaveLength(0);
  });

  test("conCliente pide vs010_app y conClienteDeAgente pide vs010_agente", async () => {
    respuestas = ["vs010_agente", "vs010_app"];
    const { conCliente, conClienteDeAgente } = await import("@/db/con-cliente");

    await expect(conCliente(uuidDe("c"), uuidDe("f"), "ab".repeat(32), async () => "no llega")).rejects.toThrow(/vs010_app/);
    await expect(conClienteDeAgente(uuidDe("c"), async () => "no llega")).rejects.toThrow(/vs010_agente/);
  });

  test("si no se puede crear y Prisma da un código, el error lo agrega sin la URL", async () => {
    respuestas = [NO_CONSTRUYE];
    codigoAlConstruir = "P1012";
    const baseDe = await cargar();

    const error = await baseDe("vs010_app").catch((e: unknown) => e as Error);

    expect((error as Error).message).toContain("no se pudo preparar la conexión (P1012).");
    expect((error as Error).message).not.toMatch(/clave-inventada|postgresql:/);
  });

  test.each([
    ["clave mala", "P1000"],
    ["base caída o host mal escrito", "P1001"],
  ])("si no conecta por %s, el error lleva el código y no el texto de Prisma, y desconecta", async (_caso, codigo) => {
    respuestas = ["vs010_app"];
    falloAlConectar = Object.assign(new Error(`rechazo de ${URL_DE_DATOS}`), { errorCode: codigo });
    const baseDe = await cargar();

    const error = await baseDe("vs010_app").catch((e: unknown) => e as Error);

    expect((error as Error).message).toContain(`no se pudo conectar con la base (${codigo}).`);
    expect((error as Error).message).not.toMatch(/clave-inventada|postgresql:/);
    expect(creados[0]!.$queryRaw).not.toHaveBeenCalled();
    expect(creados[0]!.$disconnect).toHaveBeenCalledOnce();
  });

  test("si el cliente ni se puede crear, el error nombra el rol sin la URL", async () => {
    respuestas = ["no construye"];
    const baseDe = await cargar();

    const error = await baseDe("vs010_app").catch((e: unknown) => e as Error);

    expect((error as Error).message).toMatch(/vs010_app/);
    expect((error as Error).message).not.toMatch(/clave-inventada|postgresql:/);
  });
});

test("las de ingreso piden vs010_ingreso", async () => {
  respuestas = ["vs010_app"];
  const { leerLlave } = await import("@/db/ingreso");

  await expect(leerLlave(Buffer.alloc(32), "vigia.example")).resolves.toEqual({
    estado: "fallo",
    motivo: expect.stringContaining("se esperaba el rol vs010_ingreso "),
  });
});

/** Sin base inyectada, cada función pide la de su rol: la base falsa contesta otro y el error lo nombra. */
describe("el rol que pide cada función de sesión", () => {
  const TOKEN = Buffer.alloc(32).toString("base64url");

  test.each([
    ["clientesDeToken", "vs010_app", async () => (await import("@/db/clientes-de-sesion")).clientesDeToken(TOKEN)],
    ["validarSesion", "vs010_app", async () => (await import("@/db/sesion")).validarSesion(TOKEN)],
    ["elegirCliente", "vs010_app", async () => (await import("@/db/sesion")).elegirCliente(TOKEN, uuidDe("c"))],
    ["cerrarSesion", "vs010_app", async () => (await import("@/db/sesion")).cerrarSesion(TOKEN)],
    ["conSesion", "vs010_app", async () => (await import("@/db/con-sesion")).conSesion(TOKEN, async () => "no llega")],
  ])("%s pide %s", async (_nombre, rol, llamar) => {
    respuestas = ["vs010_agente"];

    await expect(llamar()).rejects.toThrow(new RegExp(`se esperaba el rol ${rol} `));
  });
});
