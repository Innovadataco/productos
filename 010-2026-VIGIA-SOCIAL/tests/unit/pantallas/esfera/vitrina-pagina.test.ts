import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, test, vi } from "vitest";
import VitrinaEsfera from "@/app/vitrina/esfera/page.vitrina";

// `next/font` solo existe dentro del build de Next.
vi.mock("geist/font/sans", () => ({ GeistSans: { variable: "letra" } }));

const html = async (estado: string, quieta?: string) =>
  renderToStaticMarkup(await VitrinaEsfera({ searchParams: Promise.resolve({ estado, quieta }) }));

/** El `href` del enlace con ese texto, con `&` sin escapar. */
const destino = (pagina: string, texto: string) =>
  new RegExp(`href="([^"]*)"[^>]*>${texto}</a>`).exec(pagina)?.[1].replaceAll("&amp;", "&");

describe("página de la vitrina de la esfera", () => {
  test.each([
    ["calma", "En calma"],
    ["alerta", "En alerta"],
    ["pensando", "Pensando"],
  ])("en %s dice «%s», marca su botón y no trae ningún atributo style", async (estado, texto) => {
    const pagina = await html(estado);

    expect(pagina).toContain(`<p role="status">${texto}</p>`);
    expect(pagina.match(/aria-current="true"/g)).toHaveLength(1);
    expect(pagina).toMatch(new RegExp(`aria-current="true"[^>]*href="\\?estado=${estado}"`));
    expect(pagina).not.toContain("style=");
  });

  test("el enlace para pausar conserva el estado, y estando quieta los estados conservan la pausa", async () => {
    const animada = await html("alerta");
    expect(destino(animada, "Pausar animación")).toBe("?estado=alerta&quieta=1");
    expect(destino(animada, "Calma")).toBe("?estado=calma");

    const quieta = await html("alerta", "1");
    expect(destino(quieta, "Seguir animación")).toBe("?estado=alerta");
    expect(destino(quieta, "Calma")).toBe("?estado=calma&quieta=1");
    expect(quieta).not.toContain("Pausar animación");
    expect(quieta).not.toContain("<button");
  });
});
