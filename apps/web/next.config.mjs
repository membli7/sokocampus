const config = {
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
