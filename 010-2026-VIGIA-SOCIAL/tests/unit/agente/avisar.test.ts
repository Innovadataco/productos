/** Lo que el ciclo «avisar» anota cuando algo falla. La transacción es fingida: no toca la base. */
import { describe, expect, test } from "vitest";
import { crearTareaAvisar } from "@/agente/avisar";
import { purgarCola } from "@/avisos/pico";
import type { EnTransaccion } from "@/gasto/transaccion";
import { crearRegistro } from "@/registro/log";

const CLIENTE = "00000000-0000-4000-8000-00000000000a";

function montar(fallan: { decidir: boolean; purgar: boolean }) {
  const lineas: Array<Record<string, unknown>> = [];
  let minutos = 0;
  const hechas: string[] = [];
  const enCliente = (() => async (trabajo: unknown) => {
    const que = trabajo === purgarCola ? "purgar" : "decidir";
    hechas.push(que);
    if (fallan[que]) throw new RangeError("dato que no se anota");
    return que === "purgar" ? 0 : "nada";
  }) as unknown as (cliente: string) => EnTransaccion;
  const tarea = crearTareaAvisar({
    clientes: async () => [CLIENTE],
    enCliente,
    reloj: { ahora: () => new Date(minutos * 60_000), esperar: async () => {} },
    registro: crearRegistro({ nivel: "info", escribir: (l) => lineas.push(JSON.parse(l)) }),
    entorno: {},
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
    expect(m.hechas).toEqual(["decidir", "purgar"]);
    expect(m.dichas()).toEqual([AL_AVISAR]);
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
    trabajo === purgarCola ? 0 : trabajo(tx)) as unknown as (cliente: string) => EnTransaccion;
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
