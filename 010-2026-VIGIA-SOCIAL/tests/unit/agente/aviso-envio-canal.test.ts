/** El canal: hoy solo el simulado, y solo en desarrollo. */
import { expect, test, vi } from "vitest";
import { canalDesde } from "@/agente/aviso-envio/canal";
import { numeroDePrueba } from "../../apoyo/numeros";

const DESARROLLO = { VIGIA_AVISO_CANAL: "simulado", VIGIA_ENTORNO: "desarrollo" };

test("el simulado dice «enviado» sin abrir red ni escribir el número o el texto", async () => {
  const red = vi.spyOn(globalThis, "fetch");
  const salida = vi.spyOn(process.stdout, "write");
  const error = vi.spyOn(process.stderr, "write");
  const canal = canalDesde(DESARROLLO);
  expect(canal.nombre).toBe("simulado");
  await expect(canal.enviar({ numero: numeroDePrueba(1), texto: "texto inventado" }, new AbortController().signal))
    .resolves.toEqual({ tipo: "enviado" });
  expect(red).not.toHaveBeenCalled();
  expect(salida).not.toHaveBeenCalled();
  expect(error).not.toHaveBeenCalled();
  vi.restoreAllMocks();
});

test.each<[string, Record<string, string>, string]>([
  ["sin canal", { VIGIA_ENTORNO: "desarrollo" }, "Falta VIGIA_AVISO_CANAL"],
  ["con el canal vacío", { VIGIA_AVISO_CANAL: "", VIGIA_ENTORNO: "desarrollo" }, "Falta VIGIA_AVISO_CANAL"],
  ["con otro canal", { VIGIA_AVISO_CANAL: "valor-reconocible", VIGIA_ENTORNO: "desarrollo" }, "VIGIA_AVISO_CANAL"],
  ["simulado sin entorno", { VIGIA_AVISO_CANAL: "simulado" }, "VIGIA_ENTORNO=desarrollo"],
  ["simulado en producción", { VIGIA_AVISO_CANAL: "simulado", VIGIA_ENTORNO: "produccion" }, "VIGIA_ENTORNO=desarrollo"],
])("%s no hay canal y se dice cuál falta, sin repetir el valor", (_, entorno, dice) => {
  expect(() => canalDesde(entorno)).toThrow(dice);
  expect(() => canalDesde(entorno)).not.toThrow("reconocible");
});
