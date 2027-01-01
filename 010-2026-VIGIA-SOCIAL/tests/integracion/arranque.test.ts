/**
 * El rol al arrancar, con los roles y los procesos reales: el agente, `next start` y el servidor standalone se niegan
 * si la conexión no es del rol que les toca o si la base no responde. La web se compila aquí una vez.
 */
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { createServer } from "node:net";
import { delimiter, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import type { PrismaClient } from "@prisma/client";
import { afterAll, afterEach, beforeAll, describe, expect, test, vi } from "vitest";
import { comprobarRol, RolInesperado, type RolDeBase } from "@/db/comprobar-rol";
import { HUELLA } from "./apoyo/avisos";
import { conectar, urlDe, type Rol } from "./apoyo/conexiones";
import { sinDejarRastro } from "./apoyo/transacciones";
import { exigirCiParaEncenderElAgente } from "./apoyo/solo-en-ci";

exigirCiParaEncenderElAgente();

const RAIZ = fileURLToPath(new URL("../..", import.meta.url));
const MS_POR_SEGUNDO = 1e3;
const PLAZO_DE_PROCESO_MS = 30 * MS_POR_SEGUNDO;
const PLAZO_DE_BUILD_MS = 240 * MS_POR_SEGUNDO;
const PAUSA_MS = 100;
/** Nada escucha en el puerto 1. */
const URL_SIN_NADIE = "postgresql://vs010_app:clave-inventada@127.0.0.1:1/vigia_test";

const DE_SERVICIO = [
  ["vs010_app", "APP"],
  ["vs010_agente", "AGENTE"],
  ["vs010_ingreso", "INGRESO"],
] as const satisfies ReadonlyArray<readonly [RolDeBase, Rol]>;
const TODAS: readonly Rol[] = ["APP", "AGENTE", "INGRESO", "MIGRADOR", "ARRANQUE"];

const cruces = DE_SERVICIO.flatMap(([rol, propia]) => TODAS.map((url) => [rol, url, url === propia] as const));

let arranque: PrismaClient;

beforeAll(() => {
  arranque = conectar("ARRANQUE");
});

afterAll(async () => {
  await arranque?.$disconnect();
});

async function comprobarCon(url: Rol, esperado: RolDeBase): Promise<void> {
  const db = conectar(url, 1);
  try {
    await comprobarRol(db, esperado);
  } finally {
    await db.$disconnect();
  }
}

describe("comprobarRol con los roles reales", () => {
  test.each(cruces)("esperando %s con la URL de %s: %s", async (esperado, url, vale) => {
    if (vale) await expect(comprobarCon(url, esperado)).resolves.toBeUndefined();
    else await expect(comprobarCon(url, esperado)).rejects.toBeInstanceOf(RolInesperado);
  });

  test("el superusuario con SET ROLE no pasa por la app: session_user lo delata", async () => {
    const intento = arranque.$transaction(async (tx) => {
      await tx.$executeRawUnsafe("SET LOCAL ROLE vs010_app");
      await comprobarRol(tx as never, "vs010_app");
    });

    await expect(intento).rejects.toThrow(/la conexión es de otro rol/);
  });

  /**
   * Cambia el rol y comprueba como la app en UNA transacción que se deshace: `SET SESSION AUTHORIZATION` cambia
   * `session_user` y `current_user`, como una conexión real, y los demás nunca ven el cambio.
   */
  const comoAppTrasAplicar = (sentencia: string, motivo: RegExp) =>
    sinDejarRastro(arranque, [sentencia, "SET LOCAL SESSION AUTHORIZATION vs010_app"], async (tx) => {
      await expect(comprobarRol(tx, "vs010_app")).rejects.toThrow(motivo);
      // Por otra conexión: nada quedó confirmado.
      await expect(comprobarCon("APP", "vs010_app")).resolves.toBeUndefined();
    });

  test.each(["BYPASSRLS", "SUPERUSER"])("mutación: la app con %s se rechaza", async (atributo) => {
    await comoAppTrasAplicar(`ALTER ROLE vs010_app ${atributo}`, /saltarse la seguridad por fila/);
  });

  test.each([
    ["es miembro de otro", "GRANT vs010_agente TO vs010_app"],
    ["tiene a otro de miembro", "GRANT vs010_app TO vs010_agente"],
  ])("mutación: si la app %s, se rechaza", async (_caso, sentencia) => {
    await comoAppTrasAplicar(sentencia, /tiene membresías/);
  });
});

describe("baseDe con los roles reales", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  const conClaveMala = () => {
    const url = new URL(urlDe("APP"));
    url.password = "clave-inventada";
    return url.toString();
  };

  test.each([
    ["una clave mala", conClaveMala, "P1000"],
    ["nadie al otro lado", () => URL_SIN_NADIE, "P1001"],
  ])("con %s, el error dice el código de Prisma y no la URL", async (_caso, url, codigo) => {
    vi.stubEnv("DATABASE_URL", url());
    const { baseDe } = await import("@/db/prisma");

    const error = await baseDe("vs010_app").catch((e: unknown) => e as Error);

    expect((error as Error).message).toContain(`no se pudo conectar con la base (${codigo}).`);
    expect((error as Error).message).not.toMatch(/clave-inventada|postgresql:/);
  });

  test.each(DE_SERVICIO)("%s con la URL de otro se niega, no lo recuerda y entra con la suya", async (rol, propia) => {
    const variable = rol === "vs010_ingreso" ? "VIGIA_URL_INGRESO" : "DATABASE_URL";
    const { baseDe } = await import("@/db/prisma");
    // Antes de sustituir nada: `urlDe` lee del entorno, y la del ingreso es la misma variable.
    const buena = urlDe(propia);
    vi.stubEnv(variable, urlDe("MIGRADOR"));

    const error = await baseDe(rol).catch((e: unknown) => e as Error);

    expect((error as Error).message).toContain(rol);
    expect((error as Error).message).not.toContain(new URL(urlDe("MIGRADOR")).password);
    vi.stubEnv(variable, buena);
    const db = await baseDe(rol);
    try {
      expect(await db.$queryRaw`SELECT current_user::text AS actual`).toEqual([{ actual: rol }]);
    } finally {
      await db.$disconnect();
    }
  });
});

const vivos: ChildProcess[] = [];

function entorno(extra: Record<string, string>): NodeJS.ProcessEnv {
  return {
    ...process.env,
    PATH: `${dirname(process.execPath)}${delimiter}${process.env.PATH ?? ""}`,
    NODE_ENV: "production",
    VIGIA_PUERTO: "",
    VIGIA_NIVEL_LOG: "",
    VIGIA_VITRINA: "0",
    VIGIA_SESION_VIDA_MIN: "",
    VIGIA_SESION_INACTIVIDAD_MIN: "",
    NEXT_TELEMETRY_DISABLED: "1",
    ...extra,
  };
}

/** Un proceso de Node, sin intermediarios: la señal y el código de salida son los suyos. */
function lanzar(argumentos: string[], env: Record<string, string>) {
  const hijo = spawn(process.execPath, argumentos, { cwd: RAIZ, env: entorno(env) });
  vivos.push(hijo);
  let salida = "";
  hijo.stdout?.on("data", (trozo) => (salida += trozo));
  hijo.stderr?.on("data", (trozo) => (salida += trozo));
  const fin = new Promise<{ codigo: number | null; senal: NodeJS.Signals | null }>((resolver) => {
    hijo.on("close", (codigo, senal) => resolver({ codigo, senal }));
  });
  return { hijo, fin, salida: () => salida };
}

const terminado = (hijo: ChildProcess) => hijo.exitCode !== null || hijo.signalCode !== null;
const pausa = () => new Promise((resolver) => setTimeout(resolver, PAUSA_MS));

afterEach(async () => {
  for (const hijo of vivos.splice(0)) {
    if (terminado(hijo)) continue;
    const cerrado = new Promise((resolver) => hijo.once("close", resolver));
    hijo.kill("SIGKILL");
    await cerrado;
  }
});

/** La clave de la URL, que no puede salir en ningún registro. */
const claveDe = (url: string) => new URL(url).password;

const URL_QUE_NO_VALE: ReadonlyArray<[string, () => string]> = [
  ["la de la app", () => urlDe("APP")],
  ["la del ingreso", () => urlDe("INGRESO")],
  ["la del migrador", () => urlDe("MIGRADOR")],
  ["la del superusuario", () => urlDe("ARRANQUE")],
  ["una sin nadie al otro lado", () => URL_SIN_NADIE],
];

const AGENTE = ["--import", "tsx", "src/agente/principal.ts"];

describe("proceso agente", () => {
  const conexionesDelAgente = async (): Promise<number> => {
    const [fila] = await arranque.$queryRaw<Array<{ n: number }>>`
      SELECT count(*)::int AS n FROM pg_stat_activity WHERE usename = 'vs010_agente' AND datname = current_database()`;
    return fila!.n;
  };

  test(
    "con su rol arranca, y con la conexión abierta SIGTERM lo apaga con código 0",
    async () => {
      const agente = lanzar(AGENTE, { DATABASE_URL: urlDe("AGENTE") });
      while (!agente.salida().includes('"agente arrancó"') && !terminado(agente.hijo)) await pausa();
      expect(await conexionesDelAgente()).toBeGreaterThan(0);

      agente.hijo.kill("SIGTERM");

      expect(await agente.fin).toEqual({ codigo: 0, senal: null });
      expect(agente.salida()).toContain('"agente apagado"');
    },
    PLAZO_DE_PROCESO_MS,
  );

  test(
    "purga lo vencido de avisos con su propia conexión, la que usa de verdad",
    async () => {
      const [vencida] = await arranque.$queryRawUnsafe<Array<{ id: string }>>(`INSERT INTO aviso_tope
        (numero_huella, clase, en) VALUES (${HUELLA("a")}, 'codigo', now() - interval '25 hours') RETURNING id::text AS id`);
      const queda = async (): Promise<boolean> =>
        (await arranque.$queryRaw<unknown[]>`SELECT 1 FROM aviso_tope WHERE id = ${vencida!.id}::uuid`).length > 0;
      const agente = lanzar(AGENTE, { DATABASE_URL: urlDe("AGENTE") });
      const fallo = (): boolean => agente.salida().includes("falló la purga de avisos");
      while ((await queda()) && !fallo() && !terminado(agente.hijo)) await pausa();

      expect(fallo()).toBe(false);
      expect(await queda()).toBe(false);
      agente.hijo.kill("SIGTERM");
      expect(await agente.fin).toEqual({ codigo: 0, senal: null });
    },
    PLAZO_DE_PROCESO_MS,
  );

  test.each([...URL_QUE_NO_VALE.slice(1), ["la de la app", () => urlDe("APP")] as const])(
    "con %s se niega, con código 1 y sin mostrar la clave",
    async (_caso, url) => {
      const agente = lanzar(AGENTE, { DATABASE_URL: url() });

      expect(await agente.fin).toEqual({ codigo: 1, senal: null });

      expect(agente.salida()).toContain("agente no pudo arrancar");
      expect(agente.salida()).toContain("vs010_agente");
      expect(agente.salida()).not.toContain('"agente arrancó"');
      expect(agente.salida()).not.toContain(claveDe(url()));
    },
    PLAZO_DE_PROCESO_MS,
  );
});

function puertoLibre(): Promise<number> {
  return new Promise((resolver, rechazar) => {
    const servidor = createServer();
    servidor.once("error", rechazar);
    servidor.listen(0, "127.0.0.1", () => {
      const { port } = servidor.address() as { port: number };
      servidor.close(() => resolver(port));
    });
  });
}

/** El código HTTP de /api/salud; null si nadie contesta. */
async function salud(puerto: number): Promise<number | null> {
  try {
    const respuesta = await fetch(`http://127.0.0.1:${puerto}/api/salud`, { signal: AbortSignal.timeout(MS_POR_SEGUNDO) });
    return respuesta.status;
  } catch {
    return null;
  }
}

type Servidor = (puerto: number) => { argumentos: string[]; env: Record<string, string> };

const SERVIDORES: ReadonlyArray<[string, Servidor]> = [
  [
    "next start",
    (puerto) => ({ argumentos: ["node_modules/next/dist/bin/next", "start", "-H", "127.0.0.1", "-p", `${puerto}`], env: {} }),
  ],
  ["standalone", (puerto) => ({ argumentos: [".next/standalone/server.js"], env: { HOSTNAME: "127.0.0.1", PORT: `${puerto}` } })],
];

describe("servidor web compilado", () => {
  beforeAll(() => {
    const build = spawnSync(process.execPath, ["node_modules/next/dist/bin/next", "build"], {
      cwd: RAIZ,
      env: entorno({}),
      encoding: "utf8",
      timeout: PLAZO_DE_BUILD_MS,
    });
    if (build.status !== 0) throw new Error(`next build salió con ${build.status}:\n${build.stdout}${build.stderr}`);
  }, PLAZO_DE_BUILD_MS);

  async function levantar(servidor: Servidor, env: Record<string, string>) {
    const puerto = await puertoLibre();
    const { argumentos, env: propio } = servidor(puerto);
    const web = lanzar(argumentos, { ...propio, ...env });
    const respuestas = new Set<number>();
    /** Sondea hasta que responda 200 o el proceso termine. */
    while (!terminado(web.hijo) && !respuestas.has(200)) {
      const codigo = await salud(puerto);
      if (codigo !== null) respuestas.add(codigo);
      await pausa();
    }
    return { ...web, respuestas };
  }

  describe.each(SERVIDORES)("%s", (_nombre, servidor) => {
    test(
      "con vs010_app atiende",
      async () => {
        const web = await levantar(servidor, { DATABASE_URL: urlDe("APP") });

        expect([...web.respuestas]).toContain(200);
      },
      PLAZO_DE_PROCESO_MS,
    );

    test.each([...URL_QUE_NO_VALE.slice(1), ["la del agente", () => urlDe("AGENTE")] as const, ["ninguna", () => ""] as const])(
      "con %s no atiende: termina con código 1",
      async (_caso, url) => {
        const web = await levantar(servidor, { DATABASE_URL: url() });

        expect(await web.fin).toEqual({ codigo: 1, senal: null });
        expect([...web.respuestas]).not.toContain(200);
        expect(web.salida()).toContain("La web no arranca");
        expect(web.salida()).toContain("vs010_app");
        if (url()) expect(web.salida()).not.toContain(claveDe(url()));
      },
      PLAZO_DE_PROCESO_MS,
    );
  });

  test.each(SERVIDORES)(
    "%s con una duración de sesión inválida no atiende: termina con código 1",
    async (_nombre, servidor) => {
      const web = await levantar(servidor, { DATABASE_URL: urlDe("APP"), VIGIA_SESION_VIDA_MIN: "481" });

      expect(await web.fin).toEqual({ codigo: 1, senal: null });
      expect([...web.respuestas]).not.toContain(200);
      expect(web.salida()).toContain("VIGIA_SESION_VIDA_MIN");
    },
    PLAZO_DE_PROCESO_MS,
  );

  // Solo standalone lo puede probar: con la señal puesta, `next start` busca la carpeta de la vitrina y muere antes.
  test(
    "en producción, VIGIA_VITRINA=1 no salta la comprobación",
    async () => {
      const standalone = SERVIDORES[1]![1];

      const web = await levantar(standalone, { DATABASE_URL: "", VIGIA_VITRINA: "1" });

      expect(await web.fin).toEqual({ codigo: 1, senal: null });
      expect([...web.respuestas]).not.toContain(200);
      expect(web.salida()).toContain("La web no arranca");
    },
    PLAZO_DE_PROCESO_MS,
  );
});
