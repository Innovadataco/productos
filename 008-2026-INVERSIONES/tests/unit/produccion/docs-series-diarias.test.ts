// La documentación de la carga diaria de las series desde el Mac (D-040): produccion.md §11 (pasos 16 y «Las series oficiales y
// los decretos») y la tabla de comandos de AGENTS.md dicen lo mismo que scripts/series-diarias-mac.sh y que la guía de
// instalación del Líder. Repo público: solo marcadores; los valores reales viven en el ESTADO privado de la gestión.
import { describe, expect, it } from "vitest";
import { leer008 } from "./falsos";

const produccion = leer008("docs/despliegue/produccion.md");
const agentes = leer008("AGENTS.md");
const INICIO = "**Las series oficiales y los decretos (pasos 16 y 17).**";
const inicio = produccion.indexOf(INICIO);
const fin = produccion.indexOf("2. **Los decretos (paso 17)", inicio);
const seccion = inicio === -1 || fin === -1 ? "" : produccion.slice(inicio, fin);
const filaAgentes = agentes.split("\n").find((l) => l.startsWith("| `scripts/series-diarias-mac.sh")) ?? "";

describe("produccion.md · las series oficiales (paso 16): la tarea diaria del Mac", () => {
  it("control: la sección existe", () => {
    expect(inicio).toBeGreaterThan(-1);
    expect(fin).toBeGreaterThan(inicio);
  });

  it("ya no dice que quién carga está por decidir (P7) ni que la tarea del Mac va en otro PR", () => {
    expect(seccion).not.toContain("la tarea automática del Mac va en otro PR");
    expect(seccion).not.toContain("está por decidir (P7)");
    expect(seccion).not.toContain("las corre Jelk o quien él designe, como toda la vía B");
    expect(seccion).not.toMatch(/también es parte de P7/);
  });

  it("dice la tarea diaria del Mac: script, etiqueta, 10:30 (hora de Colombia), guía de instalación y que la instala el Líder", () => {
    expect(seccion).toContain("scripts/series-diarias-mac.sh");
    expect(seccion).toContain("com.idc.inv008.series-oficiales");
    expect(seccion).toMatch(/10:30/);
    expect(seccion).toMatch(/launchd\/instalar-series-diarias\.md/);
    expect(seccion).toMatch(/lo instala el Líder/);
  });

  it("dice que hasta que el Líder la instale las series siguen a mano, como toda la vía B", () => {
    expect(seccion).toMatch(/hasta que el Líder la instale[^\n]*siguen a mano/i);
  });

  it("dice el alcance de D-040: solo importar-series; TPM, IBR_3M_EA e IPC desde el Mac y la TRM por el servicio de precios; decretos y Trii con la autorización directa de Jelk", () => {
    expect(seccion).toContain("D-040");
    expect(seccion).toMatch(/solo `importar-series`/);
    expect(seccion).toMatch(/cuatro series/);
    expect(seccion).toContain("TPM");
    expect(seccion).toContain("IBR_3M_EA");
    expect(seccion).toMatch(/TRM[^\n]*servicio de precios/);
    expect(seccion).toMatch(/decretos y Trii[^\n]*autorización directa de Jelk/);
  });

  it("dice qué hace con BanRep caído: registra el código (BANREP_TIPO, BANREP_BLOQUEADO…) y la URL, sin reintento ni --archivo automático, y las otras series siguen", () => {
    expect(seccion).toContain("BANREP_TIPO");
    expect(seccion).toMatch(/no insiste/);
    expect(seccion).toMatch(/sin reintentos/);
    expect(seccion).toMatch(/sin `--archivo` automático/);
    expect(seccion).toMatch(/cada serie es independiente/i);
  });

  it("dice el IPC: solo el mes anterior, 404 = aún no publicado (no es fallo) y diciembre (dic) sin verificar", () => {
    expect(seccion).toMatch(/solo el mes anterior/);
    expect(seccion).toMatch(/404[^\n]*aún no publicado/);
    expect(seccion).toMatch(/diciembre[^\n]*no (está )?verificado/);
  });

  it("dice que el aviso del mismo día es solo el log local del Mac y que el vigía lo ve a los 7 días", () => {
    expect(seccion).toMatch(/aviso del mismo día es solo el log local del Mac/);
    expect(seccion).toMatch(/vigía[^\n]*7 días/);
  });

  it("dice que la huella `series` NO se recalcula al cargar: el RESUELTO llega con la corrida de las 18:00 o al arrancar el servicio", () => {
    expect(seccion).toMatch(/huella `series` NO se recalcula al cargar/);
    expect(seccion).toContain("RESUELTO");
    expect(seccion).toContain("18:00");
    expect(seccion).toMatch(/al arrancar el servicio/);
  });

  it("dice las salidas del script (0 · 3 · 2 · 75) y que los valores reales están en el ESTADO privado de la gestión", () => {
    expect(seccion).toMatch(/0 todo bien[^\n]*3[^\n]*2[^\n]*75/);
    expect(seccion).toMatch(/ESTADO privado de la gestión/);
  });
});

describe("produccion.md · el pie de versión", () => {
  it("la v2.40 va arriba del pie, con hora de Bogotá (-05), la rama work/inv-series-mac y encima de la v2.38", () => {
    const linea = produccion.split("\n").find((l) => l.startsWith("> v2.40 ·")) ?? "";
    expect(linea).toMatch(/^> v2\.40 · 2026-12-2\d · \d\d:\d\d \(-05\) · Inversiones · /);
    expect(linea).toContain("work/inv-series-mac");
    expect(produccion.indexOf("> v2.40 ·")).toBeLessThan(produccion.indexOf("> v2.38 ·"));
  });
});

describe("AGENTS.md · series-diarias-mac.sh", () => {
  it("control: la fila existe en la tabla de comandos", () => {
    expect(filaAgentes).not.toBe("");
  });

  it("dice qué es, dónde corre (el Mac, por launchd, 10:30), las salidas y que lo instala el Líder", () => {
    expect(filaAgentes).toMatch(/Mac/);
    expect(filaAgentes).toMatch(/launchd/);
    expect(filaAgentes).toContain("10:30");
    expect(filaAgentes).toMatch(/TPM/);
    expect(filaAgentes).toMatch(/IBR_3M_EA/);
    expect(filaAgentes).toMatch(/IPC/);
    expect(filaAgentes).toMatch(/Salidas: 0 [^|]*· 3 [^|]*· 2 [^|]*· 75/);
    expect(filaAgentes).toMatch(/lo instala el Líder/);
    expect(filaAgentes).toContain("D-040");
    expect(filaAgentes).toContain("importar-series");
    expect(filaAgentes).toContain("launchd/instalar-series-diarias.md");
  });

  it("la v1.60 va arriba del pie, con hora de Bogotá (-05), y encima de la v1.58", () => {
    const linea = agentes.split("\n").find((l) => l.startsWith("> v1.60 ·")) ?? "";
    expect(linea).toMatch(/^> v1\.60 · 2026-12-2\d · \d\d:\d\d \(-05\) · INV · /);
    expect(agentes.indexOf("> v1.60 ·")).toBeLessThan(agentes.indexOf("> v1.58 ·"));
  });
});

describe("el repo de código no lleva «Funcionalidades:»", () => {
  it("ni produccion.md ni AGENTS.md", () => {
    expect(produccion).not.toContain("Funcionalidades:");
    expect(agentes).not.toContain("Funcionalidades:");
  });
});
