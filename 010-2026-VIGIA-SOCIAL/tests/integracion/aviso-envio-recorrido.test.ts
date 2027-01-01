/**
 * De la solicitud a la alerta con las tareas de verdad de «confirmar» y «enviar», el rol del agente y un canal falso.
 * No enciende el agente. Datos inventados.
 */
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import type { Canal, Mensaje } from "@/agente/aviso-envio/canal";
import { crearTareaConfirmar } from "@/agente/aviso-envio/confirmar";
import { crearTareaEnviar } from "@/agente/aviso-envio/enviar";
import { leerTopes } from "@/agente/aviso-envio/topes";
import { crearRegistro } from "@/registro/log";
import { REGLA_DE_PRUEBA } from "../apoyo/numeros";
import {
  comoAgente, conectarRoles, consultar, destinos, DOBLE, DOBLE_EN_A, escribir, forzar, llavero, llaveDeNumero, pedir,
  type Roles, sembrarAvisos, soltarRoles,
} from "./apoyo/avisos";
import { A, alerta, limpiar } from "./apoyo/avisos-envio";
import { vaciarBase } from "./apoyo/limpieza";

let roles: Roles;

beforeAll(async () => {
  roles = conectarRoles();
  await vaciarBase(roles.arranque);
  await sembrarAvisos(roles.arranque);
  await limpiar(roles);
  // Que lo encienda el código.
  await forzar(roles.arranque, "DELETE FROM aviso_encendido");
});
afterAll(() => soltarRoles(roles));

function montar() {
  const salidos: Mensaje[] = [];
  const lineas: string[] = [];
  const canal: Canal = {
    nombre: "simulado",
    enviar: async (mensaje) => {
      salidos.push(mensaje);
      return { tipo: "enviado" };
    },
  };
  const deps = {
    clientes: async () => [A.id],
    enCliente: (cliente: string) => <T>(fn: Parameters<typeof comoAgente<T>>[2]) => comoAgente(roles, cliente, fn),
    reloj: { ahora: () => new Date(), esperar: async () => {} },
    registro: crearRegistro({ nivel: "info", escribir: (l) => lineas.push(l) }),
    llavero: () => llavero,
    canal,
  };
  const confirmar = crearTareaConfirmar({ ...deps, llaveDeNumero, regla: REGLA_DE_PRUEBA });
  const enviar = crearTareaEnviar({ ...deps, entorno: {}, topes: leerTopes({}) });
  const senal = new AbortController().signal;
  return { salidos, lineas, confirmar: () => confirmar(senal), enviar: () => enviar(senal) };
}

describe("el recorrido completo", () => {
  test("solicitud, código, destino y alerta", async () => {
    const m = montar();
    await m.enviar();
    expect(await consultar(roles.arranque, "SELECT canal FROM aviso_encendido")).toEqual([{ canal: "simulado" }]);

    const solicitud = await pedir(roles, DOBLE_EN_A, 1);
    await m.confirmar();
    expect(m.salidos).toHaveLength(1);
    const codigo = /\b\d{6}\b/.exec(m.salidos[0]!.texto)![0];
    // El reloj de la base local puede retroceder: lo escrito antes de emitir no vale.
    await forzar(roles.arranque,
      "UPDATE aviso_solicitud SET emitida_en = emitida_en - interval '1 second', vence_en = vence_en - interval '1 second'");
    await escribir(roles, DOBLE_EN_A, solicitud, codigo);
    await m.confirmar();
    expect((await destinos(roles, A.id)).map((d) => d.usuarioId)).toEqual([DOBLE]);

    // La alerta es posterior al encendido.
    await forzar(roles.arranque, "UPDATE aviso_encendido SET en = en - interval '1 hour'");
    const aviso = await alerta(roles);
    await m.enviar();
    expect(m.salidos).toHaveLength(2);
    expect(m.salidos[1]!.numero).toBe(m.salidos[0]!.numero);
    expect(m.salidos[1]!.texto).toMatch(/^Vigía ve una posible alerta desde las \d{2}:\d{2}/);
    expect(await consultar(roles.arranque, `SELECT estado, motivo FROM aviso_envio WHERE aviso_id = '${aviso}'`))
      .toEqual([{ estado: "enviado", motivo: null }]);

    // Otra pasada no repite, y en el registro no quedan ni el número ni el código.
    await m.enviar();
    expect(m.salidos).toHaveLength(2);
    expect(m.lineas.join("\n")).not.toContain(m.salidos[0]!.numero);
    expect(m.lineas.join("\n")).not.toContain(codigo);
  });
});
