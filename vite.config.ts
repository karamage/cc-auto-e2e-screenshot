import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  root: "src/client",
  plugins: [react()],
  build: { outDir: "../../dist/client", emptyOutDir: true },
  server: {
    port: 5183,
    // 開発時のみのプロキシ。API サーバが 4721 以外で起動した場合は
    // CC_AUTO_E2E_PORT を指定する（本番ビルドは同一オリジンなので影響しない）
    proxy: { "/api": `http://127.0.0.1:${process.env.CC_AUTO_E2E_PORT ?? 4721}` },
  },
});
