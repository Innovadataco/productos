/** El horario de avisos: al menos 4 horas, dicho antes de llegar a la base. */
import { describe, expect, test } from "vitest";
import { ponerHorario } from "@/avisos/web";
import type { Transaccion } from "@/db/con-cliente";

function montar() {
  const guardados: unknown[][] = [];
  const tx = {
    $executeRaw: async (_partes: TemplateStringsArray, ...valores: unknown[]) => {
      guardados.push(valores);
      return 1;
    },
  } as unknown as Transaccion;
  return { tx, guardados };
}

describe("ponerHorario", () => {
  test.each([["06:00", "09:59"], ["06:00", "06:01"], ["20:01", "23:59"]])(
    "de %s a %s son menos de 4 horas y no se guarda", async (desde, hasta) => {
      const { tx, guardados } = montar();
      await expect(ponerHorario(tx, { desde, hasta })).rejects.toThrow("El horario debe ser de al menos 4 horas.");
      expect(guardados).toEqual([]);
    });

  test.each([["06:00", "10:00"], ["19:59", "23:59"]])("de %s a %s se guarda", async (desde, hasta) => {
    const { tx, guardados } = montar();
    await ponerHorario(tx, { desde, hasta });
    expect(guardados).toEqual([[desde, hasta]]);
  });

  test("quitarlo se guarda", async () => {
    const { tx, guardados } = montar();
    await ponerHorario(tx, null);
    expect(guardados).toEqual([[null, null]]);
  });

  test("una franja que cruza la medianoche no es válida", async () => {
    await expect(ponerHorario(montar().tx, { desde: "22:00", hasta: "06:00" })).rejects.toThrow("El horario no es válido.");
  });
});
