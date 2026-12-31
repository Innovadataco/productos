/** Empezar de verdad y armar lo que X mandaría de vuelta. */
import { expect } from "vitest";
import { empezar } from "@/conexion-x/empezar";
import type { DepsWeb } from "@/conexion-x/deps";
import { CODIGO } from "./montaje";

export async function empezado(d: DepsWeb) {
  const r = await empezar(d);
  expect(r.estado).toBe("listo");
  const url = new URL(r.estado === "listo" ? r.url : "");
  const state = url.searchParams.get("state")!;
  const retorno = (cambios: string = `code=${CODIGO}`) => new URLSearchParams(`state=${state}&${cambios}`);
  return { url, state, retorno };
}
