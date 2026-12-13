/**
 * Las salidas crudas que dio un modelo local (qwen2.5:14b) con el prompt REGLAS v4 y los de DIARIO y ESCENARIOS, sobre los
 * casos inventados del arnés (`casosDelArnes()`, semilla fija). Solo llevan ids y prosa: ningún dato real. Son la evidencia con la
 * que se midió el frente B (6 de 15 REGLAS válidas). `tests/fixtures/ia/reglas-sujeto/salidas-v4.ficticio.json`.
 */
import { readFileSync } from "node:fs";
import { casosDelArnes } from "@/ia/evaluacion/casos";
import type { PaqueteHechos } from "@/ia/contrato";

interface SalidaGuardada {
  readonly estado: "PUBLICADO" | "RECHAZADO";
  readonly motivos: readonly string[];
  readonly salidaCruda: string;
}

const GUARDADAS: Readonly<Record<string, SalidaGuardada>> = JSON.parse(
  readFileSync(new URL("../../../../fixtures/ia/reglas-sujeto/salidas-v4.ficticio.json", import.meta.url), "utf8"),
) as Readonly<Record<string, SalidaGuardada>>;

export const salidaV4 = (caso: string): SalidaGuardada => GUARDADAS[caso] as SalidaGuardada;

export function paqueteDelCaso(caso: string): PaqueteHechos {
  const hallado = casosDelArnes().find((c) => c.id === caso);
  if (hallado === undefined) throw new Error("La prueba pide un caso que el arnés no tiene.");
  return hallado.paquete;
}

export const idsDe = (tipo: "DIARIO" | "REGLAS" | "ESCENARIOS"): readonly string[] => Object.keys(GUARDADAS).filter((id) => id.startsWith(`${tipo}-`)).sort();
