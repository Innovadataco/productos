/** El panel plegado de la conciliación con A&V en /datos-oficiales (BORRADO de /conciliacion) para el E2E: localizadores por rol y nombre accesible. */
import { expect, type Locator, type Page, type TestInfo } from "@playwright/test";
import { iniciarSesion } from "./sesion";

export class PanelConciliacion {
  readonly panel: Locator;
  readonly resumen: Locator;
  readonly acciones: Locator;
  readonly saldos: Locator;
  readonly porLiquidar: Locator;
  readonly cortes: Locator;

  constructor(readonly page: Page) {
    this.panel = page.locator("details#conciliacion");
    this.resumen = this.panel.locator("> summary");
    this.acciones = this.panel.getByRole("table", { name: "Acciones, una por una", exact: true });
    this.saldos = this.panel.getByRole("table", { name: "Fondo y efectivo", exact: true });
    this.porLiquidar = this.panel.getByRole("table", { name: "Por liquidar al corte (T+2)", exact: true });
    this.cortes = this.panel.getByRole("navigation", { name: "Otros cortes", exact: true });
  }

  /** Abre /datos-oficiales (con un dueño ficticio propio de la prueba, si hace falta), con el panel TAL COMO LLEGA (plegado salvo con `?corte=`). */
  static async abrir(page: Page, info: TestInfo, consulta = ""): Promise<PanelConciliacion> {
    await page.goto(`/datos-oficiales${consulta}`);
    if (new URL(page.url()).pathname === "/ingresar") {
      await iniciarSesion(page, info, "panel-conciliacion");
      await page.goto(`/datos-oficiales${consulta}`);
    }
    const p = new PanelConciliacion(page);
    await expect(p.panel).toBeVisible();
    return p;
  }

  /** Lo despliega si está plegado (un clic en su resumen). */
  async desplegar(): Promise<void> {
    if (!(await this.panel.evaluate((d: HTMLDetailsElement) => d.open))) await this.resumen.click();
    await expect(this.panel).toHaveJSProperty("open", true);
  }

  /** La fila cuyo encabezado de fila es `nombre` (una especie, «Total de acciones», «Efectivo»). */
  fila(tabla: Locator, nombre: string): Locator {
    return tabla.getByRole("row").filter({ has: this.page.getByRole("rowheader", { name: nombre, exact: true }) });
  }

  /** Las celdas de una fila, como texto. */
  async celdas(fila: Locator): Promise<string[]> {
    return (await fila.getByRole("cell").allInnerTexts()).map((t) => t.replace(/\s+/g, " ").trim());
  }

  corte(texto: string): Locator {
    return this.cortes.getByRole("link", { name: texto, exact: true });
  }

  /** Píxeles que el documento se sale de la ventana a lo ancho (0 = sin desborde). */
  desbordeHorizontal(): Promise<number> {
    return this.page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  }
}
