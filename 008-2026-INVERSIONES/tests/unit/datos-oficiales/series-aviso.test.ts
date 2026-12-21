// Aviso de series atrasadas (src/datos-oficiales/series/aviso.ts), puro: desde qué día una serie cuenta como atrasada,
// dado el `hasta` de su último vigente. TRM, TPM e IBR: hasta + el umbral del catálogo, coherente con frescura()
// (`dias >= umbral`). IPC (vigencia mensual): el día 12 del segundo mes después del `hasta`. Sin datos: ya (la época).
// Calendario 2027 de las fixtures: el 2027-03-12 es viernes. Fechas inventadas.
import { describe, expect, it } from "vitest";
import { CATALOGO, serieDelCatalogo, type SerieCatalogo } from "@/datos-oficiales/catalogo";
import type { CifraOficial } from "@/datos-oficiales/series/consulta";
import { frescura } from "@/datos-oficiales/series/frescura";
import { DIA_AVISO_IPC, atrasadaDesde, estaAtrasada } from "@/datos-oficiales/series/aviso";

const dia = (iso: string) => new Date(`${iso}T00:00:00Z`);
const iso = (fecha: Date) => fecha.toISOString().slice(0, 10);

const cifra = (serie: string, hasta: string): CifraOficial => ({
  serie, valor: "4613.27", unidad: serieDelCatalogo(serie)?.unidad ?? "unidad ficticia", desde: dia("2027-01-01"), hasta: dia(hasta),
  fuente: serieDelCatalogo(serie)?.fuente ?? "sfc:ficticia", traidoEn: new Date("2027-03-04T15:13:07Z"), origen: "OFICIAL",
});

describe("atrasadaDesde · TRM (hasta + el umbral del catálogo)", () => {
  // [caso, hasta, atrasada desde]
  for (const [caso, hasta, esperado] of [
    ["un día entre semana (jueves)", "2027-03-11", "2027-03-14"],
    ["viernes fallido: el de ese viernes fue el último que cargó", "2027-03-12", "2027-03-15"],
    ["la vigencia del fin de semana, que termina el lunes", "2027-03-15", "2027-03-18"],
    ["un puente de 4 días que termina el martes", "2027-03-23", "2027-03-26"],
    ["cruza el fin de mes", "2027-03-30", "2027-04-02"],
    ["cruza el fin de año", "2027-12-30", "2028-01-02"],
    ["29 de febrero (bisiesto)", "2028-02-27", "2028-03-01"],
  ] as const) {
    it(`${caso}: hasta ${hasta} → ${esperado}`, () => {
      expect(iso(atrasadaDesde("TRM", dia(hasta)))).toBe(esperado);
    });
  }
});

describe("atrasadaDesde · TPM e IBR (hasta + 7, el umbral del catálogo)", () => {
  for (const codigo of ["TPM", "IBR_3M_EA"]) {
    it(`${codigo}: hasta 2027-03-10 → 2027-03-17; cruza el fin de mes y de año`, () => {
      expect(iso(atrasadaDesde(codigo, dia("2027-03-10")))).toBe("2027-03-17");
      expect(iso(atrasadaDesde(codigo, dia("2027-03-28")))).toBe("2027-04-04");
      expect(iso(atrasadaDesde(codigo, dia("2027-12-28")))).toBe("2028-01-04");
    });
  }
});

describe("atrasadaDesde · IPC (el día 12 del mes del hasta + 2)", () => {
  it("el día es 12", () => {
    expect(DIA_AVISO_IPC).toBe(12);
  });

  for (const [caso, hasta, esperado] of [
    ["noviembre → enero del año siguiente", "2026-11-30", "2027-01-12"],
    ["diciembre → febrero", "2026-12-31", "2027-02-12"],
    ["enero → marzo", "2027-01-31", "2027-03-12"],
    ["febrero (28 días) → abril", "2027-02-28", "2027-04-12"],
    ["febrero bisiesto → abril", "2028-02-29", "2028-04-12"],
    ["octubre → diciembre", "2026-10-31", "2026-12-12"],
  ] as const) {
    it(`${caso}: hasta ${hasta} → ${esperado}`, () => {
      expect(iso(atrasadaDesde("IPC_INDICE", dia(hasta)))).toBe(esperado);
    });
  }

  it("días 11 y 12: antes del 12 no hay aviso; el 12, sí", () => {
    const hasta = dia("2027-01-31");
    expect(estaAtrasada("IPC_INDICE", hasta, dia("2027-03-11"))).toBe(false);
    expect(estaAtrasada("IPC_INDICE", hasta, dia("2027-03-12"))).toBe(true);
    expect(estaAtrasada("IPC_INDICE", hasta, dia("2027-02-28"))).toBe(false);
  });
});

describe("atrasadaDesde · sin datos, series desconocidas y pureza", () => {
  it("sin datos (hasta null): ya, la época, para toda serie del catálogo", () => {
    for (const s of CATALOGO) {
      expect(atrasadaDesde(s.codigo, null).getTime(), s.codigo).toBe(0);
      expect(estaAtrasada(s.codigo, null, dia("2027-03-12")), s.codigo).toBe(true);
    }
  });

  it("una serie fuera del catálogo lanza RangeError, sin repetir el código recibido", () => {
    expect(() => atrasadaDesde("FICT", dia("2027-03-12"))).toThrow(RangeError);
    expect(() => atrasadaDesde("FICT", dia("2027-03-12"))).not.toThrow(/FICT/);
  });

  it("devuelve una fecha nueva y no toca la de entrada", () => {
    const hasta = dia("2027-03-12");
    const r = atrasadaDesde("TRM", hasta);
    expect(r).not.toBe(hasta);
    expect(iso(hasta)).toBe("2027-03-12");
  });

  it("usa el umbral del catálogo, no un número suelto (un catálogo con otro umbral cambia el resultado)", () => {
    const otro: SerieCatalogo[] = CATALOGO.map((s) => (s.codigo === "TRM" ? { ...s, umbralFrescuraDias: 5 } : s));
    expect(iso(atrasadaDesde("TRM", dia("2027-03-12"), otro))).toBe("2027-03-17");
  });
});

describe("atrasadaDesde · coherente con frescura() (dias >= umbral)", () => {
  for (const codigo of ["TRM", "TPM", "IBR_3M_EA"]) {
    it(`${codigo}: el día anterior a «atrasada desde» está AL_DIA y ese día, ATRASADA`, () => {
      const hasta = "2027-03-10";
      const desde = atrasadaDesde(codigo, dia(hasta));
      const antes = new Date(desde.getTime() - 86_400_000);
      expect(frescura(codigo, cifra(codigo, hasta), antes).estado).toBe("AL_DIA");
      expect(frescura(codigo, cifra(codigo, hasta), desde).estado).toBe("ATRASADA");
      expect(estaAtrasada(codigo, dia(hasta), antes)).toBe(false);
      expect(estaAtrasada(codigo, dia(hasta), desde)).toBe(true);
    });
  }
});
