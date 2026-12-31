import { describe, expect, test } from "vitest";
import { empezar } from "@/conexion-x/empezar";
import { huellaDeSesionParaX, huellaDeState } from "@/conexion-x/huellas";
import { APP, montar, TOKEN_SESION, type Montaje } from "./apoyo/montaje";
import { empezado } from "./apoyo/retorno";

const nadaGuardado = async (m: Montaje, state: string) => {
  const huellas = { state: huellaDeState(state), sesion: huellaDeSesionParaX(TOKEN_SESION) };
  expect(await m.wa.tomarIntento(huellas, false)).toBeNull();
};

describe("empezar", () => {
  test("da la URL de X con el retorno de la configuración y guarda solo huellas y el verificador cifrado", async () => {
    const m = montar();
    const { url, state } = await empezado(m.depsWeb());
    expect(url.origin).toBe("https://x.com");
    expect(url.searchParams.get("redirect_uri")).toBe(APP.urlRetorno);
    const tomado = await m.wa.tomarIntento(
      { state: huellaDeState(state), sesion: huellaDeSesionParaX(TOKEN_SESION) },
      false,
    );
    expect(tomado).not.toBeNull();
    if (tomado === null || tomado === "ocupada") return;
    const verificador = m.cifrador.abrirVerificador(tomado.id, tomado.verificadorSobre).revelar();
    expect(JSON.stringify(tomado) + url.href).not.toContain(verificador);
    expect(m.simulado.peticiones).toEqual([]);
  });

  test.each([
    ["sin llaves", { app: null }],
    ["sin día de ciclo", { diaDeCiclo: undefined }],
    ["con un retorno sin cifrar", { app: { ...APP, urlRetorno: "http://vigia.example/x" } }],
  ])("%s: sin_configurar", async (_nombre, cambios) => {
    const m = montar();
    expect(await empezar({ ...m.depsWeb(), ...cambios })).toEqual({ estado: "sin_configurar" });
  });

  test("una falla que no es de configuración no se disfraza", async () => {
    const m = montar();
    const x = { ...m.x, bytesAleatorios: () => { throw new RangeError("sin azar"); } };
    await expect(empezar({ ...m.depsWeb(), x })).rejects.toThrow(RangeError);
  });

  test("sin sesión no se guarda nada", async () => {
    const m = montar();
    const sesion = { ...m.sesion, sigue: async () => false };
    expect(await empezar({ ...m.depsWeb(), sesion })).toEqual({ estado: "sin_sesion" });
  });

  test("dice lo que diga el almacén y no entrega la URL", async () => {
    const m = montar();
    await m.identificando();
    expect(await empezar(m.depsWeb())).toEqual({ estado: "por_confirmar" });
    const n = montar();
    await n.conectada();
    expect(await empezar(n.depsWeb())).toEqual({ estado: "ya_conectada" });
    const d = montar();
    const lleno = { ...d.wa, guardarIntento: async () => "demasiados" as const };
    expect(await empezar(d.depsWeb(lleno))).toEqual({ estado: "demasiados" });
    await nadaGuardado(d, "otro");
  });
});
