/** Lo que se exige al entrar a leer, antes de tocar la base: un solo cliente, ajustes válidos y un turno que alcance. */
import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { armarLote } from "@/lectura/armar-lote";
import { leerCliente, type DepsCliente } from "@/lectura/leer-cliente";
import type { AjustesLectura } from "@/lectura/tipos";
import { CATALOGO } from "@/parametros/catalogo";
import type { PublicacionX } from "@/x/esquema";
import { AJUSTES } from "./apoyo/ajustes";
import { montarCliente } from "./apoyo/montaje-cliente";

const OTRO = "22222222-2222-4222-8222-222222222222";

/** Un almacén que anota lo que le llaman: no debe llamarle nada. */
function vigilar(d: DepsCliente) {
  const llamadas: string[] = [];
  const almacen = new Proxy(d.almacen, {
    get(base, clave, receptor) {
      const valor: unknown = Reflect.get(base, clave, receptor);
      if (typeof valor !== "function") return valor;
      return (...args: unknown[]) => (llamadas.push(String(clave)), Reflect.apply(valor, base, args));
    },
  });
  return { almacen, llamadas };
}

describe("las cuatro piezas son del mismo cliente", () => {
  test.each<[string, (d: DepsCliente) => Partial<DepsCliente>]>([
    ["el cifrador", (d) => ({ cifrador: { ...d.cifrador, clienteId: OTRO } })],
    ["el permiso", (d) => ({ permiso: { ...d.permiso, clienteId: OTRO } })],
    ["el contador", (d) => ({ ciclo: { ...d.ciclo, contador: { ...d.ciclo.contador, clienteId: OTRO } } })],
    ["el almacén", (d) => ({ almacen: { ...d.almacen, clienteId: OTRO } })],
    ["ninguno lo dice", (d) => ({ almacen: { ...d.almacen, clienteId: "" } })],
  ])("si difiere %s no se toca la base", async (_pieza, cambio) => {
    const m = montarCliente();
    const base = m.deps();
    const d = { ...base, ...cambio(base) };
    const { almacen, llamadas } = vigilar(d);
    await expect(leerCliente({ ...d, almacen })).rejects.toThrow(/mismo cliente/);
    expect([llamadas, m.x.peticiones]).toEqual([[], []]);
  });
});

describe("los ajustes se validan al entrar", () => {
  test.each<[keyof AjustesLectura, unknown]>([
    ["retencionTextoHoras", Number.NaN],
    ["retencionTextoHoras", undefined],
    ["retencionTextoHoras", 721],
    ["ventanaMencionesDias", 8],
    ["ventanaMencionesDias", 0],
    ["porPagina", 101],
    ["porPaginaSondeo", 4],
    ["maximoMenciones", 1.5],
  ])("%s = %s no lee", async (clave, valor) => {
    const m = montarCliente({ lectura: { [clave]: valor } });
    const { almacen, llamadas } = vigilar(m.deps());
    await expect(leerCliente({ ...m.deps(), almacen })).rejects.toThrow(new RegExp(clave));
    // Lo único que se hace antes es borrar lo vencido.
    expect(llamadas).toEqual(["borrarVencido"]);
  });

  test("con un ajuste del borrado inválido no se borra ni se lee, y el resultado lo dice", async () => {
    const m = montarCliente({ lectura: { borradoPorLote: 0 } });
    const { almacen, llamadas } = vigilar(m.deps());
    await expect(leerCliente({ ...m.deps(), almacen })).resolves.toMatchObject({ resultado: "borrado_fallido" });
    expect(llamadas).toEqual([]);
  });

  test("un plazo mal calculado no aparta la publicación: se lanza", async () => {
    const m = montarCliente();
    const p: PublicacionX = {
      id: "1", autorId: "200", autor: null, conversacionId: null, creadaEn: new Date("2030-01-02T00:00:00Z"),
      tipo: "original", respondeA: null, texto: "inventado", textoSinDestinatarios: "inventado",
      destinatarios: [], cifras: null,
    };
    const deps = { ...m.deps(), ajustes: { ...AJUSTES, retencionTextoHoras: Number.NaN } };
    const contexto = { fuente: "menciones" as const, cuentaId: "7", ahora: new Date("2030-01-02T01:00:00Z") };
    await expect(armarLote(deps, contexto, [p])).rejects.toThrow(/plazo/);
  });

  test("los 30 días son los mismos en el catálogo y en la base", () => {
    const horas = (n: unknown) => CATALOGO.retencion_texto_horas.validar(n);
    const sql = readFileSync("prisma/migrations/0042_publicaciones/migration.sql", "utf8");
    const dias = [...sql.matchAll(/interval '(\d+) days'/g)].map((m) => Number(m[1]));
    expect(new Set(dias)).toEqual(new Set([30]));
    expect(horas(30 * 24)).toBeTruthy();
    expect(() => horas(30 * 24 + 1)).toThrow();
  });
});

describe("el turno alcanza para una llamada entera", () => {
  test.each<[string, number, boolean]>([
    ["justo lo que tarda", 165_000, false],
    ["un milisegundo más", 165_001, true],
  ])("%s", async (_caso, turnoMs, vale) => {
    const m = montarCliente();
    const d = m.deps();
    const lectura = leerCliente({ ...d, almacen: { ...d.almacen, turnoMs } });
    if (vale) await expect(lectura).resolves.toMatchObject({ resultado: "ciclo" });
    else await expect(lectura).rejects.toThrow(/turno/);
  });
});
