/** El adelanto solo: un pedido que esperaba turno no sale si mientras tanto se detuvo. */
import { expect, test, vi } from "vitest";
import { Adelanto, type Pedido } from "@/pantallas/entrada/adelanto";

test("un pedido encadenado no sale después de detener()", async () => {
  let contestar!: (r: Pedido) => void;
  const solicitar = vi.fn(() => new Promise<Pedido>((si) => (contestar = si)));
  const adelanto = new Adelanto({
    solicitar,
    puede: () => true,
    reloj: { ahora: () => 0, programar: () => () => undefined },
    visible: () => true,
    alNoServir: () => undefined,
    alCambiar: () => undefined,
  });
  void adelanto.atender("registro");
  const encadenado = adelanto.atender("entrada");
  const primero = contestar;

  adelanto.detener();
  primero({ ok: true, estado: "listo", opciones: {} });
  await encadenado;

  expect(solicitar).toHaveBeenCalledTimes(1);
});
