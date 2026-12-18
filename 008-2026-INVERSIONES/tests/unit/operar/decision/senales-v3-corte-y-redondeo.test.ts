// E3b (a) · A5 · (1) el corte de Decision.tsx (`texto.slice(palabra.length)`) no deja restos en la 5; (3) el redondeo del texto de la 5 no contradice el umbral: un valor por debajo del umbral que el redondeo (dos decimales,
// sin ceros finales) mostraría EXACTAMENTE como el umbral se muestra truncado («9,99 %»), en el aviso corto y en el detalle, para el máximo y para el mínimo. Textos fijados literales. Datos ficticios (FICTA, 2027).
import { describe, expect, it } from "vitest";
import { aVistaSenales } from "@/app/operar/decision/vista-senales";
import { conSenal, conUmbral, umbralDe } from "./apoyo/senales.ficticio";
import { historiaAvisoMaximo, historiaAvisoMinimo, historiaBajoMinimo, historiaSobreMaximo, LISTA_V3_CON_TABLA, senalesDuenoV3, VALOR_HISTORIA } from "./apoyo/senales-v3.ficticio";

type Obj = Record<string, unknown>;
const ver = (...nuevas: Obj[]) => aVistaSenales(senalesDuenoV3(nuevas.reduce<readonly Obj[]>((lista, n) => conSenal(lista, n), LISTA_V3_CON_TABLA)))!;
const lineaHistoria = (v: ReturnType<typeof ver>) => v.lineas.find((l) => l.clave === "historia")!;

describe("(1) el corte de Decision.tsx no deja restos: la línea de la 5 empieza por su palabra y el resto queda entero", () => {
  const CASOS: readonly [string, Obj][] = [["aviso en el máximo", historiaAvisoMaximo()], ["aviso en el mínimo", historiaAvisoMinimo()], ["sobre el máximo", historiaSobreMaximo()], ["bajo el mínimo", historiaBajoMinimo()]];
  it.each(CASOS)("%s: texto = palabra + resto, con la palabra «Historia:» (no «Precio:») y el resto empezando en « máximo de 52 semanas»", (_n, senal) => {
    const l = lineaHistoria(ver(senal));
    expect(l.palabra).toBe("Historia:");
    expect(l.texto.startsWith(l.palabra!)).toBe(true);
    // lo que hace Decision.tsx: <strong>{palabra}</strong>{texto.slice(palabra.length)}
    const resto = l.texto.slice(l.palabra!.length);
    expect(`${l.palabra}${resto}`).toBe(l.texto);
    expect(resto.startsWith(" máximo de 52 semanas $ 16.900, mínimo $ 12.100; el precio de la orden está ")).toBe(true);
    expect(resto).not.toMatch(/^[^\s]/); // sin resto pegado a la palabra («ia: …»)
    expect(`${l.palabra}${resto}`).not.toContain("Precio");
  });
  it("el aviso de la vista principal sí empieza por «Precio:» y su corte también es limpio", () => {
    for (const [, senal] of CASOS) {
      const a = ver(senal).avisos[0]!;
      expect(a.palabra).toBe("Precio:");
      expect(a.texto.startsWith(a.palabra)).toBe(true);
      expect(a.texto.slice(a.palabra.length).startsWith(" ")).toBe(true);
    }
  });
});

describe("(3) el redondeo de la 5 no contradice «avisa a menos de 10 %»", () => {
  // `cercano`: la distancia al extremo más cercano; la otra queda en 31 %.
  const maximo = (d: string, estado: "AVISO" | "SIN_AVISO" = "AVISO", umbral = "10"): Obj =>
    conUmbral("historia", estado, { ...VALOR_HISTORIA, distanciaMaximoPct: d, distanciaCercanaPct: d, extremoCercano: "MAXIMO", distanciaMinimoPct: "31" }, umbralDe(umbral, "%"));
  const minimo = (d: string, estado: "AVISO" | "SIN_AVISO" = "AVISO", umbral = "10"): Obj =>
    conUmbral("historia", estado, { ...VALOR_HISTORIA, distanciaMaximoPct: "31", distanciaMinimoPct: d, distanciaCercanaPct: d, extremoCercano: "MINIMO" }, umbralDe(umbral, "%"));
  const CORTO = (d: string, extremo: "máximo" | "mínimo") => `Precio: a ${d} del ${extremo} del año`;

  it.each([
    ["9.996", "9,99 %", "AVISO"], // redondea a 10 %, está por debajo del umbral: se trunca
    ["9.999", "9,99 %", "AVISO"],
    ["9.994", "9,99 %", "AVISO"], // el redondeo ya da 9,99
    ["10.000", "10 %", "SIN_AVISO"], // en el umbral no avisa: «10 %» es verdad
    ["10.004", "10 %", "SIN_AVISO"], // por encima del umbral: el redondeo no miente
    ["9.96", "9,96 %", "AVISO"],
    ["2.5", "2,5 %", "AVISO"], // sin cambio
    ["31", "31 %", "SIN_AVISO"],
    ["2.226", "2,23 %", "AVISO"], // lejos del umbral se redondea, no se trunca
  ] as const)("el máximo a %s: el aviso corto y el detalle dicen «%s»", (d, escrito, estado) => {
    const v = ver(maximo(d, estado));
    if (estado === "AVISO") expect(v.avisos.map((a) => a.texto)).toEqual([CORTO(escrito, "máximo")]);
    else expect(v.avisos).toEqual([]);
    expect(lineaHistoria(v).texto).toContain(`el precio de la orden está a ${escrito} del máximo y a 31 % del mínimo`);
  });
  it.each([
    ["9.996", "9,99 %", "AVISO"], ["9.999", "9,99 %", "AVISO"], ["9.994", "9,99 %", "AVISO"], ["10.000", "10 %", "SIN_AVISO"], ["2.5", "2,5 %", "AVISO"], ["31", "31 %", "SIN_AVISO"],
  ] as const)("el mínimo a %s: lo mismo que el máximo («%s»)", (d, escrito, estado) => {
    const v = ver(minimo(d, estado));
    if (estado === "AVISO") expect(v.avisos.map((a) => a.texto)).toEqual([CORTO(escrito, "mínimo")]);
    else expect(v.avisos).toEqual([]);
    expect(lineaHistoria(v).texto).toContain(`el precio de la orden está a 31 % del máximo y a ${escrito} del mínimo`);
  });
  it("la regla es contra el umbral de la fila, no contra 10: con 7,5 %, 7,496 se escribe «7,49 %» y 7,5 queda «7,5 %»", () => {
    expect(ver(maximo("7.496", "AVISO", "7.5")).avisos[0]!.texto).toBe(CORTO("7,49 %", "máximo"));
    expect(lineaHistoria(ver(maximo("7.496", "AVISO", "7.5"))).texto).toContain("avisa a menos de 7,5 %");
    expect(lineaHistoria(ver(maximo("7.5", "SIN_AVISO", "7.5"))).texto).toContain("está a 7,5 % del máximo");
    // un 9,996 con umbral de 7,5 no es «del umbral»: se redondea («10 %»)
    expect(lineaHistoria(ver(maximo("9.996", "SIN_AVISO", "7.5"))).texto).toContain("está a 10 % del máximo");
  });
  it("también el lado lejano del detalle: una distancia de 9,996 al mínimo (por debajo del umbral) sale «9,99 %»", () => {
    const l = lineaHistoria(ver(conUmbral("historia", "AVISO", { ...VALOR_HISTORIA, distanciaMaximoPct: "2.5", distanciaCercanaPct: "2.5", distanciaMinimoPct: "9.996" }, umbralDe("10", "%"))));
    expect(l.texto).toContain("está a 2,5 % del máximo y a 9,99 % del mínimo");
  });
  it("sobre el máximo / bajo el mínimo no se ven afectados (sin cifra del lado de fuera)", () => {
    expect(ver(historiaSobreMaximo()).avisos[0]!.texto).toBe("Precio: sobre el máximo del año");
    expect(ver(historiaBajoMinimo()).avisos[0]!.texto).toBe("Precio: bajo el mínimo del año");
  });
});
