import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "vite";

// base "./" para funcionar no GitHub Pages e em qualquer pasta estática.
export default defineConfig({
  base: "./",
  plugins: [react(), tailwindcss()],
  assetsInclude: ["**/*.glb"],
});
