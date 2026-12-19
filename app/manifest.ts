import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "CRWO - Commission-free Ride With Owners",
    short_name: "CRWO",
    description:
      "1st year 0% commission ride booking. 100% fare goes directly to the vehicle owner via Cash or UPI.",
    start_url: "/",
    display: "standalone",
    background_color: "#020617",
    theme_color: "#10b981",
    orientation: "portrait",
    icons: [
      {
        src: "/crwo-icon.svg",
        sizes: "any",
        type: "image/svg+xml",
        purpose: "any",
      },
      {
        src: "/crwo-icon.svg",
        sizes: "512x512",
        type: "image/svg+xml",
        purpose: "maskable",
      },
    ],
  };
}
