/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_API_BASE_URL?: string;
  readonly VITE_API_PROXY_TARGET?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

declare module 'plotly.js-dist-min' {
  const Plotly: {
    newPlot: (el: HTMLElement, data: unknown[], layout?: unknown, config?: unknown) => Promise<unknown>;
    react: (el: HTMLElement, data: unknown[], layout?: unknown, config?: unknown) => Promise<unknown>;
    relayout: (el: HTMLElement, update: Record<string, unknown>) => Promise<unknown>;
    purge: (el: HTMLElement) => void;
    on: (el: HTMLElement, event: string, handler: (payload: unknown) => void) => void;
    removeAllListeners?: (el: HTMLElement, event?: string) => void;
    Plots: { resize: (el: HTMLElement) => void };
  };
  export default Plotly;
}
