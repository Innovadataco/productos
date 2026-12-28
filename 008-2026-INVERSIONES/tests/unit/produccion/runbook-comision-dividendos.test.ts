// Candado del runbook de la comisión de dividendos de Trii (INV-SPEC-28, F3): docs/despliegue/produccion.md §11 trae el
// paso 12 quater de `registrar-comision-dividendos` y `deshacer-comision-dividendos` por el sobre (formato del CSV,
// cabecera, ensayo y después --aplicar, por diferencia, REAL_DIVERGENTE y el deshacer sin borrar). Fija el texto del
// runbook, no la conducta.
import { describe, expect, it } from "vitest";
import { leer008 } from "./falsos";

const runbook = leer008("docs/despliegue/produccion.md");
const seccion11 = runbook.slice(runbook.indexOf("## 11 ·"), runbook.indexOf("## 12 ·"));

describe("runbook · comisión de dividendos de Trii (§11)", () => {
  it("control positivo: la sección 11 se lee", () => {
    expect(seccion11).toMatch(/^## 11 · Carga de los datos del dueño/);
  });

  it("la tabla del orden trae el paso con sus comandos, su cabecera y su archivo", () => {
    expect(seccion11).toMatch(/^\| 12 quater \| .*\| `registrar-comision-dividendos` \(y `deshacer-comision-dividendos`.*\| `--email` y el correo; `--aplicar` solo la segunda vez .*\| el CSV de neto real del dueño \|$/m);
  });

  it("el paso dice el formato, el ensayo, la diferencia, que no crea dividendos, REAL_DIVERGENTE y el deshacer", () => {
    for (const texto of [
      "fecha,nemotecnico,neto,fuente", "APP_TRII", "Primero sin `--aplicar` (ensayo)", "**Nunca crea un dividendo:**", "`AMBIGUO`", "`NETO_MAYOR_QUE_ARCHIVO`",
      "la diferencia", "`REAL_DIVERGENTE`", "`HUERFANOS`", "`CORRIGE_ESTIMADO`", "`iguales al estimado`", "`REVERTIDO`", "`MAX_BYTES_COMISION`",
      "cargar-prod.sh registrar-comision-dividendos", "cargar-prod.sh deshacer-comision-dividendos", "`COMISION_DIVIDENDO_TRII`", "valor del archivo de Trii",
    ]) {
      expect(seccion11, texto).toContain(texto);
    }
  });

  it("el deshacer arma el sobre SOLO con la cabecera: sin un segundo argumento (armar-sobre.sh lo tomaría por un archivo)", () => {
    const linea = seccion11.split("\n").find((l) => l.includes("armar-sobre.sh <cabecera-deshacer>")) ?? "";
    expect(linea).not.toBe("");
    expect(linea).not.toMatch(/armar-sobre\.sh <cabecera-deshacer> \S+ \|/);
    expect(linea).toMatch(/armar-sobre\.sh <cabecera-deshacer> \|/);
  });

  it("el límite confesado: las vistas por dividendo siguen en bruto y solo la caja refleja el neto", () => {
    expect(seccion11).toMatch(/Límite confesado:\*\* las vistas por dividendo/);
    expect(seccion11).toContain("solo la caja de la conciliación refleja el neto");
  });

  it("nunca imprime valores, fechas, especies ni el correo, y lo dice", () => {
    expect(seccion11).toContain("Nunca imprime valores, fechas, especies ni el correo");
  });
});
