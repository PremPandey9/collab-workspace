import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: [
      {
        find: /^react$/,
        replacement: path.resolve(import.meta.dirname, "node_modules/react/index.js"),
      },
      {
        find: /^react\/jsx-runtime$/,
        replacement: path.resolve(
          import.meta.dirname,
          "node_modules/react/jsx-runtime.js",
        ),
      },
      {
        find: /^react\/jsx-dev-runtime$/,
        replacement: path.resolve(
          import.meta.dirname,
          "node_modules/react/jsx-dev-runtime.js",
        ),
      },
      {
        find: /^react-dom$/,
        replacement: path.resolve(
          import.meta.dirname,
          "node_modules/react-dom/index.js",
        ),
      },
      {
        find: /^react-dom\/client$/,
        replacement: path.resolve(
          import.meta.dirname,
          "node_modules/react-dom/client.js",
        ),
      },
      {
        find: /^lucide-react$/,
        replacement: path.resolve(
          import.meta.dirname,
          "frontend/node_modules/lucide-react/dist/esm/lucide-react.mjs",
        ),
      },
    ],
    dedupe: ["react", "react-dom"],
  },
  test: {
    include: ["tests/**/*.test.{ts,tsx}"],
    server: {
      deps: {
        inline: [/lucide-react/, /@tanstack\/react-virtual/],
      },
    },
  },
});
