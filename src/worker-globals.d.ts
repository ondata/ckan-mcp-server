/**
 * Cloudflare Workers globals that shared code probes at runtime. Declared here because
 * the type-check runs with Node types only.
 */
declare const caches: {
  default: {
    match(request: string): Promise<Response | undefined>;
    put(request: string, response: Response): Promise<void>;
  };
};
declare const WorkerGlobalScope: unknown;
