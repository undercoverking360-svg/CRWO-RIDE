import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  appId: "in.crwo.rider",
  appName: "CRWO Rider",
  webDir: "dist",
  server: {
    androidScheme: "https",
  },
};

export default config;
