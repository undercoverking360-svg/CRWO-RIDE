import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  appId: "in.crwo.kirana",
  appName: "CRWO Kirana",
  webDir: "dist",
  server: { androidScheme: "https" },
  plugins: {
    CapacitorUpdater: { autoUpdate: false, resetWhenUpdate: true, statsUrl: "" },
  },
};

export default config;
