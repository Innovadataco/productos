/** Si contar falla se borra igual, y el primer error queda anotado aunque el borrado de respaldo también falle. */
import { expect, test, vi } from "vitest";
import { crearAlmacenQueEncola } from "@/analisis/almacen-que-encola";
import type { Registro } from "@/registro/log";

class FalloAlContar extends Error {}
class FalloDeRespaldo extends Error {}

test("anota el error original antes de intentar el borrado de respaldo", async () => {
  const error = vi.fn();
  let veces = 0;
  const almacen = crearAlmacenQueEncola({
    clienteId: "cliente-inventado",
    ahora: () => new Date(0),
    zona: "America/Bogota",
    registro: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error } as unknown as Registro,
    enTransaccion: async () => {
      throw ++veces === 1 ? new FalloAlContar("texto ajeno") : new FalloDeRespaldo("otro");
    },
  });
  await expect(almacen.borrarVencido(10)).rejects.toThrow(FalloDeRespaldo);
  expect(error).toHaveBeenCalledWith("no se pudo contar lo que se borra", {
    cliente: "cliente-inventado", error: "FalloAlContar",
  });
  expect(JSON.stringify(error.mock.calls)).not.toContain("texto ajeno");
});
