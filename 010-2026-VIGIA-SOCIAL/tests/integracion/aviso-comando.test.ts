/** El comando de IDC que carga un número: queda por aceptar hasta que la persona lo confirme. */
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { leerArgumentos } from "@/comandos/argumentos";
import { despachar } from "@/comandos/despacho";
import { conMigrador } from "@/db/migrador";
import {
  A, ADMIN, AJENA, B, conectarRoles, confirmar, consultar, contar, destinos, DOBLE, DOBLE_EN_A, emitir, escribir,
  estado, evaluar, llavero, pedir, type Roles, sembrarAvisos, soltarRoles, vaciarAvisos,
} from "./apoyo/avisos";
import { nacionalDePrueba, numeroDePrueba, REGLA_DE_PRUEBA } from "../apoyo/numeros";

let roles: Roles;

beforeAll(async () => {
  roles = conectarRoles();
  await sembrarAvisos(roles.arranque);
});
beforeEach(() => vaciarAvisos(roles.arranque));
afterAll(() => soltarRoles(roles));

const correoDe = async (id: string) =>
  (await consultar<{ correo: string }>(roles.arranque, `SELECT correo FROM usuario WHERE id = '${id}'`))[0]!.correo;

async function cargar(usuario: string, numero: string, { cliente = A.id, operador = ADMIN as string } = {}) {
  let salida = "";
  const args = ["aviso-cargar", "--cliente", cliente, "--correo", await correoDe(usuario),
    "--operador", await correoDe(operador)];
  await despachar(leerArgumentos(args), {
    env: {},
    transaccion: conMigrador,
    llavero: () => llavero,
    leerNumero: async () => numero,
    regla: REGLA_DE_PRUEBA,
    escribir: (texto) => (salida += texto),
    avisar: () => undefined,
  });
  return salida;
}

describe("aviso:cargar", () => {
  test("queda por aceptar, cifrado y auditado, y no es destino", async () => {
    expect(await cargar(DOBLE, nacionalDePrueba(12))).toBe(`{"usuarioId":"${DOBLE}","terminaEn":"12"}\n`);
    expect((await estado(roles, DOBLE_EN_A)).solicitud).toMatchObject({ estado: "por_aceptar", ultimos: "12" });
    expect(await emitir(roles, A.id)).toEqual([]);
    expect(await destinos(roles, A.id)).toEqual([]);
    expect(await contar(roles.arranque, "aviso_aceptacion")).toBe(0);
    expect(await consultar(roles.arranque,
      "SELECT usuario_id::text AS u, actor_id::text AS a, accion FROM auditoria_cuenta"))
      .toEqual([{ u: DOBLE, a: ADMIN, accion: "AVISO_CARGADO" }]);
    const [fila] = await consultar<{ t: string }>(roles.arranque, "SELECT s::text AS t FROM aviso_solicitud AS s");
    expect(fila!.t).not.toContain(nacionalDePrueba(12));
  });

  test("la persona lo acepta y lo confirma sin volver a escribirlo", async () => {
    await cargar(DOBLE, nacionalDePrueba(12));
    const solicitud = await pedir(roles, DOBLE_EN_A, null);
    const [enviado] = await emitir(roles, A.id);
    expect(enviado).toMatchObject({ solicitudId: solicitud, numero: numeroDePrueba(12) });
    await escribir(roles, DOBLE_EN_A, solicitud, enviado!.codigo);
    await evaluar(roles, A.id);
    expect(await destinos(roles, A.id)).toMatchObject([{ numero: numeroDePrueba(12) }]);
  });

  test("con un número ya confirmado, se niega y no cambia nada", async () => {
    await confirmar(roles, DOBLE_EN_A, 12);
    await expect(cargar(DOBLE, nacionalDePrueba(13))).rejects.toThrow(/ya tiene un número confirmado/);
    expect(await contar(roles.arranque, "aviso_solicitud", "estado = 'por_aceptar'")).toBe(0);
  });

  test.each([
    ["quien no es miembro", () => cargar(AJENA, nacionalDePrueba(12)), /no es miembro activo/],
    ["un operador que no administra", () => cargar(DOBLE, nacionalDePrueba(12), { operador: AJENA }), /administrador/],
    ["un número que no vale", () => cargar(DOBLE, "123", { cliente: B.id }), /no es un celular válido/],
  ])("con %s no carga nada", async (_caso, orden, motivo) => {
    await expect(orden()).rejects.toThrow(motivo);
    expect(await contar(roles.arranque, "aviso_solicitud")).toBe(0);
  });
});
