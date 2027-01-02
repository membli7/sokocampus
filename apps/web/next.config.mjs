const config = {
  async headers() {
    return [
      {
        source: "/study-worker.js",
        headers: [
          { key: "Cache-Control", value: "no-store, must-revalidate" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          {
            key: "Content-Security-Policy",
            value: "default-src 'none'; connect-src 'self'; script-src 'self'",
          },
          { key: "Service-Worker-Allowed", value: "/campus" },
        ],
      },
    ];
  },
  transpilePackages: ["@soko/ui", "@soko/client"],
  ...(process.env.SOKO_THREADED_BUILD === "1"
    ? {
        experimental: {
          workerThreads: true,
          webpackBuildWorker: false,
          cpus: 2,
        },
      }
    : {}),
};
export default config;
