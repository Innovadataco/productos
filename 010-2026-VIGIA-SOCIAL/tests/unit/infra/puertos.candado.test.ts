/**
 * Candado de puertos: la web de 010 no usa un puerto ya reservado en el mismo equipo, y el puerto no queda quemado en
 * package.json (ADR_004: VIGIA_PUERTO manda; la omisión del script es la misma que la del código).
 */
import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { PUERTO_OMISION } from "@/config/entorno";

/**
 * Puertos que la web de 010 no puede usar. Se declaran aquí (010 no lee archivos de otros productos).
 */
const PUERTOS_RESERVADOS: readonly number[] = [
  // Mapa de puertos (ADR_002 de la gestión).
  5001, // web de INNOVADATACO.
  5005, // web de PI.
  5010, // web de SICOV.
  5433, // base de PI.
  5434, // base de SICOV.
  5435, // base de INNOVADATACO.
  // 008 Inversiones.
  5008, // web de 008.
  5438, // PostgreSQL de pruebas de 008.
  // Base de desarrollo de 010: la web tampoco puede usarlo.
  5440,
];

/**
 * Copia literal e independiente de la lista, ordenada. No se deriva de PUERTOS_RESERVADOS a propósito: si alguien
 * quita o agrega un puerto allá, la comparación y los casos de abajo lo ven.
 */
const RESERVADOS_EXIGIDOS: readonly number[] = [5001, 5005, 5008, 5010, 5433, 5434, 5435, 5438, 5440];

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

const BUENOS: Scripts = { dev: "next dev -p ${VIGIA_PUERTO:-5011}", start: "next start -p ${VIGIA_PUERTO:-5011}" };
const conPuerto = (puerto: number): Scripts => ({
  dev: `next dev -p \${VIGIA_PUERTO:-${puerto}}`,
  start: `next start -p \${VIGIA_PUERTO:-${puerto}}`,
});

describe("candado de puertos", () => {
  test("el package.json real de 010 cumple", () => {
    expect(problemasDePuertos(DE_010, PUERTO_OMISION)).toEqual([]);
  });

  test("un caso correcto no reporta nada", () => {
    expect(problemasDePuertos(BUENOS, 5011)).toEqual([]);
  });

  test("la lista de puertos reservados es exactamente la exigida", () => {
    expect([...PUERTOS_RESERVADOS].sort((a, b) => a - b)).toEqual(RESERVADOS_EXIGIDOS);
  });

  test.each(RESERVADOS_EXIGIDOS)("muerde si la omisión es el puerto reservado %i", (puerto) => {
    expect(problemasDePuertos(conPuerto(puerto), puerto)).toEqual([`el puerto ${puerto} está reservado`]);
  });

  test.each([
    ["un script quema el puerto", { ...BUENOS, start: "next start -p 5011" }, /start/],
    ["falta un script", { dev: BUENOS.dev ?? "" }, /start/],
    ["la omisión del script difiere del código", { ...BUENOS, dev: "next dev -p ${VIGIA_PUERTO:-5012}" }, /dev/],
  ])("muerde si %s", (_caso, scripts, motivo) => {
    expect(problemasDePuertos(scripts, 5011).join("\n")).toMatch(motivo);
  });
});
