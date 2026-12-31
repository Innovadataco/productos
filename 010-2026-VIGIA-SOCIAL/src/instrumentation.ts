/** Next llama a `register()` una vez al iniciar el servidor. Lo que hace está en src/arranque-web.ts. */
export async function register(): Promise<void> {
  // La comparación va así, en positivo, para que el empaquetado de edge no traiga Prisma ni `process.exit`.
  if (process.env.NEXT_RUNTIME !== "edge") {
    try {
      const { arrancarWeb } = await import("@/arranque-web");
      await arrancarWeb();
    } catch (error) {
      // También si lo que falla es cargarlo.
      const { noArrancar } = await import("@/arranque-fallido");
      noArrancar(error);
    }
  }
}
