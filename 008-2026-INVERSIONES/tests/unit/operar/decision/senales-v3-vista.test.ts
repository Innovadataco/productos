// E3b (a) · A5 · la vista PURA de las señales de la v3 (siete en A5; ocho desde B5, con la 8 al final): la 5 «historia» (aviso en el máximo y en el mínimo, sobre el máximo, bajo el mínimo, sin aviso con detalle y medias, historia
// insuficiente 200/365, SIN_UMBRALES), la 7 «puntas» con la banda (REVISADA sin texto extra, SIN_PRECIO_TRII con el sufijo, LIMITES_DE_BANDA como SIN_DATO), «Sin avisos» con cuatro señales con
// umbral y el orden POR VERSIÓN de la fila. Los textos son los autorizados por Fábrica Inv (17-12) y se fijan aquí LITERALES (no se leen de textos-senales.ts). Rojo primero. Datos ficticios (FICTA, 2027).
import { describe, expect, it } from "vitest";
import { aVistaSenales, CAMPOS_NO_NUMERICOS_HISTORIA, CAMPOS_NUMERICOS_HISTORIA, PRECIOS_HISTORIA } from "@/app/operar/decision/vista-senales";
import { FORMAS_VALOR_CON_UMBRAL_V3 } from "@/operar/guardadas/formas-valor";
import { MINIMO_CIERRES_HISTORIA, MINIMO_CIERRES_TENDENCIA, VENTANA_DIAS_HISTORIA } from "@/operar/senales/minimo-cierres";
import { conSenal, LISTA_CON_TABLA, senalesDueno, sinDato, umbralDe } from "./apoyo/senales.ficticio";
import {
  historiaAvisoMaximo, historiaAvisoMinimo, historiaBajoMinimo, historiaInsuficiente, historiaSinAviso, historiaSinUmbrales, historiaSobreMaximo, LISTA_V3_CON_TABLA, puntasLimitesDeBanda,
  puntasV3Aviso, puntasV3SinAviso, senalesConVersion, senalesDuenoV3, VALOR_HISTORIA,
} from "./apoyo/senales-v3.ficticio";

type Obj = Record<string, unknown>;
const ver = (lista: readonly Obj[]) => aVistaSenales(senalesDuenoV3(lista));
const conTabla = (...nuevas: Obj[]) => nuevas.reduce<readonly Obj[]>((lista, n) => conSenal(lista, n), LISTA_V3_CON_TABLA);
const lineaDe = (v: ReturnType<typeof aVistaSenales>, clave: string) => v!.lineas.find((l) => l.clave === clave)!;
const SIN_PRECIO_TRII = " · sin precio de trii: no se revisó la banda";

describe("señal 5 · el aviso de la vista principal (textos autorizados)", () => {
  it("a 2,5 % del máximo: «Precio: a 2,5 % del máximo del año», con «Precio:» en negrita", () => {
    const v = ver(conTabla(historiaAvisoMaximo()))!;
    expect(v.avisos).toEqual([{ clave: "historia", palabra: "Precio:", texto: "Precio: a 2,5 % del máximo del año" }]);
  });
  it("a 3 % del mínimo: «Precio: a 3 % del mínimo del año» (el cero final no se escribe)", () => {
    expect(ver(conTabla(historiaAvisoMinimo()))!.avisos.map((a) => a.texto)).toEqual(["Precio: a 3 % del mínimo del año"]);
  });
  it("sobre el máximo (fueraDelRango y MAXIMO): «Precio: sobre el máximo del año», sin cifra", () => {
    expect(ver(conTabla(historiaSobreMaximo()))!.avisos.map((a) => a.texto)).toEqual(["Precio: sobre el máximo del año"]);
  });
  it("bajo el mínimo (fueraDelRango y MINIMO): «Precio: bajo el mínimo del año», sin cifra", () => {
    expect(ver(conTabla(historiaBajoMinimo()))!.avisos.map((a) => a.texto)).toEqual(["Precio: bajo el mínimo del año"]);
  });
  it("la cifra es el VALOR ABSOLUTO de distanciaCercanaPct: un «-2.5» dentro del rango se dice «a 2,5 %», nunca «−2,5 %»", () => {
    const negativa = { ...historiaAvisoMaximo(), valor: { ...VALOR_HISTORIA, distanciaCercanaPct: "-2.5" } };
    expect(ver(conTabla(negativa))!.avisos.map((a) => a.texto)).toEqual(["Precio: a 2,5 % del máximo del año"]);
  });
  it("la cifra se escribe como las demás: coma decimal y a lo más dos decimales (2.2222 es «2,22 %»)", () => {
    const larga = { ...historiaAvisoMaximo(), valor: { ...VALOR_HISTORIA, distanciaCercanaPct: "2.2222", distanciaMaximoPct: "2.2222" } };
    expect(ver(conTabla(larga))!.avisos[0]!.texto).toBe("Precio: a 2,22 % del máximo del año");
  });
  it("el aviso queda en el orden de las señales: dividendo, comisión, historia, puntas", () => {
    const v = ver(conTabla(historiaAvisoMaximo(), puntasV3Aviso()))!;
    expect(v.avisos.map((a) => a.clave)).toEqual(["historia", "puntas"]);
    expect(v.sinAvisos).toBe(false);
    expect(v.principal).toBeNull();
  });
  it("las medias NO están en el aviso (solo en el detalle)", () => {
    for (const s of [historiaAvisoMaximo(), historiaAvisoMinimo(), historiaSobreMaximo(), historiaBajoMinimo()]) {
      expect(ver(conTabla(s))!.avisos[0]!.texto, JSON.stringify(s)).not.toMatch(/media|15\.200|14\.800/);
    }
  });
});

describe("señal 5 · la línea de «Ver detalle» (texto autorizado)", () => {
  const DETALLE_MAXIMO = "Historia: máximo de 52 semanas $ 16.900, mínimo $ 12.100; el precio de la orden está a 2,5 % del máximo y a 31 % del mínimo · 231 cierres · media de 50 $ 15.200, media de 200 $ 14.800 · avisa a menos de 10 %";
  it("con aviso: el detalle completo, la línea va en rojo y el texto empieza por su palabra en negrita (el corte de Decision.tsx lo supone)", () => {
    const l = lineaDe(ver(conTabla(historiaAvisoMaximo())), "historia");
    expect(l.texto).toBe(DETALLE_MAXIMO);
    expect(l).toMatchObject({ estado: "AVISO", aviso: true, informativa: false, palabra: "Historia:" });
    expect(l.texto.startsWith(l.palabra!)).toBe(true);
  });
  it("sin aviso: el mismo detalle con las medias, sin rojo, sin palabra y sin «Informativa»", () => {
    const l = lineaDe(ver(LISTA_V3_CON_TABLA), "historia");
    expect(l.texto).toBe("Historia: máximo de 52 semanas $ 16.900, mínimo $ 12.100; el precio de la orden está a 14 % del máximo y a 20 % del mínimo · 231 cierres · media de 50 $ 15.200, media de 200 $ 14.800 · avisa a menos de 10 %");
    expect(l).toMatchObject({ estado: "SIN_AVISO", aviso: false, informativa: false });
    expect(l.palabra).toBeUndefined();
  });
  it("sobre el máximo: «…está sobre el máximo y a 31 % del mínimo…»", () => {
    expect(lineaDe(ver(conTabla(historiaSobreMaximo())), "historia").texto).toBe(DETALLE_MAXIMO.replace("a 2,5 % del máximo", "sobre el máximo"));
  });
  it("bajo el mínimo: «…a 2,5 % del máximo y bajo el mínimo…»", () => {
    expect(lineaDe(ver(conTabla(historiaBajoMinimo())), "historia").texto).toBe(DETALLE_MAXIMO.replace("a 31 % del mínimo", "bajo el mínimo"));
  });
  it("el umbral se dice como se configuró (5 % es «avisa a menos de 5 %»; 7,5 %, «7,5 %»)", () => {
    for (const [umbral, frase] of [["5", "5 %"], ["7.5", "7,5 %"]] as const) {
      const s = { ...historiaSinAviso(), umbral: umbralDe(umbral, "%") };
      expect(lineaDe(ver(conTabla(s)), "historia").texto.endsWith(` · avisa a menos de ${frase}`)).toBe(true);
    }
  });
  it("las medias salen SOLO en el detalle y NUNCA avisan: con las dos medias a 1 % y 0,5 % del precio, sin aviso y sin rojo", () => {
    const v = ver(LISTA_V3_CON_TABLA)!;
    expect(v.avisos).toEqual([]);
    expect(lineaDe(v, "historia").aviso).toBe(false);
    expect(v.principal).toBe("Sin avisos");
    expect(lineaDe(v, "historia").texto).toContain("media de 50 $ 15.200, media de 200 $ 14.800");
  });
  it("las medias con decimales usan el formato de pesos de la vista (hasta dos decimales, sin ceros)", () => {
    const s = { ...historiaSinAviso(), valor: { ...VALOR_HISTORIA, distanciaMaximoPct: "14", distanciaMinimoPct: "20", media50: "15200.3333", media200: "14800.5" } };
    expect(lineaDe(ver(conTabla(s)), "historia").texto).toContain("media de 50 $ 15.200,33, media de 200 $ 14.800,5");
  });
});

describe("señal 5 · sin dato", () => {
  it("historia insuficiente: 200 cierres en 365 días (las constantes de la hoja), con el umbral a la vista", () => {
    const v = ver(conTabla(historiaInsuficiente()))!;
    expect(lineaDe(v, "historia")).toMatchObject({ estado: "SIN_DATO", aviso: false, texto: "Historia: sin dato · avisa a menos de 10 %" });
    expect(v.sinDato).toBe("Sin dato: historia, historia insuficiente: menos de 200 cierres en 365 días");
    expect(v.sinDato).toBe(`Sin dato: historia, historia insuficiente: menos de ${MINIMO_CIERRES_HISTORIA} cierres en ${VENTANA_DIAS_HISTORIA} días`);
    expect(v.principal).toBe("Sin avisos · sin dato: historia");
  });
  it("la 6 con historia insuficiente sigue en 250 cierres (cada señal, su texto, sin constante compartida)", () => {
    const v = ver(conTabla(sinDato("tendencia", "HISTORIA_INSUFICIENTE")))!;
    expect(v.sinDato).toBe("Sin dato: tendencia, historia insuficiente: menos de 250 cierres");
    expect(v.sinDato).toContain(`menos de ${MINIMO_CIERRES_TENDENCIA} cierres`);
    expect(v.sinDato).not.toContain("365");
  });
  it("las dos juntas: cada una con su texto, la 5 con 200 en 365 días y la 6 con 250", () => {
    const v = ver(conTabla(historiaInsuficiente(), sinDato("tendencia", "HISTORIA_INSUFICIENTE")))!;
    expect(v.sinDato).toBe("Sin dato: historia, historia insuficiente: menos de 200 cierres en 365 días, tendencia, historia insuficiente: menos de 250 cierres");
    expect(v.principal).toBe("Sin avisos · sin dato: historia, tendencia");
  });
  it("SIN_UMBRALES: «no hay umbrales configurados», sin sufijo de umbral, y NUNCA «Sin avisos»", () => {
    const v = ver(conTabla(historiaSinUmbrales()))!;
    expect(lineaDe(v, "historia").texto).toBe("Historia: sin dato");
    expect(v.sinDato).toBe("Sin dato: historia, no hay umbrales configurados");
    expect(v.sinAvisos).toBe(false);
    expect(`${v.principal} ${v.sinDato}`).not.toMatch(/sin avisos/i);
    expect(v.principal).toBe("Sin dato: historia");
  });
  it("EVENTO_EN_VENTANA no entra en la 5 pero la lista de motivos lo conoce: dice «sin motivo registrado» solo si la señal falta, nunca inventa un texto", () => {
    const sinLaCinco = ver(LISTA_V3_CON_TABLA.filter((l) => l.clave !== "historia"))!;
    expect(sinLaCinco.sinDato).toBe("Sin dato: historia, sin motivo registrado");
    expect(lineaDe(sinLaCinco, "historia").texto).toBe("Historia: sin dato");
  });
});

describe("señal 7 · la banda de las puntas", () => {
  const BASE_SIN_AVISO = "Puntas: compra $ 1.295, venta $ 1.305, diferencia $ 10 (0,77 %) · avisa sobre 2 %";
  const BASE_AVISO = "Puntas: compra $ 1.295, venta $ 1.330, diferencia $ 35 (2,67 %); pasa del 2 %";
  it("banda REVISADA: la línea es la de siempre, sin texto extra (sin aviso y con aviso)", () => {
    expect(lineaDe(ver(LISTA_V3_CON_TABLA), "puntas").texto).toBe(BASE_SIN_AVISO);
    const v = ver(conTabla(puntasV3Aviso("REVISADA")))!;
    expect(lineaDe(v, "puntas").texto).toBe(BASE_AVISO);
    expect(v.avisos[0]!.texto).toBe(BASE_AVISO);
  });
  it("SIN_PRECIO_TRII sin aviso: la línea termina con « · sin precio de trii: no se revisó la banda»", () => {
    expect(lineaDe(ver(conTabla(puntasV3SinAviso("SIN_PRECIO_TRII"))), "puntas").texto).toBe(`${BASE_SIN_AVISO}${SIN_PRECIO_TRII}`);
  });
  it("SIN_PRECIO_TRII con aviso: lo mismo, en la línea de detalle y en el aviso (sigue siendo aviso, rojo y con su palabra)", () => {
    const v = ver(conTabla(puntasV3Aviso("SIN_PRECIO_TRII")))!;
    expect(lineaDe(v, "puntas")).toMatchObject({ estado: "AVISO", aviso: true, palabra: "Puntas:", texto: `${BASE_AVISO}${SIN_PRECIO_TRII}` });
    expect(v.avisos).toEqual([{ clave: "puntas", palabra: "Puntas:", texto: `${BASE_AVISO}${SIN_PRECIO_TRII}` }]);
  });
  it("el sufijo solo sale con SIN_PRECIO_TRII: ninguna otra señal ni otra banda lo lleva", () => {
    const todo = ver(conTabla(historiaAvisoMaximo(), puntasV3Aviso("REVISADA")))!;
    expect(JSON.stringify(todo)).not.toContain("sin precio de trii");
    expect(JSON.stringify(ver(conTabla(puntasV3Aviso("SIN_PRECIO_TRII"))))).toContain("sin precio de trii");
  });
  it("LIMITES_DE_BANDA es SIN_DATO: «Puntas: sin dato», «límites de la banda, no son órdenes», nunca aviso", () => {
    const v = ver(conTabla(puntasLimitesDeBanda()))!;
    expect(lineaDe(v, "puntas")).toMatchObject({ estado: "SIN_DATO", aviso: false, texto: "Puntas: sin dato · avisa sobre 2 %" });
    expect(v.sinDato).toBe("Sin dato: puntas, límites de la banda, no son órdenes");
    expect(v.avisos).toEqual([]);
    expect(v.principal).toBe("Sin avisos · sin dato: puntas");
    expect(JSON.stringify(v)).not.toContain("sin precio de trii");
  });
  it("una fila de la v2 (puntas sin `banda`, solo lectura) se lee como siempre y NO dice que no se revisó la banda", () => {
    const seis = LISTA_CON_TABLA;
    const v = aVistaSenales(senalesConVersion("senales-v2", seis))!;
    expect(v).not.toBeNull();
    expect(lineaDe(v, "puntas").texto).toBe(BASE_SIN_AVISO);
  });
  it("en la v3, unas puntas con umbral SIN `banda`, o con una banda que no es de la lista, degradan todas las señales", () => {
    const sinBanda = puntasV3SinAviso() as { valor: Obj };
    const { banda: _quitada, ...resto } = sinBanda.valor;
    expect(ver(conTabla({ ...sinBanda, valor: resto }))).toBeNull();
    expect(ver(conTabla({ ...sinBanda, valor: { ...sinBanda.valor, banda: "OTRA" } }))).toBeNull();
    expect(ver(conTabla({ ...sinBanda, valor: { ...sinBanda.valor, banda: null } }))).toBeNull();
  });
});

describe("«Sin avisos» con cuatro señales con umbral (la 1, la 2, la 5 y la 7)", () => {
  it("las cuatro miradas y ninguna en aviso: «Sin avisos», sin nada más", () => {
    const v = ver(LISTA_V3_CON_TABLA)!;
    expect(v.sinAvisos).toBe(true);
    expect(v.principal).toBe("Sin avisos");
    expect(v.sinDato).toBeNull();
  });
  it.each([
    ["la 5 sin dato por historia insuficiente", [historiaInsuficiente()], "Sin avisos · sin dato: historia"],
    ["la 7 sin dato por LIMITES_DE_BANDA", [puntasLimitesDeBanda()], "Sin avisos · sin dato: puntas"],
    ["la 1 sin dato por decretos", [sinDato("dividendo", "SIN_DECRETO")], "Sin avisos · sin dato: dividendo"],
  ])("con SIN_DATO en %s: nunca «Sin avisos» a secas, va «Sin avisos · sin dato: …»", (_n, cambios, principal) => {
    const v = ver(conTabla(...cambios))!;
    expect(v.principal).toBe(principal);
    expect(v.principal).not.toBe("Sin avisos");
  });
  it("SIN_DATO en una señal sin umbral (la 3) también: «Sin avisos · sin dato: para no perder»", () => {
    expect(ver(conTabla(sinDato("no-perder", "TARIFA")))!.principal).toBe("Sin avisos · sin dato: para no perder");
  });
  it("basta UNA con SIN_UMBRALES (la 5) para que no haya «Sin avisos», aunque las otras tres estén en SIN_AVISO", () => {
    const v = ver(conTabla(historiaSinUmbrales()))!;
    expect(v.sinAvisos).toBe(false);
  });
  it("sin la 5 en la lista de la v3 no se mira todo: no hay «Sin avisos»", () => {
    expect(ver(LISTA_V3_CON_TABLA.filter((l) => l.clave !== "historia"))!.sinAvisos).toBe(false);
  });
  it("con un aviso (la 5) no hay «Sin avisos»", () => {
    const v = ver(conTabla(historiaAvisoMaximo()))!;
    expect(v.sinAvisos).toBe(false);
    expect(v.principal).toBeNull();
  });
  it("la 5 mirada y las demás sin dato por otras causas, salvo la 5 y la 7 en SIN_AVISO: hay «Sin avisos · sin dato»", () => {
    const v = ver(conTabla(sinDato("dividendo", "SIN_DECRETO"), sinDato("comision", "TARIFA")))!;
    expect(v.principal).toBe("Sin avisos · sin dato: dividendo, comisión");
  });
  it("con las cuatro sin dato por otros motivos no se dice «Sin avisos»: no se miró nada", () => {
    const v = ver(conTabla(sinDato("dividendo", "SIN_DECRETO"), sinDato("comision", "TARIFA"), historiaInsuficiente(), puntasLimitesDeBanda()))!;
    expect(v.sinAvisos).toBe(false);
  });
  it("una lista de la v2 (seis señales, tres con umbral) conserva su regla: «Sin avisos» con las tres miradas", () => {
    const v = aVistaSenales(senalesConVersion("senales-v2", LISTA_CON_TABLA))!;
    expect(v.sinAvisos).toBe(true);
    expect(v.principal).toBe("Sin avisos");
  });
});

describe("el orden y la forma salen de la VERSIÓN de la fila", () => {
  it("v3: ocho líneas, la 5 entre la ganancia real y la tendencia y la 8 «escenarios» al final", () => {
    expect(ver(LISTA_V3_CON_TABLA)!.lineas.map((l) => l.clave)).toEqual(["dividendo", "comision", "no-perder", "ganancia-real", "historia", "tendencia", "puntas", "escenarios"]);
  });
  it("v2 y v1: seis líneas, sin la 5", () => {
    expect(aVistaSenales(senalesConVersion("senales-v2", LISTA_CON_TABLA))!.lineas.map((l) => l.clave)).toEqual(["dividendo", "comision", "no-perder", "ganancia-real", "tendencia", "puntas"]);
    expect(aVistaSenales(senalesDueno())!.lineas).toHaveLength(6);
  });
  it("una lista de la v2 o la v1 que trae `historia` no es de esa versión: se degradan todas", () => {
    expect(aVistaSenales(senalesConVersion("senales-v2", LISTA_V3_CON_TABLA))).toBeNull();
    expect(aVistaSenales(senalesConVersion("senales-v1", LISTA_V3_CON_TABLA))).toBeNull();
  });
  it("una versión que no existe o ausente degrada: la vista no adivina el orden", () => {
    for (const version of ["senales-v9", "", "SENALES-V3", 3, null, undefined]) expect(aVistaSenales(senalesConVersion(version as string, LISTA_V3_CON_TABLA)), String(version)).toBeNull();
  });
  it("en la v3 la señal 5 sin umbral guardado en un SIN_AVISO (umbral null) degrada: una línea con umbral lo trae siempre", () => {
    expect(ver(conTabla({ ...historiaSinAviso(), umbral: null }))).toBeNull();
    expect(ver(conTabla({ ...historiaSinAviso(), umbral: umbralDe("10", "dias") }))).toBeNull();
    expect(ver(conTabla({ ...historiaSinAviso(), umbral: umbralDe("-1", "%") }))).toBeNull();
  });
  it("la 5 como INFORMATIVA no existe (tiene umbral): degrada", () => {
    expect(ver(conTabla({ clave: "historia", estado: "INFORMATIVA", valor: VALOR_HISTORIA, umbral: null, motivoSinDato: null }))).toBeNull();
  });
});

describe("la forma y los números de la señal 5: una línea mal formada degrada todas las señales (no lanza)", () => {
  const MALOS = ["abc", "", "   ", "NaN", "Infinity", "1,5", "12abc", "1e999999999"];
  const conCampo = (campo: string, valor: unknown): Obj => ({ ...historiaSinAviso(), valor: { ...VALOR_HISTORIA, distanciaMaximoPct: "14", distanciaMinimoPct: "20", [campo]: valor } });
  it.each(CAMPOS_NUMERICOS_HISTORIA.flatMap((campo) => MALOS.map((malo) => [campo, malo] as const)))("%s = %j degrada", (campo, malo) => {
    expect(() => ver(conTabla(conCampo(campo, malo)))).not.toThrow();
    expect(ver(conTabla(conCampo(campo, malo)))).toBeNull();
  });
  it.each(PRECIOS_HISTORIA.flatMap((clave) => MALOS.map((malo) => [clave, malo] as const)))("%s.precio = %j degrada", (clave, malo) => {
    expect(ver(conTabla(conCampo(clave, { precio: malo, dia: "2026-10-01" })))).toBeNull();
  });
  it("control: los mismos campos bien escritos pasan", () => {
    expect(ver(conTabla(conCampo("media50", "15200.5")))).not.toBeNull();
  });
  it.each([
    ["extremoCercano que no es de la lista", { extremoCercano: "MEDIA" }],
    ["fueraDelRango que no es booleano", { fueraDelRango: "no" }],
    ["cierresEnVentana que no es número", { cierresEnVentana: "231" }],
    ["maximo52 sin día", { maximo52: { precio: "16900" } }],
    ["maximo52 con una clave de más", { maximo52: { precio: "16900", dia: "2026-10-01", otra: "x" } }],
  ])("%s degrada", (_n, cambio) => {
    expect(ver(conTabla({ ...historiaSinAviso(), valor: { ...VALOR_HISTORIA, ...cambio } }))).toBeNull();
  });
  it("una clave de más o de menos en el valor degrada", () => {
    const { media200: _quitada, ...sin } = VALOR_HISTORIA;
    expect(ver(conTabla({ ...historiaSinAviso(), valor: sin }))).toBeNull();
    expect(ver(conTabla({ ...historiaSinAviso(), valor: { ...VALOR_HISTORIA, extra: "1" } }))).toBeNull();
  });
  it("una prueba cruza las listas con la forma de la 5: cada clave de la forma es numérica, de precio o no numérica, en una sola, y las listas no traen claves que la forma ya no tiene", () => {
    const claves = Object.keys(FORMAS_VALOR_CON_UMBRAL_V3.historia![0]![0]);
    for (const k of claves) {
      const dondeEsta = [CAMPOS_NUMERICOS_HISTORIA.includes(k), PRECIOS_HISTORIA.includes(k), CAMPOS_NO_NUMERICOS_HISTORIA.includes(k)].filter(Boolean).length;
      expect(dondeEsta, `historia.${k} tiene que estar en exactamente una lista`).toBe(1);
    }
    for (const k of [...CAMPOS_NUMERICOS_HISTORIA, ...PRECIOS_HISTORIA, ...CAMPOS_NO_NUMERICOS_HISTORIA]) expect(claves, `historia.${k} sobra`).toContain(k);
  });
});
