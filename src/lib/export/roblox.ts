import type { FaceId } from "../sphere/geometry";

/**
 * Roblox's Sky object takes six textures, and its conventions differ from ours in two ways.
 *
 * 1. The ring runs the other way. Standing inside the box and facing SkyboxFt, the image on your
 *    right-hand side is SkyboxLf, not SkyboxRt. So our right face is exported as SkyboxLf and
 *    our left face as SkyboxRt.
 * 2. Up and Down are turned. The right edge of SkyboxUp meets the top of SkyboxFt, and the right
 *    edge of SkyboxDn meets its bottom; ours meet the front face along their bottom/top edges.
 *
 * This is Roblox's published recipe (devforum "Custom Skyboxes 101": pz->Bk, nz->Ft, nx->Lf,
 * px->Rt, py->Up turned 90° clockwise, ny->Dn turned 90° counter-clockwise) applied with our front
 * as nz, so that the forward view lands on SkyboxFt. scripts/verify-export.ts checks this
 * table against that recipe.
 */
export interface RobloxFace {
  property: "SkyboxBk" | "SkyboxDn" | "SkyboxFt" | "SkyboxLf" | "SkyboxRt" | "SkyboxUp";
  from: FaceId;
  /** Quarter turn applied to our face image. */
  turn: "none" | "clockwise" | "counterclockwise";
}

export const ROBLOX_FACES: RobloxFace[] = [
  { property: "SkyboxBk", from: "back", turn: "none" },
  { property: "SkyboxDn", from: "down", turn: "clockwise" },
  { property: "SkyboxFt", from: "front", turn: "none" },
  { property: "SkyboxLf", from: "right", turn: "none" },
  { property: "SkyboxRt", from: "left", turn: "none" },
  { property: "SkyboxUp", from: "up", turn: "counterclockwise" },
];

/** Rotate a square, packed-RGB image by a quarter turn. */
export function quarterTurn(rgb: Uint8Array, size: number, turn: RobloxFace["turn"]): Uint8Array {
  if (turn === "none") return rgb;
  const out = new Uint8Array(rgb.length);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      // clockwise: the left column becomes the top row
      const sx = turn === "clockwise" ? y : size - 1 - y;
      const sy = turn === "clockwise" ? size - 1 - x : x;
      const s = (sy * size + sx) * 3;
      const d = (y * size + x) * 3;
      out[d] = rgb[s];
      out[d + 1] = rgb[s + 1];
      out[d + 2] = rgb[s + 2];
    }
  }
  return out;
}
