import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Payvify: Non-Custodial Crypto Payments",
    short_name: "Payvify",
    description:
      "Accept crypto payments straight into your own wallet. Invoices, payment links and a merchant dashboard.",
    start_url: "/dashboard",
    scope: "/",
    display: "standalone",
    background_color: "#05070B",
    theme_color: "#05070B",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icon.svg", sizes: "any", type: "image/svg+xml" },
    ],
  };
}
