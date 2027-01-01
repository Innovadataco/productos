/** Las llamadas a las funciones SQL: nombre, orden de los argumentos y tipos, como los fija el diseño. */
import { expect, test } from "vitest";
import * as base from "@/agente/aviso-envio/base";
import { crearBaseDeAvisos, id } from "./apoyo/base-avisos";

const TOPES = { alerta: 60, corte: 10, totalAlerta: 300, totalCorte: 100, reserva: 5 };

async function sentencia(fn: Parameters<ReturnType<ReturnType<typeof crearBaseDeAvisos>["enCliente"]>>[0], fila: object = {}) {
  const b = crearBaseDeAvisos(() => [fila]);
  await b.enCliente(id(1))(fn);
  return b.sentencias[0]!;
}

test.each<[string, Parameters<typeof sentencia>[0], string, unknown[]]>([
  ["encender", (tx) => base.encender(tx, "simulado"), "public.vs010_aviso_encender(?::text)", ["simulado"]],
  ["revisar", (tx) => base.revisar(tx, "simulado", "America/Bogota"),
    "FROM public.vs010_aviso_envio_revisar(?::text, ?::text)", ["simulado", "America/Bogota"]],
  ["tomar", (tx) => base.tomar(tx, { aviso: id(2), usuario: id(3) }, "simulado", "America/Bogota", TOPES),
    "FROM public.vs010_aviso_envio_tomar(?::uuid, ?::uuid, ?::text, ?::text, ?::integer, ?::integer, ?::integer, ?::integer, ?::integer)",
    [id(2), id(3), "simulado", "America/Bogota", 60, 10, 300, 100, 5]],
  ["cerrar", (tx) => base.cerrar(tx, { envio: id(4), intento: 2 }, { resultado: "fallo", definitivo: true }),
    "public.vs010_aviso_envio_cerrar(?::uuid, ?::integer, ?::text, ?::boolean)", [id(4), 2, "fallo", true]],
  ["noAbre", (tx) => base.noAbre(tx, { envio: id(4), intento: 2 }),
    "public.vs010_aviso_envio_no_abre(?::uuid, ?::integer)", [id(4), 2]],
  ["sinLlave", (tx) => base.sinLlave(tx, "simulado"), "public.vs010_aviso_envio_sin_llave(?::text)", ["simulado"]],
  ["tomarDespedida", (tx) => base.tomarDespedida(tx, id(5)), "public.vs010_aviso_despedida_tomar(?::uuid)", [id(5)]],
  ["resultadoDeDespedida",
    (tx) => base.resultadoDeDespedida(tx, { id: id(5), intento: 1 }, { resultado: "incierto", definitivo: false }),
    "public.vs010_aviso_despedida_resultado(?::uuid, ?::integer, ?::text, ?::boolean)", [id(5), 1, "incierto", false]],
])("%s", async (_, fn, sql, valores) => {
  const s = await sentencia(fn);
  expect(s.sql).toContain(sql);
  expect(s.valores).toEqual(valores);
});

test("revisar pide también el motivo", async () => {
  const s = await sentencia((tx) => base.revisar(tx, "simulado", "UTC"));
  expect(s.sql).toMatch(/^SELECT aviso::text AS aviso, tipo, usuario::text AS usuario, motivo FROM /);
});

test("tomar pide las diez columnas de salida", async () => {
  const s = await sentencia((tx) => base.tomar(tx, { aviso: id(2), usuario: id(3) }, "simulado", "UTC", TOPES));
  for (const columna of ["sale", "motivo", "cambio", "envio", "intento", "tipo", "desde", "dice_tope", "sobre", "llave_version"]) {
    expect(s.sql).toMatch(new RegExp(`\\b${columna}\\b`));
  }
});

test.each([
  [{ tipo: "enviado" } as const, { resultado: "enviado", definitivo: false }],
  [{ tipo: "no_salio", definitivo: false } as const, { resultado: "fallo", definitivo: false }],
  [{ tipo: "no_salio", definitivo: true } as const, { resultado: "fallo", definitivo: true }],
  [{ tipo: "no_se_sabe" } as const, { resultado: "incierto", definitivo: false }],
])("%o se guarda como %o", (respuesta, guardado) => {
  expect(base.resultadoDe(respuesta)).toEqual(guardado);
});
