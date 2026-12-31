/** Colores forzados del sistema (alto contraste): sin lienzo, y foco y botones que se distinguen. */
import { expect, type Locator, type Page, test } from "@playwright/test";

async function abrir(page: Page, consulta: string) {
  await page.emulateMedia({ forcedColors: "active", colorScheme: "light" });
  await page.goto(`/vitrina/entrada?${consulta}`);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
}

const estilo = (destino: Locator) =>
  destino.evaluate((el) => {
    const s = getComputedStyle(el);
    const fondo = getComputedStyle(el.closest("main")!).backgroundColor;
    return {
      borde: { estilo: s.borderTopStyle, grosor: Number.parseFloat(s.borderTopWidth), color: s.borderTopColor },
      foco: { estilo: s.outlineStyle, grosor: Number.parseFloat(s.outlineWidth), color: s.outlineColor },
      letra: s.color,
      fondo,
    };
  });

const boton = (page: Page, nombre: string) => page.getByRole("button", { name: nombre });

test("el lienzo se oculta y el texto se distingue del fondo", async ({ page }) => {
  await abrir(page, "estado=primera");

  await expect(page.locator("canvas")).toBeHidden();
  const titulo = await estilo(page.getByRole("heading", { level: 1 }));
  expect(titulo.letra).not.toBe(titulo.fondo);
});

test("los dos botones se ven como botones y el principal se reconoce", async ({ page }) => {
  await abrir(page, "estado=primera");

  const principal = await estilo(boton(page, "Registrar este celular"));
  const otro = await estilo(boton(page, "¿Qué guarda Vigía?"));
  for (const { borde, fondo } of [principal, otro]) {
    expect(borde.estilo).toBe("solid");
    expect(borde.grosor).toBeGreaterThanOrEqual(2);
    expect(borde.color).not.toBe(fondo);
  }
  expect(principal.borde.grosor).toBeGreaterThan(otro.borde.grosor);
});

test("el foco se ve, con un color que no es el del borde ni el del fondo", async ({ page }) => {
  await abrir(page, "estado=primera");
  // El primer Tab es el botón de pausa.
  for (const nombre of ["Pausar animación", "Registrar este celular", "¿Qué guarda Vigía?"]) {
    await page.keyboard.press("Tab");
    await expect(boton(page, nombre)).toBeFocused();
    const { foco, borde, fondo } = await estilo(boton(page, nombre));
    expect([foco.estilo, foco.grosor]).toEqual(["solid", 3]);
    expect(foco.color).not.toBe(fondo);
    // Sin grosor no se pinta borde (el botón de pausa): no hay con qué confundirlo.
    if (borde.grosor > 0) expect(foco.color).not.toBe(borde.color);
  }
});

test("en espera los botones se ven apagados: borde punteado", async ({ page }) => {
  await abrir(page, "estado=primera&espera=1");

  for (const nombre of ["Registrar este celular", "¿Qué guarda Vigía?"]) {
    expect((await estilo(boton(page, nombre))).borde.estilo).toBe("dashed");
  }
});
