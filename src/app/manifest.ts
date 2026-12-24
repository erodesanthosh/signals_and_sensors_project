import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "SP22: AM & FM Modulation-Demodulation Workbench",
    short_name: "SP22 DSP",
    description:
      "Real-time client-side DSP simulator for AM (DSB-FC, DSB-SC, SSB-Hilbert) and FM modulation-demodulation (Team 25f2100084).",
    start_url: "/",
    display: "standalone",
    background_color: "#06090f",
    theme_color: "#06090f",
    icons: [
      {
        src: "/icon.svg",
        sizes: "any",
        type: "image/svg+xml",
      },
    ],
  };
}
