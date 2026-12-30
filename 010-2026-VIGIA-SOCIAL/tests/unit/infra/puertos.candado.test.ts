/**
 * Candado de puertos: la web de 010 no usa un puerto ya reservado en el mismo equipo, y el puerto no queda quemado en
 * package.json (ADR_004: VIGIA_PUERTO manda; la omisión del script es la misma que la del código).
 */
import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { PUERTO_OMISION } from "@/config/entorno";

/**
 * Puertos ocupados en el equipo de desarrollo. Se declaran aquí (010 no lee archivos de otros productos):
 * - 5008: web de 008 Inversiones.
 * - 5438: PostgreSQL de pruebas de 008.
 * - 5440: PostgreSQL de desarrollo de 010.
 */
const PUERTOS_RESERVADOS: readonly number[] = [5008, 5438, 5440];

type Scripts = Readonly<Record<string, string>>;

function leerScripts(ruta: string): Scripts {
  return (JSON.parse(readFileSync(new URL(ruta, import.meta.url), "utf8")) as { scripts: Scripts }).scripts;
}

function problemasDePuertos(scripts: Scripts, omision: number): readonly string[] {
  const esperado = `-p \${VIGIA_PUERTO:-${omision}}`;
  return [
    ...(PUERTOS_RESERVADOS.includes(omision) ? [`el puerto ${omision} está reservado`] : []),
    ...["dev", "start"]
      .filter((nombre) => !scripts[nombre]?.endsWith(esperado))
      .map((nombre) => `el script ${nombre} de 010 debe terminar en ${esperado}`),
  ];
}

const DE_010 = leerScripts("../../../package.json");

const BUENOS: Scripts = { dev: "next dev -p ${VIGIA_PUERTO:-5010}", start: "next start -p ${VIGIA_PUERTO:-5010}" };
const conPuerto = (puerto: number): Scripts => ({
  dev: `next dev -p \${VIGIA_PUERTO:-${puerto}}`,
  start: `next start -p \${VIGIA_PUERTO:-${puerto}}`,
});

describe("candado de puertos", () => {
  test("el package.json real de 010 cumple", () => {
    expect(problemasDePuertos(DE_010, PUERTO_OMISION)).toEqual([]);
  });

  test("un caso correcto no reporta nada", () => {
    expect(problemasDePuertos(BUENOS, 5010)).toEqual([]);
  });

  test.each([5008, 5438, 5440])("muerde si la omisión es el puerto reservado %i", (puerto) => {
    expect(problemasDePuertos(conPuerto(puerto), puerto)).toEqual([`el puerto ${puerto} está reservado`]);
  });

  test.each([
    ["un script quema el puerto", { ...BUENOS, start: "next start -p 5010" }, /start/],
    ["falta un script", { dev: BUENOS.dev ?? "" }, /start/],
    ["la omisión del script difiere del código", { ...BUENOS, dev: "next dev -p ${VIGIA_PUERTO:-5011}" }, /dev/],
  ])("muerde si %s", (_caso, scripts, motivo) => {
    expect(problemasDePuertos(scripts, 5010).join("\n")).toMatch(motivo);
  });
});
