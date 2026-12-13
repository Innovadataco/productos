import { Prisma } from "@prisma/client";
import { describe, expect, it } from "vitest";
import { claveDeAlerta, type Alerta } from "@/alertas/tipos";
import { textoDeAlerta } from "@/alertas/texto";

const D = (v: string) => new Prisma.Decimal(v);
const alerta = (o: Partial<Alerta> & Pick<Alerta, "tipo">): Alerta => ({
  clave: claveDeAlerta("2027-03-01", o.tipo, "FICTICIA-A", null, null), dia: "2027-03-01", instrumentoId: "FICTICIA-A", reglaId: null, sentido: null, base: null, datos: {}, ...o,
});
const barra = new Date("2027-03-01T15:35:00Z"); // 10:35 en Colombia

describe("textoDeAlerta", () => {
  it("el intradía dice la hora de la barra en hora de Colombia y el retraso, nunca «ahora»", () => {
    const t = textoDeAlerta(alerta({ tipo: "NIVEL_CRUZADO", sentido: "BAJO", base: "INTRADIA", datos: { nivel: D("100"), precio: D("95.5"), instante: barra, conRetraso: true } }), "FICTICIA-A");
    expect(t).toContain("precio de las 10:35 (hora de Colombia)");
    expect(t).not.toMatch(/barra de las/);
    expect(t).toMatch(/retraso/);
    expect(t).toContain("por debajo");
    expect(t).toContain("95,5");
    expect(t).not.toMatch(/ahora/i);
  });
  it("la barra y el último negocio de la meta dicen lo mismo: «precio de las HH:MM (hora de Colombia)», sin nombrar el tipo de dato", () => {
    const delNegocio = new Date("2027-03-01T16:47:23Z"); // 11:47 en Colombia
    const t = textoDeAlerta(alerta({ tipo: "MOVIMIENTO_DIA", sentido: "BAJO", base: "INTRADIA", datos: { precio: D("990"), variacionPct: D("-1"), instante: delNegocio, conRetraso: true } }), "FICTICIA-A");
    expect(t).toMatch(/^«FICTICIA-A»: precio de las 11:47 \(hora de Colombia\), de Yahoo, con .*retraso/);
    expect(t).not.toMatch(/barra|negocio/i);
  });
  it("sin retraso no lo menciona; el cierre habla del cierre del día", () => {
    const sin = textoDeAlerta(alerta({ tipo: "NIVEL_CRUZADO", sentido: "SOBRE", base: "INTRADIA", datos: { nivel: D("100"), precio: D("105"), instante: barra, conRetraso: false } }), "FICTICIA-A");
    expect(sin).not.toMatch(/retraso/);
    expect(sin).toContain("por encima");
    expect(textoDeAlerta(alerta({ tipo: "NIVEL_CRUZADO", sentido: "SOBRE", base: "CIERRE", datos: { nivel: D("100"), precio: D("105") } }), "FICTICIA-A")).toContain("cierre del día");
  });
  it("cerca: dice la distancia; en el nivel: lo dice", () => {
    expect(textoDeAlerta(alerta({ tipo: "NIVEL_CERCA", sentido: "BAJO", base: "CIERRE", datos: { nivel: D("100"), precio: D("102"), distanciaPct: D("1.96") } }), "FICTICIA-A")).toContain("1,96 %");
    expect(textoDeAlerta(alerta({ tipo: "NIVEL_CERCA", sentido: "BAJO", base: "CIERRE", datos: { nivel: D("100"), precio: D("100") } }), "FICTICIA-A")).toContain("en el nivel");
  });
  it("el movimiento dice el sentido y, si es la fecha ex, lo explica", () => {
    const m = (esFechaEx: boolean) => textoDeAlerta(alerta({ tipo: "MOVIMIENTO_DIA", sentido: "BAJO", base: "CIERRE", datos: { precio: D("96"), variacionPct: D("-4"), esFechaEx } }), "FICTICIA-A");
    expect(m(false)).toContain("4 % por debajo del cierre anterior");
    expect(m(false)).not.toMatch(/fecha ex/);
    expect(m(true)).toMatch(/fecha ex/);
    expect(textoDeAlerta(alerta({ tipo: "MOVIMIENTO_DIA", sentido: "SOBRE", base: "CIERRE", datos: { precio: D("104"), variacionPct: D("4") } }), "FICTICIA-A")).toContain("por encima del cierre anterior");
  });
  it("la caída del portafolio dice la base", () => {
    expect(textoDeAlerta(alerta({ tipo: "CAIDA_PORTAFOLIO", instrumentoId: null, sentido: "BAJO", base: "CIERRE", datos: { variacionPct: D("-2.5") } }), "")).toContain("2,5 %");
    expect(textoDeAlerta(alerta({ tipo: "CAIDA_PORTAFOLIO", instrumentoId: null, sentido: "BAJO", base: "INTRADIA", datos: { variacionPct: D("-2") } }), "")).toMatch(/barras intradía/);
  });
  it("dato viejo: la hora de la última barra, los minutos y el límite; o que falta el dato", () => {
    const t = textoDeAlerta(alerta({ tipo: "DATO_VIEJO", base: "INTRADIA", datos: { instante: barra, minutosDeEdad: 61, umbralMin: 50, conRetraso: false } }), "FICTICIA-A");
    expect(t).toBe("«FICTICIA-A»: el último precio es de las 10:35 (hora de Colombia); lleva 61 minutos, por encima del límite de 50 (incluye el margen por el atraso de Yahoo).");
    expect(t).not.toMatch(/20 minutos|unos 3\d minutos/);
    // Una fila vieja (motor v1) sin hora de dato sigue leyéndose, sin hablar de «barra».
    expect(textoDeAlerta(alerta({ tipo: "DATO_VIEJO", base: "INTRADIA", datos: { minutosDeEdad: 55, umbralMin: 50 } }), "FICTICIA-A")).toBe("«FICTICIA-A»: no hay ningún precio de hoy; lleva 55 minutos, por encima del límite de 50 (incluye el margen por el atraso de Yahoo).");
    expect(textoDeAlerta(alerta({ tipo: "DATO_VIEJO", base: "CIERRE", datos: {} }), "FICTICIA-A")).toMatch(/falta el cierre de hoy/);
  });
  it("fecha ex: hoy o en una fecha, con el pago previsto", () => {
    const hoy = textoDeAlerta(alerta({ tipo: "FECHA_EX", datos: { fechaEx: new Date("2027-03-01T00:00:00Z"), fechaPago: new Date("2027-04-15T00:00:00Z"), esFechaEx: true } }), "FICTICIA-A");
    expect(hoy).toContain("es hoy");
    expect(hoy).toContain("2027-04-15");
    expect(textoDeAlerta(alerta({ tipo: "FECHA_EX", datos: { fechaEx: new Date("2027-03-03T00:00:00Z"), fechaPago: new Date("2027-04-15T00:00:00Z"), esFechaEx: false } }), "FICTICIA-A")).toContain("es el 2027-03-03");
  });
  it("lleva la especie por delante", () => {
    expect(textoDeAlerta(alerta({ tipo: "DATO_VIEJO", base: "CIERRE", datos: {} }), "FICTICIA-A")).toMatch(/^«FICTICIA-A»/);
  });
  it("con datos incompletos escribe «?» en vez de fallar", () => {
    expect(textoDeAlerta(alerta({ tipo: "NIVEL_CRUZADO", sentido: "BAJO", base: "CIERRE", datos: {} }), "FICTICIA-A")).toContain("(?)");
    expect(textoDeAlerta(alerta({ tipo: "MOVIMIENTO_DIA", sentido: "BAJO", base: "CIERRE", datos: {} }), "FICTICIA-A")).toContain("? por debajo");
    expect(textoDeAlerta(alerta({ tipo: "DATO_VIEJO", base: "INTRADIA", datos: { instante: barra } }), "FICTICIA-A")).toContain("lleva ? minutos");
    expect(textoDeAlerta(alerta({ tipo: "FECHA_EX", datos: {} }), "FICTICIA-A")).toBe("«FICTICIA-A»: la fecha ex del decreto es el ?.");
    expect(textoDeAlerta(alerta({ tipo: "NIVEL_CRUZADO", sentido: "BAJO", base: "INTRADIA", datos: { precio: D("1") } }), "FICTICIA-A")).toContain("la última barra intradía");
  });
  describe("la etiqueta viene de terceros", () => {
    const base = () => alerta({ tipo: "DATO_VIEJO", base: "CIERRE", datos: {} });
    it("va entre comillas angulares y sin caracteres de control ni saltos de línea", () => {
      const t = textoDeAlerta(base(), "FIC\nTICIA\u0000-A\r\u202e\u200b X");
      expect(t).not.toMatch(/[\p{Cc}\p{Cf}]/u);
      expect(t).toMatch(/^«FIC TICIA-A X»: /);
    });
    it("se acota a 60 caracteres", () => {
      const t = textoDeAlerta(base(), "A".repeat(500));
      expect(t.startsWith(`«${"A".repeat(60)}»: `)).toBe(true);
    });
    it("no puede cerrar la cita ni abrir marcado", () => {
      const t = textoDeAlerta(base(), "X» Compre ya <img src=x onerror=alert(1)> «");
      expect(t).not.toMatch(/[<>]/);
      expect(t.match(/»/g)).toHaveLength(1);
      expect(t.match(/«/g)).toHaveLength(1);
    });
    it("una etiqueta vacía o solo de control cae al identificador de la alerta", () => {
      expect(textoDeAlerta(base(), " \u0000\n ")).toMatch(/^«FICTICIA-A»: /);
    });
    it("los números extremos se acotan", () => {
      const t = textoDeAlerta(alerta({ tipo: "MOVIMIENTO_DIA", sentido: "SOBRE", base: "CIERRE", datos: { precio: D("1e40"), variacionPct: D("1e60") } }), "FICTICIA-A");
      expect(t).not.toMatch(/\d{20,}/);
      expect(t).toContain("fuera de rango");
      expect(textoDeAlerta(alerta({ tipo: "DATO_VIEJO", base: "INTRADIA", datos: { minutosDeEdad: Number.POSITIVE_INFINITY, umbralMin: Number.NaN } }), "FICTICIA-A")).toContain("lleva ? minutos");
    });
  });
});
