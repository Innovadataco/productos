/** R20 y R21 · encolar por diferencia, quitar lo olvidado y contar lo que se borra sin analizar. */
import type { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import { crearAlmacenQueEncola } from "@/analisis/almacen-que-encola";
import { pasarATotales, vencer } from "@/analisis/barrido";
import { pedirCandado } from "@/analisis/candado";
import { encolar, encolarVencidas, quitarOlvidadas } from "@/analisis/encolar";
import type { Transaccion } from "@/db/con-cliente";
import type { Registro } from "@/registro/log";
import {
  CLASIFICADA, estadosDeAnalisis, hayQuienEspera, filaDeAnalisis, PENDIENTE, sembrarAnalisis, sembrarPublicacion,
} from "./apoyo/analisis";
import { conectar } from "./apoyo/conexiones";
import { CLIENTE_A, CLIENTE_B, comoAgente, sembrarClientes } from "./apoyo/gasto";
import { vaciarBase } from "./apoyo/limpieza";
import { conPermisoDeOlvidar } from "./apoyo/olvidar";

const ZONA = "America/Bogota";
const AHORA = new Date("2030-01-01T13:00:00Z");
/** El segundo exacto en que vencen las sembradas. */
const VENCE = new Date(PENDIENTE.vence_en as string);

let arranque: PrismaClient;
let agente: PrismaClient;

beforeAll(() => {
  arranque = conectar("ARRANQUE");
  agente = conectar("AGENTE", 3);
});
beforeEach(async () => {
  await sembrarClientes(arranque);
  for (const cliente of [CLIENTE_A, CLIENTE_B]) {
    await arranque.$executeRawUnsafe(
      `INSERT INTO llave_cliente (cliente_id, version, sobre, kid_maestra) VALUES ('${cliente}', 1, '{}', 'ficticia')`,
    );
  }
});
afterAll(async () => {
  if (arranque) await vaciarBase(arranque);
  await Promise.all([arranque?.$disconnect(), agente?.$disconnect()]);
});

const enA = <T>(fn: (tx: Transaccion) => Promise<T>) => comoAgente(agente, CLIENTE_A)(fn);
const encolarEn = (ahora = AHORA, maximo = 10) => enA((tx) => encolar(tx, { ahora, maximo }));
const publicaciones = async () =>
  (await arranque.$queryRaw<Array<{ n: number }>>`SELECT count(*)::int AS n FROM publicacion`)[0]!.n;

describe("encolar", () => {
  test("cada mención entra una vez, con sus horas; lo propio, lo vencido y lo del otro cliente no", async () => {
    const id = await sembrarPublicacion(arranque, CLIENTE_A, { xId: "1" });
    await sembrarPublicacion(arranque, CLIENTE_A, { xId: "2", origen: "propia" });
    await sembrarPublicacion(arranque, CLIENTE_A, {
      xId: "3", creadaEn: "2029-12-28T00:00:00Z", leidaEn: "2029-12-28T01:00:00Z", venceEn: AHORA.toISOString(),
    });
    await sembrarPublicacion(arranque, CLIENTE_B, { xId: "4" });
    expect([await encolarEn(), await encolarEn()]).toEqual([1, 0]);
    const [fila] = await arranque.$queryRaw<Array<{ id: string }>>`SELECT id::text AS id FROM analisis_mencion`;
    expect(await filaDeAnalisis(arranque, fila!.id)).toMatchObject({
      cliente_id: CLIENTE_A, publicacion_id: id, estado: "pendiente", fallos_propios: 0,
      creada_en: "2030-01-01T12:34:56.789+00:00", leida_en: "2030-01-01T12:40:11+00:00", vence_en: "2030-01-04T12:40:11+00:00",
    });
  });

  test("con más de las que caben, primero las nuevas", async () => {
    const vieja = await sembrarPublicacion(arranque, CLIENTE_A, { xId: "1", creadaEn: "2030-01-01T10:00:00Z" });
    const nueva = await sembrarPublicacion(arranque, CLIENTE_A, { xId: "2", creadaEn: "2030-01-01T12:00:00Z" });
    expect(await encolarEn(AHORA, 1)).toBe(1);
    expect(await estadosDeAnalisis(arranque, CLIENTE_A)).toEqual([[nueva, "pendiente"]]);
    await encolarEn(AHORA, 1);
    expect(await estadosDeAnalisis(arranque, CLIENTE_A)).toEqual([[vieja, "pendiente"], [nueva, "pendiente"]]);
  });
});

describe("quitar lo olvidado", () => {
  const quitar = (ahora = AHORA) => enA((tx) => quitarOlvidadas(tx, { ahora, maximo: 10 }));

  const olvidar = (xId: string) =>
    conPermisoDeOlvidar(arranque, CLIENTE_A)((tx) =>
      tx.$executeRawUnsafe(`SELECT vs010_olvidar_publicacion('${xId}', sha256('${xId}'::bytea), 'solicitud')`));
  const totales = () => arranque.$queryRaw<unknown[]>`SELECT 1 FROM analisis_total_dia`;

  test("olvidar borra el análisis en el momento: aunque venza antes de la pasada, no queda ni suma", async () => {
    await sembrarPublicacion(arranque, CLIENTE_A, { xId: "900" });
    const queda = await sembrarPublicacion(arranque, CLIENTE_A, { xId: "901" });
    await encolarEn();
    const ajena = await sembrarAnalisis(arranque, CLIENTE_B, CLASIFICADA);
    await olvidar("900");
    expect(await estadosDeAnalisis(arranque, CLIENTE_A)).toEqual([[queda, "pendiente"]]);
    await arranque.$executeRawUnsafe("DELETE FROM publicacion WHERE x_id = '901'");
    await enA((tx) => vencer(tx, { ahora: VENCE, zona: ZONA, maximo: 10 }));
    await enA((tx) => pasarATotales(tx, { ahora: new Date("2031-01-01T00:00:00Z"), dias: 90, zona: ZONA, maximo: 10 }));
    // La única suma es la de la que no se olvidó.
    expect(await totales()).toHaveLength(1);
    expect(await filaDeAnalisis(arranque, ajena)).not.toBeNull();
  });

  test("olvidar espera a quien esté escribiendo el análisis", async () => {
    await sembrarPublicacion(arranque, CLIENTE_A, { xId: "900" });
    let olvido: Promise<unknown> | undefined;
    await enA(async (tx) => {
      await pedirCandado(tx);
      olvido = olvidar("900");
      while (!(await hayQuienEspera(arranque))) await new Promise((r) => setTimeout(r, 20));
      await encolar(tx, { ahora: AHORA, maximo: 10 });
    });
    await olvido;
    expect(await estadosDeAnalisis(arranque, CLIENTE_A)).toEqual([]);
  });

  test("la red: una publicación que se fue sin avisar y no había vencido se lleva su análisis", async () => {
    await sembrarPublicacion(arranque, CLIENTE_A, { xId: "900" });
    const queda = await sembrarPublicacion(arranque, CLIENTE_A, { xId: "901" });
    await encolarEn();
    const clasificada = await sembrarAnalisis(arranque, CLIENTE_B, CLASIFICADA);
    expect(await quitar()).toBe(0);
    await arranque.$executeRawUnsafe("DELETE FROM publicacion WHERE x_id = '900'");
    expect(await quitar()).toBe(1);
    expect(await estadosDeAnalisis(arranque, CLIENTE_A)).toEqual([[queda, "pendiente"]]);
    expect(await filaDeAnalisis(arranque, clasificada)).not.toBeNull();
  });

  test("lo que ya venció no es un olvido: le toca a `vencer`", async () => {
    await sembrarAnalisis(arranque, CLIENTE_A);
    expect(await quitar(VENCE)).toBe(0);
    expect(await quitar(new Date(VENCE.getTime() - 1))).toBe(1);
  });
});

describe("cortar el vínculo", () => {
  const cortar = (maximo: number) => enA(async (tx) => (await vencer(tx, { ahora: VENCE, zona: ZONA, maximo })).cortadas);

  test("mientras la publicación siga guardada no se corta: se contaría dos veces", async () => {
    await sembrarPublicacion(arranque, CLIENTE_A, { xId: "1" });
    await encolarEn();
    expect(await cortar(10)).toBe(0);
    expect(await estadosDeAnalisis(arranque, CLIENTE_A)).toMatchObject([[expect.any(String), "pendiente"]]);
  });

  test("corta como mucho lo pedido en cada pasada", async () => {
    for (let i = 0; i < 5; i += 1) await sembrarAnalisis(arranque, CLIENTE_A);
    expect([await cortar(2), await cortar(2), await cortar(2), await cortar(2)]).toEqual([2, 2, 1, 0]);
  });
});

describe("el almacén que cuenta antes de borrar", () => {
  const error = vi.fn();
  const registro = { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error } as unknown as Registro;
  beforeEach(() => error.mockClear());
  // La base solo deja borrar lo que venció por su propio reloj: aquí todo es de 2020.
  const VENCIO = "2020-01-04T12:00:00Z";
  const vieja = (xId: string, creadaEn = "2020-01-01T11:20:00Z") =>
    sembrarPublicacion(arranque, CLIENTE_A, { xId, creadaEn, leidaEn: "2020-01-01T12:00:00Z", venceEn: VENCIO });
  const almacen = () =>
    crearAlmacenQueEncola({
      clienteId: CLIENTE_A, enTransaccion: comoAgente(agente, CLIENTE_A), ahora: () => new Date(VENCIO), zona: ZONA, registro,
    });

  test("una que nunca entró a la cola cuenta como vencida, y una clasificada conserva su etiqueta", async () => {
    const clasificada = await vieja("1", "2020-01-01T09:10:00Z");
    await sembrarAnalisis(arranque, CLIENTE_A, {
      ...CLASIFICADA, publicacion_id: clasificada, creada_en: "2020-01-01T09:10:00Z", vence_en: VENCIO,
    });
    await vieja("2");
    expect(await almacen().borrarVencido(10)).toMatchObject({ menciones: 2 });
    expect(await publicaciones()).toBe(0);
    expect(await estadosDeAnalisis(arranque, CLIENTE_A)).toEqual([
      ["sin vínculo", "clasificada"], ["sin vínculo", "vencida"],
    ]);
  });

  test("por lotes, cada una se cuenta una sola vez aunque venzan todas a la vez", async () => {
    for (let i = 1; i <= 7; i += 1) await vieja(String(i));
    const a = almacen();
    const lotes = [await a.borrarVencido(3), await a.borrarVencido(3), await a.borrarVencido(3)];
    expect(lotes.map((l) => l.menciones)).toEqual([3, 3, 1]);
    expect(await estadosDeAnalisis(arranque, CLIENTE_A)).toEqual(Array.from({ length: 7 }, () => ["sin vínculo", "vencida"]));
  });

  test("las que vencen a la vez entran todas: el borrado puede llevarse cualquiera", async () => {
    for (let i = 1; i <= 4; i += 1) await vieja(String(i));
    expect(await enA((tx) => encolarVencidas(tx, { ahora: new Date(VENCIO), maximo: 1 }))).toBe(4);
  });

  test("con el análisis retenido, el segundo lote ya no espera: borra sin contar", async () => {
    for (let i = 1; i <= 3; i += 1) await vieja(String(i));
    const a = almacen();
    const tardo: number[] = [];
    await arranque.$transaction(async (tx) => {
      await tx.$executeRawUnsafe(`SELECT pg_advisory_xact_lock(hashtextextended('vs010:analisis:${CLIENTE_A}', 0))`);
      for (const quedan of [2, 1]) {
        const empezo = performance.now();
        expect(await a.borrarVencido(quedan)).toMatchObject({ menciones: quedan });
        tardo.push(performance.now() - empezo);
      }
    }, { timeout: 15_000 });
    expect(tardo[0]).toBeGreaterThan(1_500);
    expect(tardo[1]).toBeLessThan(1_500);
  });

  test("si no se puede contar, se borra igual y se dice", async () => {
    await vieja("1");
    await arranque.$executeRawUnsafe("ALTER TABLE analisis_mencion ADD CONSTRAINT nadie CHECK (estado = 'nadie') NOT VALID");
    try {
      expect(await almacen().borrarVencido(10)).toMatchObject({ menciones: 1 });
    } finally {
      await arranque.$executeRawUnsafe("ALTER TABLE analisis_mencion DROP CONSTRAINT nadie");
    }
    expect(await publicaciones()).toBe(0);
    expect(error).toHaveBeenCalledWith("se borró lo vencido sin contarlo", expect.any(Object));
    expect(JSON.stringify(error.mock.calls)).not.toContain("Y3Q=");
  });

  test("sin nada vencido no toca la cola", async () => {
    await sembrarPublicacion(arranque, CLIENTE_A, { xId: "1", venceEn: "2030-01-05T00:00:00Z" });
    expect(await almacen().borrarVencido(10)).toMatchObject({ menciones: 0 });
    expect(await estadosDeAnalisis(arranque, CLIENTE_A)).toEqual([]);
  });
});
