export const A = {};
let r = () => {};
export const setRender = f => { r = f; };
export const render = () => r();
export const go = h => { if (location.hash === '#' + h) render(); else location.hash = h; };
