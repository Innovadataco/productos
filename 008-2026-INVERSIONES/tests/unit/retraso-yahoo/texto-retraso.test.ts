// Defecto c): el retraso medido de Yahoo es «unos 16 a 30 minutos de retraso, a veces más»; «hasta 20 min» era falso.
import { Prisma } from "@prisma/client";
import { describe, expect, it } from "vitest";
import { claveDeAlerta, type Alerta } from "@/alertas/tipos";
import { HOLGURA_ATRASO_YAHOO_MIN } from "@/alertas/evaluar/frescura";
import { RETRASO_YAHOO_TEXTO, textoDeAlerta } from "@/alertas/texto";
import { FUENTES, pieDePrecios } from "@/precios/fuentes";
import { AYUDAS_ALERTAS } from "@/app/edicion/alertas/textos-alertas";
import { textoProcedencia } from "@/app/_comun/fecha-dato/textos";

const RETRASO = "unos 16 a 30 minutos de retraso, a veces más";
const D = (v: string) => new Prisma.Decimal(v);
const alerta = (o: Partial<Alerta> & Pick<Alerta, "tipo">): Alerta => ({
  clave: claveDeAlerta("2027-03-01", o.tipo, "FICTICIA-A", null, null), dia: "2027-03-01", instrumentoId: "FICTICIA-A", reglaId: null, sentido: null, base: null, datos: {}, ...o,
});
const barra = new Date("2027-03-01T15:35:00Z");

describe("el texto del retraso de Yahoo", () => {
  it("la tabla de fuentes lo dice con el rango medido", () => {
    expect(FUENTES.find((f) => f.codigo === "yahoo")!.retrasoRueda).toBe(RETRASO);
  });

  it("el texto de las alertas y la tabla de fuentes dicen lo mismo", () => {
    expect(RETRASO_YAHOO_TEXTO).toBe(FUENTES.find((f) => f.codigo === "yahoo")!.retrasoRueda);
  });

  it("la línea de procedencia de un precio de la rueda y el pie del Tablero lo traen, sin «hasta 20»", () => {
    const linea = textoProcedencia({ dia: "2027-03-01", fuente: "yahoo", tipo: "RUEDA", horaDato: "10:35", traidoEn: "2027-03-01 10:50" } as never, { sinFecha: true });
    expect(linea).toBe(`Precio de las 10:35 · Yahoo (BVC) · ${RETRASO}`);
    expect(linea).not.toMatch(/hasta 20/);
    expect(pieDePrecios()).toBe(`Precios: Yahoo (BVC), cierre diario; durante la rueda, ${RETRASO}. No es tiempo real.`);
  });

  it("las alertas de nivel, movimiento y caída dicen el mismo rango y no «20 minutos»", () => {
    const nivel = textoDeAlerta(alerta({ tipo: "NIVEL_CRUZADO", sentido: "BAJO", base: "INTRADIA", datos: { nivel: D("100"), precio: D("95.5"), instante: barra, conRetraso: true } }), "FICTICIA-A");
    const mov = textoDeAlerta(alerta({ tipo: "MOVIMIENTO_DIA", sentido: "BAJO", base: "INTRADIA", datos: { precio: D("96"), variacionPct: D("-4"), instante: barra, conRetraso: true } }), "FICTICIA-A");
    const caida = textoDeAlerta(alerta({ tipo: "CAIDA_PORTAFOLIO", instrumentoId: null, sentido: "BAJO", base: "INTRADIA", datos: { variacionPct: D("-2.5") } }), "");
    for (const t of [nivel, mov, caida]) {
      expect(t).toContain(RETRASO);
      expect(t).not.toMatch(/20 minutos|hasta 20/);
    }
  });

  it("la ayuda del umbral de dato viejo dice el margen de 32 minutos y no «20 minutos»", () => {
    expect(AYUDAS_ALERTAS.alertaDatoViejoMin).toBe("De 10 a 240 minutos, sin contar el margen de 32 minutos por el atraso de Yahoo. Entero.");
    expect(AYUDAS_ALERTAS.alertaDatoViejoMin).not.toMatch(/20 minutos/);
    // El 32 del texto (sin imports en valor) va atado a la constante del motor.
    expect(AYUDAS_ALERTAS.alertaDatoViejoMin).toContain(`margen de ${HOLGURA_ATRASO_YAHOO_MIN} minutos`);
  });
});
