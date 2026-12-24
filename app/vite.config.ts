import { defineConfig } from "vite";
import { viteSingleFile } from "vite-plugin-singlefile";
export default defineConfig({
  plugins: [viteSingleFile()],
  resolve: {
    alias: [{ find: /^react-native$/, replacement: "react-native-web" }],
    extensions: [
      ".web.tsx",
      ".web.ts",
      ".web.jsx",
      ".web.js",
      ".tsx",
      ".ts",
      ".mjs",
      ".js",
      ".jsx",
      ".json",
    ],
  },
  define: {
    __DEV__: false,
    // react-native-web stops animations through it
    global: "globalThis",
    "process.env.NODE_ENV": JSON.stringify("production"),
  },
  build: { target: "es2022", assetsInlineLimit: 5000000 },
  server: { proxy: { "/api": "http://127.0.0.1:8787" } },
});
