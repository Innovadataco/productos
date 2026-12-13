import { Prisma } from "@prisma/client";
import { describe, expect, it } from "vitest";
import { evaluarFrescura, type EntradaFrescura } from "@/alertas/evaluar/frescura";
import { UMBRALES_OMISION } from "@/alertas/umbrales";

// 2027-03-01 es lunes. Hora de Colombia = UTC − 5.
const cot = (dia: string, hhmm: string): Date => new Date(`${dia}T${hhmm}:00-05:00`);
const barra = (dia: string, hhmm: string) => ({ instante: cot(dia, hhmm), precio: new Prisma.Decimal("10"), conRetraso: false });
const entrada = (ahora: Date, o: Partial<EntradaFrescura> = {}): EntradaFrescura => ({
  dia: "2027-03-01", ahora, instrumentoId: "FICTICIA-A", intradiaActivo: true, ultimo: null, cierreDeHoy: false, noHabiles: new Set(), ...o,
});

const UMBRAL_30 = { ...UMBRALES_OMISION, alertaDatoViejoMin: 30 };

describe("evaluarFrescura con el intradía activo", () => {
  it("es viejo después de 30 min más 32 de margen de Yahoo: 62 min no salta, 63 sí", () => {
    const u = barra("2027-03-01", "11:00");
    expect(evaluarFrescura(entrada(cot("2027-03-01", "12:02"), { ultimo: u }), UMBRAL_30)).toBeNull();
    expect(evaluarFrescura(entrada(cot("2027-03-01", "12:03"), { ultimo: u }), UMBRAL_30)).toMatchObject({ tipo: "DATO_VIEJO", base: "INTRADIA", sentido: "RUEDA", datos: { minutosDeEdad: 63, umbralMin: 62 } });
  });
  it("con el último precio a las 11:00 y la evaluación a las 12:05, la edad es 65 y supera el límite de 62", () => {
    const a = evaluarFrescura(entrada(cot("2027-03-01", "12:05"), { ultimo: barra("2027-03-01", "11:00") }), UMBRAL_30);
    expect(a).toMatchObject({ datos: { minutosDeEdad: 65, umbralMin: 62 } });
  });
  it("respeta el umbral configurado", () => {
    const u = barra("2027-03-01", "11:00");
    const diez = { ...UMBRALES_OMISION, alertaDatoViejoMin: 10 };
    expect(evaluarFrescura(entrada(cot("2027-03-01", "11:42"), { ultimo: u }), diez)).toBeNull();
    expect(evaluarFrescura(entrada(cot("2027-03-01", "11:43"), { ultimo: u }), diez)).not.toBeNull();
  });
  it("fuera de la rueda no salta: antes de abrir, después de cerrar, fin de semana y festivo", () => {
    expect(evaluarFrescura(entrada(cot("2027-03-01", "09:00")), UMBRALES_OMISION)).toBeNull();
    expect(evaluarFrescura(entrada(cot("2027-03-01", "16:01")), UMBRALES_OMISION)).toBeNull();
    expect(evaluarFrescura(entrada(cot("2027-03-06", "12:00"), { dia: "2027-03-06" }), UMBRALES_OMISION)).toBeNull();
    expect(evaluarFrescura(entrada(cot("2027-03-01", "12:00"), { noHabiles: new Set(["2027-03-01"]) }), UMBRALES_OMISION)).toBeNull();
  });
  it("sin barra ni meta de hoy no salta: una especie sin negocio en el día no dispara", () => {
    expect(evaluarFrescura(entrada(cot("2027-03-01", "10:25")), UMBRAL_30)).toBeNull();
    expect(evaluarFrescura(entrada(cot("2027-03-01", "15:00")), UMBRAL_30)).toBeNull();
  });
  it("con solo un precio de ayer no salta, ni a las 15:00", () => {
    const ayer = barra("2027-02-26", "15:55");
    expect(evaluarFrescura(entrada(cot("2027-03-01", "09:40"), { ultimo: ayer }), UMBRAL_30)).toBeNull();
    expect(evaluarFrescura(entrada(cot("2027-03-01", "15:00"), { ultimo: ayer }), UMBRAL_30)).toBeNull();
  });
  it("la edad se cuenta desde el precio que llega (la meta de las 10:20): a las 11:22 no salta y a las 11:23 sí", () => {
    const meta = barra("2027-03-01", "10:20");
    expect(evaluarFrescura(entrada(cot("2027-03-01", "11:22"), { ultimo: meta }), UMBRAL_30)).toBeNull();
    expect(evaluarFrescura(entrada(cot("2027-03-01", "11:23"), { ultimo: meta }), UMBRAL_30)).toMatchObject({ datos: { minutosDeEdad: 63, instante: meta.instante } });
  });
  it("piso de la apertura: con un precio de hoy de las 9:00, la edad cuenta desde las 9:30 (a las 10:32 no salta; a las 10:33 es 63)", () => {
    const temprano = barra("2027-03-01", "09:00");
    expect(evaluarFrescura(entrada(cot("2027-03-01", "10:32"), { ultimo: temprano }), UMBRAL_30)).toBeNull();
    expect(evaluarFrescura(entrada(cot("2027-03-01", "10:33"), { ultimo: temprano }), UMBRAL_30)).toMatchObject({ datos: { minutosDeEdad: 63, umbralMin: 62 } });
  });
  it("una barra del futuro no es un dato: sin otro precio de hoy no salta", () => {
    const futura = { instante: new Date("2099-01-01T00:00:00Z"), precio: new Prisma.Decimal("10"), conRetraso: false };
    expect(evaluarFrescura(entrada(cot("2027-03-01", "14:00"), { ultimo: futura }), UMBRAL_30)).toBeNull();
  });
  it("el borde de las 16:00: con un precio de las 14:00 salta a las 16:00 (120 > 62) y a las 16:01 ya no", () => {
    const u = barra("2027-03-01", "14:00");
    expect(evaluarFrescura(entrada(cot("2027-03-01", "16:00"), { ultimo: u }), UMBRAL_30)).toMatchObject({ datos: { minutosDeEdad: 120 } });
    expect(evaluarFrescura(entrada(cot("2027-03-01", "16:01"), { ultimo: u }), UMBRAL_30)).toBeNull();
  });
  it("el interruptor lo apaga", () => {
    expect(evaluarFrescura(entrada(cot("2027-03-01", "14:00"), { ultimo: barra("2027-03-01", "11:00") }), { ...UMBRAL_30, alertaDatoViejoActiva: false })).toBeNull();
  });
});

describe("evaluarFrescura: falta el cierre con el intradía encendido", () => {
  const encendido = (hhmm: string, o: Partial<EntradaFrescura> = {}) => entrada(cot("2027-03-01", hhmm), { ultimo: barra("2027-03-01", "15:59"), ...o });
  it("después de las 18:15 sin el cierre de hoy salta con base cierre; a las 18:14, no", () => {
    expect(evaluarFrescura(encendido("18:14"), UMBRALES_OMISION)).toBeNull();
    expect(evaluarFrescura(encendido("18:15"), UMBRALES_OMISION)).toMatchObject({ tipo: "DATO_VIEJO", base: "CIERRE" });
  });
  it("«dato viejo del intradía» y «falta el cierre» el mismo día no comparten clave: se distinguen por el sentido", () => {
    const u = barra("2027-03-01", "11:00");
    const rueda = evaluarFrescura(entrada(cot("2027-03-01", "14:00"), { ultimo: u }), UMBRALES_OMISION);
    const cierre = evaluarFrescura(entrada(cot("2027-03-01", "18:30"), { ultimo: u }), UMBRALES_OMISION);
    expect(rueda).toMatchObject({ sentido: "RUEDA", base: "INTRADIA" });
    expect(cierre).toMatchObject({ sentido: "CIERRE_FALTANTE", base: "CIERRE" });
    expect(rueda!.clave).not.toBe(cierre!.clave);
    expect(rueda!.clave).toBe("2027-03-01|DATO_VIEJO|FICTICIA-A|-|RUEDA");
    expect(cierre!.clave).toBe("2027-03-01|DATO_VIEJO|FICTICIA-A|-|CIERRE_FALTANTE");
  });
  it("con el cierre de hoy, en día no hábil o con el interruptor apagado, no salta", () => {
    expect(evaluarFrescura(encendido("19:00", { cierreDeHoy: true }), UMBRALES_OMISION)).toBeNull();
    expect(evaluarFrescura(encendido("19:00", { noHabiles: new Set(["2027-03-01"]) }), UMBRALES_OMISION)).toBeNull();
    expect(evaluarFrescura(encendido("19:00"), { ...UMBRALES_OMISION, alertaDatoViejoActiva: false })).toBeNull();
  });
});

describe("evaluarFrescura con el intradía apagado", () => {
  const apagado = (hhmm: string, o: Partial<EntradaFrescura> = {}) => entrada(cot("2027-03-01", hhmm), { intradiaActivo: false, ...o });
  it("falta el cierre del día hábil a las 18:00: salta; antes, no", () => {
    expect(evaluarFrescura(apagado("17:59"), UMBRALES_OMISION)).toBeNull();
    expect(evaluarFrescura(apagado("18:00"), UMBRALES_OMISION)).toMatchObject({ tipo: "DATO_VIEJO", base: "CIERRE" });
  });
  it("con el cierre del día, no salta", () => {
    expect(evaluarFrescura(apagado("19:00", { cierreDeHoy: true }), UMBRALES_OMISION)).toBeNull();
  });
  it("en día no hábil no salta", () => {
    expect(evaluarFrescura(apagado("19:00", { noHabiles: new Set(["2027-03-01"]) }), UMBRALES_OMISION)).toBeNull();
  });
});
