/**
 * @module
 */
import path from "node:path";

import { defineConfig } from "vitest/config";

export default defineConfig({
  // Vite 8's OXC transformer follows tsconfig.json (`jsx: "preserve"`), so node-env tests
  // that import helpers from .tsx files need explicit JSX transformation.
  oxc: { jsx: { runtime: "automatic" } },
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "."),
      "@timetiles/ui/charts": path.resolve(import.meta.dirname, "../../packages/ui/src/components/charts"),
      "@timetiles/ui/icons": path.resolve(import.meta.dirname, "../../packages/ui/src/components/icons"),
      "@timetiles/ui": path.resolve(import.meta.dirname, "../../packages/ui/src"),
      // Resolve from source, not dist — a stale build must never shadow current code in tests
      "@timetiles/shared": path.resolve(import.meta.dirname, "../../packages/shared/src"),
    },
  },
});
