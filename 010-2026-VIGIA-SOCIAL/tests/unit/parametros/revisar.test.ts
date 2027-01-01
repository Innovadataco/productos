/** La revisión de todas las claves de un cliente: cuáles tienen algo guardado que no vale y qué rige. Datos inventados. */
import { describe, expect, test } from "vitest";
import { revisarParametros } from "@/parametros/revisar";

type Fila = { readonly clave: string; readonly valor: unknown; readonly version: number };

function transaccion(filas: readonly Fila[]) {
  const deLaClave = (clave: string) => filas.filter((f) => f.clave === clave).toSorted((a, b) => b.version - a.version);
  const consultas: string[] = [];
  const tx = {
    $queryRaw: async (trozos: TemplateStringsArray) => {
      consultas.push(trozos.join("?"));
      return [...new Set(filas.map((f) => f.clave))].map((clave) => deLaClave(clave)[0]);
    },
    parametro: {
      findFirst: async ({ where }: { where: { clave: string } }) => deLaClave(where.clave)[0] ?? null,
      findMany: async ({ where, take }: { where: { clave: string; version: { lt: number } }; take: number }) =>
        deLaClave(where.clave).filter((f) => f.version < where.version.lt).slice(0, take),
    },
  };
  return { tx: tx as never, consultas };
}
const fila = (clave: string, valor: unknown, version = 1): Fila => ({ clave, valor, version });

describe("revisarParametros", () => {
  test("sin nada dañado no informa nada y hace una sola consulta", async () => {
    const { tx, consultas } = transaccion([fila("zona_horaria", "UTC"), fila("temas", ["las vías"])]);
    expect(await revisarParametros(tx, {})).toEqual([]);
    expect(consultas).toHaveLength(1);
  });

  test("dice la clave, la versión dañada y qué rige, sin el valor", async () => {
    const { tx } = transaccion([
      fila("zona_horaria", "UTC", 1), fila("zona_horaria", "valor-reconocible", 2),
      fila("alerta_autores", "valor-reconocible"),
      fila("intervalo_lectura_min", "valor-reconocible"),
      fila("retencion_clasificacion_dias", "valor-reconocible", 4),
    ]);
    const vistos = await revisarParametros(tx, { VIGIA_INTERVALO_LECTURA_MIN: "7" });
    expect(vistos).toEqual([
      { clave: "intervalo_lectura_min", version: 1, rige: "entorno" },
      { clave: "zona_horaria", version: 2, rige: "version_anterior" },
      { clave: "alerta_autores", version: 1, rige: "omision" },
      { clave: "retencion_clasificacion_dias", version: 4, rige: "maximo" },
    ]);
    expect(JSON.stringify(vistos)).not.toContain("reconocible");
  });

  test("la variable mala de la retención de la clasificación también se informa", async () => {
    const { tx } = transaccion([]);
    expect(await revisarParametros(tx, { VIGIA_RETENCION_CLASIFICACION_DIAS: "x" })).toEqual([
      { clave: "retencion_clasificacion_dias", version: null, rige: "maximo" },
    ]);
  });

  test("con la variable de reemplazo mala dice que no rige nada, sin tapar las demás", async () => {
    const { tx } = transaccion([fila("temas", "x"), fila("zona_horaria", 7)]);
    expect(await revisarParametros(tx, { VIGIA_TEMAS: "de otro" })).toEqual([
      { clave: "zona_horaria", version: 1, rige: "omision" },
      { clave: "temas", version: 1, rige: "nada" },
    ]);
  });

  test("no mira las claves de solo entorno ni las que no están en el catálogo", async () => {
    const { tx } = transaccion([fila("ciclo_x_dia", "x"), fila("no_existe", "x"), fila("toString", "x")]);
    expect(await revisarParametros(tx, {})).toEqual([]);
  });

  test("una falla de la base sale como error", async () => {
    const tx = { $queryRaw: async () => Promise.reject(new Error("sin base")) } as never;
    await expect(revisarParametros(tx, {})).rejects.toThrow("sin base");
  });
});
