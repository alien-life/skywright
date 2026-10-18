"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { sunVector } from "@/lib/lighting";
import { ownerFace } from "@/lib/sphere/geometry";
import type { SunSpec } from "@/lib/types";

/**
 * Minimal WebGL2 equirect viewer using the same conventions as the stitcher
 * (center column = front, +x = turning right). The overlay draws cube-face seams so
 * the blend bands can be inspected where they actually are, and a ring where the job asked
 * the key light to be, to check that the model put it there.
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
in vec2 vUv;
out vec4 o;
const float PI = 3.141592653589793;
void main() {
  vec3 d = normalize(camF + vUv.x * halfExtent.x * camR + vUv.y * halfExtent.y * camU);
  vec2 uv = vec2(atan(d.x, d.z) / (2.0 * PI) + 0.5, 0.5 - asin(clamp(d.y, -1.0, 1.0)) / PI);
  vec3 c = texture(tex, uv).rgb;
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

const VIEWS = { F: [0, 0], R: [90, 0], B: [180, 0], L: [-90, 0], U: [0, 90], D: [0, -90] } as const;
const rad = (d: number) => (d * Math.PI) / 180;

function compile(gl: WebGL2RenderingContext, type: number, src: string) {
  const s = gl.createShader(type)!;
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? "shader error");
  return s;
}

export function PanoViewer({ src, sun = null, markers = [] }: { src: string | null; sun?: SunSpec | null; markers?: SunSpec[] }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const glRef = useRef<{ gl: WebGL2RenderingContext; prog: WebGLProgram; tex: WebGLTexture } | null>(null);
  const cam = useRef({ yaw: 0, pitch: 0, fov: 90 });
  const [overlay, setOverlay] = useState(true);
  const overlayRef = useRef(overlay);
  const sunRef = useRef(sun);
  const markersRef = useRef(markers);
  const [readout, setReadout] = useState("");
  const [status, setStatus] = useState<string | null>(null);
  const frame = useRef(0);

  const draw = useCallback(() => {
    cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(() => {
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
      gl.uniform1i(gl.getUniformLocation(prog, "overlay"), overlayRef.current ? 1 : 0);
      gl.uniform1i(gl.getUniformLocation(prog, "hasSun"), sunRef.current ? 1 : 0);
      if (sunRef.current) gl.uniform3fv(gl.getUniformLocation(prog, "sunDir"), [...sunVector(sunRef.current)]);
      const ms = markersRef.current.slice(0, 16);
      gl.uniform1i(gl.getUniformLocation(prog, "markerCount"), ms.length);
      if (ms.length) gl.uniform3fv(gl.getUniformLocation(prog, "markers"), ms.flatMap((m) => [...sunVector(m)]));
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      setReadout(`yaw ${yaw.toFixed(1)}°  pitch ${pitch.toFixed(1)}°  fov ${fov.toFixed(0)}°  face ${ownerFace(f[0], f[1], f[2])}`);
    });
  }, []);

  // GL setup
  useEffect(() => {
    const canvas = canvasRef.current!;
    const gl = canvas.getContext("webgl2", { antialias: false });
    if (!gl) {
      setStatus("WebGL2 unavailable");
      return;
    }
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
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([24, 24, 27, 255]));
    glRef.current = { gl, prog, tex };
    const ro = new ResizeObserver(draw);
    ro.observe(canvas);
    draw();
    return () => {
      ro.disconnect();
      cancelAnimationFrame(frame.current);
      gl.deleteTexture(tex);
      gl.deleteProgram(prog);
      glRef.current = null;
    };
  }, [draw]);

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
    img.onerror = () => alive && setStatus("image failed to load");
    img.src = src;
    return () => {
      alive = false;
    };
  }, [src, draw]);

  useEffect(() => {
    overlayRef.current = overlay;
    sunRef.current = sun;
    markersRef.current = markers;
    draw();
  }, [overlay, sun, markers, draw]);

  const drag = useRef<{ x: number; y: number } | null>(null);
  const onPointerDown = (e: React.PointerEvent) => {
    (e.target as Element).setPointerCapture(e.pointerId);
    drag.current = { x: e.clientX, y: e.clientY };
  };
  const onPointerMove = (e: React.PointerEvent) => {
    if (!drag.current || !canvasRef.current) return;
    const k = cam.current.fov / canvasRef.current.clientHeight;
    cam.current.yaw = ((cam.current.yaw - (e.clientX - drag.current.x) * k + 540) % 360) - 180;
    cam.current.pitch = Math.max(-90, Math.min(90, cam.current.pitch + (e.clientY - drag.current.y) * k));
    drag.current = { x: e.clientX, y: e.clientY };
    draw();
  };
  const onWheel = (e: React.WheelEvent) => {
    cam.current.fov = Math.max(20, Math.min(130, cam.current.fov * Math.exp(e.deltaY * 0.001)));
    draw();
  };
  const look = (yaw: number, pitch: number) => {
    cam.current = { ...cam.current, yaw, pitch };
    draw();
  };

  return (
    <div className="flex flex-col gap-2">
      <div className="relative aspect-[16/9] w-full overflow-hidden rounded border border-zinc-800 bg-zinc-950">
        <canvas
          ref={canvasRef}
          className="size-full cursor-grab touch-none active:cursor-grabbing"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={() => (drag.current = null)}
          onWheel={onWheel}
          onDoubleClick={() => { cam.current = { yaw: 0, pitch: 0, fov: 90 }; draw(); }}
        />
        <div className="pointer-events-none absolute left-2 top-2 rounded bg-black/60 px-1.5 py-0.5 font-mono text-[11px] text-zinc-300">{readout}</div>
        {(status || !src) && (
          <div className="pointer-events-none absolute inset-0 grid place-items-center font-mono text-xs text-zinc-500">{status ?? "no image yet"}</div>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-1.5 font-mono text-[11px]">
        {Object.entries(VIEWS).map(([k, [y, p]]) => (
          <button key={k} onClick={() => look(y, p)} className="rounded border border-zinc-800 px-1.5 py-0.5 text-zinc-400 hover:border-zinc-600 hover:text-zinc-200">
            {k}
          </button>
        ))}
        <label className="ml-2 flex items-center gap-1 text-zinc-400">
          <input type="checkbox" checked={overlay} onChange={(e) => setOverlay(e.target.checked)} className="accent-pink-500" />
          seams{sun ? " + light" : ""}{markers.length ? " + plan" : ""}
        </label>
        {sun && (
          <button onClick={() => look(sun.azimuth, Math.max(-90, Math.min(90, sun.elevation)))} className="rounded border border-zinc-800 px-1.5 py-0.5 text-amber-400/80 hover:border-zinc-600">
            sun
          </button>
        )}
        <span className="ml-auto text-zinc-600">drag · wheel zoom · dbl-click reset</span>
      </div>
    </div>
  );
}
