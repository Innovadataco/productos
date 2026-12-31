/** La 404 propia: se pinta por pedido, para recibir el nonce. */
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, test, vi } from "vitest";
import NoEncontrada from "@/app/not-found";

const conexion = vi.hoisted(() => vi.fn(async () => undefined));
vi.mock("next/server", () => ({ connection: conexion }));
vi.mock("geist/font/sans", () => ({ GeistSans: { variable: "letra" } }));

const pintar = async () => renderToStaticMarkup(await NoEncontrada());

describe("página 404", () => {
  test("espera el pedido antes de pintarse", async () => {
    conexion.mockClear();

    await pintar();

    expect(conexion).toHaveBeenCalledTimes(1);
  });

  test("su título y un enlace normal al inicio, en español y sin estilos en línea", async () => {
    const html = await pintar();

    expect(html).toContain("<main ");
    expect(html).toMatch(/<h1[^>]*>No encontré esa página\.<\/h1>/);
    expect(html).toMatch(/<a [^>]*href="\/"[^>]*>Ir al inicio<\/a>/);
    expect(html).not.toContain("style=");
  });
});
