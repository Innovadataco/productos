/** Lo que el ciclo «avisar» anota cuando algo falla. La transacción es fingida: no toca la base. */
import { describe, expect, test } from "vitest";
import { crearTareaAvisar } from "@/agente/avisar";
import { purgarCola } from "@/avisos/pico";
import type { EnTransaccion } from "@/gasto/transaccion";
import { crearRegistro } from "@/registro/log";

const CLIENTE = "00000000-0000-4000-8000-00000000000a";

const txDeRevision = (filas: readonly { clave: string }[]) => ({
  $queryRaw: async () => filas,
  parametro: {
    findFirst: async ({ where }: { where: { clave: string } }) => filas.find((f) => f.clave === where.clave) ?? null,
    findMany: async () => [],
  },
});

interface Montaje {
  readonly decidir: boolean;
  readonly purgar: boolean;
  readonly revisar?: boolean;
  readonly filas?: readonly { clave: string; valor: unknown; version: number }[];
  readonly entorno?: Record<string, string>;
}

function montar(fallan: Montaje) {
  const lineas: Array<Record<string, unknown>> = [];
  let minutos = 0;
  const hechas: string[] = [];
  const enCliente = (() => async (trabajo: (tx: unknown) => unknown) => {
    const otro = trabajo.name === "revisarAjustes" ? "revisar" : "decidir";
    const que = trabajo === purgarCola ? "purgar" : otro;
    hechas.push(que);
    if (fallan[que]) throw new RangeError("dato que no se anota");
    if (que === "revisar") return trabajo(txDeRevision(fallan.filas ?? []));
    return que === "purgar" ? 0 : "nada";
  }) as unknown as (cliente: string) => EnTransaccion;
  const tarea = crearTareaAvisar({
    clientes: async () => [CLIENTE],
    enCliente,
    reloj: { ahora: () => new Date(minutos * 60_000), esperar: async () => {} },
    registro: crearRegistro({ nivel: "info", escribir: (l) => lineas.push(JSON.parse(l)) }),
    entorno: fallan.entorno ?? {},
  });
  const vuelta = async (pasan = 0) => {
    minutos += pasan;
    await tarea(new AbortController().signal);
  };
  return { vuelta, hechas, dichas: () => lineas.map((l) => l.msg), lineas };
}

const AL_AVISAR = "falló un cliente al avisar";
const AL_PURGAR = "falló un cliente al purgar sus avisos";

describe("lo que anota «avisar» cuando falla", () => {
  test("si fallan decidir y purgar, se dicen los dos, cada uno una vez por hora", async () => {
    const m = montar({ decidir: true, purgar: true });
    await m.vuelta();
    await m.vuelta(1);
    expect(m.dichas()).toEqual([AL_AVISAR, AL_PURGAR]);
    await m.vuelta(60);
    expect(m.dichas()).toEqual([AL_AVISAR, AL_PURGAR, AL_AVISAR, AL_PURGAR]);
    expect(JSON.stringify(m.lineas)).not.toContain("dato que no se anota");
  });

  test("un fallo al purgar no se dice como fallo al avisar", async () => {
    const m = montar({ decidir: false, purgar: true });
    await m.vuelta();
    expect(m.dichas()).toEqual([AL_PURGAR]);
  });

  test("que decidir falle no impide purgar", async () => {
    const m = montar({ decidir: true, purgar: false });
    await m.vuelta();
    expect(m.hechas).toEqual(["revisar", "decidir", "purgar"]);
    expect(m.dichas()).toEqual([AL_AVISAR]);
  });
});

const AJUSTE_ILEGIBLE = "un ajuste guardado no se puede leer";

describe("el registro de un ajuste que no se puede leer", () => {
  const filas = [{ clave: "zona_horaria", valor: "valor-reconocible", version: 3 }];

  test("dice la clave, la versión y qué rige, sin el valor, una vez por hora y antes de tomar el turno", async () => {
    const m = montar({ decidir: false, purgar: false, filas });
    await m.vuelta();
    await m.vuelta(1);
    expect(m.lineas).toEqual([
      expect.objectContaining({
        nivel: "warn", msg: AJUSTE_ILEGIBLE, ciclo: "avisar", cliente: CLIENTE, clave: "zona_horaria", version: 3, rige: "omision",
      }),
    ]);
    expect(m.hechas.slice(0, 2)).toEqual(["revisar", "decidir"]);
    expect(JSON.stringify(m.lineas)).not.toContain("reconocible");
    await m.vuelta(60);
    expect(m.dichas()).toEqual([AJUSTE_ILEGIBLE, AJUSTE_ILEGIBLE]);
  });

  test("que revisar falle no impide decidir ni purgar", async () => {
    const m = montar({ decidir: false, purgar: false, revisar: true });
    await m.vuelta();
    expect(m.hechas).toEqual(["revisar", "decidir", "purgar"]);
    expect(m.dichas()).toEqual(["falló un cliente al revisar sus ajustes"]);
    expect(JSON.stringify(m.lineas)).not.toContain("dato que no se anota");
  });
});

describe("con una variable mal puesta", () => {
  test("no atiende a nadie y lo dice cada hora con su nombre, sin el valor", async () => {
    const m = montar({ decidir: false, purgar: false, entorno: { VIGIA_ZONA_HORARIA: "Marte/Olimpo" } });
    await m.vuelta();
    await m.vuelta(1);
    expect(m.dichas()).toEqual(["ciclo apagado"]);
    await m.vuelta(60);
    expect(m.dichas()).toEqual(["ciclo apagado", "ciclo apagado"]);
    expect(m.lineas[0]).toMatchObject({ ciclo: "avisar", motivo: expect.stringContaining("VIGIA_ZONA_HORARIA") });
    expect(m.hechas).toEqual([]);
    expect(JSON.stringify(m.lineas)).not.toContain("Marte");
  });
});

test("sin turno sobre el cliente no se lee ni se anota nada", async () => {
  const consultas: string[] = [];
  const tx = {
    $queryRaw: async (trozos: TemplateStringsArray) => {
      consultas.push(trozos.join("?").trim());
      return [{ hay: false }];
    },
  };
  const lineas: string[] = [];
  const enCliente = (() => async (trabajo: (t: unknown) => Promise<unknown>) =>
    trabajo.name === "revisarAjustes" ? [] : trabajo === purgarCola ? 0 : trabajo(tx)) as unknown as (cliente: string) => EnTransaccion;
  const tarea = crearTareaAvisar({
    clientes: async () => [CLIENTE],
    enCliente,
    reloj: { ahora: () => new Date(0), esperar: async () => {} },
    registro: crearRegistro({ nivel: "info", escribir: (l) => lineas.push(l) }),
    entorno: {},
  });
  await tarea(new AbortController().signal);
  expect(consultas).toEqual(["SELECT public.vs010_aviso_turno() AS hay"]);
  expect(lineas).toEqual([]);
});
