import type { MetadataRoute } from "next";

/** Lets staff add Orbit to their phone's home screen. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Orbit",
    short_name: "Orbit",
    description: "Your jobs, customers and schedule.",
    start_url: "/app/my-day",
    scope: "/",
    display: "standalone",
    background_color: "#ffffff",
    theme_color: "#2f4ad8",
    icons: [{ src: "/icon.svg", sizes: "any", type: "image/svg+xml" }],
  };
}
