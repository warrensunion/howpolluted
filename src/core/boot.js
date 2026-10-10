// Whether the visitor has come through the loader yet. The first screen waits
// on `entered` to start its intro, so the intro plays once the paper has
// flooded the screen, not underneath the loader. Every later screen finds it
// already resolved.
let resolve;
export const entered = new Promise((r) => { resolve = r; });
export const markEntered = () => resolve();
