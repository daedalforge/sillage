import { defineConfig } from "vite";
import { svelte } from "@sveltejs/vite-plugin-svelte";

export default defineConfig({
  plugins: [svelte()],
  clearScreen: false,
  server: {
    host: "127.0.0.1",
    port: 1420,
    strictPort: true,
    proxy: {
      "/api": {
        target: "http://127.0.0.1:3000",
        changeOrigin: false,
      },
    },
  },
  envPrefix: ["VITE_"],
  build: {
    target: "es2021",
    sourcemap: false,
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            {
              name: "vendor",
              test: /node_modules/,
            },
            {
              name: "shopping",
              test: /src\/lib\/(shopping|nutrition|orderExport|(views|components)\/Shopping)/,
            },
          ],
        },
      },
    },
  },
});
