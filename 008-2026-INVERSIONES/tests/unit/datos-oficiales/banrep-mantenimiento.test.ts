// INV-SPEC-25 (parte A): BANREP_MANTENIMIENTO. El SDMX viejo de BanRep (nsi-jax-ws) está retirado y responde, a todo,
// un 200 SIN Content-Type con una página HTML «sitio en mantenimiento» corta. Se reconoce por la FORMA (estado 200, sin
// el encabezado, cuerpo HTML corto que es un documento), no por una frase; el cuerpo se lee con tope y nunca se copia a un
// código, un detalle ni un reporte. Todo sin red: `buscar` es un doble; las páginas son INVENTADAS (el texto real de BanRep
// no está aquí). Cada regla tiene su caso a ambos lados, para que un cambio en cualquiera de ellas ponga una prueba en rojo.
import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { exportarBanrep, type OrigenBanrep } from "@/datos-oficiales/fuentes/banrep-exportar";
import { TIEMPO_MAXIMO_BANREP_MS, pedirSdmxBanrep } from "@/datos-oficiales/fuentes/banrep-pedido";
import { reporteExportacionBanrep } from "@/datos-oficiales/fuentes/banrep-reporte";
import { serieBanrep } from "@/datos-oficiales/fuentes/banrep-series";
import type { BuscarHttp, InitHttp, RespuestaHttp } from "@/lib/http-acotado";
import { CAPTCHA_FICTICIO, MENSAJE_TPM, bytesDe } from "./banrep.ficticio";

const RAIZ = path.join(__dirname, "..", "..", "..");
const TPM = serieBanrep("TPM")!;
const DESDE = new Date(Date.UTC(2019, 4, 7));
const URL_TPM = "https://totoro.banrep.gov.co/sdmx/rest/data/BANREP.CIE,DF_TPM/all/ALL/?startPeriod=2019";
/** El tope del cuerpo de la página de mantenimiento: la real pesa 8.108 bytes; 16.384 deja margen. */
const TOPE = 16_384;
const BYTES_PAGINA_REAL = 8_108;
const MARCA = "FICTMARCA-4613";
const TITULO = "Pausa ficticia del servicio";
const MENSAJE_MANTENIMIENTO =
  "BanRep respondió una página de sitio fuera de servicio, sin tipo de contenido: su SDMX viejo (nsi-jax-ws) está retirado; la fuente vigente es la de SUAMECA (`/sdmx/rest/data/BANREP.CIE,…`); si la dirección es otra y el mensaje persiste, avise al Líder";
/** El script del Mac corta cada línea de error a 300 bytes (`cut -c1-300`). */
const LARGO_MAXIMO_LINEA = 300;

const utf8 = (s: string): Uint8Array => new TextEncoder().encode(s);
const fallo = (codigo: string, detalle: string | null = null) => ({ ok: false, codigo, detalle });

/** Una página ficticia con la forma de la de mantenimiento (documento HTML) y exactamente `total` bytes (ASCII). */
function pagina(total: number, inicio = "<!DOCTYPE html>\n<html lang=\"es\">"): Uint8Array {
  const base = `${inicio}<head><meta charset="utf-8"><title>${TITULO}</title></head><body><h1>Volvemos pronto, dice el ficticio.</h1><p>${MARCA}</p></body></html>`;
  if (base.length > total) throw new Error("la página base no cabe en el total pedido");
  return utf8(base + " ".repeat(total - base.length));
}

interface Rastro { leidos: number; pulls: number; cancelado: boolean }
const rastroNuevo = (): Rastro => ({ leidos: 0, pulls: 0, cancelado: false });

/** El cuerpo en trozos de `trozo` bytes (a lo sumo `limite` en total; sin límite = infinito), con highWaterMark 0: sin leer por adelantado. */
function flujo(bytes: Uint8Array | null, rastro: Rastro, trozo = 1_000, relleno = 0x20): ReadableStream<Uint8Array> {
  let pos = 0;
  return new ReadableStream<Uint8Array>(
    {
      pull(c) {
        rastro.pulls += 1;
        if (bytes !== null && pos >= bytes.byteLength) return c.close();
        const siguiente = bytes === null ? new Uint8Array(trozo).fill(relleno) : bytes.slice(pos, pos + trozo);
        pos += siguiente.byteLength;
        rastro.leidos += siguiente.byteLength;
        c.enqueue(siguiente);
      },
      cancel() {
        rastro.cancelado = true;
      },
    },
    { highWaterMark: 0 },
  );
}

/** Una respuesta armada a mano: permite un 204 o un 206 con cuerpo, que `new Response` no deja o no distingue. */
const crudo = (status: number, body: ReadableStream<Uint8Array> | null, headers: Record<string, string> = {}): RespuestaHttp => ({
  ok: status >= 200 && status < 300, status, headers: new Headers(headers), body,
});
const devolviendo = (r: RespuestaHttp): BuscarHttp => async () => r;
/** `new Response(Uint8Array)` no trae Content-Type: es la forma real de la página de mantenimiento. */
const sinTipo = (cuerpo: Uint8Array, status = 200): BuscarHttp => async () => new Response(new Uint8Array(cuerpo), { status });
const conTipo = (cuerpo: Uint8Array, tipo: string): BuscarHttp => async () => new Response(new Uint8Array(cuerpo), { headers: { "content-type": tipo } });
const pedir = (buscar: BuscarHttp) => pedirSdmxBanrep(TPM, DESDE, buscar);

afterEach(() => {
  vi.useRealTimers();
});

describe("la página de mantenimiento reconocida por su forma: BANREP_MANTENIMIENTO", () => {
  it("200, sin Content-Type, un documento HTML corto (del tamaño de la real) con texto distinto al de BanRep", async () => {
    expect(await pedir(sinTipo(pagina(BYTES_PAGINA_REAL)))).toEqual(fallo("BANREP_MANTENIMIENTO"));
    expect(await pedir(sinTipo(pagina(300)))).toEqual(fallo("BANREP_MANTENIMIENTO"));
  });

  it("no depende de ninguna frase: el mismo documento con otro título y otro texto también lo es", async () => {
    const otra = utf8('<html><body>Otra cosa ficticia 7 7 7</body></html>');
    expect(await pedir(sinTipo(otra))).toEqual(fallo("BANREP_MANTENIMIENTO"));
  });

  it.each([
    ["doctype en minúsculas", "<!doctype html>"],
    ["DOCTYPE en mayúsculas", "<!DOCTYPE HTML>"],
    ["doctype con identificador", '<!DocType Html PUBLIC "-//W3C//DTD HTML 4.01//EN">'],
    ["sin doctype, <html>", "<html>"],
    ["<HTML> en mayúsculas con atributos", '<HTML LANG="es">'],
    ["espacios y saltos antes", "\r\n\t  <!doctype html>"],
    ["con BOM", "\uFEFF<!doctype html>"],
    ["BOM y espacios", "\uFEFF \n<html>"],
  ])("empieza como un documento HTML: %s", async (_caso, inicio) => {
    expect(await pedir(sinTipo(pagina(2_000, inicio)))).toEqual(fallo("BANREP_MANTENIMIENTO"));
  });

  it(`el tope del cuerpo es ${TOPE} bytes: con ${TOPE} es mantenimiento; con ${TOPE + 1} (un HTML mayor al tope), BANREP_TIPO`, async () => {
    expect(await pedir(sinTipo(pagina(TOPE)))).toEqual(fallo("BANREP_MANTENIMIENTO"));
    expect(await pedir(sinTipo(pagina(TOPE + 1)))).toEqual(fallo("BANREP_TIPO"));
    expect(await pedir(sinTipo(pagina(TOPE - 1)))).toEqual(fallo("BANREP_MANTENIMIENTO"));
  });

  it("un trozo a la vez: la forma no depende de cómo llegue el cuerpo", async () => {
    const r = rastroNuevo();
    expect(await pedir(devolviendo(crudo(200, flujo(pagina(BYTES_PAGINA_REAL), r, 7))))).toEqual(fallo("BANREP_MANTENIMIENTO"));
    expect(r.leidos).toBe(BYTES_PAGINA_REAL);
  });

  it("un solo pedido, a la URL nueva, solo con Accept y sin seguir redirecciones", async () => {
    const llamadas: [string, InitHttp][] = [];
    await pedir(async (url, init) => {
      llamadas.push([url, init]);
      return new Response(new Uint8Array(pagina(BYTES_PAGINA_REAL)));
    });
    expect(llamadas).toHaveLength(1);
    expect(llamadas[0]![0]).toBe(URL_TPM);
    expect(Object.keys(llamadas[0]![1].headers)).toEqual(["Accept"]);
    expect(llamadas[0]![1].redirect).toBe("error");
  });
});

describe("la misma respuesta sin tipo pero con otra forma sigue siendo BANREP_TIPO", () => {
  it.each([
    ["un JSON corto", utf8('{"estado":"fuera de servicio"}')],
    ["un JSON con forma de lista", utf8("[1,2,3]")],
    ["un XML con declaración", utf8('<?xml version="1.0" encoding="UTF-8"?><a>ficticio</a>')],
    ["un XML sin declaración", utf8("<a>ficticio</a>")],
    ["un SDMX ficticio entero, sin tipo", bytesDe(MENSAJE_TPM)],
    ["bytes binarios", new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0xff, 0xfe, 0x01])],
    ["texto plano", utf8("Sitio ficticio fuera de servicio, vuelva más tarde")],
    ["texto que menciona <html> pero no empieza por ahí", utf8("aviso: <html><body>x</body></html>")],
    ["un fragmento HTML que no es un documento", utf8("<div><p>Pausa ficticia</p></div>")],
    ["una etiqueta que solo empieza como html", utf8("<htmlx><body>x</body></htmlx>")],
    ["un doctype que no es html", utf8("<!DOCTYPE note><note>ficticio</note>")],
    ["un doctype que solo empieza como html (htmlx)", utf8("<!doctype htmlx><html><body>x</body></html>")],
    ["un doctype html con otro sufijo (html5)", utf8("<!DOCTYPE html5><html><body>x</body></html>")],
    ["un doctype html con guion y sufijo", utf8("<!doctype html-x><html><body>x</body></html>")],
    ["un cuerpo vacío", new Uint8Array(0)],
  ])("%s", async (_caso, cuerpo) => {
    expect(await pedir(sinTipo(cuerpo))).toEqual(fallo("BANREP_TIPO"));
  });

  it("un Content-Type vacío (el encabezado está, aunque sin valor) no es un encabezado ausente: BANREP_TIPO", async () => {
    expect(await pedir(devolviendo(crudo(200, flujo(pagina(1_000), rastroNuevo()), { "content-type": "" })))).toEqual(fallo("BANREP_TIPO"));
  });

  it("con otro tipo (JSON, octet-stream, texto plano) la página sigue siendo BANREP_TIPO", async () => {
    for (const tipo of ["application/json", "application/octet-stream", "text/plain"]) {
      expect(await pedir(conTipo(pagina(1_000), tipo)), tipo).toEqual(fallo("BANREP_TIPO"));
    }
  });
});

describe("con Content-Type text/html o XHTML sigue siendo BANREP_BLOQUEADO (HTML), sin leer el cuerpo", () => {
  it.each(["text/html", "TEXT/HTML; charset=utf-8", "application/xhtml+xml"])("%s", async (tipo) => {
    const r = rastroNuevo();
    expect(await pedir(devolviendo(crudo(200, flujo(pagina(1_000), r), { "content-type": tipo })))).toEqual(fallo("BANREP_BLOQUEADO", "HTML"));
    expect(r.leidos, "el cuerpo no se lee").toBe(0);
  });

  it("también la página de captcha de siempre", async () => {
    expect(await pedir(conTipo(utf8(CAPTCHA_FICTICIO), "text/html"))).toEqual(fallo("BANREP_BLOQUEADO", "HTML"));
  });
});

describe("solo un 200 es mantenimiento: cualquier otro estado conserva su código", () => {
  it("500, 503 y 404 sin tipo y con la página: BANREP_HTTP_<n>", async () => {
    for (const estado of [500, 503, 404]) {
      expect(await pedir(sinTipo(pagina(BYTES_PAGINA_REAL), estado)), String(estado)).toEqual(fallo(`BANREP_HTTP_${estado}`));
    }
  });

  it("403 y 429 sin tipo siguen siendo bloqueo (HTTP_<n>), no mantenimiento", async () => {
    expect(await pedir(sinTipo(pagina(BYTES_PAGINA_REAL), 403))).toEqual(fallo("BANREP_BLOQUEADO", "HTTP_403"));
    expect(await pedir(sinTipo(pagina(BYTES_PAGINA_REAL), 429))).toEqual(fallo("BANREP_BLOQUEADO", "HTTP_429"));
  });

  it("204, 201 y 206 (estados «ok» que no son 200) sin tipo y con la página: BANREP_TIPO, y su cuerpo no se lee", async () => {
    for (const estado of [204, 201, 206]) {
      const r = rastroNuevo();
      expect(await pedir(devolviendo(crudo(estado, flujo(pagina(BYTES_PAGINA_REAL), r)))), String(estado)).toEqual(fallo("BANREP_TIPO"));
      expect(r.leidos, `${estado}: sin leer`).toBe(0);
    }
  });

  it(`un content-length EXACTAMENTE igual al tope (${TOPE}) con una página de ${TOPE} bytes sí se lee: BANREP_MANTENIMIENTO`, async () => {
    const r = rastroNuevo();
    const respuesta = crudo(200, flujo(pagina(TOPE), r), { "content-length": String(TOPE) });
    expect(await pedir(devolviendo(respuesta))).toEqual(fallo("BANREP_MANTENIMIENTO"));
    expect(r.leidos).toBe(TOPE);
  });

  it("un cuerpo que ya declara más que el tope (content-length) no se lee: BANREP_TIPO", async () => {
    const r = rastroNuevo();
    const respuesta = crudo(200, flujo(pagina(1_000), r), { "content-length": String(TOPE + 1) });
    expect(await pedir(devolviendo(respuesta))).toEqual(fallo("BANREP_TIPO"));
    expect(r.leidos).toBe(0);
  });
});

describe("la lectura del cuerpo es acotada y respeta el aborto", () => {
  it.each([
    ["un HTML interminable", 0x20],
    ["un cuerpo interminable que no es HTML", 0x41],
  ])("%s: se cancela el flujo al pasar el tope y no se lee más (BANREP_TIPO)", async (_caso, relleno) => {
    const r = rastroNuevo();
    const inicio = utf8("<!doctype html><html>");
    const interminable = new ReadableStream<Uint8Array>(
      {
        pull(c) {
          r.pulls += 1;
          const trozo = new Uint8Array(1_000).fill(relleno);
          if (r.pulls === 1 && relleno === 0x20) trozo.set(inicio);
          r.leidos += trozo.byteLength;
          c.enqueue(trozo);
        },
        cancel() {
          r.cancelado = true;
        },
      },
      { highWaterMark: 0 },
    );
    expect(await pedir(devolviendo(crudo(200, interminable)))).toEqual(fallo("BANREP_TIPO"));
    expect(r.cancelado).toBe(true);
    expect(r.leidos).toBeGreaterThan(TOPE);
    expect(r.leidos).toBeLessThanOrEqual(TOPE + 1_000);
  });

  it("un solo trozo enorme (más del tope de golpe) también termina en BANREP_TIPO y cancela", async () => {
    const r = rastroNuevo();
    expect(await pedir(devolviendo(crudo(200, flujo(pagina(2_000_000), r, 2_000_000))))).toEqual(fallo("BANREP_TIPO"));
    expect(r.cancelado).toBe(true);
  });

  it("el aborto del pedido corta la lectura: el flujo se cancela y el resultado es BANREP_RED, sin esperar", async () => {
    vi.useFakeTimers();
    const r = rastroNuevo();
    const colgado = new ReadableStream<Uint8Array>(
      {
        pull(c) {
          r.pulls += 1;
          if (r.pulls === 1) return c.enqueue(pagina(500));
          return new Promise<void>(() => undefined);
        },
        cancel() {
          r.cancelado = true;
        },
      },
      { highWaterMark: 0 },
    );
    const p = pedir(devolviendo(crudo(200, colgado)));
    await vi.advanceTimersByTimeAsync(TIEMPO_MAXIMO_BANREP_MS);
    expect(await p).toEqual(fallo("BANREP_RED"));
    expect(r.cancelado, "se cancela el flujo al abortar").toBe(true);
  });

  it("si la respuesta llega cuando el plazo ya venció, no se lee nada y se cancela el flujo", async () => {
    vi.useFakeTimers();
    const r = rastroNuevo();
    const tarde: BuscarHttp = (_url, init) =>
      new Promise((resolver) => {
        init.signal.addEventListener("abort", () => resolver(crudo(200, flujo(pagina(BYTES_PAGINA_REAL), r))), { once: true });
      });
    const p = pedir(tarde);
    await vi.advanceTimersByTimeAsync(TIEMPO_MAXIMO_BANREP_MS);
    expect(await p).toEqual(fallo("BANREP_RED"));
    await vi.advanceTimersByTimeAsync(10);
    expect(r.leidos).toBe(0);
    expect(r.cancelado).toBe(true);
  });

  it("un flujo que falla a mitad de la lectura no lanza: BANREP_TIPO", async () => {
    const roto = new ReadableStream<Uint8Array>({
      start(c) {
        c.error(new TypeError("flujo roto ficticio"));
      },
    });
    const r = await pedir(devolviendo(crudo(200, roto)));
    expect(r).toEqual(fallo("BANREP_TIPO"));
  });

  it("una respuesta 200 sin cuerpo (body null) y sin tipo: BANREP_TIPO", async () => {
    expect(await pedir(devolviendo(crudo(200, null)))).toEqual(fallo("BANREP_TIPO"));
  });
});

describe("el reporte del mantenimiento: mensaje fijo, sin copiar la respuesta y sin mandar al navegador", () => {
  const SERIE = serieBanrep("TPM")!;
  const hoy = new Date(Date.UTC(2027, 3, 13));
  const exportar = (origen: OrigenBanrep) => exportarBanrep({ serie: SERIE, desde: new Date(Date.UTC(2027, 2, 15)), hasta: new Date(Date.UTC(2027, 2, 19)), hoy, origen });

  it("el fallo llega al reporte con su código y el mensaje exacto, salida 1", async () => {
    const r = await exportar({ tipo: "RED", buscar: sinTipo(pagina(BYTES_PAGINA_REAL)) });
    expect(r.fallo).toEqual(fallo("BANREP_MANTENIMIENTO"));
    expect(r.url).toBe("https://totoro.banrep.gov.co/sdmx/rest/data/BANREP.CIE,DF_TPM/all/ALL/?startPeriod=2027");
    const reporte = reporteExportacionBanrep(r);
    expect(reporte.codigoSalida).toBe(1);
    expect(reporte.lineas[0]).toBe(`❌ BANREP_MANTENIMIENTO · ${MENSAJE_MANTENIMIENTO}.`);
  });

  it("el reporte no copia nada del cuerpo ni del título de la página", async () => {
    const r = await exportar({ tipo: "RED", buscar: sinTipo(pagina(BYTES_PAGINA_REAL)) });
    const todo = JSON.stringify([r.fallo, reporteExportacionBanrep(r).lineas]);
    for (const dato of [MARCA, TITULO, "Volvemos pronto", "<html", "DOCTYPE"]) expect(todo, dato).not.toContain(dato);
  });

  it("el mensaje no afirma que no haya desafío: sin «desafío», y la línea cabe en los 300 bytes que deja el script del Mac", async () => {
    const r = await exportar({ tipo: "RED", buscar: sinTipo(pagina(BYTES_PAGINA_REAL)) });
    const lineas = reporteExportacionBanrep(r).lineas;
    expect(lineas).toHaveLength(1);
    expect(lineas[0]).not.toMatch(/desafío|navegador|No hay desafío/i);
    expect(Buffer.byteLength(lineas[0]!, "utf8")).toBeLessThan(LARGO_MAXIMO_LINEA);
    expect(lineas[0]).toContain("si la dirección es otra y el mensaje persiste, avise al Líder");
  });

  it("no manda abrir el navegador ni repetir con --archivo ni imprime la URL", async () => {
    const r = await exportar({ tipo: "RED", buscar: sinTipo(pagina(BYTES_PAGINA_REAL)) });
    const texto = reporteExportacionBanrep(r).lineas.join("\n");
    expect(texto).not.toMatch(/navegador/i);
    expect(texto).not.toContain("Abra en su");
    expect(texto).not.toContain("--archivo");
    expect(texto).not.toContain("desafío, lo resuelve");
    expect(texto).not.toContain("https://");
  });

  it("BANREP_BLOQUEADO (text/html) conserva su indicación: abrir la URL en el navegador y repetir con --archivo", async () => {
    const r = await exportar({ tipo: "RED", buscar: conTipo(utf8(CAPTCHA_FICTICIO), "text/html") });
    const lineas = reporteExportacionBanrep(r).lineas;
    expect(lineas).toHaveLength(3);
    expect(lineas[0]).toContain("❌ BANREP_BLOQUEADO (HTML)");
    expect(lineas[1]).toContain("Abra en su navegador https://totoro.banrep.gov.co/sdmx/rest/data/BANREP.CIE,DF_TPM/all/ALL/?startPeriod=2027");
    expect(lineas[1]).toContain("repita con --archivo <ruta>");
    expect(lineas[2]).toContain("Nada se evade");
  });

  it("con --archivo no hay Content-Type: una página HTML bajada sigue siendo BANREP_BLOQUEADO (sin cambio)", async () => {
    for (const bytes of [utf8(CAPTCHA_FICTICIO), pagina(BYTES_PAGINA_REAL)]) {
      const r = await exportar({ tipo: "ARCHIVO", bytes });
      expect(r.fallo).toEqual(fallo("BANREP_BLOQUEADO", "HTML"));
      const lineas = reporteExportacionBanrep(r).lineas;
      expect(lineas[0]).toContain("BANREP_BLOQUEADO (HTML)");
      expect(lineas[1]).toContain("Vuelva a bajarlo en su navegador");
    }
  });

  it("los demás códigos conservan su explicación", async () => {
    const r = await exportar({ tipo: "RED", buscar: sinTipo(utf8("[1]")) });
    expect(reporteExportacionBanrep(r).lineas[0]).toContain("BANREP_TIPO · BanRep respondió un tipo de contenido que no es el XML del SDMX");
  });
});

describe("el módulo del mantenimiento es puro", () => {
  const fuente = (nombre: string) => readFileSync(path.join(RAIZ, "src", "datos-oficiales", "fuentes", nombre), "utf8");

  it("no importa el lector XML ni el SDMX (el candado de los lectores acotados queda como está)", () => {
    const codigo = fuente("banrep-mantenimiento.ts");
    expect(codigo).not.toMatch(/xml-acotado|banrep-sdmx|zip-acotado/);
    expect(codigo).not.toMatch(/console\./);
  });

  it("el pedido lo usa y no toca el módulo compartido de HTTP (queda como en main)", () => {
    expect(fuente("banrep-pedido.ts")).toContain("banrep-mantenimiento");
    expect(readFileSync(path.join(RAIZ, "src", "lib", "http-acotado.ts"), "utf8")).not.toMatch(/MANTENIMIENTO/i);
  });
});
