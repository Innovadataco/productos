// Frente R (R2, D-032): el camino de la nube NO controla ni registra el gasto. En `src/` no queda ninguna referencia al tope
// mensual, a la lectura del gasto, a las tarifas, al costo máximo ni a la reserva. La única excepción es COLUMNAS_CONFIG_IA
// (la lista de columnas de config_ia que usan las pruebas de permisos): la columna «topeMensualUsd» queda INERTE en la base
// (nula, sin DROP) y por eso esa lista la sigue nombrando. Los tokens de cada corrida siguen en la fila (telemetría común).
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const raiz = fileURLToPath(new URL("../../../../", import.meta.url));
const dirSrc = path.join(raiz, "src");
const archivos = (dir: string): string[] =>
  readdirSync(dir).flatMap((n) => {
    const ruta = path.join(dir, n);
    return statSync(ruta).isDirectory() ? archivos(ruta) : /\.(ts|tsx)$/.test(n) ? [ruta] : [];
  });
const PROHIBIDAS: readonly [string, RegExp][] = [
  ["topeMensualUsd", /topeMensualUsd/],
  ["topeMicroUsd", /topeMicroUsd/],
  ["gastoDelMes", /gastoDelMes/],
  ["TARIFAS_NUBE", /TARIFAS_NUBE/],
  ["costoMaximo", /costoMaximo/],
  ["reserva (reservar/reserva en nube y config)", /\breserv(a|ar|ado)\b/i],
  ["archivos de tope y gasto", /nube\/tope|config\/gasto/],
];
/** Las líneas de `src/` (con su ruta relativa) que traen una referencia prohibida, salvo la excepción de COLUMNAS_CONFIG_IA. */
function hallazgos(fuentes: ReadonlyMap<string, string>): string[] {
  const salida: string[] = [];
  for (const [ruta, texto] of fuentes) {
    const enNubeOConfig = /^src\/ia\/(nube|config)\//.test(ruta);
    texto.split("\n").forEach((linea, i) => {
      for (const [nombre, patron] of PROHIBIDAS) {
        if (nombre.startsWith("reserva") && !enNubeOConfig) continue;
        if (!patron.test(linea)) continue;
        if (nombre === "topeMensualUsd" && ruta === "src/ia/config/parametros.ts" && /COLUMNAS_CONFIG_IA|"id", "version"/.test(linea)) continue;
        salida.push(`${ruta}:${i + 1} ${nombre}`);
      }
    });
  }
  return salida;
}
const leerSrc = (): Map<string, string> =>
  new Map(archivos(dirSrc).map((f) => [path.relative(raiz, f), readFileSync(f, "utf8")] as const));

describe("sin gasto (R2): el camino de la nube no controla ni registra gasto", () => {
  it("en src/ no hay tope, gasto, tarifas, costo máximo ni reserva (salvo COLUMNAS_CONFIG_IA)", () => {
    expect(hallazgos(leerSrc())).toEqual([]);
  });

  it("control positivo: plantar una referencia en un archivo de nube o de config la pone en rojo", () => {
    const plantada = new Map([["src/ia/nube/ejemplo.ts", "const x = costoMaximoMicroUsd(a, b);"], ["src/ia/config/otro.ts", "dependencias.gastoDelMes()"]]);
    expect(hallazgos(plantada)).toEqual(["src/ia/nube/ejemplo.ts:1 costoMaximo", "src/ia/config/otro.ts:1 gastoDelMes"]);
    expect(hallazgos(new Map([["src/ia/nube/a.ts", "reservar(mes, maximo)"]]))).toHaveLength(1);
    expect(hallazgos(new Map([["src/ia/config/parametros.ts", '  "id", "version", "topeMensualUsd",']]))).toEqual([]);
    expect(hallazgos(new Map([["src/ia/config/leer.ts", "topeMensualUsd: true"]]))).toHaveLength(1);
  });

  it("los archivos del control ya no existen", () => {
    const rutas = ["src/ia/nube/tope.ts", "src/ia/config/gasto.ts"];
    expect(rutas.filter((r) => [...leerSrc().keys()].includes(r))).toEqual([]);
  });
});
