import { describe, expect, test } from "vitest";
import { atenderConexiones } from "@/conexion-x/atender";
import { A } from "./apoyo/escenario";
import { ACCESO, caido, montar, revocado, type Montaje } from "./apoyo/montaje";

const quien = { cuerpo: { data: { id: "1234567890", username: "cuenta_inventada", name: "Cuenta" } } };
const roto = () => Promise.reject(new TypeError(`fila ${ACCESO}`));
const con = (m: Montaje, cambios: object) => ({ ...m.depsIdentificar(), almacen: { ...m.ag, ...cambios } });

describe("una ronda", () => {
  test("aparta lo vencido y lo retira en la misma pasada", async () => {
    const m = montar({ guion: [revocado, revocado, caido] });
    await m.identificando();
    m.avanzar(A.identificarMs);
    await atenderConexiones(m.depsIdentificar());
    expect(m.rutas()).toEqual(["revoke", "revoke", "me"]);
    expect(await m.fila()).toMatchObject({ estado: "cerrada", motivo: "sin_respuesta" });
  });

  test("identifica antes de retirar", async () => {
    const m = montar({ guion: [quien, revocado, revocado, caido] });
    await m.wa.pedirRetiro(await m.conectada(), "pedido");
    await m.identificando(2);
    await atenderConexiones(m.depsIdentificar());
    expect(m.rutas()).toEqual(["me", "revoke", "revoke", "me"]);
  });

  test.each(["apartarVencidas", "tomarIdentificacion"])("si falla %s, los demás pasos corren", async (metodo) => {
    const m = montar({ guion: [revocado, revocado, caido] });
    await m.wa.pedirRetiro(await m.conectada(), "pedido");
    await expect(atenderConexiones(con(m, { [metodo]: roto }))).resolves.toBeUndefined();
    expect((await m.fila()).estado).toBe("cerrada");
    expect(m.lineas.join("")).toContain("TypeError");
    expect(m.lineas.join("")).not.toContain("senuelo");
  });

  test("si todo falla, no tumba a quien llama y anota solo la clase", async () => {
    const m = montar();
    await atenderConexiones(con(m, { apartarVencidas: roto, tomarIdentificacion: roto, tomarRetiro: roto }));
    expect(m.lineas.map((l) => JSON.parse(l).error)).toEqual(["TypeError", "TypeError", "TypeError"]);
    expect(m.lineas.join("")).not.toContain("senuelo");
  });
});
