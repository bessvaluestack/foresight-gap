# For agents

To estimate battery savings for a building, follow `recipe/SKILL.md`. To change this repository, note:

- `engine/` is plain JavaScript that runs in the browser and in Node. It has no dependencies; keep it that way.
- After changing `engine/` or `market/`, raise `ENGINE_VERSION` in `engine/case.js` or the market's `version`, then run `npm run build` (the savings map, the sample days and the example records; the map takes about an hour) and `npm test`.
- `data/comstock.json` has to be rebuilt too, from raw files that are not in the repository. The README says how.
- Everything here is public. Use only made-up or openly licensed data.
