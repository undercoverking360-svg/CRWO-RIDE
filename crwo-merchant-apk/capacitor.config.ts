import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  appId: "in.crwo.merchant",
  appName: "CRWO Merchant",
  webDir: "dist",
  server: {
    androidScheme: "https",
  },
};

export default config;
