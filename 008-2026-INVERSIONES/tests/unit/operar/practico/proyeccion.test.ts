// R10a · la proyección de la especie (p5, p50 y p95 a 3 y 12 meses desde el precio de referencia): una cartera de una acción con
// la historia propia, sin aportes, sin caída y sin reinvertir dividendos. Ordenada, determinista con la semilla, con historia corta
// o sin cierres da su estado (no cifras). Puro. Datos inventados (FICTICIA-*).
import { describe, expect, it } from "vitest";
import { proyectarEspecie, PARAMETROS_ESPECIE } from "@/operar/practico/proyeccion";
import { validarParametros } from "@/proyecciones/parametros";
import type { AccionEntrada, EntradasProyeccion } from "@/proyecciones/tipos";
import { diasHabiles, portafolio, retornosRepetidos, serieDeRetornos } from "../../analisis/fixtures/portafolio.ficticio";

const ID = "FICTICIA-A";
const largo = diasHabiles("2019-01-02", 300);
const parametros = (semilla = 46133, trayectorias = 400) => {
  const v = validarParametros({ ...PARAMETROS_ESPECIE, trayectorias, semilla });
  if (!v.ok) throw new Error("parámetros inválidos");
  return v.valor;
};

function entradas(dias: readonly Date[], extra: Partial<EntradasProyeccion> = {}) {
  const cierres = serieDeRetornos(dias, 1237.4, retornosRepetidos(dias.length - 1));
  const e = portafolio([{ id: ID, cantidad: 37, cierres }], { historia: extra });
  const accion = e.historia.posiciones.find((p): p is AccionEntrada => p.tipo === "ACCION")!;
  return { historia: e.historia, accion };
}

describe("proyectarEspecie", () => {
  it("da p5 ≤ p50 ≤ p95 a 3 y 12 meses, con la referencia que se le dio", () => {
    const { historia, accion } = entradas(largo);
    const r = proyectarEspecie({ historia, accion, referencia: 1300, parametros: parametros() });
    if (r.estado !== "OK") throw new Error(`se esperaba OK y llegó ${r.estado}`);
    expect(r.referencia).toBe(1300);
    expect(r.puntos.map((p) => p.mes)).toEqual([3, 12]);
    for (const p of r.puntos) {
      expect(p.p5).toBeLessThanOrEqual(p.p50);
      expect(p.p50).toBeLessThanOrEqual(p.p95);
      expect(p.p5).toBeGreaterThan(0);
    }
    // A 12 meses el rango es más ancho que a 3.
    expect(r.puntos[1]!.p95 - r.puntos[1]!.p5).toBeGreaterThan(r.puntos[0]!.p95 - r.puntos[0]!.p5);
  });

  it("es determinista con la semilla, y otra semilla da otro resultado", () => {
    const { historia, accion } = entradas(largo);
    const a = proyectarEspecie({ historia, accion, referencia: 1300, parametros: parametros(7) });
    const b = proyectarEspecie({ historia, accion, referencia: 1300, parametros: parametros(7) });
    const c = proyectarEspecie({ historia, accion, referencia: 1300, parametros: parametros(8) });
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    expect(JSON.stringify(a)).not.toBe(JSON.stringify(c));
  });

  it("escala con la referencia: al doble de precio, el doble en cada percentil", () => {
    const { historia, accion } = entradas(largo);
    const uno = proyectarEspecie({ historia, accion, referencia: 1000, parametros: parametros() });
    const dos = proyectarEspecie({ historia, accion, referencia: 2000, parametros: parametros() });
    if (uno.estado !== "OK" || dos.estado !== "OK") throw new Error("se esperaba OK");
    uno.puntos.forEach((p, i) => {
      expect(dos.puntos[i]!.p50 / p.p50).toBeCloseTo(2, 9);
      expect(dos.puntos[i]!.p5 / p.p5).toBeCloseTo(2, 9);
    });
  });

  it("con historia corta no da cifras: el estado y los días que hay", () => {
    const { historia, accion } = entradas(diasHabiles("2019-01-02", 100));
    expect(proyectarEspecie({ historia, accion, referencia: 1300, parametros: parametros() })).toEqual({ estado: "HISTORIA_CORTA", dias: 100 });
  });

  it("sin cierres da SIN_CIERRES", () => {
    const { historia, accion } = entradas(largo);
    expect(proyectarEspecie({ historia, accion: { ...accion, cierres: [] }, referencia: 1300, parametros: parametros() })).toEqual({ estado: "SIN_CIERRES" });
  });

  it("los parámetros son los de la especie: un año, sin aportes, sin caída, sin reinvertir dividendos", () => {
    expect(PARAMETROS_ESPECIE).toMatchObject({ horizonteMeses: 12, aportePeriodico: 0, caidaInicialPct: 0, reinvertirDividendos: false });
  });

  it("no muta las entradas", () => {
    const { historia, accion } = entradas(largo);
    const antes = JSON.stringify([historia, accion]);
    proyectarEspecie({ historia, accion, referencia: 1300, parametros: parametros() });
    expect(JSON.stringify([historia, accion])).toBe(antes);
  });

  it("una escisión registrada se ajusta: la proyección es la de la serie sin el salto, no la de los cierres crudos", () => {
    const base = serieDeRetornos(largo, 1237.4, retornosRepetidos(largo.length - 1));
    const corte = 250;
    // El origen cae a la mitad el día del corte y el destino (una acción por acción) recibe la otra mitad: el valor total sigue la serie suave.
    const cruda = base.map((c, i) => (i >= corte ? { ...c, precio: c.precio / 2 } : c));
    const destino = base.slice(corte).map((c) => ({ ...c, precio: c.precio / 2 }));
    const suave = portafolio([{ id: ID, cantidad: 37, cierres: base }]);
    const conEvento = portafolio([{ id: ID, cantidad: 37, cierres: cruda }], { historia: { escisiones: [{ origenId: ID, destinoId: "FICTICIA-Z", fecha: largo[corte]!, razon: 1 }], cierresDestino: { "FICTICIA-Z": destino } } });
    const accion = (e: typeof suave) => e.historia.posiciones.find((p): p is AccionEntrada => p.tipo === "ACCION")!;
    const ajustada = proyectarEspecie({ historia: conEvento.historia, accion: accion(conEvento), referencia: 1300, parametros: parametros() });
    const referencia = proyectarEspecie({ historia: suave.historia, accion: accion(suave), referencia: 1300, parametros: parametros() });
    if (ajustada.estado !== "OK" || referencia.estado !== "OK") throw new Error(`se esperaba OK y llegó ${ajustada.estado}/${referencia.estado}`);
    ajustada.puntos.forEach((p, i) => {
      expect(p.p5 / referencia.puntos[i]!.p5).toBeCloseTo(1, 1);
      expect(p.p95 / referencia.puntos[i]!.p95).toBeCloseTo(1, 1);
    });
    // Los cierres crudos (el salto de −50 % como un día más) darían un rango mucho más ancho: el ajuste lo evita.
    const sinAjustar = proyectarEspecie({ historia: { ...conEvento.historia, escisiones: [] }, accion: accion(conEvento), referencia: 1300, parametros: parametros() });
    if (sinAjustar.estado !== "OK") throw new Error("se esperaba OK");
    expect(Math.abs(sinAjustar.puntos[1]!.p5 - ajustada.puntos[1]!.p5)).toBeGreaterThan(Math.abs(referencia.puntos[1]!.p5 - ajustada.puntos[1]!.p5) * 2);
  });
});
