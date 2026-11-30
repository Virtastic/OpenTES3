// OT3-1023 scene-bench: what the scene's EM_ASM/EM_JS read in node (no page, no WebGPU): an empty
// location, and a WebGPU.getJsObject that hands every handle a pass whose calls do nothing, so the
// pass replay (omw_wg_pass_replay_js) runs its decode loop as in the browser.
globalThis.location = { search: '' };
(function () {
  const pass = { drawIndexed() {}, draw() {}, setBindGroup() {}, setVertexBuffer() {}, setIndexBuffer() {}, setPipeline() {},
    setViewport() {}, beginOcclusionQuery() {}, endOcclusionQuery() {} };
  globalThis.WebGPU = { getJsObject(p) { return p ? pass : undefined; }, IndexFormat: [undefined, 'uint16', 'uint32'] };
})();
