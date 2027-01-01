/** La purga de avisos: sin cliente activo ni llaves, sin esperar a nadie. Con el rol real del agente. Datos inventados. */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import { escribirCodigo, pedirCodigo } from "@/avisos/web";
import { purgarAvisos } from "@/db/con-cliente";
import {
  A, B, comoPersona, conectarRoles, confirmar, consultar, contar, contexto, cruzar, DOBLE, DOBLE_EN_A, escribir, forzar, HUELLA, llavero, OTRA,
  pedir, pedirYEmitir, type Roles, SOBRE, sembrarAvisos, soltarRoles, uuid, vaciarAvisos,
} from "./apoyo/avisos";
import { conectar, urlDe } from "./apoyo/conexiones";
import { numeroDePrueba, REGLA_DE_PRUEBA } from "../apoyo/numeros";

let roles: Roles;
const retenedor = conectar("ARRANQUE");

beforeAll(async () => {
  roles = conectarRoles();
  await sembrarAvisos(roles.arranque);
});
beforeEach(() => vaciarAvisos(roles.arranque));
afterAll(async () => {
  await retenedor.$disconnect();
  await soltarRoles(roles);
});

const purgar = () => purgarAvisos(roles.agente);
const hace = (cuanto: string) => `now() - interval '${cuanto}'`;

const solicitud = (n: number, estadoDe: string, pedidaHace: string, usuario: string = OTRA, emitidaHace?: string) => {
  const emitida = emitidaHace ? hace(emitidaHace) : "NULL";
  return `INSERT INTO aviso_solicitud (id, cliente_id, usuario_id, estado, pedida_en, emitida_en, vence_en)
    VALUES ('${uuid(n)}', '${A.id}', '${usuario}', '${estadoDe}', ${hace(pedidaHace)}, ${emitida},
      ${emitidaHace ? `${emitida} + interval '10 minutes'` : "NULL"})`;
};
const intento = (n: number, deSolicitud: number, escritoHace: string, usuario: string = OTRA) =>
  `INSERT INTO aviso_intento (id, cliente_id, usuario_id, solicitud_id, codigo_huella, escrito_en)
    VALUES ('${uuid(n)}', '${A.id}', '${usuario}', '${uuid(deSolicitud)}', ${HUELLA("c")}, ${hace(escritoHace)})`;
const despedida = (n: number, creadaHace: string) =>
  `INSERT INTO aviso_despedida (id, cliente_id, usuario_id, numero_sobre, llave_version, numero_huella, creada_en, vence_en)
    VALUES ('${uuid(n)}', '${A.id}', '${OTRA}', ${SOBRE}, 1, ${HUELLA("d")}, ${hace(creadaHace)},
      ${hace(creadaHace)} + interval '24 hours')`;
const tope = (n: number, cuandoHace: string) =>
  `INSERT INTO aviso_tope (id, numero_huella, clase, en) VALUES ('${uuid(n)}', ${HUELLA("a")}, 'codigo', ${hace(cuandoHace)})`;

const ids = async (tabla: string) =>
  (await roles.arranque.$queryRawUnsafe<Array<{ id: string }>>(`SELECT id::text AS id FROM ${tabla} ORDER BY id`))
    .map((f) => f.id);

describe("el número cargado y no aceptado dura 30 días", () => {
  test("a los 29 sigue; a los 31 se va", async () => {
    await forzar(roles.arranque, solicitud(1, "por_aceptar", "29 days"), solicitud(2, "por_aceptar", "31 days", DOBLE));
    expect(await purgar()).toBe(1);
    expect(await ids("aviso_solicitud")).toEqual([uuid(1)]);
  });

  test("un intento diario no lo mantiene vivo", async () => {
    await forzar(roles.arranque, solicitud(1, "por_aceptar", "31 days"),
      intento(2, 1, "1 minute"), intento(3, 1, "23 hours"), intento(4, 1, "3 days"));
    expect(await purgar()).toBe(4);
    expect(await contar(roles.arranque, "aviso_solicitud")).toBe(0);
    expect(await contar(roles.arranque, "aviso_intento")).toBe(0);
  });
});

describe("lo de más de 24 h", () => {
  test("borra despedidas vencidas, topes, intentos y solicitudes, y dice cuántas filas", async () => {
    await forzar(roles.arranque,
      despedida(10, "25 hours"), despedida(11, "1 hour"), tope(20, "25 hours"), tope(21, "1 hour"),
      // Vencida: se va con su intento, aunque sea reciente.
      solicitud(1, "anulada", "25 hours"), intento(2, 1, "1 minute"),
      // Emitida hace menos de 24 h: todavía cuenta; su intento viejo no.
      solicitud(3, "anulada", "25 hours", DOBLE, "23 hours"), intento(4, 3, "25 hours", DOBLE),
      intento(5, 3, "1 hour", DOBLE));
    expect(await purgar()).toBe(5);
    expect(await ids("aviso_despedida")).toEqual([uuid(11)]);
    expect(await ids("aviso_tope")).toEqual([uuid(21)]);
    expect(await ids("aviso_solicitud")).toEqual([uuid(3)]);
    expect(await ids("aviso_intento")).toEqual([uuid(5)]);
  });

  test("corre sin ningún cliente activo y con la llave del cliente dañada", async () => {
    await forzar(roles.arranque, despedida(10, "25 hours"), solicitud(1, "anulada", "25 hours"),
      "UPDATE cliente SET estado = 'baja', baja_en = now()", "UPDATE llave_cliente SET sobre = '{}'::jsonb");
    try {
      expect(await purgar()).toBe(2);
    } finally {
      await forzar(roles.arranque, "UPDATE cliente SET estado = 'activo', baja_en = NULL",
        "DELETE FROM llave_cliente");
      await sembrarLlaves();
    }
  });

  test("ya no la hace vs010_aviso_por_atender()", async () => {
    await forzar(roles.arranque, despedida(10, "25 hours"), tope(20, "25 hours"), solicitud(1, "anulada", "25 hours"));
    await roles.agente.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.cliente_id', ${B.id}::text, true)`;
      await tx.$queryRawUnsafe("SELECT solicitud::text FROM public.vs010_aviso_por_atender()");
    });
    for (const tabla of ["aviso_despedida", "aviso_tope", "aviso_solicitud"]) {
      expect(await contar(roles.arranque, tabla), tabla).toBe(1);
    }
  });
});

async function sembrarLlaves() {
  const { generarLlaveCliente } = await import("@/cifrado/llave-cliente");
  for (const c of [A, B]) {
    const { sobre, kidMaestra } = generarLlaveCliente(c.id, 1, llavero);
    await roles.arranque.$executeRaw`INSERT INTO llave_cliente (cliente_id, version, sobre, kid_maestra)
      VALUES (${c.id}::uuid, 1, ${JSON.stringify(sobre)}::jsonb, ${kidMaestra})`;
  }
}

describe("no espera a nadie: lo tomado se deja", () => {
  const conFilaTomada = (sql: string, mientras: () => Promise<unknown>) =>
    cruzar(
      (sostener) => retenedor.$transaction(async (tx) => {
        expect(await tx.$queryRawUnsafe<unknown[]>(sql), sql).not.toHaveLength(0);
        await sostener();
      }, { timeout: 15_000 }),
      mientras,
    );

  test.each([
    ["aviso_despedida", 10, [despedida(10, "25 hours"), despedida(12, "26 hours")]],
    ["aviso_tope", 20, [tope(20, "25 hours"), tope(22, "25 hours")]],
    ["aviso_solicitud", 1, [solicitud(1, "anulada", "25 hours"), solicitud(3, "anulada", "25 hours", DOBLE)]],
  ] as const)("una fila de %s", async (tabla, tomada, sembrado) => {
    await forzar(roles.arranque, ...sembrado);
    let borradas = -1;
    expect(await conFilaTomada(`SELECT 1 AS x FROM ${tabla} WHERE id = '${uuid(tomada)}' FOR SHARE`,
      async () => (borradas = await purgar()))).toBe(false);
    expect(borradas).toBe(1);
    expect(await ids(tabla)).toEqual([uuid(tomada)]);
    expect(await purgar()).toBe(1);
  });

  test("con un intento tomado (una baja a medias), su solicitud se deja", async () => {
    await forzar(roles.arranque, solicitud(1, "anulada", "25 hours"), intento(2, 1, "1 hour"), intento(3, 1, "1 hour"));
    let borradas = -1;
    expect(await conFilaTomada(`SELECT 1 AS x FROM aviso_intento WHERE id = '${uuid(2)}' FOR SHARE`,
      async () => (borradas = await purgar()))).toBe(false);
    expect(borradas).toBe(1);
    expect(await ids("aviso_intento")).toEqual([uuid(2)]);
    expect(await ids("aviso_solicitud")).toEqual([uuid(1)]);
    expect(await purgar()).toBe(2);
  });

  test("con la web escribiendo un intento sobre una vencida, se deja", async () => {
    const pedida = await pedirYEmitir(roles, DOBLE_EN_A, 12);
    await forzar(roles.arranque, `UPDATE aviso_solicitud SET pedida_en = now() - interval '25 hours',
      emitida_en = now() - interval '25 hours', vence_en = now() - interval '25 hours' + interval '10 minutes'`);
    const espero = await cruzar(
      (sostener) => comoPersona(roles, DOBLE_EN_A, async (tx) => {
        await escribirCodigo(tx, contexto(DOBLE_EN_A), llavero, pedida.solicitud, "000000");
        await sostener();
      }),
      purgar,
    );
    expect(espero).toBe(false);
    expect(await contar(roles.arranque, "aviso_solicitud")).toBe(1);
    await purgar();
    expect(await contar(roles.arranque, "aviso_solicitud")).toBe(0);
    await expect(escribir(roles, DOBLE_EN_A, pedida.solicitud, "000000")).rejects.toThrow();
  });
});

describe("pedir otro código no alarga los 30 días", () => {
  // También las deja pedidas un minuto antes: si el reloj de la base retrocede, la siguiente debe seguir siendo la última.
  const desde = (cuanto: string) =>
    forzar(roles.arranque, `UPDATE aviso_solicitud SET numero_desde = ${hace(cuanto)}, pedida_en = pedida_en - interval '1 minute'`);
  const dias = async () => {
    const [fila] = await consultar<{ dias: number }>(roles.arranque, `SELECT extract(day FROM now() - numero_desde)::int AS dias
      FROM aviso_solicitud ORDER BY pedida_en DESC LIMIT 1`);
    return fila!.dias;
  };

  test("el número copiado conserva su fecha; a los 30 días hay que escribirlo otra vez", async () => {
    await pedir(roles, DOBLE_EN_A, 12);
    await desde("29 days");
    await pedir(roles, DOBLE_EN_A, null);
    expect(await dias()).toBe(29);
    await desde("31 days");
    await expect(pedir(roles, DOBLE_EN_A, null)).rejects.toThrow(/aviso_sin_numero/);
    await pedir(roles, DOBLE_EN_A, 12);
    expect(await dias()).toBe(0);
  });

  test("el ya confirmado empieza de nuevo", async () => {
    await confirmar(roles, DOBLE_EN_A, 12);
    await desde("31 days");
    await pedir(roles, DOBLE_EN_A, null);
    expect(await dias()).toBe(0);
  });
});

test("con un atraso grande va por lotes y termina, sin pasarse del plazo", async () => {
  await forzar(roles.arranque,
    `INSERT INTO aviso_tope (numero_huella, clase, en)
      SELECT ${HUELLA("a")}, 'codigo', ${hace("25 hours")} FROM generate_series(1, 5001)`,
    `INSERT INTO aviso_despedida (cliente_id, usuario_id, numero_sobre, llave_version, numero_huella, creada_en, vence_en)
      SELECT '${A.id}', '${OTRA}', ${SOBRE}, 1, ${HUELLA("d")}, ${hace("25 hours")}, ${hace("1 hour")}
      FROM generate_series(1, 5001)`,
    `INSERT INTO aviso_solicitud (id, cliente_id, usuario_id, estado, pedida_en)
      SELECT gen_random_uuid(), '${A.id}', '${OTRA}', 'anulada', ${hace("25 hours")} FROM generate_series(1, 5000)`,
    `INSERT INTO aviso_intento (id, cliente_id, usuario_id, solicitud_id, codigo_huella, escrito_en)
      SELECT gen_random_uuid(), s.cliente_id, s.usuario_id, s.id, ${HUELLA("c")}, ${hace("1 hour")}
      FROM aviso_solicitud s, generate_series(1, 6)`);
  await purgar();
  expect(await contar(roles.arranque, "aviso_tope")).toBe(1);
  expect(await contar(roles.arranque, "aviso_despedida")).toBe(1);
  expect(await contar(roles.arranque, "aviso_intento")).toBe(25_000);
  for (let pasada = 0; pasada < 8; pasada += 1) await purgar();
  expect(await contar(roles.arranque, "aviso_intento")).toBe(0);
  expect(await contar(roles.arranque, "aviso_solicitud")).toBe(0);
}, 60_000);

test("con la web pidiendo un código a medias, la purga no la espera", async () => {
  await forzar(roles.arranque, despedida(10, "25 hours"));
  const espero = await cruzar(
    (sostener) => comoPersona(roles, DOBLE_EN_A, async (tx) => {
      await pedirCodigo(tx, contexto(DOBLE_EN_A), llavero, numeroDePrueba(12), REGLA_DE_PRUEBA);
      await sostener();
    }),
    purgar,
  );
  expect(espero).toBe(false);
});

/** Como la llama el agente: sin pasarle la base, con la conexión de su entorno. */
describe("la purga por omisión", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });
  const porOmision = async (url: string): Promise<number> => {
    vi.stubEnv("DATABASE_URL", url);
    vi.resetModules();
    const { purgarAvisos: purgarConSuBase } = await import("@/db/con-cliente");
    const { baseDe } = await import("@/db/prisma");
    try {
      return await purgarConSuBase();
    } finally {
      await baseDe("vs010_agente").then((db) => db.$disconnect(), () => {});
    }
  };

  test("con la conexión del agente borra lo vencido", async () => {
    await forzar(roles.arranque, tope(20, "25 hours"), tope(21, "1 hour"));
    expect(await porOmision(urlDe("AGENTE"))).toBe(1);
    expect(await ids("aviso_tope")).toEqual([uuid(21)]);
  });

  test("con la de la web no borra nada, y lo dice", async () => {
    await forzar(roles.arranque, tope(20, "25 hours"));
    await expect(porOmision(urlDe("APP"))).rejects.toThrow(/vs010_agente/);
    expect(await ids("aviso_tope")).toEqual([uuid(20)]);
  });
});
