// HiGHS compiled to WebAssembly (vendor/highs, MIT licence), in the browser or in Node.

const HOME = new URL('../vendor/highs/', import.meta.url);

/** A solver that loads HiGHS on first use, and loads a fresh copy if one ever crashes. */
export function createSolver({ timeLimit = 60 } = {}) {
  let ready = null;
  const load = async () => {
    const { default: loadHighs } = await import(new URL('highs.mjs', HOME).href);
    const inNode = typeof process !== 'undefined' && !!process.versions?.node;
    return loadHighs({ locateFile: (f) => (inNode ? decodeURIComponent(new URL(f, HOME).pathname) : new URL(f, HOME).href) });
  };
  return {
    async solve(lp) {
      for (let attempt = 1; ; attempt++) {
        ready ||= load();
        try {
          // Strategy 4 is the primal simplex: the same optimum, and steadier times on sites with much solar.
          return (await ready).solve(lp, { output_flag: false, solver: 'simplex', simplex_strategy: 4, time_limit: timeLimit });
        } catch (e) {
          ready = null;
          if (attempt === 2) throw new Error(`HiGHS failed twice on this case: ${e?.message || e}`);
        }
      }
    },
  };
}
