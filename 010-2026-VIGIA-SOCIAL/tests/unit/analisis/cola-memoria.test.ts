import { contratoDeLaCola } from "./apoyo/contrato-cola";
import { crearColaEnMemoria } from "./apoyo/cola-memoria";

contratoDeLaCola("en memoria", async () => {
  const memoria = crearColaEnMemoria(["cliente-uno", "cliente-dos"]);
  return {
    cola: memoria.cola,
    clientes: ["cliente-uno", "cliente-dos"],
    sembrar: async (cliente, siembra) => memoria.sembrar(cliente, siembra),
    mirar: async (_cliente, id) => memoria.fila(id),
  };
});
