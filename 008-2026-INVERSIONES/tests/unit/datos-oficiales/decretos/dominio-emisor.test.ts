// INV-SPEC-17 / D-042 · el módulo puro del dominio del emisor (src/datos-oficiales/decretos/dominio-emisor.ts): qué dominio se guarda de una
// especie (`validarDominioEmisor`), de qué host es una referencia (`hostDeReferencia`), cuándo un host es del dominio (`hostEnDominio`, con
// límite de punto) y quién respalda una referencia (`referenciaAceptada`: SFC, BVC, EMISOR o nadie). La batería de casos es única y la
// comparte el control de mutación (dominio-emisor.mutacion.test.ts). Solo dominios ficticios (`.test`) y rangos de documentación para IP.
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { hostDeReferencia, hostEnDominio, referenciaAceptada, validarDominioEmisor } from "@/datos-oficiales/decretos/dominio-emisor";
import { ACEPTADAS, DOMINIO, DOMINIOS_BUENOS, DOMINIOS_MALOS, DOMINIO_B, HOSTS_EN_DOMINIO, HOSTS_MALOS, NO_TEXTOS, RECHAZADAS, SIN_DOMINIO } from "./dominio-emisor.casos";

describe("validarDominioEmisor · el dominio que se guarda de una especie", () => {
  it.each(DOMINIOS_BUENOS)("%s se acepta y se guarda tal cual", (texto) => {
    expect(validarDominioEmisor(texto)).toEqual({ ok: true, dominio: texto });
  });

  it.each(DOMINIOS_MALOS.map((c) => [c.caso, c.texto] as const))("se rechaza: %j", (_caso, texto) => {
    const r = validarDominioEmisor(texto);
    expect(r.ok).toBe(false);
  });

  it.each(NO_TEXTOS.map((v) => [typeof v, v] as const))("lo que no es texto (%s) se rechaza sin lanzar", (_tipo, valor) => {
    expect(validarDominioEmisor(valor)).toMatchObject({ ok: false });
  });

  it("el motivo es un código fijo (MAYÚSCULAS y guion bajo) y NUNCA repite lo que se escribió: el dominio no sale en mensajes", () => {
    for (const { texto } of DOMINIOS_MALOS.filter((c) => c.texto.trim() !== "")) {
      const r = validarDominioEmisor(texto);
      if (r.ok) throw new Error(`debía rechazarse: ${JSON.stringify(texto)}`);
      expect(r.motivo, texto).toMatch(/^[A-Z][A-Z_]*[A-Z]$/);
      expect(JSON.stringify(r), texto).not.toContain(texto);
    }
  });

  it("el tope es de 253 caracteres: el caso bueno más largo mide 253 y el malo más corto de los largos mide 254 (los casos se cuentan, no se suponen)", () => {
    expect(Math.max(...DOMINIOS_BUENOS.map((d) => d.length))).toBe(253);
    expect(DOMINIOS_MALOS.find((c) => c.caso === "de 254 caracteres")?.texto.length).toBe(254);
  });

  it("un dominio que EMPIEZA por «www.» se rechaza (se guarda el registrable; sus subdominios, www incluido, los cubre hostEnDominio); «www» en otro lugar o pegado a otra palabra sí vale", () => {
    for (const www of ["www.emisor-ficticio.test", "www.ir.emisor-ficticio.test", "www.a.b"]) {
      const r = validarDominioEmisor(www);
      expect(r, www).toMatchObject({ ok: false });
      expect(JSON.stringify(r), www).not.toContain(www);
    }
    for (const bueno of ["wwwemisor-ficticio.test", "www2.emisor-ficticio.test", "ir.www.emisor-ficticio.test", "emisor-www.test"]) expect(validarDominioEmisor(bueno), bueno).toEqual({ ok: true, dominio: bueno });
    // El subdominio www de un dominio guardado sin www sigue valiendo como referencia.
    expect(referenciaAceptada("https://www.emisor-ficticio.test/x", DOMINIO)).toBe("EMISOR");
  });

  it("la lista de primeras etiquetas genéricas es la de la decisión: com, net, org, gov, gob, edu, mil, nom, co y ac (cada una sola, con otra etiqueta detrás)", () => {
    for (const generica of ["com", "net", "org", "gov", "gob", "edu", "mil", "nom", "co", "ac"]) {
      expect(validarDominioEmisor(`${generica}.pais`).ok, generica).toBe(false);
      expect(validarDominioEmisor(`emisor-ficticio.${generica}`).ok, `emisor-ficticio.${generica}`).toBe(true);
    }
  });
});

describe("referenciaAceptada · el dominio guardado que no pasa validarDominioEmisor NO respalda ningún enlace (falla cerrado)", () => {
  // Lo escribe inv_dueno por psql y la base solo exige FORMATO: la app revalida al leer. Con un dominio inválido, «https://evil.<dominio>/a» no es del emisor.
  const INVALIDOS_GUARDADOS = ["com.co", "gov.co", "co.uk", "www.emisor-ficticio.test", "www.ir.emisor-ficticio.test", "a-xn--b.test", "axn--b.test", "xn--emisr-ficticio-ubb.test", "emisor"];
  // Estos dos NO muerden la revalidación: la referencia en mayúscula o con punto final ya sale null por la forma canónica de hostDeReferencia, con o sin validarDominioEmisor.
  // Se prueban aparte (el dominio guardado es inválido igual) para que no se cuenten como cobertura de la revalidación.
  const INVALIDOS_POR_FORMA = ["EMISOR-FICTICIO.TEST", "emisor-ficticio.test."];


  it.each(INVALIDOS_GUARDADOS)("con el dominio guardado %j, ni el dominio ni un subdominio suyo son EMISOR", (guardado) => {
    expect(validarDominioEmisor(guardado).ok, `${guardado} debía ser inválido`).toBe(false);
    expect(referenciaAceptada(`https://evil.${guardado}/a`, guardado)).toBeNull();
    expect(referenciaAceptada(`https://${guardado}/a`, guardado)).toBeNull();
  });

  it.each(INVALIDOS_POR_FORMA)("con el dominio guardado %j (inválido por su forma; no muerde la revalidación), tampoco respalda nada", (guardado) => {
    expect(validarDominioEmisor(guardado).ok).toBe(false);
    expect(referenciaAceptada(`https://evil.${guardado}/a`, guardado)).toBeNull();
    expect(referenciaAceptada(`https://${guardado}/a`, guardado)).toBeNull();
  });

  it("un dominio guardado inválido no le quita nada a la SFC, la BVC ni al radicado", () => {
    for (const guardado of [...INVALIDOS_GUARDADOS, ...INVALIDOS_POR_FORMA]) {
      expect(referenciaAceptada("https://www.superfinanciera.gov.co/a", guardado), guardado).toBe("SFC");
      expect(referenciaAceptada("https://www.bvc.com.co/a", guardado), guardado).toBe("BVC");
      expect(referenciaAceptada("sfc:FICT-1", guardado), guardado).toBe("SFC");
    }
  });

  it("un dominio guardado que no es texto (o está vacío) tampoco respalda nada", () => {
    for (const guardado of [undefined, 7, {}, ""] as const) expect(referenciaAceptada("https://emisor-ficticio.test/a", guardado as never), String(guardado)).toBeNull();
  });

  it("el dominio válido sigue igual: el dominio y sus subdominios son EMISOR", () => {
    expect(referenciaAceptada("https://emisor-ficticio.test/a", DOMINIO)).toBe("EMISOR");
    expect(referenciaAceptada("https://ir.emisor-ficticio.test/a", DOMINIO)).toBe("EMISOR");
    expect(referenciaAceptada("https://evil.emisor-ficticio.test/a", DOMINIO)).toBe("EMISOR");
  });
});

describe("validarDominioEmisor · xn-- en CUALQUIER parte (como el CHECK de la base, position('xn--' ...) = 0)", () => {
  it.each(["a-xn--b.test", "axn--b.test", "ir.a-xn--b.test", "emisor-xn--.test"])("%s se rechaza con DOMINIO_PUNYCODE", (texto) => {
    expect(validarDominioEmisor(texto)).toEqual({ ok: false, motivo: "DOMINIO_PUNYCODE" });
  });
});

describe("hostDeReferencia · las etiquetas del host: el criterio del CHECK de la base (y un tope de 253 propio de la app)", () => {
  // Los de `checkLoRechaza: true`, si pasaran, harían reventar el INSERT con 23514 en vez de un código; el de 254 es solo la app, más estricta (el CHECK lo acepta).
  it.each(HOSTS_MALOS.map((c) => [c.referencia, c.caso] as const))("%s (%s): null, y no es del emisor", (referencia) => {
    expect(hostDeReferencia(referencia)).toBeNull();
    expect(referenciaAceptada(referencia, DOMINIO)).toBeNull();
    expect(referenciaAceptada(referencia, "emisor-ficticio.test")).toBeNull();
  });

  it("las etiquetas de 63 caracteres y un host de 253 siguen valiendo; SFC y BVC siguen valiendo", () => {
    const host253 = `${"a".repeat(63)}.${"b".repeat(63)}.${"c".repeat(63)}.${"d".repeat(56)}.test`;
    expect(host253.length).toBe(253);
    expect(hostDeReferencia(`https://${host253}/a`)).toBe(host253);
    expect(hostDeReferencia(`https://${"a".repeat(63)}.emisor-ficticio.test/a`)).toBe(`${"a".repeat(63)}.emisor-ficticio.test`);
    expect(hostDeReferencia("https://a-b.emisor-ficticio.test/a")).toBe("a-b.emisor-ficticio.test");
    expect(hostDeReferencia("https://www.superfinanciera.gov.co/a")).toBe("www.superfinanciera.gov.co");
    expect(hostDeReferencia("https://www.bvc.com.co/a")).toBe("www.bvc.com.co");
  });

  it("el tope del host: uno de 253 caracteres cabe y uno de 254 no", () => {
    const base = `${"b".repeat(63)}.${"c".repeat(63)}.${"d".repeat(63)}.${"e".repeat(56)}.test`;
    expect(base.length).toBe(253);
    expect(hostDeReferencia(`https://${base}/a`)).toBe(base);
    expect(hostDeReferencia(`https://${base}x/a`)).toBeNull();
  });
});

describe("hostDeReferencia · la ruta del CHECK: al menos UN carácter después de la barra del host, contando «?» y «#» aunque queden vacíos", () => {
  it.each([
    ["https://www.superfinanciera.gov.co/?id=1", "SFC"],
    ["https://www.bvc.com.co/?id=1", "BVC"],
    ["https://emisor-ficticio.test/?id=1", "EMISOR"],
    ["https://emisor-ficticio.test/#parte", "EMISOR"],
    ["https://emisor-ficticio.test/?", "EMISOR"],
    ["https://emisor-ficticio.test/#", "EMISOR"],
    ["https://emisor-ficticio.test/?#", "EMISOR"],
    ["https://www.superfinanciera.gov.co/?", "SFC"],
    ["https://www.bvc.com.co/#", "BVC"],
  ] as const)("%s respalda %s", (referencia, esperado) => {
    expect(referenciaAceptada(referencia, DOMINIO)).toBe(esperado);
  });

  it.each(["https://emisor-ficticio.test/?", "https://emisor-ficticio.test/#", "https://emisor-ficticio.test/?#"])("%s da su host (el CHECK lo acepta)", (referencia) => {
    expect(hostDeReferencia(referencia)).toBe("emisor-ficticio.test");
  });

  it.each(["https://emisor-ficticio.test/", "https://emisor-ficticio.test", "https://www.superfinanciera.gov.co/", "https://www.superfinanciera.gov.co"])("%s (sin nada después de la barra): null", (referencia) => {
    expect(referenciaAceptada(referencia, DOMINIO)).toBeNull();
    expect(hostDeReferencia(referencia)).toBeNull();
  });
});

describe("hostEnDominio · igual o subdominio, con límite de punto", () => {
  it.each(HOSTS_EN_DOMINIO)("%s en %s: %s", (host, dominio, esperado) => {
    expect(hostEnDominio(host, dominio)).toBe(esperado);
  });
});

describe("hostDeReferencia · el host de una https en forma canónica y bien formada", () => {
  it.each([...ACEPTADAS, ...RECHAZADAS].filter((c) => c.buenaForma).map((c) => [c.caso, c.referencia] as const))("bien formada, da su host: %s", (_caso, referencia) => {
    expect(hostDeReferencia(referencia)).toBe(new URL(referencia).hostname);
  });

  it.each([...ACEPTADAS, ...RECHAZADAS].filter((c) => !c.buenaForma).map((c) => [c.caso, c.referencia] as const))("mal formada, da null: %s", (_caso, referencia) => {
    expect(hostDeReferencia(referencia)).toBeNull();
  });

  it("el host es el que abriría el navegador: el de la referencia, en minúsculas y sin usuario", () => {
    expect(hostDeReferencia("https://ir.emisor-ficticio.test/x")).toBe("ir.emisor-ficticio.test");
    expect(hostDeReferencia("https://www.bvc.com.co/ficticio/aviso")).toBe("www.bvc.com.co");
  });

  it("lo que no es texto de una referencia no lanza: null", () => {
    for (const v of [undefined, null, 7, {}] as const) expect(hostDeReferencia(v as never)).toBeNull();
  });
});

describe("referenciaAceptada · quién respalda la referencia, con el dominio de la especie", () => {
  it.each([...ACEPTADAS, ...RECHAZADAS].map((c) => [c.caso, c.referencia, c.con] as const))("con su dominio guardado: %s", (_caso, referencia, esperado) => {
    expect(referenciaAceptada(referencia, DOMINIO)).toBe(esperado);
  });

  it.each(SIN_DOMINIO.map((c) => [c.caso, c.referencia, c.con] as const))("la especie sin dominio guardado (null): %s", (_caso, referencia, esperado) => {
    expect(referenciaAceptada(referencia, null)).toBe(esperado);
  });

  it("el dominio de OTRA especie no vale: el https de B no es de A, ni al revés", () => {
    expect(referenciaAceptada("https://otro-emisor-ficticio.test/x", DOMINIO)).toBeNull();
    expect(referenciaAceptada("https://otro-emisor-ficticio.test/x", DOMINIO_B)).toBe("EMISOR");
    expect(referenciaAceptada("https://emisor-ficticio.test/x", DOMINIO_B)).toBeNull();
    expect(referenciaAceptada("https://ir.emisor-ficticio.test/x", DOMINIO_B)).toBeNull();
  });

  it("SFC, BVC y el radicado valen con cualquier dominio (o ninguno) y no dependen de él", () => {
    for (const dominio of [null, DOMINIO, DOMINIO_B]) {
      expect(referenciaAceptada("https://www.superfinanciera.gov.co/ficticio/x", dominio)).toBe("SFC");
      expect(referenciaAceptada("https://www.bvc.com.co/ficticio/x", dominio)).toBe("BVC");
      expect(referenciaAceptada("sfc:FICT-1", dominio)).toBe("SFC");
    }
  });

  it("los hosts de la SFC y la BVC son exactos: la SFC sin «www», un subdominio o el mismo nombre en otro dominio no son SFC", () => {
    for (const ref of ["https://superfinanciera.gov.co/x", "https://ir.www.bvc.com.co/x", "https://www.superfinanciera.gov.co.otro.test/x", "https://www.datos.gov.co/x"]) {
      expect(referenciaAceptada(ref, null), ref).toBeNull();
      expect(referenciaAceptada(ref, DOMINIO), ref).toBeNull();
    }
  });

  it("un dominio guardado que fuera la SFC o la BVC no le da el rótulo del emisor: sale como SFC o BVC", () => {
    expect(referenciaAceptada("https://www.bvc.com.co/ficticio/x", "www.bvc.com.co")).toBe("BVC");
    expect(referenciaAceptada("https://www.superfinanciera.gov.co/ficticio/x", "www.superfinanciera.gov.co")).toBe("SFC");
  });

  it("lo que no es texto de una referencia no lanza: null", () => {
    for (const v of [undefined, null, 7, {}] as const) expect(referenciaAceptada(v as never, DOMINIO)).toBeNull();
  });
});

describe("el módulo es puro y no trae ningún dominio de verdad", () => {
  const fuente = readFileSync(path.join(__dirname, "..", "..", "..", "..", "src", "datos-oficiales", "decretos", "dominio-emisor.ts"), "utf8");
  const codigo = fuente.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");

  it("sin importaciones (ni de paquetes ni de otros módulos): lo puede importar la pantalla sin arrastrar nada", () => {
    expect([...codigo.matchAll(/^\s*import\s[^;]*;?/gm)].map((m) => m[0].trim())).toEqual([]);
    expect(codigo).not.toMatch(/\brequire\s*\(|\bimport\s*\(/);
  });

  it("sin dominios de emisores (solo los de la SFC y la BVC, que son públicos y fijos)", () => {
    const dominios = [...codigo.matchAll(/["'`]([a-z0-9-]+(?:\.[a-z0-9-]+)+)["'`]/g)].map((m) => m[1]!).filter((d) => !/^(www\.)?(superfinanciera\.gov\.co|bvc\.com\.co)$/.test(d));
    expect(dominios).toEqual([]);
  });
});
