import { describe, expect, test } from "vitest";
import {
  borrarCookieDeReto,
  borrarCookieDeSesion,
  cookieDeReto,
  cookieDeSesion,
  leerCookieDeReto,
  leerCookieDeSesion,
} from "@/acceso/cookies";

const AHORA = Date.parse("2030-01-01T00:00:00.000Z");
const SESION = "__Host-vigia_sesion";
const RETO = "__Host-vigia_reto";

/** Nombre=valor y el conjunto de atributos: así una sobra o una falta se ven. */
function partes(cookie: string) {
  const [par, ...atributos] = cookie.split("; ");
  return { par, atributos: atributos.sort() };
}

describe("cookie de sesión", () => {
  test("lleva todos sus atributos, con SameSite=Lax, y vive hasta que vence la sesión", () => {
    const cookie = cookieDeSesion("abc", new Date(AHORA + 3_600_500), AHORA);
    expect(partes(cookie)).toEqual({
      par: `${SESION}=abc`,
      atributos: ["HttpOnly", "Max-Age=3600", "Path=/", "SameSite=Lax", "Secure"],
    });
  });

  test("con el vencimiento ya pasado no queda viva", () => {
    expect(partes(cookieDeSesion("abc", new Date(AHORA - 1000), AHORA)).atributos).toContain("Max-Age=0");
  });

  test("al borrarla conserva los atributos que exige el prefijo __Host-", () => {
    expect(partes(borrarCookieDeSesion())).toEqual({
      par: `${SESION}=`,
      atributos: ["HttpOnly", "Max-Age=0", "Path=/", "SameSite=Lax", "Secure"],
    });
  });
});

describe("cookie del reto", () => {
  test("lleva todos sus atributos, con SameSite=Strict, y vive 5 minutos", () => {
    expect(partes(cookieDeReto("x.y"))).toEqual({
      par: `${RETO}=x.y`,
      atributos: ["HttpOnly", "Max-Age=300", "Path=/", "SameSite=Strict", "Secure"],
    });
  });

  test("al borrarla conserva los atributos", () => {
    expect(partes(borrarCookieDeReto())).toEqual({
      par: `${RETO}=`,
      atributos: ["HttpOnly", "Max-Age=0", "Path=/", "SameSite=Strict", "Secure"],
    });
  });
});

describe("valores que romperían la cabecera", () => {
  test.each(["a;b", "a b", "a\r\nSet-Cookie: x=1", "a,b", ""])("rechaza %j", (valor) => {
    expect(() => cookieDeSesion(valor, new Date(AHORA), AHORA)).toThrow(/cookie/i);
    expect(() => cookieDeReto(valor)).toThrow(/cookie/i);
  });
});

describe.each([
  ["sesión", leerCookieDeSesion, SESION],
  ["reto", leerCookieDeReto, RETO],
])("leer la cookie de %s", (_cual, leer, nombre) => {
  test("la encuentra entre otras", () => {
    expect(leer(`a=1; ${nombre}=valor.con=igual; b=2`)).toBe("valor.con=igual");
  });

  test.each([
    ["no hay cabecera", null],
    ["la cabecera está vacía", ""],
    ["no está", "a=1; b=2"],
    ["está vacía", `${nombre}=`],
    ["va sin igual", nombre],
  ])("si %s, null", (_caso, cabecera) => {
    expect(leer(cabecera)).toBeNull();
  });

  test.each([
    ["con valores distintos", `${nombre}=uno; ${nombre}=dos`],
    ["con el mismo valor", `${nombre}=uno; ${nombre}=uno`],
    ["con una vacía", `${nombre}=uno; ${nombre}=`],
  ])("repetida %s: ninguna", (_caso, cabecera) => {
    expect(leer(cabecera)).toBeNull();
  });

  test.each([
    ["sin el prefijo", nombre.replace("__Host-", "")],
    ["con otras mayúsculas", nombre.toUpperCase()],
    ["con otro sufijo", `${nombre}2`],
    // El navegador no aplica las reglas de `__Host-` a estos nombres: recortarlos dejaría colar una cookie ajena.
    ["con un espacio duro delante", `\u00a0${nombre}`],
    ["con un salto de página delante", `\u000c${nombre}`],
  ])("no toma una %s", (_caso, otro) => {
    expect(leer(`${otro}=ajena`)).toBeNull();
    expect(leer(`${otro}=ajena; ${nombre}=propia`)).toBe("propia");
  });
});
