/** `leerPedido` lee solo Origin, Cookie y un cuerpo JSON con tope. Nunca Host, X-Forwarded-* ni la dirección. */
import { describe, expect, test } from "vitest";
import { leerPedido, TOPE_DE_CUERPO_BYTES } from "@/acceso/pedido";

const URL_DE_PRUEBA = "http://localhost:5011/api/x";
const JSON_TIPO = { "Content-Type": "application/json" };

function pedido(cuerpo: BodyInit | null, cabeceras: Record<string, string> = JSON_TIPO): Request {
  return new Request(URL_DE_PRUEBA, { method: "POST", headers: cabeceras, body: cuerpo, duplex: "half" } as RequestInit);
}

/** Un cuerpo de `bytes` bytes exactos que es JSON válido: una cadena. */
const jsonDe = (bytes: number) => `"${"a".repeat(bytes - 2)}"`;

/** Entrega trozos de 1 KB hasta `total`, y cuenta cuántos le pidieron. */
function corriente(total: number) {
  const estado = { entregados: 0, cancelada: false };
  const cuerpo = new ReadableStream<Uint8Array>({
    pull(control) {
      if (estado.entregados >= total) return control.close();
      estado.entregados += 1024;
      control.enqueue(new Uint8Array(1024).fill(0x20));
    },
    cancel() {
      estado.cancelada = true;
    },
  });
  return { cuerpo, estado };
}

describe("leerPedido", () => {
  test("entrega origen, cookies y cuerpo", async () => {
    const leido = await leerPedido(
      pedido('{"a":1}', { ...JSON_TIPO, Origin: "https://vigia.example", Cookie: "a=1" }),
    );
    expect(leido).toEqual({ origen: "https://vigia.example", cookies: "a=1", cuerpo: { a: 1 } });
  });

  test("sin Origin ni Cookie entrega null", async () => {
    await expect(leerPedido(pedido("{}"))).resolves.toEqual({ origen: null, cookies: null, cuerpo: {} });
  });

  test("Host y X-Forwarded-* no entran en el resultado", async () => {
    const leido = await leerPedido(
      pedido("{}", {
        ...JSON_TIPO,
        Origin: "https://otro.example",
        Host: "vigia.example",
        "X-Forwarded-Host": "vigia.example",
        "X-Forwarded-Proto": "https",
      }),
    );
    expect(leido).toEqual({ origen: "https://otro.example", cookies: null, cuerpo: {} });
  });

  test.each([
    ["application/json; charset=utf-8"],
    ["Application/JSON"],
    ["application/json ;charset=UTF-8"],
  ])("admite el tipo %s", async (tipo) => {
    expect((await leerPedido(pedido("[1]", { "Content-Type": tipo }))).cuerpo).toEqual([1]);
  });

  test.each([
    ["text/plain"],
    ["application/x-www-form-urlencoded"],
    ["multipart/form-data"],
    ["application/jsonp"],
    ["text/plain; a=application/json"],
    [""],
  ])("con tipo %j el cuerpo es undefined", async (tipo) => {
    const leido = await leerPedido(pedido('{"a":1}', { "Content-Type": tipo }));
    expect(leido.cuerpo).toBeUndefined();
  });

  test.each([
    ["no es JSON", "{a:1}"],
    ["está vacío", ""],
    ["no es UTF-8", new Uint8Array([0x22, 0xff, 0x22])],
  ])("si %s, el cuerpo es undefined", async (_caso, cuerpo) => {
    expect((await leerPedido(pedido(cuerpo))).cuerpo).toBeUndefined();
  });

  test("sin cuerpo, undefined", async () => {
    expect((await leerPedido(pedido(null))).cuerpo).toBeUndefined();
  });

  test("admite exactamente el tope de 32 KB", async () => {
    expect(TOPE_DE_CUERPO_BYTES).toBe(32 * 1024);
    expect((await leerPedido(pedido(jsonDe(TOPE_DE_CUERPO_BYTES)))).cuerpo).toHaveLength(TOPE_DE_CUERPO_BYTES - 2);
  });

  test("un byte más, undefined", async () => {
    expect((await leerPedido(pedido(jsonDe(TOPE_DE_CUERPO_BYTES + 1)))).cuerpo).toBeUndefined();
  });

  test("el tope cuenta bytes y no caracteres", async () => {
    const cuerpo = `"${"é".repeat(TOPE_DE_CUERPO_BYTES / 2)}"`;
    expect((await leerPedido(pedido(cuerpo))).cuerpo).toBeUndefined();
  });

  test.each([
    ["sin Content-Length", {}],
    ["con un Content-Length que miente", { "Content-Length": "2" }],
  ])("%s, corta la lectura al pasar el tope sin leer todo", async (_caso, extra) => {
    const total = 4 * 1024 * 1024;
    const { cuerpo, estado } = corriente(total);

    const leido = await leerPedido(pedido(cuerpo, { ...JSON_TIPO, ...extra }));

    expect(leido.cuerpo).toBeUndefined();
    expect(estado.cancelada).toBe(true);
    expect(estado.entregados).toBeLessThanOrEqual(TOPE_DE_CUERPO_BYTES + 2 * 1024);
  });

  test("con un Content-Length mayor que el tope ni empieza a leer", async () => {
    const { cuerpo, estado } = corriente(4 * 1024 * 1024);

    const leido = await leerPedido(
      pedido(cuerpo, { ...JSON_TIPO, "Content-Length": String(TOPE_DE_CUERPO_BYTES + 1) }),
    );

    expect(leido.cuerpo).toBeUndefined();
    // La corriente puede tener un trozo ya preparado, pero nadie la recorre.
    expect(estado.entregados).toBeLessThanOrEqual(1024);
  });

  test("si la corriente falla a medias, undefined y sin lanzar", async () => {
    const cuerpo = new ReadableStream<Uint8Array>({
      pull(control) {
        control.error(new Error("se cortó"));
      },
    });
    expect((await leerPedido(pedido(cuerpo))).cuerpo).toBeUndefined();
  });

  test("un cuerpo ya leído, undefined y sin lanzar", async () => {
    const usado = pedido("{}");
    await usado.text();
    expect((await leerPedido(usado)).cuerpo).toBeUndefined();
  });
});
