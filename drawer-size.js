(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.PTITDrawerSize = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";
  /** @typedef {{width:number,height:number}} Size */
  /** Clamp persisted or requested sizes, including viewports smaller than the minimum. */
  function clampSize(size, viewport) {
    const maxWidth = Math.max(1, viewport.width - 16);
    const maxHeight = Math.max(1, viewport.height - 16);
    return {
      width: Math.min(maxWidth, Math.max(Math.min(480, maxWidth), Number(size.width) || 880)),
      height: Math.min(maxHeight, Math.max(Math.min(360, maxHeight), Number(size.height) || 720))
    };
  }
  function defaultSize(viewport) {
    return clampSize({ width: 880, height: Math.min(820, viewport.height - 76) }, viewport);
  }
  function applyKeyboardDelta(size, key, shift, axis, viewport) {
    if (key === "Home" || key === "Escape") return defaultSize(viewport);
    const step = shift ? 80 : 20;
    const next = { ...size };
    if (axis !== "height") {
      if (key === "ArrowLeft") next.width += step;
      if (key === "ArrowRight") next.width -= step;
    }
    if (axis !== "width") {
      if (key === "ArrowDown") next.height += step;
      if (key === "ArrowUp") next.height -= step;
    }
    return clampSize(next, viewport);
  }
  return { clampSize, defaultSize, applyKeyboardDelta };
});
