/**
 * Acceso, renovación, código, `state` y verificador con textos únicos: no salen en el registro, en errores,
 * en respuestas ni en lo guardado. La única salida admitida es el `state` dentro de la URL que se da a X.
 */
import { inspect } from "node:util";
import { describe, expect, test } from "vitest";
import { atenderConexiones } from "@/conexion-x/atender";
import { empezar } from "@/conexion-x/empezar";
import { conexionPara } from "@/conexion-x/mostrar";
import { volver } from "@/conexion-x/volver";
import { ACCESO, CODIGO, HORAS_2, RENOVACION, TOKEN_SESION } from "./apoyo/montaje";
import { crearMundo } from "./apoyo/mundo";
import { empezado } from "./apoyo/retorno";
import type { AlmacenWebDePrueba } from "./apoyo/escenario";

type Mundo = ReturnType<typeof crearMundo>;
const textos = (v: unknown) => [JSON.stringify(v) ?? "", inspect(v, { depth: 8 })];

function sinSenuelos(salidas: readonly unknown[], senuelos: readonly string[]) {
  const todo = salidas.flatMap(textos).join("\n");
  expect(senuelos.filter((s) => todo.includes(s))).toEqual([]);
}

/** Recorre todo, con el almacén fallando donde se diga, y junta lo que sale. */
async function recorrer(falla?: "guardarCanje" | "guardarRenovacion" | "guardarCuenta" | "terminarRetiro") {
  const m = crearMundo();
  const salidas: unknown[] = [];
  const senuelos = [ACCESO, RENOVACION, CODIGO, TOKEN_SESION];
  const { state, retorno } = await empezado(m.web);
  senuelos.push(state);
  const roto = () => Promise.reject(new TypeError(`${senuelos.join(" ")} ${verificador(m)}`));
  const web = falla === "guardarCanje" ? { ...m.web, almacen: { ...m.web.almacen, guardarCanje: roto } } : m.web;
  const agente = falla ? { ...m.agente, almacen: { ...m.agente.almacen, [falla]: roto } } : m.agente;
  salidas.push(await volver(web, retorno(`code=${CODIGO}`)));
  senuelos.push(verificador(m));
  await atenderConexiones(agente);
  const id = (await m.filas()).at(-1)!.id;
  salidas.push(await m.web.almacen.confirmar(id), await empezar({ ...m.web, app: null }));
  salidas.push(await volver(m.web, retorno(`code=${CODIGO}`)));
  salidas.push(await m.leer().catch((e: unknown) => e));
  m.avanzar(HORAS_2 - 10 * 60_000);
  salidas.push(await m.leer().catch((e: unknown) => e));
  const ultima = await (m.web.almacen as AlmacenWebDePrueba).ultima();
  salidas.push(ultima, conexionPara(ultima, m.a.usuarios[0], m.lectura.ciclo.ahora()));
  salidas.push(await m.web.almacen.pedirRetiro(id, "pedido"));
  await atenderConexiones(agente);
  salidas.push(await m.filas(), m.lectura.lineas, m.lectura.ciclo.registrado, await m.lectura.memoria.volcar());
  return { m, salidas, senuelos };
}

const verificador = (m: Mundo): string => m.oauth[0]?.cuerpo.get("code_verifier") ?? "senuelo-sin-verificador";

describe("señuelos", () => {
  test.each([undefined, "guardarCanje", "guardarRenovacion", "guardarCuenta", "terminarRetiro"] as const)(
    "no salen (falla: %s)",
    async (falla) => {
      const { m, salidas, senuelos } = await recorrer(falla);
      // El recorrido pasó de verdad por los secretos.
      expect(m.oauth.length).toBeGreaterThan(0);
      expect(senuelos.at(-1)).toMatch(/^[A-Za-z0-9_-]{43}$/);
      sinSenuelos(salidas, senuelos);
    },
  );
});
