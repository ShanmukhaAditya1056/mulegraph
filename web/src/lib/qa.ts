import type { Core } from 'cytoscape';

declare global {
  interface Window {
    /** QA builds only (VITE_QA=true): cytoscape instances keyed by page. */
    __mgCy?: Record<string, Core>;
  }
}

/** In QA builds, records the page's cytoscape instance on window.__mgCy[key]; no-op otherwise. */
export const exposeCy = (key: string, cy: Core) => {
  if (import.meta.env.VITE_QA === 'true') {
    window.__mgCy = { ...window.__mgCy, [key]: cy };
  }
};
