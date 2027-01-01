/**
 * Emitir y evaluar no esperan a nadie: lo que otro tiene tomado se salta sin marcar nada, y sale en la pasada siguiente.
 * Cada fila se retiene desde otra transacción, como el superusuario. Datos inventados.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import {
  A, AJENA, apagar, B, conectarRoles, confirmar, contar, cruzar, destinos, DOBLE, DOBLE_EN_A, emitir, escribir, estado,
  evaluar, forzar, HUELLA, OTRA, otroCodigo, pedir, pedirYEmitir, type Quien, type Roles, sembrarAvisos, soltarRoles,
  vaciarAvisos,
} from "./apoyo/avisos";
import { conectar } from "./apoyo/conexiones";
import { numeroDePrueba } from "../apoyo/numeros";

const OTRA_EN_A: Quien = { cliente: A.id, usuario: OTRA };
const AJENA_EN_B: Quien = { cliente: B.id, usuario: AJENA };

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

/** Corre `mientras` con las filas de `sql` tomadas en otra transacción. Devuelve si tuvo que esperarlas. */
const conFilaTomada = (sql: string, mientras: () => Promise<unknown>) =>
  cruzar(
    (sostener) => retenedor.$transaction(async (tx) => {
      expect(await tx.$queryRawUnsafe<unknown[]>(sql), sql).not.toHaveLength(0);
      await sostener();
    }, { timeout: 15_000 }),
    mientras,
  );

const usuario = `SELECT 1 AS x FROM usuario WHERE id = '${DOBLE}' FOR NO KEY UPDATE`;
const cliente = `SELECT 1 AS x FROM cliente WHERE id = '${A.id}' FOR NO KEY UPDATE`;
const solicitudDe = (estadoDe: string) => `SELECT 1 AS x FROM aviso_solicitud
  WHERE cliente_id = '${A.id}' AND usuario_id = '${DOBLE}' AND estado = '${estadoDe}' FOR SHARE`;

describe("emitir", () => {
  test.each([
    ["la persona", usuario],
    ["el cliente (como con x:cambiar-cuenta en curso)", cliente],
    ["la solicitud", solicitudDe("pedida")],
  ])("con %s tomada no espera, no marca nada y sigue pedida; otro cliente sale", async (_caso, sql) => {
    await pedir(roles, DOBLE_EN_A, 12);
    await pedir(roles, AJENA_EN_B, 20);
    let [enA, enB]: unknown[] = [];
    expect(await conFilaTomada(sql, async () => {
      enA = await emitir(roles, A.id);
      enB = await emitir(roles, B.id);
    })).toBe(false);
    expect(enA).toEqual([]);
    expect(enB).toHaveLength(1);
    expect((await estado(roles, DOBLE_EN_A)).solicitud).toMatchObject({ estado: "pedida" });
    expect(await contar(roles.arranque, "aviso_tope", "clase = 'codigo'")).toBe(1);
    expect(await emitir(roles, A.id)).toHaveLength(1);
  });
});

describe("evaluar", () => {
  /** Cambiar de 13 a 12 en A, con una despedida del 12 en cada cliente: toca todas las filas. */
  async function cambioPendiente() {
    await confirmar(roles, DOBLE_EN_A, 13);
    await confirmar(roles, OTRA_EN_A, 12);
    await confirmar(roles, AJENA_EN_B, 12);
    await apagar(roles, OTRA_EN_A);
    await apagar(roles, AJENA_EN_B);
    const { solicitud, codigo } = await pedirYEmitir(roles, DOBLE_EN_A, 12);
    await escribir(roles, DOBLE_EN_A, solicitud, codigo!);
    const otra = await pedirYEmitir(roles, AJENA_EN_B, 20);
    await escribir(roles, AJENA_EN_B, otra.solicitud, otra.codigo!);
  }

  const sinTocar = async () => {
    expect(await destinos(roles, A.id)).toMatchObject([{ numero: numeroDePrueba(13) }]);
    expect(await contar(roles.arranque, "aviso_despedida")).toBe(2);
    expect(await contar(roles.arranque, "aviso_intento", `cliente_id = '${A.id}' AND evaluado_en IS NULL`)).toBe(1);
    expect((await estado(roles, DOBLE_EN_A)).solicitud).toMatchObject({ estado: "enviada", restantes: 5 });
  };

  test.each([
    ["la persona", usuario],
    ["el cliente (como con x:cambiar-cuenta en curso)", cliente],
    ["la solicitud", solicitudDe("enviada")],
    ["el intento", `SELECT 1 AS x FROM aviso_intento WHERE cliente_id = '${A.id}' AND evaluado_en IS NULL FOR SHARE`],
    ["su destino", `SELECT 1 AS x FROM aviso_destino WHERE cliente_id = '${A.id}' AND usuario_id = '${DOBLE}' FOR SHARE`],
    ["una despedida del número", `SELECT 1 AS x FROM aviso_despedida WHERE cliente_id = '${A.id}' FOR SHARE`],
    ["una despedida del número en otro cliente", `SELECT 1 AS x FROM aviso_despedida WHERE cliente_id = '${B.id}' FOR SHARE`],
  ])("con %s tomada no espera ni marca nada; otro cliente avanza y nada se pierde", async (_caso, sql) => {
    await cambioPendiente();
    let [enA, enB] = [-1, -1];
    expect(await conFilaTomada(sql, async () => {
      enA = await evaluar(roles, A.id);
      enB = await evaluar(roles, B.id);
    })).toBe(false);
    expect([enA, enB]).toEqual([0, 1]);
    expect(await destinos(roles, B.id)).toMatchObject([{ numero: numeroDePrueba(20) }]);
    await sinTocar();
    expect(await evaluar(roles, A.id)).toBe(1);
    expect(await destinos(roles, A.id)).toMatchObject([{ numero: numeroDePrueba(12) }]);
    // Quedan solo la del número anterior: las del confirmado se borran.
    expect(await contar(roles.arranque, "aviso_despedida")).toBe(1);
  });

  test("saltado un intento, los demás de esa persona esperan a la pasada siguiente; otra persona avanza", async () => {
    const { solicitud, codigo } = await pedirYEmitir(roles, DOBLE_EN_A, 12);
    await escribir(roles, DOBLE_EN_A, solicitud, otroCodigo(codigo));
    await escribir(roles, DOBLE_EN_A, solicitud, codigo!);
    const otra = await pedirYEmitir(roles, OTRA_EN_A, 14);
    await escribir(roles, OTRA_EN_A, otra.solicitud, otra.codigo!);
    const primero = `SELECT 1 AS x FROM aviso_intento WHERE usuario_id = '${DOBLE}' ORDER BY escrito_en LIMIT 1 FOR SHARE`;
    let evaluados = -1;
    expect(await conFilaTomada(primero, async () => (evaluados = await evaluar(roles, A.id)))).toBe(false);
    expect(evaluados).toBe(1);
    expect(await destinos(roles, A.id)).toMatchObject([{ usuarioId: OTRA }]);
    expect(await evaluar(roles, A.id)).toBe(2);
    expect(await destinos(roles, A.id)).toHaveLength(2);
  });

  test("los saltados no ocupan el lote de 200", async () => {
    const { solicitud } = await pedirYEmitir(roles, DOBLE_EN_A, 12);
    await forzar(roles.arranque, `INSERT INTO aviso_intento (id, cliente_id, usuario_id, solicitud_id, codigo_huella,
        escrito_en)
      SELECT gen_random_uuid(), '${A.id}', '${DOBLE}', '${solicitud}', ${HUELLA("c")}, now() - interval '1 minute'
      FROM generate_series(1, 200)`);
    const otra = await pedirYEmitir(roles, OTRA_EN_A, 14);
    await escribir(roles, OTRA_EN_A, otra.solicitud, otra.codigo!);
    expect(await conFilaTomada(solicitudDe("enviada"), async () => {
      expect(await evaluar(roles, A.id)).toBe(1);
    })).toBe(false);
    expect(await destinos(roles, A.id)).toMatchObject([{ usuarioId: OTRA }]);
  });
});
