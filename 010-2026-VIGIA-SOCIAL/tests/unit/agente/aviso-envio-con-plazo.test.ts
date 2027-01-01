/** El plazo lo pone el ciclo, y de un error del canal solo queda su clase. */
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { Canal, Respuesta } from "@/agente/aviso-envio/canal";
import { enviarConPlazo, PLAZO_DEL_CANAL_MS } from "@/agente/aviso-envio/con-plazo";
import { numeroDePrueba } from "../../apoyo/numeros";

const MENSAJE = { numero: numeroDePrueba(7), texto: "Su código de Vigía es 123456." };
const canalDe = (enviar: Canal["enviar"]): Canal => ({ nombre: "simulado", enviar });

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

const montar = () => {
  const registrado: Array<[string, Record<string, string>]> = [];
  const opciones = {
    registrar: (evento: string, datos: Record<string, string>) => void registrado.push([evento, datos]),
    datos: { cliente: "c", envio: "e" },
  };
  return { registrado, opciones };
};

test("devuelve lo del canal y no deja ningún temporizador", async () => {
  const { opciones, registrado } = montar();
  const respuesta: Respuesta = { tipo: "no_salio", definitivo: true };
  await expect(enviarConPlazo(canalDe(async () => respuesta), MENSAJE, opciones)).resolves.toEqual(respuesta);
  expect(vi.getTimerCount()).toBe(0);
  expect(registrado).toEqual([]);
});

test("un canal que ignora la señal cumple a los 10 s y es «no se sabe»", async () => {
  const { opciones } = montar();
  let senal: AbortSignal | undefined;
  const fin = vi.fn();
  void enviarConPlazo(canalDe((_, s) => ((senal = s), new Promise<never>(() => {}))), MENSAJE, opciones).then(fin);
  await vi.advanceTimersByTimeAsync(PLAZO_DEL_CANAL_MS - 1);
  expect(fin).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  expect(PLAZO_DEL_CANAL_MS).toBe(10_000);
  expect(fin).toHaveBeenCalledWith({ tipo: "no_se_sabe" });
  expect(senal?.aborted).toBe(true);
  expect(vi.getTimerCount()).toBe(0);
});

class FalloDelProveedor extends Error {
  readonly code = "999000000007";
}

test.each([
  ["rechaza", async () => Promise.reject(new FalloDelProveedor(`${MENSAJE.numero}: ${MENSAJE.texto}`))],
  ["lanza sin promesa", () => { throw new FalloDelProveedor(`${MENSAJE.numero}: ${MENSAJE.texto}`); }],
] as const)("un canal que %s es «no se sabe» y solo se anota la clase", async (_, enviar) => {
  const { opciones, registrado } = montar();
  await expect(enviarConPlazo(canalDe(enviar as Canal["enviar"]), MENSAJE, opciones)).resolves
    .toEqual({ tipo: "no_se_sabe" });
  expect(registrado).toEqual([["aviso_canal_fallo", { cliente: "c", envio: "e", error: "FalloDelProveedor" }]]);
  expect(vi.getTimerCount()).toBe(0);
});
