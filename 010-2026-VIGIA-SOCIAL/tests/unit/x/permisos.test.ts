import { describe, expect, test } from "vitest";
import { PERMISOS, revisarPermisos } from "@/x/permisos";

describe("revisarPermisos", () => {
  test("la lista es cerrada y solo de lectura", () => {
    expect(PERMISOS).toEqual(["tweet.read", "users.read", "offline.access"]);
    expect(Object.isFrozen(PERMISOS)).toBe(true);
  });

  test.each([
    ["tweet.read users.read offline.access"],
    ["offline.access tweet.read users.read"],
    ["  users.read   offline.access\ttweet.read "],
    ["tweet.read tweet.read users.read offline.access"],
  ])("acepta los tres en cualquier orden: %j", (scope) => {
    expect(revisarPermisos(scope)).toEqual({ valido: true, permisos: PERMISOS });
  });

  test.each([
    ["tweet.read users.read offline.access tweet.write", "sobra"],
    ["tweet.read users.read offline.access follows.read", "sobra"],
    ["tweet.read users.read offline.access Tweet.Read", "sobra"],
    ["tweet.read dm.write", "sobra"],
    ["tweet.read users.read", "falta"],
    ["users.read offline.access", "falta"],
    ["", "ausente"],
    ["   ", "ausente"],
  ])("rechaza %j por %s", (scope, motivo) => {
    expect(revisarPermisos(scope)).toEqual({ valido: false, motivo });
  });

  test.each([[undefined], [null], [7], [["tweet.read", "users.read", "offline.access"]], [{}]])(
    "rechaza lo que no es texto: %j",
    (scope) => {
      expect(revisarPermisos(scope)).toEqual({ valido: false, motivo: "ausente" });
    },
  );
});
