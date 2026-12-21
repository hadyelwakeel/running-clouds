// Call once with the dedicated, loaded Three.js run texture (default flipY).
// Call update(deltaSeconds, speed / normalSpeed) only during active running.
// Preserve phase through pauses. Do not instantiate per render.
export function createBakkarRun(texture) {
  let phase=0, prev=-1
  texture.repeat.set(.25,.5)
  function update(dt, speedRatio=1) {
    phase=(phase+Math.min(.1,Math.max(0,dt))*16*Math.max(0,Math.min(1.25,speedRatio)))%8
    const frame=Math.floor(phase+1e-8)%8
    if(frame!==prev) {
      texture.offset.set((frame%4)*.25,frame<4?.5:0)
      prev=frame
    }
    return frame
  }
  update(0)
  return update
}
