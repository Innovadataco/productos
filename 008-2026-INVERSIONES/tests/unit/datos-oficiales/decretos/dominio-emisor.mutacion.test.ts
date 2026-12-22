// INV-SPEC-17 / D-042 · control de MUTACIÓN del dominio del emisor: nueve mutaciones que las pruebas deben matar, cada una con la prueba que la detecta.
//   (1) `endsWith` sin el punto · (2) `includes` · (3) sin la forma canónica · (4) sin la revisión de usuario y puerto · (5) saltar la comparación en
//   `planificarTodos` · (6) una especie sin dominio «acepta todo» · (7) el dominio de OTRA especie (en la escritura, en `datos.ts` o en la hoja) ·
//   (8) borrar el CHECK de la columna (lo frena el guardián del esquema) · (9) el rótulo del emisor sale «SFC».
// Cómo se mata cada una (molde: `patrones.mutacion.test.ts`, «reconstruido sin esa alternativa, ya no»):
// - `dominio-emisor.mutantes.ts` es un MODELO corto e independiente del módulo; sin mutar, da lo mismo que la batería y que el módulo real (si el módulo
//   se desviara del modelo, este control no valdría: la prueba lo exige). Con cada interruptor, el modelo se equivoca en casos CONCRETOS de la batería.
// - Los mismos mutantes se enchufan en `referenciaAceptada` (el módulo real se sustituye por el mutante con `vi.mock`) y se corren los CONSUMIDORES reales:
//   la escritura (`planificarTodos`), el pintado (`referenciaOficial`) y la hoja (`armarDividendos`). Un mutante «mata» si hace fallar a un consumidor en
//   un caso en que, sin mutar, no fallaba. Esto exige que esos tres decidan SOLO con `referenciaAceptada` (lo ata la prueba de cableado de abajo).
// - (8) se ata aquí al texto (el CHECK en la migración y en el guardián) y se muerde de verdad en tests/integracion/guardian-esquema.test.ts.
// Solo dominios ficticios.
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import type { DecretoLeido } from "@/datos-oficiales/decretos/filas";
import type { DecretoResuelto } from "@/datos-oficiales/decretos/guardar";
import type { Variante } from "./dominio-emisor.mutantes";

const estado = vi.hoisted(() => ({ variante: null as Variante | null }));
vi.mock("@/datos-oficiales/decretos/dominio-emisor", async (original) => {
  const real = await original<typeof import("@/datos-oficiales/decretos/dominio-emisor")>();
  const { referenciaAceptadaModelo } = await import("./dominio-emisor.mutantes");
  return {
    ...real,
    referenciaAceptada: (referencia: string, dominio: string | null) =>
      estado.variante === null ? real.referenciaAceptada(referencia, dominio) : referenciaAceptadaModelo(referencia, dominio, estado.variante),
  };
});

import { referenciaOficial } from "@/app/datos-oficiales/fuentes";
import { planificarTodos } from "@/datos-oficiales/decretos/guardar";
import { hostEnDominio, referenciaAceptada } from "@/datos-oficiales/decretos/dominio-emisor";
import { armarDividendos } from "@/operar/hoja/dividendos";
import type { DatosEspecie, Seccion, DividendosEspecie } from "@/operar/hoja/tipos";
import { especieViva, proximo } from "../../operar/hoja/ficticio";
import { ACEPTADAS, DOMINIO, DOMINIO_B, HOSTS_EN_DOMINIO, RECHAZADAS, SIN_DOMINIO } from "./dominio-emisor.casos";
import { hostEnDominioModelo, referenciaAceptadaModelo } from "./dominio-emisor.mutantes";

const RAIZ = path.join(__dirname, "..", "..", "..", "..");
const TODAS = [...ACEPTADAS, ...RECHAZADAS];
const dia = (iso: string) => new Date(`${iso}T00:00:00Z`);

/** Las mutaciones del módulo y de sus consumidores, con lo que deben hacer fallar. */
const MUTANTES: readonly { readonly n: number; readonly nombre: string; readonly variante: Variante; readonly mata: readonly string[]; readonly casos: readonly string[] }[] = [
  { n: 1, nombre: "endsWith sin el punto", variante: { endsWithSinPunto: true }, mata: ["escribir", "pintar"], casos: ["otro dominio que termina igual, sin el límite de punto", "una letra pegada al dominio"] },
  { n: 2, nombre: "includes", variante: { includes: true }, mata: ["escribir", "pintar"], casos: ["el dominio del emisor como prefijo de otro", "otro dominio que termina igual, sin el límite de punto"] },
  { n: 3, nombre: "sin la forma canónica", variante: { sinCanonica: true }, mata: ["escribir", "pintar"], casos: ["el host en mayúsculas", "con el puerto por defecto escrito", "con un tabulador en la ruta", "con un salto de línea en la ruta", "con un espacio antes"] },
  { n: 4, nombre: "sin la revisión de usuario y puerto", variante: { sinUsuarioNiPuerto: true }, mata: ["escribir", "pintar"], casos: ["con usuario", "con usuario y clave", "con puerto"] },
  { n: 5, nombre: "saltar la comparación con el dominio", variante: { sinComparacion: true }, mata: ["escribir", "pintar", "hoja"], casos: ["otro dominio que termina igual, sin el límite de punto", "el dominio del emisor como prefijo de otro"] },
  { n: 6, nombre: "sin dominio guardado acepta todo", variante: { sinDominioAceptaTodo: true }, mata: ["escribir", "pintar"], casos: ["el https de un emisor, con la especie sin dominio", "un subdominio, con la especie sin dominio"] },
  { n: 7, nombre: "el dominio de otra especie", variante: { dominioDeOtraEspecie: true }, mata: ["escribir", "pintar", "hoja"], casos: ["dos especies: la referencia de A en A", "dos especies: la referencia de B en A"] },
  { n: 9, nombre: "el rótulo del emisor sale «SFC»", variante: { emisorRotuladoSfc: true }, mata: ["pintar", "hoja"], casos: ["el dominio del emisor, tal cual", "un subdominio del emisor"] },
];

describe("el modelo del control de mutación", () => {
  it("sin mutar, el modelo da lo que dice la batería (si no, las mutaciones no miden nada)", () => {
    for (const c of TODAS) expect(referenciaAceptadaModelo(c.referencia, DOMINIO), c.caso).toBe(c.con);
    for (const c of SIN_DOMINIO) expect(referenciaAceptadaModelo(c.referencia, null), c.caso).toBe(c.con);
    for (const [host, dominio, esperado] of HOSTS_EN_DOMINIO) expect(hostEnDominioModelo(host, dominio), `${host} en ${dominio}`).toBe(esperado);
  });

  it("y el módulo REAL da lo mismo que el modelo en toda la batería: el control es de ESTE código, no de otro", () => {
    for (const c of TODAS) expect(referenciaAceptada(c.referencia, DOMINIO), c.caso).toBe(referenciaAceptadaModelo(c.referencia, DOMINIO));
    for (const c of SIN_DOMINIO) expect(referenciaAceptada(c.referencia, null), c.caso).toBe(referenciaAceptadaModelo(c.referencia, null));
    for (const [host, dominio] of HOSTS_EN_DOMINIO) expect(hostEnDominio(host, dominio), `${host} en ${dominio}`).toBe(hostEnDominioModelo(host, dominio));
  });
});

describe("las mutaciones 1 a 4, 6 y 9, en el módulo: la batería se equivoca en casos concretos", () => {
  const casosMal = (v: Variante): string[] => [
    ...TODAS.filter((c) => referenciaAceptadaModelo(c.referencia, DOMINIO, v) !== c.con).map((c) => c.caso),
    ...SIN_DOMINIO.filter((c) => referenciaAceptadaModelo(c.referencia, null, v) !== c.con).map((c) => c.caso),
  ];

  it.each(MUTANTES.filter((m) => m.n !== 7))("($n) $nombre: la batería la mata en sus casos", (m) => {
    const mal = casosMal(m.variante);
    expect(mal.length, m.nombre).toBeGreaterThan(0);
    for (const caso of m.casos) expect(mal, `${m.nombre} · ${caso}`).toContain(caso);
  });

  it("(1) y (2) también se matan en la tabla de hostEnDominio, sin pasar por la referencia", () => {
    const mal = (v: Variante) => HOSTS_EN_DOMINIO.filter(([h, d, e]) => hostEnDominioModelo(h, d, v) !== e).map(([h]) => h);
    expect(mal({ endsWithSinPunto: true })).toEqual(expect.arrayContaining(["otro-emisor-ficticio.test", "xemisor-ficticio.test"]));
    expect(mal({ includes: true })).toEqual(expect.arrayContaining(["emisor-ficticio.test.otro.test", "emisor-ficticio.test.test", "emisor-ficticio.test-otro.test"]));
    expect(mal({})).toEqual([]);
  });
});

// ───────────── Los consumidores reales con cada mutante enchufado ─────────────

const DECRETO: DecretoLeido = {
  linea: 2, especie: "FICTA", tipo: "ORDINARIO", fechaAnuncio: dia("2027-01-12"), cuota: 1, valorPorAccion: "44", moneda: "COP",
  fechaEx: dia("2027-03-15"), fechaPago: dia("2027-03-29"), referencia: "sfc:FICT-1", anulada: false, nota: null,
};
const resuelto = (instrumentoId: string, referencia: string, linea = 2): DecretoResuelto => ({ instrumentoId, fila: { decreto: { ...DECRETO, referencia, linea }, crudo: {} } });
const escribir = (instrumentoId: string, referencia: string, dominios: ReadonlyMap<string, string | null>): string =>
  planificarTodos([resuelto(instrumentoId, referencia)], new Map(), dominios).hallazgos.map((h) => h.codigo).join(",") || "ok";
const pintar = (referencia: string, dominio: string | null): string => {
  const r = referenciaOficial(referencia, dominio);
  return r.tipo === "ENLACE" ? `ENLACE:${(r as { fuente?: string }).fuente}` : r.tipo;
};
const hojaDe = (instrumentoId: string, dominioEmisor: string | null, referenciaOficialDelDecreto: string): string | null => {
  const base = especieViva();
  const datos = { ...base, instrumento: { ...base.instrumento, id: instrumentoId, dominioEmisor }, proximos: [proximo({ instrumentoId, referenciaOficial: referenciaOficialDelDecreto })] } as unknown as DatosEspecie;
  const s: Seccion<DividendosEspecie> = armarDividendos(datos);
  return s.tipo === "OK" ? (s.valor.proximos[0]?.fuente ?? null) : "SIN_SECCION";
};

/** Lo que cada consumidor debe decir, caso por caso; devuelve los que NO dice (claves «consumidor|caso»). */
function discrepancias(): ReadonlySet<string> {
  const mal = new Set<string>();
  const A = new Map<string, string | null>([["ins-a", DOMINIO]]);
  const SIN = new Map<string, string | null>([["ins-a", null]]);
  const DOS = new Map<string, string | null>([["ins-a", DOMINIO], ["ins-b", DOMINIO_B]]);
  const anotar = (consumidor: string, caso: string, obtenido: unknown, esperado: unknown) => {
    if (obtenido !== esperado) mal.add(`${consumidor}|${caso}`);
  };
  for (const c of TODAS) {
    anotar("escribir", c.caso, escribir("ins-a", c.referencia, A), c.con === null ? "REFERENCIA_FUERA_DEL_EMISOR" : "ok");
    anotar("pintar", c.caso, pintar(c.referencia, DOMINIO), c.con === null ? "TEXTO" : c.referencia.startsWith("sfc:") ? "RADICADO" : `ENLACE:${c.con}`);
    anotar("hoja", c.caso, hojaDe("ins-a", DOMINIO, c.referencia), c.con);
  }
  for (const c of SIN_DOMINIO) {
    anotar("escribir", c.caso, escribir("ins-a", c.referencia, SIN), c.con === null ? "EMISOR_SIN_DOMINIO" : "ok");
    anotar("pintar", c.caso, pintar(c.referencia, null), c.con === null ? "TEXTO" : c.referencia.startsWith("sfc:") ? "RADICADO" : `ENLACE:${c.con}`);
    anotar("hoja", c.caso, hojaDe("ins-a", null, c.referencia), c.con);
  }
  // Dos especies, cada una con SU dominio: la referencia de cada una vale en ella y no en la otra.
  const refA = "https://emisor-ficticio.test/x";
  const refB = "https://otro-emisor-ficticio.test/x";
  anotar("escribir", "dos especies: la referencia de A en A", escribir("ins-a", refA, DOS), "ok");
  anotar("escribir", "dos especies: la referencia de B en B", escribir("ins-b", refB, DOS), "ok");
  anotar("escribir", "dos especies: la referencia de B en A", escribir("ins-a", refB, DOS), "REFERENCIA_FUERA_DEL_EMISOR");
  anotar("escribir", "dos especies: la referencia de A en B", escribir("ins-b", refA, DOS), "REFERENCIA_FUERA_DEL_EMISOR");
  anotar("pintar", "dos especies: la referencia de A en A", pintar(refA, DOMINIO), "ENLACE:EMISOR");
  anotar("pintar", "dos especies: la referencia de B en B", pintar(refB, DOMINIO_B), "ENLACE:EMISOR");
  anotar("pintar", "dos especies: la referencia de B en A", pintar(refB, DOMINIO), "TEXTO");
  anotar("pintar", "dos especies: la referencia de A en B", pintar(refA, DOMINIO_B), "TEXTO");
  anotar("hoja", "dos especies: la referencia de A en A", hojaDe("ins-a", DOMINIO, refA), "EMISOR");
  anotar("hoja", "dos especies: la referencia de B en B", hojaDe("ins-b", DOMINIO_B, refB), "EMISOR");
  anotar("hoja", "dos especies: la referencia de B en A", hojaDe("ins-a", DOMINIO, refB), null);
  return mal;
}

function conMutante<T>(variante: Variante | null, correr: () => T): T {
  estado.variante = variante;
  try {
    return correr();
  } finally {
    estado.variante = null;
  }
}

describe("los consumidores reales matan cada mutación (un mutante mata si rompe un caso que sin mutar andaba)", () => {
  it("sin mutar, escribir, pintar y la hoja dicen lo que la batería: ninguna discrepancia", () => {
    expect([...conMutante(null, discrepancias)].sort()).toEqual([]);
  });

  it.each(MUTANTES)("($n) $nombre: rompe casos nuevos en $mata", (m) => {
    const base = conMutante(null, discrepancias);
    const nuevas = [...conMutante(m.variante, discrepancias)].filter((k) => !base.has(k));
    expect(nuevas.length, m.nombre).toBeGreaterThan(0);
    for (const consumidor of m.mata) expect(nuevas.some((k) => k.startsWith(`${consumidor}|`)), `${m.nombre} · ${consumidor}`).toBe(true);
  });
});

describe("el cableado: escribir, pintar y la hoja deciden con `referenciaAceptada` y con nada más (si no, los mutantes de arriba no los alcanzan)", () => {
  const src = (ruta: string) => readFileSync(path.join(RAIZ, "src", ...ruta.split("/")), "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
  const IMPORTA = /import\s*\{[^}]*\breferenciaAceptada\b[^}]*\}\s*from\s*["'][^"']*dominio-emisor["']/;

  it.each(["datos-oficiales/decretos/guardar.ts", "app/datos-oficiales/fuentes.ts"])("%s importa y llama a referenciaAceptada", (ruta) => {
    const t = src(ruta);
    expect(t, ruta).toMatch(IMPORTA);
    expect(t, ruta).toMatch(/\breferenciaAceptada\(/);
  });

  it("ni la escritura ni la hoja comparan hosts por su cuenta (nada de endsWith ni new URL, ni la lista de hosts de la BVC de la hoja): el host lo decide el módulo del dominio", () => {
    expect(src("datos-oficiales/decretos/guardar.ts")).not.toMatch(/\.endsWith\(|new URL\(/);
    expect(src("operar/hoja/dividendos.ts")).not.toMatch(/\.endsWith\(|\.includes\(|new URL\(|HOSTS_BVC/);
  });
});

describe("(8) borrar el CHECK de la columna lo frena el guardián del esquema", () => {
  const migraciones = readdirSync(path.join(RAIZ, "prisma", "migrations"), { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort();
  const sql = (n: string) => readFileSync(path.join(RAIZ, "prisma", "migrations", n, "migration.sql"), "utf8");

  it("una migración crea la columna \"dominioEmisor\" y el CHECK instrumento_dominio_emisor_chk", () => {
    const con = migraciones.filter((n) => /instrumento_dominio_emisor_chk/.test(sql(n)));
    expect(con).toHaveLength(1);
    expect(sql(con[0]!)).toMatch(/ALTER TABLE "instrumento" ADD COLUMN\s+"dominioEmisor" TEXT/);
  });

  it("scripts/verificar-esquema.sql nombra el CHECK (el guardián lo exige: si se borra, el CI lo frena); el caso que lo muerde está en guardian-esquema.test.ts", () => {
    expect(readFileSync(path.join(RAIZ, "scripts", "verificar-esquema.sql"), "utf8")).toContain("instrumento_dominio_emisor_chk");
    expect(readFileSync(path.join(RAIZ, "tests", "integracion", "guardian-esquema.test.ts"), "utf8")).toContain("instrumento_dominio_emisor_chk");
  });
});
