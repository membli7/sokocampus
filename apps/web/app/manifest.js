export default function manifest() {
  return {
    name: "SokoCampus Student Hub",
    short_name: "SokoCampus",
    id: "/campus",
    description: "Plan classes, study with classmates and check market pickups.",
    start_url: "/campus",
    scope: "/",
    display: "standalone",
    theme_color: "#104b38",
    background_color: "#f8f8f3",
    icons: [192, 512].map((size) => ({
      src: "/campus-" + size + ".png",
      sizes: size + "x" + size,
      type: "image/png",
    })),
    shortcuts: [
      { name: "Study cards", url: "/campus#study" },
      { name: "Campus board", url: "/campus#board" },
      { name: "Market", url: "/" },
    ],
  };
}
