// @vitest-environment jsdom
// F · el campo del código toma el foco al abrir la página SOLO si se pide (`enfocar`), por un efecto y no por `autoFocus` (jsx-a11y/no-autofocus);
// cambiar de modo (app ↔ recuperación) sigue llevando el foco al campo nuevo. Datos inventados.
import { act, createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FormularioCodigo } from "@/app/totp/FormularioCodigo";
import { montar, type Montaje } from "../graficas/dom";

let m: Montaje;
beforeEach(() => {
  vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => setTimeout(() => cb(0), 0) as unknown as number);
  m = montar();
});
afterEach(() => {
  m.desmontar();
  vi.unstubAllGlobals();
});
const campo = () => m.contenedor.querySelector<HTMLInputElement>("#codigo")!;
const props = { ruta: "/api/totp/verificar", boton: "Entrar", permiteRecuperacion: true, alEntrar: () => undefined };

describe("FormularioCodigo · foco inicial", () => {
  it("con `enfocar`, el campo del código tiene el foco al abrir", async () => {
    await m.pintar(createElement(FormularioCodigo, { ...props, enfocar: true }));
    expect(document.activeElement).toBe(campo());
  });

  it("sin `enfocar` (el valor por defecto), el foco no se mueve al campo", async () => {
    await m.pintar(createElement(FormularioCodigo, props));
    expect(document.activeElement).not.toBe(campo());
  });

  it("cambiar de modo monta un campo vacío y le da el foco", async () => {
    await m.pintar(createElement(FormularioCodigo, props));
    const enlace = [...m.contenedor.querySelectorAll<HTMLButtonElement>("button.acceso-enlace")][0]!;
    await act(async () => { enlace.click(); await new Promise((r) => setTimeout(r, 5)); });
    expect(campo().getAttribute("autocapitalize")).toBe("characters");
    expect(document.activeElement).toBe(campo());
  });

  it("en el HTML del servidor no queda el atributo autofocus", async () => {
    const { renderToStaticMarkup } = await import("react-dom/server");
    expect(renderToStaticMarkup(createElement(FormularioCodigo, { ...props, enfocar: true }))).not.toMatch(/autofocus/i);
  });
});
