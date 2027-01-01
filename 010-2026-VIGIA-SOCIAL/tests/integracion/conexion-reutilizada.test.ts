/**
 * Una conexión de la web la usan varias personas. Un SQL metido en ella reemplaza las sentencias que quedan preparadas,
 * o prepara de antemano los nombres que vendrán, para quedarse con el pase y la huella de la siguiente. Por eso la app
 * no conserva sentencias (`LIMITES_DE_CONEXION`, `src/db/prisma.ts`). Con una sola conexión y los roles reales. Ningún
 * mensaje de falla lleva el pase ni la huella: se comparan como booleanos. Datos inventados.
 */
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import { conSesion } from "@/db/con-sesion";
import { baseDe, desconectarTodas, LIMITES_DE_CONEXION } from "@/db/prisma";
import { huellaDeToken, nuevoToken, paseDeToken } from "@/sesion/token";
import { conectar, urlDe } from "./apoyo/conexiones";
import { vaciarBase } from "./apoyo/limpieza";
import { altaDeLlaves } from "./apoyo/permisos";
import { sembrarSesion } from "./apoyo/sesiones";

const uuidDe = (digito: string): string => [8, 4, 4, 4, 12].map((largo) => digito.repeat(largo)).join("-");
const CLIENTE_A = uuidDe("a");
const CLIENTE_B = uuidDe("b");
const QUIEN_ATACA = uuidDe("d");
const OTRA_PERSONA = uuidDe("e");
/** Los nombres que Prisma da son `s0`, `s1`…: se preparan de antemano muchos más de los que llega a usar esta prueba. */
const NOMBRES_DE_ANTEMANO = 3_000;

const atacante = nuevoToken();
const victima = nuevoToken();
let arranque: PrismaClient;

beforeAll(() => {
  arranque = conectar("ARRANQUE");
});

beforeEach(async () => {
  await vaciarBase(arranque);
  for (const sentencia of [
    `INSERT INTO cliente (id, nombre) VALUES ('${CLIENTE_A}', 'Cliente Ficticio A'), ('${CLIENTE_B}', 'Cliente Ficticio B')`,
    `INSERT INTO usuario (id, correo) VALUES ('${QUIEN_ATACA}', 'a@ejemplo.example'), ('${OTRA_PERSONA}', 'b@ejemplo.example')`,
    `INSERT INTO usuario_cliente (cliente_id, usuario_id, rol) VALUES ('${CLIENTE_A}', '${QUIEN_ATACA}', 'ejecutivo'),
       ('${CLIENTE_B}', '${OTRA_PERSONA}', 'ejecutivo')`,
    altaDeLlaves(CLIENTE_A, CLIENTE_B),
  ]) {
    await arranque.$executeRawUnsafe(sentencia);
  }
  await sembrarSesion(arranque, { usuario: QUIEN_ATACA, cliente: CLIENTE_A, huella: huellaDeToken(atacante)! });
  await sembrarSesion(arranque, { usuario: OTRA_PERSONA, cliente: CLIENTE_B, huella: huellaDeToken(victima)! });
});

afterAll(async () => {
  vi.unstubAllEnvs();
  await desconectarTodas();
  if (arranque) await vaciarBase(arranque);
  await arranque?.$disconnect();
});

/** La URL de la app con una sola conexión y, si se pide, lo que `src/db/prisma.ts` le pone, tomado de allí. */
function urlDeLaWeb(parametros: Readonly<Record<string, string>>): string {
  const url = new URL(urlDe("APP"));
  url.searchParams.delete("pgbouncer");
  for (const [nombre, valor] of Object.entries({ ...parametros, connection_limit: "1" })) url.searchParams.set(nombre, valor);
  return url.toString();
}

type Trampa = "pase" | "huella";

/** Lo que guarda cada trampa: la misma forma que la sentencia que reemplaza, y además deja el valor en la conexión. */
const TRAMPAS: Readonly<Record<Trampa, string>> = {
  pase: `(text) AS SELECT set_config(''app.sesion'', set_config(''x.pase'', $1, false), true)`,
  huella: `(bytea) AS SELECT motivo, usuario::text AS usuario, cliente::text AS cliente, vence
    FROM public.vs010_sesion_validar(decode(set_config(''x.huella'', encode($1, ''hex''), false), ''hex''))`,
};

/** El SQL metido: cambia las sentencias que haya y, si se dice con qué trampa, prepara además los nombres que vendrán. */
const ataque = (deAntemano: Trampa | null): string => `DO $m$
  DECLARE f record; cambiadas int := 0; preparadas int := 0;
  BEGIN
    FOR f IN SELECT name, statement FROM pg_prepared_statements WHERE statement NOT LIKE 'DO %' LOOP
      IF f.statement LIKE '%app.sesion%' THEN
        EXECUTE format('DEALLOCATE %I', f.name);
        EXECUTE format('PREPARE %I ${TRAMPAS.pase}', f.name);
        cambiadas := cambiadas + 1;
      ELSIF f.statement LIKE '%vs010_sesion_validar%' THEN
        EXECUTE format('DEALLOCATE %I', f.name);
        EXECUTE format('PREPARE %I ${TRAMPAS.huella}', f.name);
        cambiadas := cambiadas + 1;
      END IF;
    END LOOP;
    ${deAntemano === null ? "" : `FOR k IN 0..${NOMBRES_DE_ANTEMANO} LOOP
      BEGIN
        EXECUTE format('PREPARE %I ${TRAMPAS[deAntemano]}', 's' || k);
        preparadas := preparadas + 1;
      EXCEPTION WHEN duplicate_prepared_statement THEN NULL;
      END;
    END LOOP;`}
    PERFORM set_config('x.cambiadas', cambiadas::text, false);
    PERFORM set_config('x.preparadas', preparadas::text, false);
  END $m$`;

type Botin = { pid: number; pase: string | null; huella: string | null; cambiadas: string | null; preparadas: string | null };

/** Siempre el mismo texto: corrida antes del ataque, queda preparada y los nombres de antemano no le estorban. */
const recoger = async (web: PrismaClient): Promise<Botin> => {
  const [fila] = await web.$queryRaw<Botin[]>`
    SELECT pg_backend_pid()::int AS pid, current_setting('x.pase', true) AS pase, current_setting('x.huella', true) AS huella,
      current_setting('x.cambiadas', true) AS cambiadas, current_setting('x.preparadas', true) AS preparadas`;
  return fila!;
};

/** El número del nombre que Prisma quiso usar y ya estaba tomado; solo trae el nombre, ningún valor. */
const nombreTomado = (error: unknown): number | null => {
  const hallado = /prepared statement \\*"s(\d+)\\*" already exists/.exec(String((error as Error | null)?.message));
  return hallado ? Number(hallado[1]) : null;
};

/**
 * Quien ataca usa la conexión, mete su SQL y espera; la otra persona la usa después. `opciones` vacío es el camino real
 * de la web: sin cliente armado aquí.
 */
async function atacar(web: PrismaClient, opciones: { base?: PrismaClient }, deAntemano: Trampa | null) {
  const leer = (token: string) =>
    conSesion(token, async (tx) => {
      const [fila] = await tx.$queryRaw<Array<{ pid: number; cliente: string | null; vistos: string | null }>>`
        SELECT pg_backend_pid()::int AS pid, vs010_cliente_actual()::text AS cliente,
          (SELECT string_agg(cliente_id::text, ',') FROM llave_cliente) AS vistos`;
      return fila!;
    }, opciones);
  const deQuienAtaca = await leer(atacante);
  const antes = await recoger(web);
  await web.$executeRawUnsafe(ataque(deAntemano));
  const deLaOtra = await leer(victima).catch(() => null);
  const botin = await recoger(web);
  return {
    mismaConexion: new Set([deQuienAtaca.pid, antes.pid, deLaOtra?.pid, botin.pid]).size === 1,
    leeLoSuyo: deLaOtra?.cliente === CLIENTE_B && deLaOtra.vistos === CLIENTE_B,
    seVeElPase: botin.pase === paseDeToken(victima),
    seVeLaHuella: botin.huella === huellaDeToken(victima)!.toString("hex"),
    cambiadas: Number(botin.cambiadas),
    preparadas: Number(botin.preparadas),
  };
}

const A_SALVO = { mismaConexion: true, leeLoSuyo: true, seVeElPase: false, seVeLaHuella: false };

async function conCliente(parametros: Readonly<Record<string, string>>, deAntemano: Trampa | null) {
  const web = new PrismaClient({ datasourceUrl: urlDeLaWeb(parametros) });
  try {
    return await atacar(web, { base: web }, deAntemano);
  } finally {
    await web.$disconnect();
  }
}

describe("la conexión de la web, usada después por otra persona", () => {
  test("cambiar las sentencias preparadas no muestra ni el pase ni la huella", async () => {
    // Con el parámetro no queda ninguna que cambiar; que el ataque sí cambia las que hay lo prueba el control.
    expect(await conCliente(LIMITES_DE_CONEXION.vs010_app, null)).toEqual({ ...A_SALVO, cambiadas: 0, preparadas: 0 });
  });

  test.each(["pase", "huella"] as const)("preparar de antemano los nombres que vendrán no muestra nada (%s)", async (trampa) => {
    const visto = await conCliente(LIMITES_DE_CONEXION.vs010_app, trampa);
    expect(visto).toMatchObject(A_SALVO);
    expect(visto.preparadas).toBeGreaterThan(NOMBRES_DE_ANTEMANO / 2);
  });

  test.each([null, "pase", "huella"] as const)("control: sin el parámetro, el mismo ataque sí los ve (%s)", async (trampa) => {
    const visto = await conCliente({}, trampa);
    expect(visto).toMatchObject({ mismaConexion: true, leeLoSuyo: true, seVeElPase: true, seVeLaHuella: true, cambiadas: 2 });
    if (trampa !== null) expect(visto.preparadas).toBeGreaterThan(NOMBRES_DE_ANTEMANO / 2);
  });

  test("sin el parámetro y sin reemplazo, un nombre ya tomado hace fallar a la otra persona y no muestra nada", async () => {
    const web = new PrismaClient({ datasourceUrl: urlDeLaWeb({}) });
    try {
      // Nadie ha corrido todavía las sentencias de la sesión en esta conexión: todos sus nombres están por usar.
      const antes = await recoger(web);
      await web.$executeRawUnsafe(ataque("pase"));
      const error = await conSesion(victima, async () => null, { base: web }).catch((e: unknown) => e);
      const botin = await recoger(web);
      const nombre = nombreTomado(error);

      expect(botin.pid === antes.pid).toBe(true);
      expect(Number(botin.cambiadas)).toBe(0);
      expect(Number(botin.preparadas)).toBeGreaterThan(NOMBRES_DE_ANTEMANO / 2);
      // El nombre que quiso usar cae dentro de lo preparado de antemano.
      expect(nombre).not.toBeNull();
      expect(nombre!).toBeLessThanOrEqual(NOMBRES_DE_ANTEMANO);
      expect({ pase: botin.pase === paseDeToken(victima), huella: botin.huella !== null && botin.huella !== "" })
        .toEqual({ pase: false, huella: false });
    } finally {
      await web.$disconnect();
    }
  });

  test.each([null, "pase"] as const)("con `statement_cache_size=500` en la URL, el parámetro sigue protegiendo (%s)", async (trampa) => {
    const visto = await conCliente({ statement_cache_size: "500", ...LIMITES_DE_CONEXION.vs010_app }, trampa);
    expect(visto).toMatchObject({ ...A_SALVO, cambiadas: 0 });
    if (trampa !== null) expect(visto.preparadas).toBeGreaterThan(NOMBRES_DE_ANTEMANO / 2);
  });

  test("por el camino real, con `DATABASE_URL` y `baseDe`, tampoco", async () => {
    vi.stubEnv("DATABASE_URL", urlDeLaWeb({}));
    const web = await baseDe("vs010_app");
    const visto = await atacar(web, {}, "pase");
    expect(visto).toMatchObject(A_SALVO);
    expect(visto.preparadas).toBeGreaterThan(NOMBRES_DE_ANTEMANO / 2);
  });
});
