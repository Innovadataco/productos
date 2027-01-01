/**
 * Un pico, un aviso: la regla vive en la base. Las horas las pone ella, así que para «que pase el tiempo» se mueven las
 * guardadas. Datos inventados.
 */
import type { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { anotarNivel, purgarCola, type NivelAnotado } from "@/avisos/pico";
import { bajaEnTransaccion } from "@/comandos/baja";
import { conClienteDeAgente, type Transaccion } from "@/db/con-cliente";
import { hayQuienEspera } from "./apoyo/analisis";
import { conectar } from "./apoyo/conexiones";
import { CLIENTE_A, CLIENTE_B, sembrarClientes, USUARIO } from "./apoyo/gasto";
import { vaciarBase } from "./apoyo/limpieza";
import { intentar, pasarARol, sinDejarRastro } from "./apoyo/transacciones";
import { conCliente } from "./apoyo/web";

let arranque: PrismaClient;
let agente: PrismaClient;
let otro: PrismaClient;
let app: PrismaClient;
let migrador: PrismaClient;

beforeAll(() => {
  arranque = conectar("ARRANQUE");
  agente = conectar("AGENTE", 1);
  otro = conectar("AGENTE", 1);
  app = conectar("APP", 1);
  migrador = conectar("MIGRADOR", 1);
});
beforeEach(() => sembrarClientes(arranque));
afterAll(async () => {
  if (arranque) await vaciarBase(arranque);
  await Promise.all([arranque, agente, otro, app, migrador].map((db) => db?.$disconnect()));
});

const REGLA = { calmaMin: 60, cierreMin: 360 };
type Nivel = "alerta" | "calma" | null;

const anotar = (nivel: Nivel, regla: Partial<typeof REGLA> = {}, cliente = CLIENTE_A) =>
  conClienteDeAgente(cliente, (tx) => anotarNivel(tx, { nivel, ...REGLA, ...regla }), agente);
const purgar = (cliente = CLIENTE_A) => conClienteDeAgente(cliente, purgarCola, agente);

interface Fila {
  readonly picos: number;
  readonly abiertos: number;
  readonly alertas: number;
  readonly cortes: number;
}
const contar = async (cliente = CLIENTE_A): Promise<Fila> => {
  const [fila] = await arranque.$queryRawUnsafe<Fila[]>(`SELECT
    (SELECT count(*)::int FROM aviso_pico WHERE cliente_id = '${cliente}') AS picos,
    (SELECT count(*)::int FROM aviso_pico WHERE cliente_id = '${cliente}' AND cerrado_en IS NULL) AS abiertos,
    (SELECT count(*)::int FROM aviso_cola WHERE cliente_id = '${cliente}' AND tipo = 'alerta') AS alertas,
    (SELECT count(*)::int FROM aviso_cola WHERE cliente_id = '${cliente}' AND tipo = 'corte') AS cortes`);
  return fila!;
};
const filas = (picos: number, abiertos: number, alertas: number, cortes = 0): Fila => ({ picos, abiertos, alertas, cortes });

/** Como si todo lo guardado hubiera pasado hace tantos minutos más; con un número negativo, en el futuro. */
async function pasar(minutos: number, cliente = CLIENTE_A): Promise<void> {
  const antes = `- make_interval(mins => ${minutos})`;
  await arranque.$executeRawUnsafe(`UPDATE aviso_pico SET abierto_en = abierto_en ${antes},
    ultima_alerta_en = ultima_alerta_en ${antes}, cerrado_en = cerrado_en ${antes} WHERE cliente_id = '${cliente}'`);
  await arranque.$executeRawUnsafe(`UPDATE aviso_cola SET en = en ${antes} WHERE cliente_id = '${cliente}'`);
}

describe("un pico, un aviso", () => {
  test("la alerta repetida no encola otro, tampoco tras reiniciar", async () => {
    expect(await anotar("alerta")).toBe("abierto");
    expect(await anotar("alerta")).toBe("sigue");
    expect(await anotar("alerta")).toBe("sigue");
    expect(await contar()).toEqual(filas(1, 1, 1));
    const [fila] = await arranque.$queryRaw<Array<{ enlazado: boolean }>>`
      SELECT c.pico_id = p.id AS enlazado FROM aviso_cola c JOIN aviso_pico p ON p.cliente_id = c.cliente_id`;
    expect(fila).toEqual({ enlazado: true });
  });

  test("sin pico, la calma y el «no sé» no hacen nada", async () => {
    expect(await anotar("calma")).toBe("nada");
    expect(await anotar(null)).toBe("nada");
    expect(await contar()).toEqual(filas(0, 0, 0));
  });

  test("10-9-10: la calma corta no cierra; tras la hora de calma cierra y otra alerta avisa", async () => {
    await anotar("alerta");
    await pasar(59);
    expect(await anotar("calma")).toBe("nada");
    expect(await anotar("alerta")).toBe("sigue");
    await pasar(60);
    expect(await anotar("calma")).toBe("cerrado");
    expect(await anotar("alerta")).toBe("abierto");
    expect(await contar()).toEqual(filas(2, 1, 2));
  });

  test("sin saber: a las 5 h 59 sigue abierto; a las 6 h cierra, y la siguiente alerta avisa", async () => {
    await anotar("alerta");
    await pasar(359);
    expect(await anotar(null)).toBe("nada");
    await pasar(1);
    expect(await anotar(null)).toBe("cerrado");
    expect(await anotar("alerta")).toBe("abierto");
    expect(await contar()).toEqual(filas(2, 1, 2));
  });

  test("a las 6 h, con la alerta en la misma vuelta, cierra y abre otro", async () => {
    await anotar("alerta");
    await pasar(360);
    expect(await anotar("alerta")).toBe("abierto");
    expect(await contar()).toEqual(filas(2, 1, 2));
  });

  test("con ventana de 24 h, 7 h sin lectura no dan un segundo aviso por el mismo pico", async () => {
    const ventana = { calmaMin: 1_440, cierreMin: 1_440 };
    await anotar("alerta", ventana);
    await pasar(7 * 60);
    expect(await anotar(null, ventana)).toBe("nada");
    expect(await anotar("alerta", ventana)).toBe("sigue");
    expect(await contar()).toEqual(filas(1, 1, 1));
  });
});

describe("un reloj que saltó", () => {
  test.each<[string, Nivel, NivelAnotado]>([
    ["una alerta", "alerta", "abierto"], ["la calma", "calma", "cerrado"], ["el «no sé»", null, "cerrado"],
  ])("última alerta y apertura en el futuro: %s no se traba y el siguiente avisa", async (_caso, nivel, hecho) => {
    await anotar("alerta");
    await pasar(-120);
    expect(await anotar(nivel)).toBe(hecho);
    await anotar("alerta");
    expect(await contar()).toEqual(filas(2, 1, 2));
  });

  test("hasta 5 minutos adelante se tolera: no duplica, y la última alerta no retrocede", async () => {
    await anotar("alerta");
    await pasar(-4);
    const hora = () => arranque.$queryRaw<unknown[]>`SELECT ultima_alerta_en FROM aviso_pico`;
    const antes = await hora();
    expect(await anotar("alerta")).toBe("sigue");
    expect(await hora()).toEqual(antes);
    expect(await contar()).toEqual(filas(1, 1, 1));
  });
});

async function esperarUnBloqueo(): Promise<void> {
  const limite = Date.now() + 3_000;
  while (!(await hayQuienEspera(arranque))) {
    if (Date.now() > limite) throw new Error("nadie llegó a esperar");
    await new Promise((seguir) => setTimeout(seguir, 20));
  }
}

/** La segunda llamada espera a que la primera confirme: dos conexiones de verdad. */
async function aLaVez(): Promise<[NivelAnotado, NivelAnotado]> {
  let segunda: Promise<NivelAnotado> | undefined;
  const primera = await conClienteDeAgente(CLIENTE_A, async (tx) => {
    const hecho = await anotarNivel(tx, { nivel: "alerta", ...REGLA });
    segunda = conClienteDeAgente(CLIENTE_A, (t) => anotarNivel(t, { nivel: "alerta", ...REGLA }), otro);
    await esperarUnBloqueo();
    return hecho;
  }, agente);
  return [primera, await segunda!];
}

describe("dos agentes a la vez", () => {
  test("sin pico abierto, uno lo abre y el otro no repite el aviso", async () => {
    expect(await aLaVez()).toEqual(["abierto", "sigue"]);
    expect(await contar()).toEqual(filas(1, 1, 1));
  });

  test("con el pico vencido, uno lo cambia y el otro no repite el aviso", async () => {
    await anotar("alerta");
    await pasar(360);
    expect(await aLaVez()).toEqual(["abierto", "sigue"]);
    expect(await contar()).toEqual(filas(2, 1, 2));
  });
});

describe("cada cliente lo suyo", () => {
  test("la alerta y la calma de uno no tocan las del otro", async () => {
    await anotar("alerta");
    expect(await anotar("alerta", {}, CLIENTE_B)).toBe("abierto");
    await pasar(60);
    expect(await anotar("calma")).toBe("cerrado");
    expect(await contar(CLIENTE_B)).toEqual(filas(1, 1, 1));
  });

  test("un cliente que no está activo o no existe no deja nada", async () => {
    await arranque.$executeRawUnsafe(`UPDATE cliente SET estado = 'baja', baja_en = now() WHERE id = '${CLIENTE_B}'`);
    expect(await anotar("alerta", {}, CLIENTE_B)).toBe("nada");
    expect(await anotar("alerta", {}, "00000000-0000-4000-8000-0000000000ee")).toBe("nada");
    expect(await contar(CLIENTE_B)).toEqual(filas(0, 0, 0));
  });

  test.each([
    ["'otra', 60, 360"], ["'alerta', NULL, 360"], ["'alerta', 60, NULL"], ["'alerta', 59, 360"], ["'alerta', 60, 1441"],
    ["NULL, 1441, 360"], ["NULL, 60, 59"],
  ])("con los argumentos (%s) falla sin decir datos", async (argumentos) => {
    const llamada = conClienteDeAgente(CLIENTE_A, (tx) =>
      tx.$queryRawUnsafe(`SELECT vs010_aviso_pico_anotar(${argumentos})`), agente);
    await expect(llamada).rejects.toThrow(/vs010: argumentos de aviso no válidos/);
  });
});

const corte = (cliente: string) => `INSERT INTO aviso_cola (cliente_id, tipo) VALUES ('${cliente}', 'corte')`;

describe("la purga a los 30 días", () => {
  const DIA = 24 * 60;

  test("borra lo cerrado y los cortes viejos, nunca el pico abierto, y solo de su cliente", async () => {
    for (const cliente of [CLIENTE_A, CLIENTE_B]) {
      await anotar("alerta", {}, cliente);
      await pasar(60, cliente);
      await anotar("calma", {}, cliente);
      await anotar("alerta", {}, cliente);
      await arranque.$executeRawUnsafe(corte(cliente));
      await pasar(31 * DIA, cliente);
    }
    // El pico cerrado, su aviso y el corte.
    expect(await purgar()).toBe(3);
    expect(await contar()).toEqual(filas(1, 1, 1));
    expect(await contar(CLIENTE_B)).toEqual(filas(2, 1, 2, 1));
  });

  test("a los 29 días no borra nada", async () => {
    await anotar("alerta");
    await pasar(60);
    await anotar("calma");
    await arranque.$executeRawUnsafe(corte(CLIENTE_A));
    await pasar(29 * DIA);
    expect(await purgar()).toBe(0);
    expect(await contar()).toEqual(filas(1, 0, 1, 1));
  });

  test("un pico cerrado hace poco se queda, aunque su aviso ya sea viejo", async () => {
    await anotar("alerta");
    await pasar(31 * DIA);
    await anotar(null);
    expect(await purgar()).toBe(1);
    expect(await contar()).toEqual(filas(1, 0, 0));
  });
});

const SIN_PERMISO = /42501|permission denied/;

describe("permisos", () => {
  const TABLAS = [
    "SELECT * FROM aviso_pico", "SELECT * FROM aviso_cola", corte(CLIENTE_A), "UPDATE aviso_pico SET cerrado_en = now()",
    "DELETE FROM aviso_cola", "DELETE FROM aviso_pico",
  ];
  const FUNCIONES = ["SELECT vs010_aviso_pico_anotar('alerta', 60, 360)", "SELECT vs010_aviso_cola_purgar()"];

  test.each([
    ["vs010_app", [...TABLAS, ...FUNCIONES]], ["vs010_agente", TABLAS], ["vs010_ingreso", [...TABLAS, ...FUNCIONES]],
  ] as const)("%s no puede", async (rol, sentencias) => {
    await sinDejarRastro(arranque, [], async (tx) => {
      await pasarARol(tx, rol, { cliente: CLIENTE_A, usuario: USUARIO });
      for (const sql of sentencias) expect((await intentar(tx, sql)).error, sql).toMatch(SIN_PERMISO);
    });
  });

  test("la web, por su conexión de verdad, tampoco ejecuta", async () => {
    await expect(conCliente(CLIENTE_A, USUARIO, (tx) => anotarNivel(tx, { nivel: "alerta", ...REGLA }), app))
      .rejects.toThrow(SIN_PERMISO);
  });
});

test("con su pico retenido, la llamada se rinde sola en vez de esperar a la transacción", async () => {
  await anotar("alerta");
  await arranque.$transaction(async (tx) => {
    await tx.$executeRawUnsafe(`SELECT 1 FROM aviso_pico WHERE cliente_id = '${CLIENTE_A}' FOR UPDATE`);
    await expect(anotar("alerta")).rejects.toThrow(/55P03/);
  }, { timeout: 10_000 });
}, 15_000);

describe("la baja del cliente", () => {
  beforeEach(async () => {
    for (const cliente of [CLIENTE_A, CLIENTE_B]) {
      await arranque.$executeRawUnsafe(
        `INSERT INTO llave_cliente (cliente_id, version, sobre, kid_maestra) VALUES ('${cliente}', 1, '{}', 'ficticia')`,
      );
    }
  });
  const baja = (tx: Transaccion) => bajaEnTransaccion(tx, CLIENTE_A);

  test("borra sus picos y su cola; el vecino, intacto", async () => {
    await anotar("alerta");
    await arranque.$executeRawUnsafe(corte(CLIENTE_A));
    await anotar("alerta", {}, CLIENTE_B);
    await migrador.$transaction(baja);
    expect(await contar()).toEqual(filas(0, 0, 0));
    expect(await contar(CLIENTE_B)).toEqual(filas(1, 1, 1));
  });

  test("fuera de READ COMMITTED no se da, aunque no hubiera otro disparador que lo impida", async () => {
    const baja = arranque.$transaction(async (tx) => {
      // Los demás también lo exigen: se apagan aquí, y la transacción se deshace entera.
      const otros = await tx.$queryRawUnsafe<Array<{ nombre: string }>>(`SELECT tgname AS nombre FROM pg_trigger
        WHERE tgrelid = 'cliente'::regclass AND NOT tgisinternal AND tgname <> 'cliente_baja_pico_aviso'`);
      for (const { nombre } of otros) await tx.$executeRawUnsafe(`ALTER TABLE cliente DISABLE TRIGGER "${nombre}"`);
      await tx.$executeRawUnsafe(`UPDATE cliente SET estado = 'baja' WHERE id = '${CLIENTE_A}'`);
      throw new Error("la baja pasó");
    }, { isolationLevel: "RepeatableRead" });
    await expect(baja).rejects.toThrow(/READ COMMITTED: en otro nivel podría no ver un aviso/);
  });

  test.each([
    ["aviso_cola", () => corte(CLIENTE_A)],
    ["aviso_pico", () => `INSERT INTO aviso_pico (cliente_id, abierto_en, ultima_alerta_en)
      VALUES ('${CLIENTE_A}', now(), now())`],
  ])("si algo queda en %s, no se confirma", async (tabla, sembrar) => {
    await arranque.$executeRawUnsafe(sembrar());
    const antes = await contar();
    // Un borrado que no borra, como cuando falta una política.
    await arranque.$executeRawUnsafe(
      "CREATE OR REPLACE FUNCTION freno_de_prueba() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RETURN NULL; END $$");
    await arranque.$executeRawUnsafe(
      `CREATE TRIGGER a_freno_de_prueba BEFORE DELETE ON ${tabla} FOR EACH ROW EXECUTE FUNCTION freno_de_prueba()`);
    try {
      await expect(migrador.$transaction(baja)).rejects.toThrow(/quedaron avisos sin borrar/);
      expect(await contar()).toEqual(antes);
    } finally {
      await arranque.$executeRawUnsafe(`DROP TRIGGER a_freno_de_prueba ON ${tabla}`);
      await arranque.$executeRawUnsafe("DROP FUNCTION freno_de_prueba()");
    }
  });

  test("con la alerta a medio anotar, espera y borra también eso", async () => {
    let dada: Promise<unknown> | undefined;
    await conClienteDeAgente(CLIENTE_A, async (tx) => {
      await anotarNivel(tx, { nivel: "alerta", ...REGLA });
      dada = migrador.$transaction(baja);
      await esperarUnBloqueo();
    }, agente);
    await dada;
    expect(await contar()).toEqual(filas(0, 0, 0));
  });

  test("con la baja a medias, la alerta espera y no deja nada", async () => {
    let anotado: Promise<NivelAnotado> | undefined;
    await migrador.$transaction(async (tx) => {
      await baja(tx);
      anotado = anotar("alerta");
      await esperarUnBloqueo();
    });
    expect(await anotado).toBe("nada");
    expect(await contar()).toEqual(filas(0, 0, 0));
  });
});
