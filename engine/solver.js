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
    /**
     * Open a linear program, to solve it more than once. A later solve starts from the last answer, so it is quick
     * when only a few costs or bounds changed. Close it when done: HiGHS keeps its memory until then.
     */
    open(lp) {
      const costs = new Map(), bounds = new Map();
      let model = null;
      const start = async () => {
        ready ||= load();
        model = (await ready).createModel();
        // Strategy 4 is the primal simplex: the same optimum, and steadier times on sites with much solar.
        model.options.set({ output_flag: false, solver: 'simplex', simplex_strategy: 4, time_limit: timeLimit });
        model.passModel(lp);
      };
      const close = () => { try { model?.dispose(); } catch { /* it went down with a crashed copy */ } model = null; };
      return {
        /**
         * `change` may set { costs: [[column, cost]], bounds: [[column, low, high]] }; they stay set. `fresh` forgets the
         * last answer first: quicker when the change moves it far, as fixing the battery's size does.
         */
        async solve(change = {}, { fresh = false } = {}) {
          if (fresh) close();
          for (const [col, x] of change.costs ?? []) costs.set(col, x);
          for (const [col, low, high] of change.bounds ?? []) bounds.set(col, [low, high]);
          for (let attempt = 1; ; attempt++) {
            try {
              if (!model) await start();
              for (const [col, x] of costs) model.changeColCost(col, x);
              for (const [col, [low, high]] of bounds) model.changeColBounds(col, low, high);
              model.zeroAllClocks(); // the time limit is for this solve alone
              model.run();
              return { status: model.getModelStatus(), objective: model.getObjectiveValue(), values: model.getSolution().colValue };
            } catch (e) {
              close();
              ready = null;
              if (attempt === 2) throw new Error(`HiGHS failed twice on this case: ${e?.message || e}`);
            }
          }
        },
        close,
      };
    },
  };
}
