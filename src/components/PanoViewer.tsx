"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { sunVector } from "@/lib/lighting";
import { ownerFace } from "@/lib/sphere/geometry";
import type { SunSpec } from "@/lib/types";
import { Icon } from "./ui";

/**
 * Minimal WebGL2 equirect viewer using the same conventions as the stitcher
 * (center column = front, +x = turning right). Guides are off by default; turned on, they
 * draw the cube-face seams so the blend bands can be inspected where they actually are, a
 * ring where the key light was asked to be, and the planned positions of the scene's subjects.
 */

const VERT = `#version 300 es
out vec2 vUv;
void main() {
  vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  vUv = p * 2.0 - 1.0;
  gl_Position = vec4(vUv, 0.0, 1.0);
}`;

const FRAG = `#version 300 es
precision highp float;
uniform sampler2D tex;
uniform vec3 camF, camR, camU;
uniform vec2 halfExtent;
uniform int overlay;
uniform vec3 sunDir;
uniform int hasSun;
uniform vec3 markers[16];
uniform int markerCount;
// a skybox being painted: per wall (front,right,back,left,up,down) 0 = waiting, 1 = painting, 2 = painted
uniform int building;
uniform int faceState[6];
uniform int live;
uniform float time;
in vec2 vUv;
out vec4 o;
const float PI = 3.141592653589793;
void main() {
  vec3 d = normalize(camF + vUv.x * halfExtent.x * camR + vUv.y * halfExtent.y * camU);
  vec2 uv = vec2(atan(d.x, d.z) / (2.0 * PI) + 0.5, 0.5 - asin(clamp(d.y, -1.0, 1.0)) / PI);
  vec3 c = texture(tex, uv).rgb;
  if (building == 1) {
    // Until a wall has its picture, draw the wall itself: a dark panel with a square grid, so the
    // space reads as a room you are standing in. The wall being painted has a band of light
    // moving across it; the ones still waiting breathe faintly while the job is running.
    vec3 a = abs(d);
    int f;
    vec2 q;
    if (a.x >= a.y && a.x >= a.z) { f = d.x > 0.0 ? 1 : 3; q = d.zy / a.x; }
    else if (a.y >= a.z) { f = d.y > 0.0 ? 4 : 5; q = d.xz / a.y; }
    else { f = d.z > 0.0 ? 0 : 2; q = d.xy / a.z; }
    int st = faceState[f];
    if (st < 2) {
      vec2 cell = q * 3.0;
      // clamp the derivative: a spike at a rasteriser tile edge would otherwise light a stray pixel
      vec2 gd = abs(fract(cell + 0.5) - 0.5) / clamp(fwidth(cell), vec2(1e-5), vec2(0.08));
      float grid = 1.0 - clamp(min(gd.x, gd.y), 0.0, 1.0);
      c = vec3(0.043, 0.051, 0.063) + vec3(0.16, 0.17, 0.19) * grid * 0.5;
      if (st == 1) c += vec3(0.12, 0.125, 0.135) * (0.5 + 0.5 * sin((q.x - q.y) * 4.0 - time * 3.0));
      else if (live == 1) c += vec3(0.018) * (0.5 + 0.5 * sin(time * 1.6));
    }
    float border = 1.0 - max(abs(q.x), abs(q.y));
    float seam = 1.0 - smoothstep(0.0, min(fwidth(border), 0.02) * 1.5, border);
    c = mix(c, vec3(1.0), seam * (st < 2 ? 0.5 : 0.22));
  }
  if (overlay == 1) {
    vec3 a = abs(d);
    float m = max(a.x, max(a.y, a.z));
    float s = a.x + a.y + a.z - m - min(a.x, min(a.y, a.z));
    float e = (m - s) / m;
    float line = 1.0 - smoothstep(0.0, fwidth(e) * 1.5, e);
    c = mix(c, vec3(1.0, 0.2, 0.6), line * 0.9);
    for (int i = 0; i < 16; i++) {
      if (i >= markerCount) break;
      float am = acos(clamp(dot(d, markers[i]), -1.0, 1.0));
      float rm = 1.0 - smoothstep(0.0, fwidth(am) * 1.5, abs(am - 0.022));
      c = mix(c, vec3(0.4, 0.9, 1.0), rm);
    }
    if (hasSun == 1) {
      float ang = acos(clamp(dot(d, sunDir), -1.0, 1.0));
      float ring = 1.0 - smoothstep(0.0, fwidth(ang) * 1.5, abs(ang - 0.05));
      c = mix(c, vec3(1.0, 0.75, 0.1), ring);
    }
  }
  o = vec4(c, 1.0);
}`;

const VIEWS: [label: string, yaw: number, pitch: number][] = [
  ["Front", 0, 0], ["Right", 90, 0], ["Back", 180, 0], ["Left", -90, 0], ["Up", 0, 90], ["Down", 0, -90],
];
const FOV = { min: 12, max: 120, start: 75 };
const rad = (d: number) => (d * Math.PI) / 180;
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

function compile(gl: WebGL2RenderingContext, type: number, src: string) {
  const s = gl.createShader(type)!;
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? "shader error");
  return s;
}

/** The "drag to look around" hint is for the first time only, not every time a viewer mounts. */
let hintSeen = false;

const overlayBtn = "grid size-10 place-items-center text-ink transition-colors hover:bg-ink hover:text-paper";

const NO_MARKERS: SunSpec[] = [];
/** degrees per second of the backdrop's turn: slow enough to read text over */
const DRIFT = 2.5;

export function PanoViewer({
  src,
  sun = null,
  markers = NO_MARKERS,
  empty = "Nothing painted yet",
  ambient = false,
  building = null,
  wheelZoom = false,
}: {
  src: string | null;
  sun?: SunSpec | null;
  markers?: SunSpec[];
  empty?: string;
  /** A backdrop, not a tool: turns slowly by itself and shows no controls. A mouse drag still looks around. */
  ambient?: boolean;
  /**
   * The skybox is still being made: one state per wall in front, right, back, left, up, down order
   * (0 waiting, 1 painting, 2 painted). Walls without a picture are drawn as a room to look around
   * in. `live` keeps it animating while the job runs.
   */
  building?: { states: number[]; live: boolean } | null;
  /**
   * The scroll wheel zooms. For a viewer that is the whole page; leave it off where the viewer is
   * one thing on a page that also needs to scroll, or it traps the scroll.
   */
  wheelZoom?: boolean;
}) {
  const frameRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const glRef = useRef<{ gl: WebGL2RenderingContext; prog: WebGLProgram; tex: WebGLTexture } | null>(null);
  const cam = useRef({ yaw: 0, pitch: 0, fov: FOV.start });
  const [guides, setGuides] = useState(false);
  const guidesRef = useRef(guides);
  const sunRef = useRef(sun);
  const markersRef = useRef(markers);
  const buildingRef = useRef(building);
  const [readout, setReadout] = useState("");
  const [status, setStatus] = useState<string | null>(null);
  const [touched, setTouchedState] = useState(hintSeen);
  const setTouched = (v: boolean) => { hintSeen = v; setTouchedState(v); };
  const [fullscreen, setFullscreen] = useState(false);
  const [lost, setLost] = useState(false);
  const [noGl, setNoGl] = useState(false);
  const [epoch, setEpoch] = useState(0);
  const frame = useRef(0);
  const drag = useRef<{ x: number; y: number } | null>(null);

  // Ask for a redraw. Requests made before the next frame collapse into one, and that one reads
  // the camera when it runs. It must not cancel and re-queue: the backdrop's turning loop asks on
  // every frame, and a re-queue from inside the frame callbacks lands on the following frame, so a
  // drag (which asks just before the callbacks run) had its frame cancelled every single time.
  const queued = useRef(false);
  const draw = useCallback(() => {
    if (queued.current) return;
    queued.current = true;
    frame.current = requestAnimationFrame(() => {
      queued.current = false;
      const ctx = glRef.current;
      const canvas = canvasRef.current;
      if (!ctx || !canvas) return;
      const { gl, prog } = ctx;
      const dpr = window.devicePixelRatio || 1;
      const w = Math.max(1, Math.round(canvas.clientWidth * dpr));
      const h = Math.max(1, Math.round(canvas.clientHeight * dpr));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      gl.viewport(0, 0, w, h);
      const { yaw, pitch, fov } = cam.current;
      const cy = Math.cos(rad(yaw)), sy = Math.sin(rad(yaw)), cp = Math.cos(rad(pitch)), sp = Math.sin(rad(pitch));
      const f = [cp * sy, sp, cp * cy];
      const r = [cy, 0, -sy];
      const u = [-sp * sy, cp, -sp * cy]; // f x r
      const t = Math.tan(rad(fov) / 2);
      gl.useProgram(prog);
      gl.uniform3fv(gl.getUniformLocation(prog, "camF"), f);
      gl.uniform3fv(gl.getUniformLocation(prog, "camR"), r);
      gl.uniform3fv(gl.getUniformLocation(prog, "camU"), u);
      gl.uniform2f(gl.getUniformLocation(prog, "halfExtent"), (t * w) / h, t);
      gl.uniform1i(gl.getUniformLocation(prog, "overlay"), guidesRef.current ? 1 : 0);
      gl.uniform1i(gl.getUniformLocation(prog, "hasSun"), sunRef.current ? 1 : 0);
      if (sunRef.current) gl.uniform3fv(gl.getUniformLocation(prog, "sunDir"), [...sunVector(sunRef.current)]);
      const ms = markersRef.current.slice(0, 16);
      gl.uniform1i(gl.getUniformLocation(prog, "markerCount"), ms.length);
      if (ms.length) gl.uniform3fv(gl.getUniformLocation(prog, "markers"), ms.flatMap((m) => [...sunVector(m)]));
      const b = buildingRef.current;
      gl.uniform1i(gl.getUniformLocation(prog, "building"), b ? 1 : 0);
      if (b) {
        gl.uniform1iv(gl.getUniformLocation(prog, "faceState"), b.states);
        gl.uniform1i(gl.getUniformLocation(prog, "live"), b.live ? 1 : 0);
        gl.uniform1f(gl.getUniformLocation(prog, "time"), (performance.now() / 1000) % 1000);
      }
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      if (guidesRef.current) setReadout(`yaw ${yaw.toFixed(0)}°  pitch ${pitch.toFixed(0)}°  fov ${fov.toFixed(0)}°  ${ownerFace(f[0], f[1], f[2])} face`);
    });
  }, []);

  // The browser can take the 3D context away at any time: GPU memory pressure, a driver reset, or
  // simply too many contexts alive at once (reloading the page over and over does that, because
  // old pages' contexts are only freed when they are garbage-collected). Without handling it the
  // canvas stays black for good. So: say we want it back, rebuild everything when it returns,
  // and until then show the picture as a plain image.
  useEffect(() => {
    const canvas = canvasRef.current!;
    const onLost = (e: Event) => {
      e.preventDefault(); // without this the browser never restores it
      setLost(true);
    };
    const onRestored = () => {
      setLost(false);
      setEpoch((n) => n + 1);
    };
    // free this page's context the moment it is left, instead of whenever the collector gets to it
    const onLeave = (e: PageTransitionEvent) => {
      if (!e.persisted) glRef.current?.gl.getExtension("WEBGL_lose_context")?.loseContext();
    };
    canvas.addEventListener("webglcontextlost", onLost);
    canvas.addEventListener("webglcontextrestored", onRestored);
    window.addEventListener("pagehide", onLeave);
    return () => {
      canvas.removeEventListener("webglcontextlost", onLost);
      canvas.removeEventListener("webglcontextrestored", onRestored);
      window.removeEventListener("pagehide", onLeave);
    };
  }, []);

  // GL setup (again after a lost context comes back: programs and textures don't survive it)
  useEffect(() => {
    const canvas = canvasRef.current!;
    const gl = canvas.getContext("webgl2", { antialias: false });
    if (!gl || gl.isContextLost()) {
      setNoGl(true);
      setStatus("This browser can't show the 360° view right now (no 3D graphics context). The flat panorama still works.");
      return;
    }
    setNoGl(false);
    setStatus(null);
    const prog = gl.createProgram()!;
    gl.attachShader(prog, compile(gl, gl.VERTEX_SHADER, VERT));
    gl.attachShader(prog, compile(gl, gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(prog);
    const tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([11, 13, 16, 255]));
    glRef.current = { gl, prog, tex };
    const ro = new ResizeObserver(draw);
    ro.observe(canvas);
    draw();
    return () => {
      ro.disconnect();
      cancelAnimationFrame(frame.current);
      queued.current = false;
      gl.deleteTexture(tex);
      gl.deleteProgram(prog);
      glRef.current = null;
    };
  }, [draw, epoch]);

  // texture upload
  useEffect(() => {
    if (!src) return;
    let alive = true;
    const img = new Image();
    img.decoding = "async";
    img.onload = () => {
      const ctx = glRef.current;
      if (!alive || !ctx) return;
      const { gl, tex } = ctx;
      const max = gl.getParameter(gl.MAX_TEXTURE_SIZE) as number;
      let source: TexImageSource = img;
      if (img.naturalWidth > max) {
        const c = document.createElement("canvas");
        c.width = max;
        c.height = max / 2;
        c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
        source = c;
      }
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
      setStatus(null);
      draw();
    };
    img.onerror = () => alive && setStatus("The image didn't load. Reload the page to try again.");
    img.src = src;
    return () => {
      alive = false;
    };
  }, [src, draw, epoch]);

  useEffect(() => {
    guidesRef.current = guides;
    sunRef.current = sun;
    markersRef.current = markers;
    buildingRef.current = building;
    draw();
  }, [guides, sun, markers, building, draw]);

  // the walls move while the job runs, so keep drawing
  const animating = !!building?.live;
  useEffect(() => {
    if (!animating || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let id = requestAnimationFrame(function tick() {
      draw();
      id = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(id);
  }, [animating, draw]);

  useEffect(() => {
    if (!ambient) return;
    cam.current = { yaw: -30, pitch: 4, fov: 68 };
    draw();
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let last = performance.now();
    let id = requestAnimationFrame(function turn(t) {
      // hold still while someone is turning it by hand
      if (!drag.current) cam.current.yaw = ((cam.current.yaw + ((t - last) / 1000) * DRIFT + 540) % 360) - 180;
      last = t;
      draw();
      id = requestAnimationFrame(turn);
    });
    return () => cancelAnimationFrame(id);
  }, [ambient, draw]);

  const zoom = useCallback((factor: number) => {
    cam.current.fov = clamp(cam.current.fov * factor, FOV.min, FOV.max);
    draw();
  }, [draw]);

  // Without wheelZoom the wheel scrolls the page as usual and zooms only on a pinch (ctrl+wheel)
  // or in full screen, so the viewer never traps someone who is just scrolling past it.
  useEffect(() => {
    const el = frameRef.current!;
    const onWheel = (e: WheelEvent) => {
      if (!wheelZoom && !e.ctrlKey && document.fullscreenElement !== el) return;
      e.preventDefault();
      // a mouse wheel reports lines or big pixel steps, a trackpad many small ones: scale by what was sent
      const delta = e.deltaMode === 1 ? e.deltaY * 32 : e.deltaY;
      zoom(Math.exp(delta * (e.ctrlKey ? 0.01 : 0.0012)));
      setTouched(true);
    };
    const onFullscreen = () => setFullscreen(document.fullscreenElement === el);
    el.addEventListener("wheel", onWheel, { passive: false });
    document.addEventListener("fullscreenchange", onFullscreen);
    return () => {
      el.removeEventListener("wheel", onWheel);
      document.removeEventListener("fullscreenchange", onFullscreen);
    };
  }, [zoom, wheelZoom]);

  const onPointerDown = (e: React.PointerEvent) => {
    (e.target as Element).setPointerCapture(e.pointerId);
    drag.current = { x: e.clientX, y: e.clientY };
    setTouched(true);
  };
  const onPointerMove = (e: React.PointerEvent) => {
    if (!drag.current || !canvasRef.current) return;
    const k = cam.current.fov / canvasRef.current.clientHeight;
    cam.current.yaw = ((cam.current.yaw - (e.clientX - drag.current.x) * k + 540) % 360) - 180;
    cam.current.pitch = clamp(cam.current.pitch + (e.clientY - drag.current.y) * k, -90, 90);
    drag.current = { x: e.clientX, y: e.clientY };
    draw();
  };
  const look = (yaw: number, pitch: number) => {
    cam.current = { ...cam.current, yaw, pitch };
    setTouched(true);
    draw();
  };
  const onKeyDown = (e: React.KeyboardEvent) => {
    const step = { ArrowLeft: [-10, 0], ArrowRight: [10, 0], ArrowUp: [0, 10], ArrowDown: [0, -10] }[e.key];
    if (step) {
      e.preventDefault();
      look(((cam.current.yaw + step[0] + 540) % 360) - 180, clamp(cam.current.pitch + step[1], -90, 90));
    } else if (e.key === "+" || e.key === "=") zoom(0.85);
    else if (e.key === "-") zoom(1 / 0.85);
  };
  const toggleFullscreen = () => {
    if (document.fullscreenElement) document.exitFullscreen();
    else frameRef.current?.requestFullscreen().catch(() => {});
  };

  if (ambient) {
    return (
      // A mouse drag turns it; touches are left alone so the page still scrolls on a phone.
      <div ref={frameRef} className="relative size-full select-none overflow-hidden bg-paper" aria-hidden>
        {/* no 3D context (never had one, or it was taken away): the sky as a still picture beats a black page */}
        {(lost || noGl) && src && <img src={src} alt="" className="absolute inset-0 size-full object-cover" />}
        <canvas
          ref={canvasRef}
          className={`size-full cursor-grab active:cursor-grabbing ${lost || noGl ? "invisible" : ""}`}
          onPointerDown={(e) => {
            if (e.pointerType !== "mouse") return;
            e.preventDefault(); // or the drag starts selecting the headline
            onPointerDown(e);
          }}
          onPointerMove={onPointerMove}
          onPointerUp={() => (drag.current = null)}
          onPointerCancel={() => (drag.current = null)}
        />
      </div>
    );
  }

  return (
    <div ref={frameRef} className="relative size-full overflow-hidden bg-paper">
      <canvas
        ref={canvasRef}
        tabIndex={0}
        role="img"
        aria-label="360° view. Drag or use the arrow keys to look around; scroll or use plus and minus to zoom."
        className="size-full cursor-grab touch-none active:cursor-grabbing"
        style={{ outlineOffset: -3 }} // the frame clips anything drawn outside it
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={() => (drag.current = null)}
        onKeyDown={onKeyDown}
        onDoubleClick={() => { cam.current = { yaw: 0, pitch: 0, fov: FOV.start }; draw(); }}
      />

      {(lost || noGl) && src && <img src={src} alt="" className="pointer-events-none absolute inset-0 size-full object-cover" />}
      {(status || (!src && !building)) && (
        <div className="pointer-events-none absolute inset-0 grid place-items-center px-6 text-center text-faint">{status ?? empty}</div>
      )}

      {(src || building) && !status && !touched && (
        <div className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 glass whitespace-nowrap border border-rule px-5 py-2.5 text-[11px] font-semibold uppercase tracking-[0.14em]">
          {wheelZoom ? "Drag to look around · scroll to zoom" : "Drag to look around"}
        </div>
      )}

      {guides && <div className="glass pointer-events-none absolute bottom-10 right-0 border border-rule px-3 py-2 font-mono text-[11px]">{readout}</div>}

      {/* nothing to steer until there is a picture; on a phone, dragging replaces the direction buttons */}
      <div className={`absolute inset-x-0 bottom-0 items-end justify-end sm:justify-between ${(src || building) && !status ? "flex" : "hidden"}`}>
        <div className="glass hidden border-r border-t border-rule text-sm sm:flex" role="group" aria-label="Look towards">
          {VIEWS.map(([label, yaw, pitch]) => (
            <button key={label} type="button" onClick={() => look(yaw, pitch)} className="h-10 px-3.5 transition-colors hover:bg-ink hover:text-paper">
              {label}
            </button>
          ))}
        </div>
        <div className="glass flex items-center border-l border-t border-rule">
          <button type="button" onClick={() => setGuides(!guides)} aria-pressed={guides} title="Show where the six views meet, and where the sun and planned subjects should be" className={`h-10 px-3.5 text-sm transition-colors ${guides ? "bg-ink text-paper" : "hover:bg-ink hover:text-paper"}`}>
            Guides
          </button>
          <button type="button" onClick={() => zoom(1 / 0.8)} className={overlayBtn} aria-label="Zoom out" title="Zoom out"><Icon.minus /></button>
          <button type="button" onClick={() => zoom(0.8)} className={overlayBtn} aria-label="Zoom in" title="Zoom in"><Icon.plus /></button>
          <button type="button" onClick={toggleFullscreen} className={overlayBtn} aria-label={fullscreen ? "Leave full screen" : "Full screen"} title={fullscreen ? "Leave full screen" : "Full screen"}><Icon.expand /></button>
        </div>
      </div>
    </div>
  );
}
