/** El ciclo «avisar» contra la base, con el rol del agente: decide como «Ahora» y solo encola. Datos inventados. */
import type { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { crearTareaAvisar } from "@/agente/avisar";
import { purgarCola } from "@/avisos/pico";
import { tomarFilaDelCliente } from "@/comandos/x/candados";
import { crearRegistro } from "@/registro/log";
import { AGUA } from "../unit/ahora/apoyo";
import { AHORA, dejarListo, hace, ponerFuente, ponerJson, sembrarMencion } from "./apoyo/ahora";
import { conectar } from "./apoyo/conexiones";
import { CLIENTE_A, CLIENTE_B, comoAgente, sembrarClientes, USUARIO } from "./apoyo/gasto";
import { vaciarBase } from "./apoyo/limpieza";
import { ponerDanado } from "./apoyo/parametros";

let arranque: PrismaClient;
let agente: PrismaClient;

beforeAll(() => {
  arranque = conectar("ARRANQUE");
  agente = conectar("AGENTE", 4);
});
beforeEach(async () => {
  await sembrarClientes(arranque);
  await dejarListo(arranque, CLIENTE_A);
  await dejarListo(arranque, CLIENTE_B, "00000000-0000-4000-8000-0000000000b1");
});
afterAll(async () => {
  if (arranque) await vaciarBase(arranque);
  await Promise.all([arranque?.$disconnect(), agente?.$disconnect()]);
});

const ENTORNO = { VIGIA_ALERTA_AUTORES: "2", VIGIA_CICLO_X_DIA: "1" };

/** Con `sinDecidir`, la transacción que decide falla; la revisión de los ajustes y la purga corren. */
function montar(entorno: Record<string, string> = {}, sinDecidir = false) {
  const lineas: Array<Record<string, unknown>> = [];
  const tarea = crearTareaAvisar({
    clientes: async () => [CLIENTE_A, CLIENTE_B],
    enCliente: (cliente) => {
      const enBase = comoAgente(agente, cliente);
      return (trabajo) =>
        sinDecidir && trabajo !== purgarCola && trabajo.name !== "revisarAjustes"
          ? Promise.reject(new Error("decidir no puede"))
          : enBase(trabajo);
    },
    reloj: { ahora: () => AHORA, esperar: async () => {} },
    registro: crearRegistro({ nivel: "info", escribir: (l) => lineas.push(JSON.parse(l)) }),
    entorno: { ...ENTORNO, ...entorno },
  });
  return { vuelta: () => tarea(new AbortController().signal), lineas };
}

async function alertar(cliente: string): Promise<void> {
  for (const autor of ["1", "2"]) {
    await sembrarMencion(arranque, cliente, {
      en: hace(5), autor, estado: "clasificada", enContra: true, tema: AGUA, alta: false,
    });
  }
}
/** Sin menciones y con la lectura al día: calma. */
const calmar = async () => {
  await arranque.$executeRawUnsafe("DELETE FROM analisis_mencion");
  await arranque.$executeRawUnsafe("DELETE FROM publicacion");
};

const cola = async (cliente = CLIENTE_A) => {
  const [fila] = await arranque.$queryRawUnsafe<Array<{ avisos: number; abiertos: number }>>(`SELECT
    (SELECT count(*)::int FROM aviso_cola WHERE cliente_id = '${cliente}') AS avisos,
    (SELECT count(*)::int FROM aviso_pico WHERE cliente_id = '${cliente}' AND cerrado_en IS NULL) AS abiertos`);
  return fila!;
};
const pasar = async (minutos: number) => {
  await arranque.$executeRawUnsafe(`UPDATE aviso_pico SET abierto_en = abierto_en - make_interval(mins => ${minutos}),
    ultima_alerta_en = ultima_alerta_en - make_interval(mins => ${minutos})`);
};
const UNO = { avisos: 1, abiertos: 1 };

describe("el ciclo «avisar»", () => {
  test("una alerta encola un aviso, y ni otra vuelta ni un reinicio lo repiten", async () => {
    await alertar(CLIENTE_A);
    const m = montar();
    await m.vuelta();
    await m.vuelta();
    await montar().vuelta();
    expect(await cola()).toEqual(UNO);
    expect(await cola(CLIENTE_B)).toEqual({ avisos: 0, abiertos: 0 });
    expect(m.lineas).toEqual([expect.objectContaining({ ciclo: "avisar", cliente: CLIENTE_A, resultado: "abierto" })]);
    expect(JSON.stringify(m.lineas)).not.toContain(AGUA);
  });

  test("con ventana de 3 h, la calma de 61 minutos no cierra; la de 3 h sí", async () => {
    await alertar(CLIENTE_A);
    const m = montar({ VIGIA_ALERTA_VENTANA_MIN: "180" });
    await m.vuelta();
    await calmar();
    await pasar(61);
    await m.vuelta();
    expect(await cola()).toEqual(UNO);
    await pasar(120);
    await m.vuelta();
    expect(await cola()).toEqual({ avisos: 1, abiertos: 0 });
  });

  test("con ventana de 24 h, 7 h sin lectura no dan un segundo aviso", async () => {
    await alertar(CLIENTE_A);
    const m = montar({ VIGIA_ALERTA_VENTANA_MIN: "1440" });
    await m.vuelta();
    await arranque.$executeRawUnsafe("DELETE FROM lectura_fuente");
    await pasar(7 * 60);
    await m.vuelta();
    expect(await cola()).toEqual(UNO);
    await ponerFuente(arranque, CLIENTE_A, hace(1));
    await m.vuelta();
    expect(await cola()).toEqual(UNO);
  });

  test("un parámetro dañado no calla la alerta, y se anota una vez por hora sin el valor", async () => {
    await alertar(CLIENTE_A);
    await alertar(CLIENTE_B);
    await ponerDanado(arranque, CLIENTE_A, "intervalo_lectura_min", "texto-danado", USUARIO);
    const m = montar();
    await m.vuelta();
    await m.vuelta();
    expect(await cola(CLIENTE_B)).toEqual(UNO);
    expect(await cola()).toEqual(UNO);
    expect(m.lineas.filter((l) => l.msg === "un ajuste guardado no se puede leer")).toEqual([
      expect.objectContaining({ cliente: CLIENTE_A, clave: "intervalo_lectura_min", version: 1, rige: "omision" }),
    ]);
    expect(JSON.stringify(m.lineas)).not.toContain("texto-danado");
  });

  test("con la fila del cliente A retenida, B se atiende en la misma vuelta y A en la siguiente", async () => {
    await alertar(CLIENTE_A);
    await alertar(CLIENTE_B);
    const m = montar();
    await arranque.$transaction(async (tx) => {
      await tomarFilaDelCliente(tx, CLIENTE_A);
      const antes = Date.now();
      await m.vuelta();
      expect(Date.now() - antes).toBeLessThan(4_500);
      expect(await cola(CLIENTE_B)).toEqual(UNO);
      expect(await cola()).toEqual({ avisos: 0, abiertos: 0 });
    }, { timeout: 15_000 });
    expect(m.lineas).toContainEqual(expect.objectContaining({ msg: "falló un cliente al avisar", cliente: CLIENTE_A }));
    await m.vuelta();
    expect(await cola()).toEqual(UNO);
  }, 20_000);

  test("purga lo de más de 30 días, también si decidir falla", async () => {
    await arranque.$executeRawUnsafe(
      `INSERT INTO aviso_cola (cliente_id, tipo, en) VALUES ('${CLIENTE_A}', 'corte', now() - interval '31 days')`,
    );
    const m = montar({}, true);
    await m.vuelta();
    expect(m.lineas).toContainEqual(expect.objectContaining({ msg: "falló un cliente al avisar", cliente: CLIENTE_A }));
    expect(await cola()).toEqual({ avisos: 0, abiertos: 0 });
  });
});
