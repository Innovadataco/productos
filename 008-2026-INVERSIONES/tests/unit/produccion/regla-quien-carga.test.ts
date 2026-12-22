// Candado de quién corre la carga de los datos del dueño en producción (decisión del CEO, 2026-11-21): la cabecera
// de armar-sobre.sh y de cargar-prod.sh dice «lo corre Jelk o quien él designe, con su autorización directa», y esa
// autorización la da Jelk en persona, no otra sesión. La regla vieja («nunca la Fábrica sola» / «nunca la Fábrica,
// que no lee los archivos privados») no vuelve. Fija el comentario, no la conducta: los scripts no saben quién los
// corre. AGENTS.md y el runbook (produccion.md §11) los alinea el frente de documentación.
//
// Única excepción (D-040, Jelk, 20-12-2026 23:04 COT): la carga automática diaria de `importar-series`, solo ese comando y
// solo las cuatro series públicas. Todo lo demás de la vía B sigue con la autorización directa de Jelk, en persona. La
// cita no se copia a otros scripts por descuido. Que la cita coincide con DECISIONES.md de la gestión se verifica a mano:
// esta prueba no lee fuera del repo.
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { leer008, ruta008 } from "./falsos";

const SCRIPTS = ["scripts/armar-sobre.sh", "scripts/cargar-prod.sh"] as const;

/** La cabecera del script: los comentarios del principio, hasta la primera línea que no lo es, en una sola línea. */
function cabecera(relativa: string): string {
  const lineas = leer008(relativa).split("\n");
  const fin = lineas.findIndex((l) => !l.startsWith("#"));
  return lineas
    .slice(0, fin === -1 ? lineas.length : fin)
    .map((l) => l.replace(/^#!?\s?/, ""))
    .join(" ")
    .replace(/\s+/g, " ");
}

const CITA = "Sí, autorizo la carga automática diaria";
const CUATRO_SERIES = ["TRM", "TPM", "IBR_3M_EA", "IPC_INDICE"] as const;
/** Los únicos scripts de `scripts/` que pueden traer la cita: los dos de la vía B y el de la carga diaria que la nombra. */
const CON_CITA = new Set(["scripts/armar-sobre.sh", "scripts/cargar-prod.sh", "scripts/series-diarias-mac.sh"]);

/** El tramo de la cabecera que define la excepción: desde «única excepción» hasta «Todo lo demás» (o el final). */
function tramoExcepcion(textoCabecera: string): string {
  const ini = textoCabecera.search(/[ÚU]NICA excepci[oó]n/i);
  if (ini === -1) return "";
  const resto = textoCabecera.slice(ini);
  const fin = resto.search(/Todo lo dem[aá]s/);
  return fin === -1 ? resto : resto.slice(0, fin);
}

/** ¿La excepción de la cabecera cubre este comando? Solo si la cabecera cita D-040 y nombra el comando en el tramo de la excepción. */
function excepcionAplica(textoCabecera: string, comando: string): boolean {
  const tramo = tramoExcepcion(textoCabecera);
  if (!tramo.includes("D-040") || !tramo.includes(CITA)) return false;
  const nombrados: string[] = tramo.match(/importar-[a-z]+/g) ?? [];
  return nombrados.includes(comando);
}

/** Texto de un archivo sin el «#» de comentario ni los saltos, para que la cita partida en dos líneas se encuentre. */
function planoSinComentario(texto: string): string {
  return texto.replace(/\n#?\s*/g, " ").replace(/\s+/g, " ");
}

/** Rutas relativas (a 008) de los archivos de `scripts/` que traen la cita o la decisión, sin contar las permitidas. */
function conCitaFueraDeLoPermitido(archivos: Record<string, string>): string[] {
  return Object.entries(archivos)
    .filter(([ruta, texto]) => !CON_CITA.has(ruta) && /D-040|autorizo la carga autom/.test(planoSinComentario(texto)))
    .map(([ruta]) => ruta);
}

function archivosDeScripts(dir = "scripts"): Record<string, string> {
  const salida: Record<string, string> = {};
  for (const nombre of readdirSync(ruta008(dir))) {
    const relativa = `${dir}/${nombre}`;
    if (nombre === "node_modules") continue;
    if (statSync(ruta008(relativa)).isDirectory()) Object.assign(salida, archivosDeScripts(relativa));
    else salida[relativa] = readFileSync(ruta008(relativa), "utf8");
  }
  return salida;
}

describe("regla de quién corre la carga en producción", () => {
  for (const script of SCRIPTS) {
    it(`${script}: lo corre Jelk o quien él designe, con su autorización directa (la da Jelk en persona)`, () => {
      const t = cabecera(script);
      expect(t).toMatch(/[Ll]o corre Jelk o quien él designe, con su autorización directa/);
      expect(t).toContain("la da Jelk en persona, no otra sesión");
    });

    it(`${script}: no vuelve la regla vieja`, () => {
      const t = cabecera(script);
      expect(t).not.toContain("nunca la Fábrica sola");
      expect(t).not.toContain("nunca la Fábrica, que no lee");
      expect(t).not.toContain("con la Fábrica guiando");
    });
  }

  describe("excepción D-040: carga automática diaria de importar-series", () => {
    for (const script of SCRIPTS) {
      it(`${script}: cita literal D-040, Jelk, 20-12-2026 23:04 COT y la frase de Jelk`, () => {
        const t = cabecera(script);
        expect(t).toContain("D-040");
        expect(t).toContain("Jelk, 20-12-2026 23:04 COT");
        expect(t).toContain(`«${CITA}»`);
        expect(t).toMatch(/[ÚU]NICA excepci[oó]n/i);
      });

      it(`${script}: la excepción nombra importar-series y las cuatro series`, () => {
        const tramo = tramoExcepcion(cabecera(script));
        expect(tramo).toContain("importar-series");
        for (const serie of CUATRO_SERIES) expect(tramo, serie).toContain(serie);
        expect(tramo).toMatch(/carga autom[aá]tica diaria/);
      });

      it(`${script}: la regla general sigue intacta para todo lo demás (autorización directa de Jelk, en persona)`, () => {
        const t = cabecera(script);
        expect(t).toMatch(/[Ll]o corre Jelk o quien él designe, con su autorización directa/);
        expect(t).toContain("la da Jelk en persona, no otra sesión");
        expect(t).toMatch(/Todo lo dem[aá]s \(importar-decretos, importar-trii, etc\.\) sigue con la autorización directa de Jelk, en persona/);
      });

      it(`CONTROL NEGATIVO ${script}: la excepción aplica a importar-series y a ningún otro comando`, () => {
        const t = cabecera(script);
        expect(excepcionAplica(t, "importar-series")).toBe(true);
        for (const otro of [
          "importar-decretos",
          "importar-trii",
          "importar-precios",
          "importar-plan",
          "importar-certificacion",
          "importar-valores-fondo",
          "importar-historia",
          "importar-catalogo",
          "corregir-corte-certificacion",
          "registrar-movimiento-fondo",
          "recalcular-esperados",
          "",
        ]) {
          expect(excepcionAplica(t, otro), `«${otro}»`).toBe(false);
        }
      });
    }

    it("control del control: la función sí detecta una excepción ampliada, y sin cita o sin el comando no la concede", () => {
      const cita = `D-040 (Jelk, 20-12-2026 23:04 COT: «${CITA}»)`;
      const fiel = `ÚNICA excepción: la carga diaria de importar-series, autorizada por ${cita}. Todo lo demás (importar-trii) sigue con la autorización directa.`;
      const ampliada = `ÚNICA excepción: la carga diaria de importar-series e importar-trii, autorizada por ${cita}. Todo lo demás sigue igual.`;
      expect(excepcionAplica(fiel, "importar-series")).toBe(true);
      expect(excepcionAplica(fiel, "importar-trii")).toBe(false);
      expect(excepcionAplica(ampliada, "importar-trii")).toBe(true);
      expect(excepcionAplica(fiel.replace("D-040", "D-0XX"), "importar-series")).toBe(false);
      expect(excepcionAplica("Lo corre Jelk o quien él designe, con su autorización directa", "importar-series")).toBe(false);
    });

    it("la cita no está en ningún otro script de scripts/ (solo en los dos de la vía B y en series-diarias-mac.sh)", () => {
      const archivos = archivosDeScripts();
      for (const permitido of CON_CITA) expect(Object.keys(archivos), permitido).toContain(permitido);
      expect(conCitaFueraDeLoPermitido(archivos)).toEqual([]);
    });

    it("control del candado de copia: un script ajeno con la cita se detecta; series-diarias-mac.sh queda permitido", () => {
      const ajeno = `#!/usr/bin/env bash\n# autorizada por D-040 («${CITA.slice(0, 20)}\n# ${CITA.slice(20)}»)\n`;
      expect(conCitaFueraDeLoPermitido({ "scripts/importar-trii.ts": ajeno })).toEqual(["scripts/importar-trii.ts"]);
      expect(conCitaFueraDeLoPermitido({ "scripts/series-diarias-mac.sh": ajeno })).toEqual([]);
      expect(conCitaFueraDeLoPermitido({ "scripts/otro.sh": "# nada que ver\n" })).toEqual([]);
      expect(path.basename("scripts/series-diarias-mac.sh")).toBe("series-diarias-mac.sh");
    });
  });

  it("control positivo: la cabecera se lee (trae el uso con armar-sobre.sh … | ssh … cargar-prod.sh)", () => {
    for (const script of SCRIPTS) expect(cabecera(script), script).toMatch(/armar-sobre\.sh .*\| ssh <vps> .*cargar-prod\.sh <comando>/);
  });
});
