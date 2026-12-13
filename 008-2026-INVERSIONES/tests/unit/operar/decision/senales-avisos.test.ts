// E3' · T6 · la vista PURA de los avisos (D-039 fase 2, spec §1b y B4): un AVISO se ve como aviso (en rojo, con su palabra al comienzo), un SIN_AVISO no, el detalle de la comisión
// dice lo mismo que el aviso (B4: «desde 99 acciones baja del 1 %») o «avisa sobre 1 %» si no pasa, y «Sin avisos» solo sale con la tabla de umbrales a la vista (GATE #3: con
// SIN_UMBRALES no hay «Sin avisos» ni color). Una línea v6 mal formada degrada todas las señales. Rojo primero: hoy vista-senales.ts degrada AVISO y SIN_AVISO. Datos inventados (FICTA, 2027).
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { MOTIVOS_SIN_DATO } from "@/operar/senales/tipos";
import { aVistaDecision } from "@/app/operar/decision/vista";
import { aVistaSenales } from "@/app/operar/decision/vista-senales";
import { compra, venta } from "./apoyo/calculos.ficticio";
import {
  dividendoCop, comisionAviso, comisionAvisoNunca, comisionSinAviso, conSenal, conUmbral, dividendoAviso, dividendoSinAviso, dividendoUsdAviso, LISTA_COMPRA, LISTA_CON_TABLA, LISTA_SIN_TABLA, LISTA_VENTA,
  puntasAviso, puntasSinAviso, senalesDueno, sinDato, umbralDe,
} from "./apoyo/senales.ficticio";

const lineaDe = (v: ReturnType<typeof aVistaSenales>, clave: string) => v!.lineas.find((l) => l.clave === clave)!;
const cifraDe = (r: ReturnType<typeof aVistaDecision>, clave: string) => r.cifras.find((c) => c.clave === clave)?.texto;
const conTabla = (...nuevas: Parameters<typeof conSenal>[1][]) => nuevas.reduce((lista, n) => conSenal(lista, n), LISTA_CON_TABLA);

describe("un AVISO se ve como aviso", () => {
  it("la línea trae su estado AVISO y la marca de aviso; el SIN_AVISO y la informativa no la traen", () => {
    const v = aVistaSenales(senalesDueno(conTabla(dividendoAviso())));
    expect(lineaDe(v, "dividendo")).toMatchObject({ estado: "AVISO", aviso: true, informativa: false });
    expect(lineaDe(v, "comision")).toMatchObject({ estado: "SIN_AVISO", aviso: false, informativa: false });
    expect(aVistaSenales(senalesDueno())!.lineas.some((l) => l.aviso)).toBe(false);
  });
  it("`avisos` trae solo los que pasan su umbral, en el orden de las señales, cada uno con su palabra al comienzo del texto", () => {
    const v = aVistaSenales(senalesDueno(conTabla(puntasAviso(), comisionAviso())))!;
    expect(v.avisos.map((a) => a.clave)).toEqual(["comision", "puntas"]);
    for (const a of v.avisos) expect(a.texto.startsWith(a.palabra)).toBe(true);
    expect(v.avisos.map((a) => a.palabra)).toEqual(["Comisión:", "Puntas:"]);
  });
  it("dividendo, venta: «Dividendo: fecha ex en 8 días (17-jun-2027 · $ 420 por acción); si vende antes, no lo recibe»", () => {
    const v = aVistaSenales(senalesDueno(conSenal(LISTA_VENTA, dividendoAviso("LO_PIERDE_SI_VENDE_ANTES"))))!;
    expect(v.avisos[0]!.texto).toBe("Dividendo: fecha ex en 8 días (17-jun-2027 · $ 420 por acción); si vende antes, no lo recibe");
  });
  it("dividendo, compra: sin la frase de la venta; a 1 día, «en 1 día»; en dólares, sin convertir", () => {
    const compraAviso = aVistaSenales(senalesDueno(conTabla(dividendoAviso("LO_RECIBE_SI_COMPRA_ANTES"))))!;
    expect(compraAviso.avisos[0]!.texto).toBe("Dividendo: fecha ex en 8 días (17-jun-2027 · $ 420 por acción)");
    const usd = aVistaSenales(senalesDueno(conTabla(dividendoUsdAviso())))!;
    expect(usd.avisos[0]!.texto).toContain("US$ 0,20 por acción");
    const unDia = { ...dividendoAviso("LO_RECIBE_SI_COMPRA_ANTES"), valor: { ...(dividendoAviso() as { valor: object }).valor, dias: 1 } };
    expect(aVistaSenales(senalesDueno(conTabla(unDia)))!.avisos[0]!.texto).toContain("fecha ex en 1 día (");
  });
  it("comisión: «Comisión: 1,63 % de la orden; desde 99 acciones baja del 1 %»; si ninguna cantidad la baja, lo dice", () => {
    expect(aVistaSenales(senalesDueno(conTabla(comisionAviso())))!.avisos[0]!.texto).toBe("Comisión: 1,63 % de la orden; desde 99 acciones baja del 1 %");
    expect(aVistaSenales(senalesDueno(conTabla(comisionAvisoNunca())))!.avisos[0]!.texto).toBe("Comisión: 1,63 % de la orden; con ninguna cantidad baja del 1 %");
  });
  it("puntas: «Puntas: compra $ 1.295, venta $ 1.330, diferencia $ 35 (2,67 %); pasa del 2 %»", () => {
    expect(aVistaSenales(senalesDueno(conTabla(puntasAviso())))!.avisos[0]!.texto).toBe("Puntas: compra $ 1.295, venta $ 1.330, diferencia $ 35 (2,67 %); pasa del 2 %");
  });
  it("el umbral se dice como viene: 0,5 % se escribe «0,5 %»", () => {
    const medio = conUmbral("comision", "AVISO", { total: "800.0000", pct: "1.63", cantidadDesde: { tipo: "DESDE", cantidad: "99" } }, umbralDe("0.5", "%"));
    expect(aVistaSenales(senalesDueno(conTabla(medio)))!.avisos[0]!.texto).toBe("Comisión: 1,63 % de la orden; desde 99 acciones baja del 0,5 %");
  });
});

describe("B4 · el detalle de la comisión", () => {
  it("si pasa el umbral, el detalle dice lo mismo que el aviso", () => {
    const v = aVistaSenales(senalesDueno(conTabla(comisionAviso())))!;
    expect(lineaDe(v, "comision").texto).toBe("Comisión: 1,63 % de la orden; desde 99 acciones baja del 1 %");
    expect(lineaDe(v, "comision").texto).toBe(v.avisos[0]!.texto);
  });
  it("si no pasa: «$ 164, 0,60 % de la orden · avisa sobre 1 %» (la cifra calculada, con 2 decimales como la zona; el umbral, como se configuró)", () => {
    const v = aVistaSenales(senalesDueno(LISTA_CON_TABLA))!;
    expect(lineaDe(v, "comision").texto).toBe("Comisión (tarifa de Trii): $ 164, 0,60 % de la orden · avisa sobre 1 %");
    expect(v.avisos).toEqual([]);
  });
  it("sin la tabla (INFORMATIVA) el detalle es el de E2', sin «avisa sobre»", () => {
    expect(lineaDe(aVistaSenales(senalesDueno())!, "comision").texto).toBe("Comisión (tarifa de Trii): $ 150, 0,31 % de la orden");
  });
  it("el detalle de las otras con umbral lo dice: el dividendo «avisa con 15 días o menos» y las puntas «avisa sobre 2 %»", () => {
    const v = aVistaSenales(senalesDueno(LISTA_CON_TABLA))!;
    expect(lineaDe(v, "dividendo").texto).toMatch(/^Dividendo: fecha ex 19-jul-2027, en 40 días; pago 26-jul-2027\. .* · avisa con 15 días o menos$/);
    expect(lineaDe(v, "puntas").texto).toBe("Puntas: compra $ 1.295, venta $ 1.305, diferencia $ 10 (0,77 %) · avisa sobre 2 %");
  });
});

describe("el umbral en días", () => {
  const diasDe = (n: number) => ({ ...dividendoSinAviso(), valor: { ...(dividendoSinAviso() as { valor: object }).valor, dias: n }, umbral: umbralDe("1", "dias") });
  it("con 1 día de umbral, «avisa con 1 día o menos» (singular); con 15, «15 días»", () => {
    expect(lineaDe(aVistaSenales(senalesDueno(conTabla(diasDe(40)))), "dividendo").texto).toMatch(/ · avisa con 1 día o menos$/);
    expect(lineaDe(aVistaSenales(senalesDueno(LISTA_CON_TABLA)), "dividendo").texto).toMatch(/ · avisa con 15 días o menos$/);
  });
});

describe("M2 · la vista no escribe el estado del aviso, ni como clave sin comillas ni en un comentario", () => {
  const SRC = join(process.cwd(), "src", "app", "operar", "decision");
  it.each(["vista-senales.ts", "vista.ts", "Decision.tsx", "textos-senales.ts"])("%s: ningún «AVISO» suelto", (nombre) => {
    expect(readFileSync(join(SRC, nombre), "utf8")).not.toMatch(/(?<![A-Za-z_])AVISO(?![A-Za-z_])/);
  });
});

describe("«Sin avisos» · solo con la tabla a la vista (GATE #3)", () => {
  it("con la tabla y ningún aviso: «Sin avisos», y no hay avisos", () => {
    const v = aVistaSenales(senalesDueno(LISTA_CON_TABLA))!;
    expect(v.sinAvisos).toBe(true);
    expect(v.principal).toBe("Sin avisos");
    expect(v.avisos).toEqual([]);
  });
  it("con la tabla y una señal sin dato, se dice en la misma línea: «Sin avisos · sin dato: puntas»; con varias, «sin dato: para no perder, puntas»", () => {
    const una = aVistaSenales(senalesDueno(conTabla(sinDato("puntas", "PUNTAS_NO_ESCRITAS"))))!;
    expect(una.principal).toBe("Sin avisos · sin dato: puntas");
    expect(una.sinDato).toBe("Sin dato: puntas, no las escribió");
    const dos = aVistaSenales(senalesDueno(conTabla(sinDato("puntas", "PUNTAS_NO_ESCRITAS"), sinDato("no-perder", "TARIFA"))))!;
    expect(dos.principal).toBe("Sin avisos · sin dato: para no perder, puntas");
  });
  it("con un aviso no hay «Sin avisos»; lo sin dato sigue en su línea: «Sin dato: puntas»", () => {
    const v = aVistaSenales(senalesDueno(conTabla(dividendoAviso(), sinDato("puntas", "PUNTAS_NO_ESCRITAS"))))!;
    expect(v.sinAvisos).toBe(false);
    expect(v.principal).toBe("Sin dato: puntas");
    expect(aVistaSenales(senalesDueno(conTabla(dividendoAviso())))!.principal).toBeNull();
  });
  it("con la tabla vacía (las tres con umbral en SIN_UMBRALES) no sale «Sin avisos» ni hay aviso; se dice qué falta", () => {
    const v = aVistaSenales(senalesDueno(LISTA_SIN_TABLA))!;
    expect(v.sinAvisos).toBe(false);
    expect(v.avisos).toEqual([]);
    expect(v.lineas.some((l) => l.aviso)).toBe(false);
    expect(v.principal).toBe("Sin dato: dividendo, comisión, puntas");
    expect(v.sinDato).toContain("no hay umbrales configurados");
  });
  it("basta UNA con SIN_UMBRALES para que no salga «Sin avisos», aunque las otras estén en SIN_AVISO", () => {
    const v = aVistaSenales(senalesDueno(conTabla(sinDato("puntas", "SIN_UMBRALES"))))!;
    expect(v.sinAvisos).toBe(false);
    expect(`${v.principal} ${v.sinDato}`).not.toMatch(/sin avisos/i);
  });
  it("sin la tabla y sin puntas, gana SIN_UMBRALES sobre «no las escribió»: nunca «Sin avisos»", () => {
    const v = aVistaSenales(senalesDueno(LISTA_COMPRA.map((l) => (l.clave === "puntas" ? sinDato("puntas", "SIN_UMBRALES") : l))))!;
    expect(v.sinAvisos).toBe(false);
  });
  it("con las informativas de E2' (sin tabla) nunca sale «Sin avisos»; ni con una señal ausente de la lista", () => {
    expect(aVistaSenales(senalesDueno())!.sinAvisos).toBe(false);
    expect(aVistaSenales(senalesDueno(LISTA_CON_TABLA.filter((l) => l.clave !== "puntas")))!.sinAvisos).toBe(false);
  });
  it("con la tabla pero las tres con umbral sin dato (por otros motivos) no se dice «Sin avisos»: no se miró nada", () => {
    const v = aVistaSenales(senalesDueno(conTabla(sinDato("dividendo", "SIN_DECRETO"), sinDato("comision", "TARIFA"), sinDato("puntas", "PUNTAS_NO_ESCRITAS"))))!;
    expect(v.sinAvisos).toBe(false);
  });
});

describe("la línea v6 mal formada degrada todas las señales (el cliente no confía en el tipo)", () => {
  const ver = (lista: readonly unknown[]) => aVistaSenales(senalesDueno(lista as never));
  it("control: las líneas v6 bien formadas no degradan", () => {
    expect(ver(LISTA_CON_TABLA)).not.toBeNull();
    expect(ver(conTabla(dividendoAviso(), comisionAviso(), puntasAviso()))).not.toBeNull();
  });
  it.each([
    ["umbral null", { ...comisionAviso(), umbral: null }],
    ["unidad que no es la de la señal", conUmbral("comision", "AVISO", { total: "800", pct: "1.63", cantidadDesde: { tipo: "NUNCA_BAJA" } }, umbralDe("1", "dias"))],
    ["umbral que no es número", conUmbral("comision", "AVISO", { total: "800", pct: "1.63", cantidadDesde: { tipo: "NUNCA_BAJA" } }, umbralDe("abc", "%"))],
    ["umbral con una clave de más", conUmbral("comision", "AVISO", { total: "800", pct: "1.63", cantidadDesde: { tipo: "NUNCA_BAJA" } }, { ...umbralDe("1", "%"), extra: "x" })],
    ["pct que no es número", conUmbral("comision", "AVISO", { total: "800", pct: "NaN", cantidadDesde: { tipo: "NUNCA_BAJA" } }, umbralDe("1", "%"))],
    ["cantidadDesde que no es de la lista", conUmbral("comision", "AVISO", { total: "800", pct: "1.63", cantidadDesde: { tipo: "OTRO" } }, umbralDe("1", "%"))],
    ["cantidadDesde DESDE sin entero", conUmbral("comision", "AVISO", { total: "800", pct: "1.63", cantidadDesde: { tipo: "DESDE", cantidad: "9,5" } }, umbralDe("1", "%"))],
    ["valor null", { ...comisionAviso(), valor: null }],
    ["estado desconocido con valor y umbral válidos (M3: no es aviso, degrada)", { ...comisionAviso(), estado: "OTRO" }],
    ["INFORMATIVA con un umbral (M3: la informativa exige umbral null)", { ...comisionAviso(), estado: "INFORMATIVA", valor: { total: "800.0000", pct: "1.63" } }],
    ["motivo en un AVISO", { ...comisionAviso(), motivoSinDato: "TARIFA" }],
    ["AVISO en una señal sin umbral", conUmbral("no-perder", "AVISO", { precio: "1303", distanciaPct: "0.2" }, umbralDe("1", "%"))],
    ["puntas sin medio", conUmbral("puntas", "AVISO", { compra: "1295", venta: "1330", diferencia: "35", diferenciaPct: "2.7", hora: null }, umbralDe("2", "%"))],
    ["dividendo con una clave de más", conUmbral("dividendo", "SIN_AVISO", { ...(dividendoSinAviso() as { valor: object }).valor, extra: "x" }, umbralDe("15", "dias"))],
  ])("%s: no lanza y degrada (null)", (_n, rota) => {
    const lista = LISTA_CON_TABLA.map((l) => (l.clave === (rota as { clave: string }).clave ? rota : l));
    expect(() => ver(lista)).not.toThrow();
    expect(ver(lista)).toBeNull();
  });
});

describe("un SIN_DATO es válido con valor null y un motivo de su clave; el umbral, null o válido (decisión A corregida, 11:27:35)", () => {
  const ver = (lista: readonly unknown[]) => aVistaSenales(senalesDueno(lista as never));
  const puesta = (nueva: unknown) => LISTA_COMPRA.map((l) => (l.clave === (nueva as { clave: string }).clave ? nueva : l));
  const conU = (clave: string, motivo: string, umbral: unknown) => ({ ...sinDato(clave, motivo), umbral });
  it("control: el SIN_DATO v5 (umbral null) no degrada, con motivos de su clave", () => {
    expect(ver(puesta(sinDato("puntas", "PUNTAS_NO_ESCRITAS")))).not.toBeNull();
    expect(ver(puesta(sinDato("puntas", "SIN_UMBRALES")))).not.toBeNull();
    expect(ver(puesta(sinDato("comision", "TARIFA")))).not.toBeNull();
  });
  it("v6: un SIN_DATO con umbral válido (otro motivo que SIN_UMBRALES, en una clave con umbral) no degrada", () => {
    expect(ver(puesta(conU("puntas", "PUNTAS_NO_ESCRITAS", umbralDe("2", "%"))))).not.toBeNull();
    expect(ver(puesta(conU("comision", "TARIFA", umbralDe("1", "%"))))).not.toBeNull();
    expect(ver(puesta(conU("dividendo", "SIN_DECRETO", umbralDe("15", "dias"))))).not.toBeNull();
  });
  it.each([
    ["con valor", { ...sinDato("puntas", "PUNTAS_NO_ESCRITAS"), valor: { compra: "1" } }],
    ["SIN_UMBRALES con umbral", conU("puntas", "SIN_UMBRALES", umbralDe("2", "%"))],
    ["con un umbral inválido (no es número)", conU("puntas", "PUNTAS_NO_ESCRITAS", umbralDe("abc", "%"))],
    ["con un umbral de otra unidad", conU("puntas", "PUNTAS_NO_ESCRITAS", umbralDe("2", "dias"))],
    ["con un umbral con una clave de más", conU("puntas", "PUNTAS_NO_ESCRITAS", { ...umbralDe("2", "%"), extra: "x" })],
    ["con un umbral que no es objeto", conU("puntas", "PUNTAS_NO_ESCRITAS", "2")],
    ["sin la clave umbral", (() => { const { umbral: _u, ...resto } = sinDato("puntas", "PUNTAS_NO_ESCRITAS") as Record<string, unknown>; return resto; })()],
    ["con umbral en una señal que no lo tiene (para no perder)", conU("no-perder", "TARIFA", umbralDe("1", "%"))],
    ["con un motivo inventado", sinDato("puntas", "NO_EXISTE")],
    ["con el motivo de OTRA clave", sinDato("puntas", "TARIFA")],
    ["sin motivo (null)", { ...sinDato("puntas", "PUNTAS_NO_ESCRITAS"), motivoSinDato: null }],
    ["con un motivo que no es texto", { ...sinDato("puntas", "PUNTAS_NO_ESCRITAS"), motivoSinDato: 7 }],
    ["SIN_UMBRALES en una señal sin umbral", sinDato("no-perder", "SIN_UMBRALES")],
  ])("%s: no lanza y degrada (null)", (_n, rota) => {
    expect(() => ver(puesta(rota))).not.toThrow();
    expect(ver(puesta(rota))).toBeNull();
  });
  it("una línea SIN_DATO de una clave que el DTO no admite («historia», «escenarios» o una inventada) degrada", () => {
    for (const clave of ["historia", "escenarios", "otra"]) expect(ver([...LISTA_COMPRA, sinDato(clave, "HISTORIA_INSUFICIENTE")]), clave).toBeNull();
  });
});

describe("3b · el detalle de un SIN_DATO con umbral lleva el sufijo del umbral, como un SIN_AVISO", () => {
  const conU = (clave: string, motivo: string, umbral: unknown) => ({ ...sinDato(clave, motivo), umbral });
  const texto = (n: unknown, clave: string) => lineaDe(aVistaSenales(senalesDueno(LISTA_COMPRA.map((l) => (l.clave === clave ? n : l)) as never)), clave).texto;
  it("dividendo: «Dividendo: sin dato · avisa con 15 días o menos» (y «1 día» en singular)", () => {
    expect(texto(conU("dividendo", "SIN_DECRETO", umbralDe("15", "dias")), "dividendo")).toBe("Dividendo: sin dato · avisa con 15 días o menos");
    expect(texto(conU("dividendo", "SIN_DECRETO", umbralDe("1", "dias")), "dividendo")).toBe("Dividendo: sin dato · avisa con 1 día o menos");
  });
  it("comisión: «Comisión: sin dato · avisa sobre 1 %»", () => {
    expect(texto(conU("comision", "TARIFA", umbralDe("1", "%")), "comision")).toBe("Comisión: sin dato · avisa sobre 1 %");
  });
  it("puntas: «Puntas: sin dato · avisa sobre 2 %»", () => {
    expect(texto(conU("puntas", "PUNTAS_NO_ESCRITAS", umbralDe("2", "%")), "puntas")).toBe("Puntas: sin dato · avisa sobre 2 %");
  });
  it("SIN_UMBRALES no lleva sufijo, ni el SIN_DATO v5 (umbral null), ni las señales sin umbral", () => {
    expect(texto(sinDato("dividendo", "SIN_UMBRALES"), "dividendo")).toBe("Dividendo: sin dato");
    expect(texto(sinDato("comision", "TARIFA"), "comision")).toBe("Comisión: sin dato");
    expect(texto(sinDato("puntas", "PUNTAS_NO_ESCRITAS"), "puntas")).toBe("Puntas: sin dato");
    expect(texto(sinDato("no-perder", "TARIFA"), "no-perder")).toBe("Para no perder: sin dato");
  });
  it("el sufijo no cambia lo demás: la línea de abajo sigue «Sin dato: puntas, no las escribió»", () => {
    const v = aVistaSenales(senalesDueno(LISTA_COMPRA.map((l) => (l.clave === "puntas" ? conU("puntas", "PUNTAS_NO_ESCRITAS", umbralDe("2", "%")) : l)) as never))!;
    expect(v.sinDato).toBe("Sin dato: puntas, no las escribió");
    expect(v.principal).toBe("Sin dato: puntas");
  });
});

describe("ronda 5 · días con decimales, umbral acotado, dividendo con enums cerrados, palabra al comienzo, motivos con su palabra", () => {
  const ver = (lista: readonly unknown[]) => aVistaSenales(senalesDueno(lista as never));
  const con = (nueva: unknown) => LISTA_CON_TABLA.map((l) => (l.clave === (nueva as { clave: string }).clave ? nueva : l));
  const valorDiv = () => (dividendoSinAviso() as { valor: Record<string, unknown> }).valor;
  it.each(["14.5", "0.5", "15.0"])("1 · un umbral de días con decimales (%s) degrada: los días del umbral son enteros (cambio por spec, T5a)", (valor) => {
    expect(ver(con({ ...dividendoSinAviso(), umbral: umbralDe(valor, "dias") }))).toBeNull();
    expect(ver(con({ ...sinDato("dividendo", "SIN_DECRETO"), umbral: umbralDe(valor, "dias") }))).toBeNull();
  });
  it("1 · control: un umbral de días entero sigue diciéndose «avisa con 14 días o menos»", () => {
    expect(lineaDe(ver(con({ ...dividendoSinAviso(), umbral: umbralDe("14", "dias") })), "dividendo").texto).toMatch(/ · avisa con 14 días o menos$/);
  });
  it.each(["0", "007", "00", "-1", "1.5", "1e3", "1234567890123456"])("C-2 · la cantidad «%s» en cantidadDesde degrada (entero positivo sin ceros a la izquierda, hasta 15 cifras)", (cantidad) => {
    const linea = conUmbral("comision", "AVISO", { total: "800", pct: "1.63", cantidadDesde: { tipo: "DESDE", cantidad } }, umbralDe("1", "%"));
    expect(ver(con(linea))).toBeNull();
  });
  it("C-2 · control: la cantidad «1» y la de 15 cifras valen", () => {
    for (const cantidad of ["1", "999999999999999"]) {
      expect(ver(con(conUmbral("comision", "AVISO", { total: "800", pct: "1.63", cantidadDesde: { tipo: "DESDE", cantidad } }, umbralDe("1", "%")))), cantidad).not.toBeNull();
    }
  });
  it.each([
    ["con exponente enorme", "1e300"], ["con exponente que desborda", "1e999999999"], ["negativo", "-5"], ["con espacio", " 15"], ["con más de 24 decimales", "15.1234567890123456789012345"], ["con signo más", "+15"],
  ])("8 · un umbral %s (%s) degrada, sin congelar nada", (_n, valor) => {
    for (const linea of [{ ...dividendoSinAviso(), umbral: umbralDe(valor, "dias") }, { ...comisionSinAviso(), umbral: umbralDe(valor, "%") }, { ...sinDato("puntas", "PUNTAS_NO_ESCRITAS"), umbral: umbralDe(valor, "%") }]) {
      expect(ver(con(linea)), JSON.stringify(linea.umbral)).toBeNull();
    }
  });
  it.each([
    ["dias negativo", { dias: -3 }], ["dias fraccionario", { dias: 1.5 }], ["antesDeLaEx desconocido", { antesDeLaEx: "OTRO" }], ["cobra desconocido", { cobra: "OTRO" }],
  ])("9 · dividendo con %s: degrada (INFORMATIVA y con umbral)", (_n, cambio) => {
    const informativa = { ...dividendoCop(), valor: { ...(dividendoCop() as { valor: object }).valor, ...cambio } };
    const conU = { ...dividendoSinAviso(), valor: { ...valorDiv(), ...cambio } };
    expect(ver(con(informativa))).toBeNull();
    expect(ver(con(conU))).toBeNull();
    expect(ver(con({ ...dividendoAviso(), valor: { ...(dividendoAviso() as { valor: object }).valor, ...cambio } }))).toBeNull();
  });
  it("9 · control: dias 0 y las dos formas de antesDeLaEx y los tres cobra siguen siendo válidos", () => {
    for (const cambio of [{ dias: 0 }, { antesDeLaEx: "LO_PIERDE_SI_VENDE_ANTES" }, { cobra: "NO_CUMPLE" }, { cobra: "POR_VERIFICAR" }]) {
      expect(ver(con({ ...dividendoSinAviso(), valor: { ...valorDiv(), ...cambio } })), JSON.stringify(cambio)).not.toBeNull();
    }
  });
  it("B-1 · las líneas de detalle de dividendo, comisión y puntas con aviso empiezan por su palabra (el corte de Decision.tsx lo supone)", () => {
    const v = ver(conTabla(dividendoAviso(), comisionAviso(), puntasAviso()))!;
    const avisos = v.lineas.filter((l) => l.aviso);
    expect(avisos.map((l) => l.clave)).toEqual(["dividendo", "comision", "puntas"]);
    for (const l of avisos) expect(l.texto.startsWith(l.palabra!), l.clave).toBe(true);
    for (const a of v.avisos) expect(a.texto.startsWith(a.palabra), a.clave).toBe(true);
  });
  it("N5 · todo motivo de MOTIVOS_SIN_DATO de las seis señales del dueño tiene su palabra: ninguno cae en «sin motivo registrado»", () => {
    for (const clave of ["dividendo", "comision", "no-perder", "ganancia-real", "tendencia", "puntas"] as const) {
      for (const motivo of MOTIVOS_SIN_DATO[clave]) {
        const v = ver(LISTA_COMPRA.map((l) => (l.clave === clave ? sinDato(clave, motivo) : l)))!;
        expect(v, `${clave}:${motivo}`).not.toBeNull();
        expect(v.sinDato, `${clave}:${motivo}`).not.toContain("sin motivo registrado");
      }
    }
  });
});

describe("las cifras de la zona con una comisión v6", () => {
  it("compra: «Paga» y su desglose salen de la comisión con aviso, igual que de la informativa", () => {
    const v = aVistaDecision(compra(), senalesDueno(conTabla(comisionAviso())));
    expect(cifraDe(v, "paga")).toBe("Paga $ 48.900");
    expect(cifraDe(v, "desglose")).toBe("orden $ 48.100 + comisión $ 800 (1,63 %)");
  });
  it("compra con la comisión SIN_AVISO: «Paga $ 48.264»", () => {
    const v = aVistaDecision(compra(), senalesDueno(LISTA_CON_TABLA));
    expect(cifraDe(v, "paga")).toBe("Paga $ 48.264");
    expect(cifraDe(v, "desglose")).toBe("orden $ 48.100 + comisión $ 164 (0,60 %)");
  });
  it("venta: «Recibe» sale de la comisión v6", () => {
    expect(cifraDe(aVistaDecision(venta(), senalesDueno(conSenal(LISTA_VENTA, comisionSinAviso()))), "recibe")).toBe("Recibe $ 47.936");
  });
  it("una comisión v6 mal formada degrada también las cifras", () => {
    const rota = { ...comisionAviso(), umbral: null };
    const v = aVistaDecision(compra(), senalesDueno(conTabla(rota as never)));
    expect(v.cifras).toEqual(aVistaDecision(compra(), null).cifras);
  });
});
