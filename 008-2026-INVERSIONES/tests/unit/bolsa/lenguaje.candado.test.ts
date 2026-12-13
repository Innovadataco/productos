// Candado de lenguaje del reloj de la bolsa: ningún texto ni el fuente da consejo ni juicio. Barre un año cada 15
// minutos con un calendario ficticio, con y sin sincronía vencida, y lee el fuente de src/bolsa y del componente.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { estadoBolsa } from "@/bolsa/estado-bolsa";
import { textosReloj } from "@/bolsa/textos-reloj";
import { hallarProhibidas, SRC } from "../analisis/candados";
import { prohibidasEn } from "../operar/informe/lenguaje";
import { CALENDARIO_2027, cot } from "./ayudas";

const QUINCE_MIN = 15 * 60_000;
const INICIO = cot(2027, 1, 1, 0, 0).getTime();
const FIN = cot(2028, 1, 1, 0, 0).getTime();

const textosDelAnio = (): Set<string> => {
  const vistos = new Set<string>();
  for (let t = INICIO; t < FIN; t += QUINCE_MIN) {
    const a = new Date(t);
    const e = estadoBolsa(a, CALENDARIO_2027);
    vistos.add(textosReloj(a, e, false).completo);
    vistos.add(textosReloj(a, e, true).completo);
  }
  vistos.add(textosReloj(cot(2028, 1, 4, 10, 0), estadoBolsa(cot(2028, 1, 4, 10, 0), CALENDARIO_2027)).completo);
  return vistos;
};

const fuentes = (): { ruta: string; texto: string }[] =>
  ["bolsa", join("app", "_comun", "reloj-bolsa")].flatMap((d) => {
    const dir = join(SRC, d);
    return existsSync(dir) ? readdirSync(dir).filter((f) => /\.(ts|tsx|css)$/.test(f)).map((f) => ({ ruta: join(d, f), texto: readFileSync(join(dir, f), "utf8") })) : [];
  });

describe("lenguaje del reloj", () => {
  it("el año barrido produce textos distintos y ninguno lleva palabras de consejo o juicio", () => {
    const textos = textosDelAnio();
    expect(textos.size).toBeGreaterThan(500);
    const fallos = [...textos].flatMap((t) => [...prohibidasEn(t), ...hallarProhibidas(t)].map((p) => `${p}: ${t}`));
    expect(fallos).toEqual([]);
  });

  it("el fuente de src/bolsa y del componente tampoco", () => {
    const lista = fuentes();
    expect(lista.length).toBeGreaterThanOrEqual(4);
    const fallos = lista.flatMap(({ ruta, texto }) => [...prohibidasEn(texto), ...hallarProhibidas(texto)].map((p) => `${ruta}: ${p}`));
    expect(fallos).toEqual([]);
  });

  it("control positivo: los dos detectores muerden un texto con consejo", () => {
    expect(prohibidasEn("Es buen momento: compre antes del cierre")).not.toEqual([]);
    expect(hallarProhibidas("Es buen momento: compre antes del cierre")).not.toEqual([]);
  });
});
