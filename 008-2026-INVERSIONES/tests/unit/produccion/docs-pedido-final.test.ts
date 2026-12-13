// La documentación del pedido final de las 17:10 COT y de las correcciones registradas: produccion.md (sección del intradía), el ejemplo de
// entorno, el compose, el desplegador y AGENTS.md dicen lo mismo que el código, y el retraso de Yahoo se cita con el rango medido.
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const raiz = path.join(__dirname, "..", "..", "..");
const leer = (ruta: string): string => readFileSync(path.join(raiz, ruta), "utf8");
const produccion = leer("docs/despliegue/produccion.md");
const ejemplo = leer("docs/despliegue/env-inversiones-production.example");
const agentes = leer("AGENTS.md");

describe("produccion.md · el pedido final y las correcciones", () => {
  it("dice la hora, la variable, el plazo y que corre una sola vez, con el interruptor encendido", () => {
    expect(produccion).toContain("INV_INTRADIA_FINAL_COT");
    expect(produccion).toMatch(/17:10 COT/);
    expect(produccion).toContain("intradia --final");
    expect(produccion).toMatch(/180 s/);
    expect(produccion).toMatch(/una sola vez por día/);
  });

  it("dice que la barra original no se toca y dónde queda la corrección, con su orden de retención", () => {
    expect(produccion).toContain("correccion_precio_intradia");
    expect(produccion).toMatch(/la barra original no se toca/i);
    expect(produccion).toMatch(/primero las correcciones/i);
    expect(produccion).toMatch(/tercera y última tabla/);
  });

  it("dice que lo que Yahoo ya no publica solo se cuenta, que no hay aviso en /alertas y que las correcciones de la meta quedan fuera", () => {
    expect(produccion).toMatch(/ya no publica/);
    expect(produccion).toMatch(/solo se cuenta/);
    expect(produccion).toMatch(/sin aviso en \/alertas/);
    expect(produccion).toMatch(/correcciones de la meta quedan fuera/);
  });

  it("dice que de MENOS de 60 días solo la retira el dueño y trae el paso con inv.reversion para las dos tablas nuevas", () => {
    expect(produccion).toMatch(/de menos de 60 días solo la retira el dueño/i);
    expect(produccion).not.toMatch(/Una corrección de más de 60 días solo la retira el dueño/);
    expect(produccion).toMatch(/Corregir o borrar en `correccion_precio_intradia` y en `precio_negocio`/);
  });

  it("cita el retraso de Yahoo con el rango medido de 16 a 30 minutos, no con «unos 20»", () => {
    expect(produccion).toMatch(/de 16 a 30 minutos/);
    expect(produccion).not.toMatch(/unos 20 minutos/);
  });
});

describe("el ejemplo de entorno, el compose y el desplegador", () => {
  it("el ejemplo trae INV_INTRADIA_FINAL_COT, una vez, con su regla", () => {
    expect(ejemplo.match(/^# INV_INTRADIA_FINAL_COT=/gm)).toHaveLength(1);
    expect(ejemplo).toMatch(/17:10/);
  });

  it("el compose y la lista blanca del desplegador la pasan al servicio de precios", () => {
    expect(leer("docker-compose.prod.yml")).toContain("INV_INTRADIA_FINAL_COT: ${INV_INTRADIA_FINAL_COT:-}");
    expect(leer("scripts/desplegar-prod.sh")).toMatch(/^PROPIAS_PRECIOS=\(.*INV_INTRADIA_FINAL_COT.*\)$/m);
  });
});

describe("AGENTS.md", () => {
  it("dice qué hace el pedido final y que las correcciones son de solo inserción", () => {
    expect(agentes).toMatch(/pedido final/);
    expect(agentes).toContain("correccion_precio_intradia");
    expect(agentes).toContain("vigente.ts");
  });
});
