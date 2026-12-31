/** F7: `/` y `/primera-vez`. La base es falsa y la cabecera la pone la prueba. */
import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import * as acceso from "@/acceso/sesion";
import RootLayout, { metadata } from "@/app/layout";
import Pagina, * as raiz from "@/app/page";
import PrimeraVez, * as primera from "@/app/primera-vez/page";
import { AhoraSinDatos } from "@/conexion/entrada/AhoraSinDatos";
import { EntradaConectada } from "@/conexion/entrada/EntradaConectada";
import { huellaDeToken, nuevoToken } from "@/sesion/token";
import { crearBaseDeAcceso, type BaseDeAcceso } from "../../apoyo/base-de-acceso";
import { capturarRegistro, COOKIE_DE_SESION, ponerEntorno } from "../../apoyo/recorrido-de-acceso";

let base: BaseDeAcceso | null;
let cabeceras: Headers;
vi.mock("@/db/prisma", () => ({
  baseDe: async () => {
    if (!base) throw new Error("no hay base");
    return base.db;
  },
}));
vi.mock("next/headers", () => ({ headers: async () => cabeceras }));
vi.mock("geist/font/sans", () => ({ GeistSans: { variable: "letra" } }));

const USUARIO = "ffffffff-ffff-ffff-ffff-ffffffffffff";
const CLIENTE = "cccccccc-cccc-cccc-cccc-cccccccccccc";
const IPHONE = "Mozilla/5.0 (iPhone)";

beforeEach(() => {
  base = crearBaseDeAcceso();
  cabeceras = new Headers({ "user-agent": IPHONE });
  ponerEntorno();
  capturarRegistro();
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

function conSesion({ cliente = null as string | null, inactiva = false } = {}) {
  const token = nuevoToken();
  const venceEn = new Date(Date.now() + 3_600_000);
  base!.sesiones.push({ huella: huellaDeToken(token)!, usuario: USUARIO, cliente, venceEn, inactiva });
  cabeceras.set("cookie", `${COOKIE_DE_SESION}=${token}`);
}

/** El componente de cliente que pinta la página, con lo que le manda al navegador. */
async function loDelNavegador(pagina: () => Promise<ReactElement>) {
  const marco = (await pagina()) as ReactElement<{ children: ReactElement }>;
  const hijo = marco.props.children;
  return { tipo: hijo.type, props: hijo.props, html: renderToStaticMarkup(marco) };
}

describe("documento", () => {
  test("es es-CO, se titula Vigía Social, no se indexa y no pide favicon", () => {
    const html = renderToStaticMarkup(createElement(RootLayout, null, "contenido"));
    expect(html).toContain('<html lang="es-CO">');
    expect(metadata).toMatchObject({ title: "Vigía Social", robots: { index: false, follow: false }, icons: { icon: "data:," } });
  });

  test("las dos páginas son dinámicas", () => {
    expect([raiz.dynamic, primera.dynamic]).toEqual(["force-dynamic", "force-dynamic"]);
  });
});

describe("/", () => {
  test("sin cookie responde «entrar» sin tocar la base, también sin configuración", async () => {
    base = null;
    vi.stubEnv("VIGIA_ORIGEN", "");

    const { tipo, props, html } = await loDelNavegador(Pagina);

    expect([tipo, props]).toEqual([EntradaConectada, { inicio: { pagina: "raiz", sesion: "ninguna" }, equipo: "celular" }]);
    expect(html).toContain("Soy Vigía. Cuido lo que dicen de usted.");
  });

  test.each([
    ["cerrada", () => conSesion({ inactiva: true })],
    ["abierta_sin_cliente", () => conSesion()],
    ["no_disponible", () => (conSesion(), void (base = null))],
  ])("sesión %s: solo eso viaja al navegador", async (sesion, preparar) => {
    preparar();
    cabeceras.set("user-agent", "Mozilla/5.0 (Macintosh)");
    const consulta = vi.spyOn(acceso, "estadoDeSesion");

    const { props } = await loDelNavegador(Pagina);

    expect(props).toStrictEqual({ inicio: { pagina: "raiz", sesion }, equipo: "computador" });
    expect(consulta).toHaveBeenCalledTimes(1);
  });

  test("con sesión y cliente, «Ahora» sin datos y sin nada de la sesión", async () => {
    conSesion({ cliente: CLIENTE });

    const { tipo, props, html } = await loDelNavegador(Pagina);

    expect([tipo, props]).toEqual([AhoraSinDatos, {}]);
    expect(html).toContain("Todavía no tengo menciones para mostrarle.");
    expect(html).not.toMatch(new RegExp(`${USUARIO}|${CLIENTE}|@|20\\d\\d-\\d\\d`));
    expect(html).not.toContain("href=");
  });
});

describe("/primera-vez", () => {
  test("no consulta la sesión y solo manda la página y el equipo", async () => {
    conSesion({ cliente: CLIENTE });
    const consulta = vi.spyOn(acceso, "estadoDeSesion");

    const { tipo, props, html } = await loDelNavegador(PrimeraVez);

    expect([tipo, props]).toStrictEqual([EntradaConectada, { inicio: { pagina: "primera_vez" }, equipo: "celular" }]);
    expect(consulta).not.toHaveBeenCalled();
    expect(html).not.toMatch(new RegExp(`${USUARIO}|${CLIENTE}`));
  });
});
