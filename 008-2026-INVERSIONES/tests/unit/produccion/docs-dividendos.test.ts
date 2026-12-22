// La documentación de la captura de dividendos de Yahoo: produccion.md (sección del servicio de precios y procedimiento del dueño) y AGENTS.md dicen
// lo mismo que el código: la tarea, su hora, sus topes, su estado del día, la tabla permanente y el riesgo residual de la clave de inv_precios.
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const raiz = path.join(__dirname, "..", "..", "..");
const leer = (ruta: string): string => readFileSync(path.join(raiz, ruta), "utf8");
const produccion = leer("docs/despliegue/produccion.md");
const agentes = leer("AGENTS.md");

describe("produccion.md · la captura de dividendos", () => {
  it("dice la tarea, su hora (18:00 COT, después de fondo), que corre una vez por día y que no hay proceso ni puerto nuevo", () => {
    expect(produccion).toMatch(/tarea `dividendos`/);
    expect(produccion).toMatch(/18:00 COT[^\n]*`precios`, `fondo` y luego `dividendos`/);
    expect(produccion).toMatch(/una vez por día/);
    expect(produccion).toContain("dividendos-dia");
  });

  it("dice los topes: 20 especies por corrida, 60 peticiones por día, 1 MiB y 10 s, y la salida 7 sin reintentos ante un 429 o 403", () => {
    expect(produccion).toMatch(/20 especies por corrida/);
    expect(produccion).toMatch(/60 peticiones por día/);
    expect(produccion).toMatch(/1 MiB/);
    expect(produccion).toMatch(/Salida: 0 bien · 3 alguna especie falló · 5 tope diario · 7 bloqueo/);
  });

  it("dice que dividendo_yahoo es permanente, que Yahoo corrige con una fila nueva y que lo que ya no publica solo se cuenta", () => {
    expect(produccion).toContain("dividendo_yahoo");
    expect(produccion).toMatch(/permanente/);
    expect(produccion).toMatch(/fila nueva/);
    expect(produccion).toMatch(/ya no publica[^\n]*solo se cuenta|solo se cuenta[^\n]*ya no publica/);
  });

  it("dice el riesgo residual de la clave de inv_precios: eventos falsos dentro de los topes que no caducan ni se corrigen sin el dueño", () => {
    expect(produccion).toMatch(/Riesgo residual de `dividendo_yahoo`/);
    expect(produccion).toMatch(/no caducan/);
  });

  it("dice el tope de volumen (5 valores por evento y 2.000 filas por especie) y qué hace el dueño cuando un evento llega a 5 valores", () => {
    expect(produccion).toMatch(/2\.000 filas por especie/);
    expect(produccion).toMatch(/5 valores distintos/);
    expect(produccion).toMatch(/llega a 5 valores/);
  });

  it("dice que un evento que llega a 5 valores ya NO deja la especie en fallidas: el servicio omite el valor nuevo (TOPE_VALORES_EVENTO, solo informativo) y el tope de 2.000 filas sale con su propio código (TOPE_FILAS_ESPECIE)", () => {
    expect(produccion).toContain("TOPE_VALORES_EVENTO");
    expect(produccion).toContain("TOPE_FILAS_ESPECIE");
    expect(produccion).not.toMatch(/llega a 5 valores y Yahoo cambia de nuevo, el servicio recibe el rechazo/);
    expect(produccion).not.toMatch(/llega a 5 valores[^\n]*la especie queda en fallidas con DATO_RECHAZADO_BASE/);
  });

  it("dice en afirmativo, en el riesgo residual: el servicio OMITE el valor nuevo de un evento lleno (5 valores), eso NO deja la especie en fallidas ni la corrida en AVISO, y el tope de filas sale con TOPE_FILAS_ESPECIE", () => {
    const riesgo = produccion.split("\n").find((l) => l.includes("**Riesgo residual de `dividendo_yahoo`:**")) ?? "";
    expect(riesgo).not.toBe("");
    expect(riesgo).toMatch(/llega a 5 valores/);
    expect(riesgo).toMatch(/el servicio OMITE el valor nuevo de un evento lleno \(5 valores\)/);
    expect(riesgo).toMatch(/TOPE_VALORES_EVENTO/);
    expect(riesgo).toMatch(/NO deja la especie en fallidas/);
    expect(riesgo).toMatch(/NO deja la corrida en AVISO/);
    expect(riesgo).toMatch(/TOPE_FILAS_ESPECIE/);
  });

  it("trae el procedimiento del dueño con inv.reversion para corregir o borrar en dividendo_yahoo", () => {
    expect(produccion).toMatch(/Corregir o borrar en `dividendo_yahoo` \(procedimiento del dueño\)/);
    expect(produccion).toMatch(/DELETE FROM dividendo_yahoo WHERE id = '<id>'/);
  });
});

describe("AGENTS.md · la captura de dividendos", () => {
  it("lista el comando de la captura y los guardianes de la tabla", () => {
    expect(agentes).toContain("scripts/actualizar-dividendos.ts");
    expect(agentes).toContain("dividendo_yahoo");
    expect(agentes).toContain("tests/unit/dividendos/camino-unico.test.ts");
  });
});
