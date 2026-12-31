/** La política de contenido en la versión compilada. */
import { readFileSync } from "node:fs";
import { type APIResponse, expect, type Page } from "@playwright/test";
import * as t from "../../src/pantallas/entrada/textos";
import { crearPersona } from "./apoyo/cuentas";
import { ORIGEN } from "./apoyo/entorno";
import { test } from "./apoyo/navegador";
import { enAhora, EQUIPO, hastaEntrar, registrar } from "./apoyo/pasos";

const CSP = "content-security-policy";
const nonceDe = (politica: string | undefined) => /'nonce-([^']+)'/.exec(politica ?? "")![1];
const cuantas = (respuesta: APIResponse, nombre: string) =>
  respuesta.headersArray().filter((c) => c.name.toLowerCase() === nombre).length;

/** Las violaciones de todas las páginas que se abran, en una sola lista. */
async function vigilar(page: Page): Promise<string[]> {
  const violaciones: string[] = [];
  await page.exposeFunction("__violacion", (v: string) => void violaciones.push(v));
  await page.addInitScript(() => {
    const avisar = (window as unknown as { __violacion(v: string): void }).__violacion;
    document.addEventListener("securitypolicyviolation", (e) => avisar(`${e.effectiveDirective} ${e.blockedURI}`));
  });
  return violaciones;
}

test("un guion sin el nonce no corre, y con el de la respuesta sí", async ({ page }) => {
  const violaciones = await vigilar(page);
  await page.route(`${ORIGEN}/`, async (ruta) => {
    const respuesta = await ruta.fetch();
    const nonce = nonceDe(respuesta.headers()[CSP]);
    const guiones = `<script>window.__sinNonce = true</script><script nonce="${nonce}">window.__conNonce = true</script>`;
    await ruta.fulfill({ response: respuesta, body: (await respuesta.text()).replace("</head>", `${guiones}</head>`) });
  });

  await page.goto("/");

  const corrio = await page.evaluate(() => {
    const w = window as unknown as { __sinNonce?: boolean; __conNonce?: boolean };
    return { sin: w.__sinNonce === true, con: w.__conNonce === true };
  });
  expect(corrio).toEqual({ sin: false, con: true });
  await expect.poll(() => violaciones).toEqual(["script-src-elem inline"]);
});

test("dos pedidos, dos nonces, y cada guion del HTML lleva el de su respuesta", async ({ request }) => {
  const nonces: string[] = [];
  for (const ruta of ["/", "/", "/primera-vez", "/no-existe"]) {
    const respuesta = await request.get(ruta);
    const nonce = nonceDe(respuesta.headers()[CSP]);
    const guiones = (await respuesta.text()).match(/<script\b[^>]*>/g) ?? [];
    expect(guiones.length).toBeGreaterThan(0);
    expect(guiones.filter((g) => !g.includes(`nonce="${nonce}"`))).toEqual([]);
    nonces.push(nonce);
  }
  expect(new Set(nonces).size).toBe(nonces.length);
});

test("la política y el nonce que traiga quien pide no se usan", async ({ request }) => {
  const ajeno = "bm9uY2UtYWplbm8tMDAwMA==";
  const politica = `script-src 'nonce-${ajeno}' 'unsafe-inline'`;
  for (const ruta of ["/", "/no-existe"]) {
    const respuesta = await request.get(ruta, {
      headers: { [CSP]: politica, [`${CSP}-report-only`]: politica, "x-nonce": ajeno },
    });

    expect(JSON.stringify(respuesta.headersArray())).not.toContain(ajeno);
    expect(await respuesta.text()).not.toContain(ajeno);
  }
});

test("una sola política en cada respuesta", async ({ request }) => {
  for (const ruta of ["/", "/primera-vez", "/api/salud", "/api/no-existe", "/no-existe"]) {
    const respuesta = await request.get(ruta);

    expect([ruta, cuantas(respuesta, CSP), cuantas(respuesta, `${CSP}-report-only`)]).toEqual([ruta, 1, 0]);
  }
});

test("las páginas no se guardan en caché", async ({ request }) => {
  for (const ruta of ["/", "/primera-vez", "/no-existe"]) {
    const respuesta = await request.get(ruta);

    expect([ruta, respuesta.headers()["cache-control"]]).toEqual([ruta, expect.stringContaining("no-store")]);
  }
});

test("registrar, entrar, llegar a «Ahora» y volver a entrar sin violaciones", async ({ nav }) => {
  const violaciones = await vigilar(nav.page);

  await registrar(nav, await crearPersona());
  await nav.tocar(t.BOTONES.continuar);
  await enAhora(nav);
  await hastaEntrar(nav);
  await nav.tocar(t.BOTONES.entrar(EQUIPO));
  await enAhora(nav);
  await nav.page.reload();
  await enAhora(nav);

  expect(violaciones).toEqual([]);
});

/** Quita cabeceras a la entrada, la abre dentro de un marco y dice en qué dirección quedó el marco. */
async function enUnMarco(page: Page, quitar: string[]): Promise<string | undefined> {
  // En la misma dirección: a una página de otro sitio, Chromium le bloquea localhost aunque no haya cabeceras.
  const contenedora = `${ORIGEN}/pagina-con-marco`;
  await page.route(contenedora, (ruta) =>
    ruta.fulfill({ contentType: "text/html", body: `<iframe src="${ORIGEN}/"></iframe>` }),
  );
  await page.route(`${ORIGEN}/`, async (ruta) => {
    const respuesta = await ruta.fetch();
    const quedan = Object.entries(respuesta.headers()).filter(([nombre]) => !quitar.includes(nombre));
    await ruta.fulfill({ response: respuesta, headers: Object.fromEntries(quedan) });
  });
  // `goto` espera a que el marco termine, cargado o bloqueado.
  await page.goto(contenedora);
  return page.frames()[1]?.url();
}

const BLOQUEADO = "chrome-error://chromewebdata/";
for (const [caso, quitar, queda] of [
  ["con las dos cabeceras no se abre", [], BLOQUEADO],
  ["basta la política para que no se abra", ["x-frame-options"], BLOQUEADO],
  ["basta X-Frame-Options para que no se abra", [CSP], BLOQUEADO],
  ["control: sin las dos, sí se abre", [CSP, "x-frame-options"], `${ORIGEN}/`],
] as const) {
  test(`dentro de un marco, ${caso}`, async ({ page }) => {
    expect(await enUnMarco(page, [...quitar])).toBe(queda);
  });
}

test("la dirección no sale hacia otros sitios", async ({ request }) => {
  expect((await request.get("/")).headers()["referrer-policy"]).toBe("no-referrer");
});

test("ninguna página propia es estática: no recibiría el nonce", () => {
  const manifiesto = JSON.parse(readFileSync(".next/prerender-manifest.json", "utf8")) as { routes: object };

  // La de error general es de Next.
  expect(Object.keys(manifiesto.routes)).toEqual(["/_global-error"]);
});

test("la 404 se ve con sus estilos y lleva al inicio", async ({ nav }) => {
  const violaciones = await vigilar(nav.page);

  const respuesta = await nav.page.goto("/buscada-inventada");

  expect(respuesta!.status()).toBe(404);
  await nav.titulo("No encontré esa página.");
  await expect(nav.page.getByRole("main")).toHaveCSS("background-color", "rgb(9, 9, 13)");
  await expect(nav.page.getByRole("main")).not.toContainText("buscada-inventada");
  const enlace = nav.page.getByRole("link", { name: "Ir al inicio" });
  expect((await enlace.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await enlace.click();
  await nav.titulo(t.ENTRAR.titulo);
  expect(violaciones).toEqual([]);
});
