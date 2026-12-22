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

  it("dice con precisión qué NO filtra el servicio: la lectura cubre solo `ahora − 5 años + 7 días` en adelante; lo anterior (hasta los 6 años de la base) lo decide la base y el reintento de a uno lo cuenta omitido, sin AVISO", () => {
    const riesgo = produccion.split("\n").find((l) => l.includes("**Riesgo residual de `dividendo_yahoo`:**")) ?? "";
    expect(riesgo).not.toBe("");
    expect(riesgo).not.toMatch(/evento de más de 5 años/);
    expect(riesgo).toMatch(/solo se lee desde `ahora − 5 años \+ 7 días`/);
    expect(riesgo).toMatch(/hasta los 6 años que acepta la base/);
    expect(riesgo).toMatch(/range=5y/);
    expect(riesgo).toMatch(/margen de 7 días/);
    expect(riesgo).toMatch(/la base decide, el lote falla y el reintento de a uno lo resuelve/);
    expect(riesgo).toMatch(/contado como omitido \(sin AVISO; cuesta unas sentencias más por corrida\)/);
    const pie = produccion.split("\n").find((l) => l.startsWith("> v2.46 ")) ?? "";
    expect(pie).not.toBe("");
    expect(pie).not.toMatch(/eventos de más de 5 años/);
    expect(pie).toMatch(/ahora − 5 años \+ 7 días/);
  });

  it("dice qué señal da el conteo de omitidos: los de eventos LLENOS son ESPERADOS y NO son anomalía; la anomalía es un evento NUEVO omitido o TOPE_FILAS_ESPECIE; y una corrección real omitida deja en pantalla el valor guardado viejo (control manual, chips D2)", () => {
    const riesgo = produccion.split("\n").find((l) => l.includes("**Riesgo residual de `dividendo_yahoo`:**")) ?? "";
    expect(riesgo).not.toBe("");
    expect(riesgo).not.toMatch(/omitidos que no esperaba/);
    expect(riesgo).toMatch(/el conteo de omitidos de eventos LLENOS es ESPERADO mientras Yahoo reescale la serie \(cada día llega un valor nuevo por evento\) y NO es señal de anomalía/);
    expect(riesgo).toMatch(/La anomalía real es un evento NUEVO \(que no estaba lleno\) que sale omitido, o un `TOPE_FILAS_ESPECIE` \(la corrida queda en AVISO\)/);
    expect(riesgo).toMatch(/Un valor omitido sale con código 0 y, si fuera una corrección real de Yahoo, la pantalla sigue mostrando el valor guardado viejo/);
    expect(riesgo).toMatch(/el control es manual, por el log y por el cruce con lo decretado y lo cobrado \(chips D2\)/);
    const pie = produccion.split("\n").find((l) => l.startsWith("> v2.46 ")) ?? "";
    expect(pie).toMatch(/omitidos de eventos llenos son esperados/);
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
