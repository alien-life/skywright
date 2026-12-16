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

/** Command-bar script that builds the Sky object once the six images have asset IDs. */
export const APPLY_SCRIPT = `-- Skywright: apply a skybox in Roblox Studio.
--
-- 1. Publish the place (File > Publish to Roblox), then open View > Asset Manager
--    and bulk-import the six Skybox*.png files from this folder.
-- 2. Right-click each image > Copy Asset ID, and paste the numbers below.
-- 3. Open View > Command Bar, paste this whole script and press Enter.
--
-- Undo (Ctrl+Z) restores the previous sky.

local IDS = {
	SkyboxBk = 0,
	SkyboxDn = 0,
	SkyboxFt = 0,
	SkyboxLf = 0,
	SkyboxRt = 0,
	SkyboxUp = 0,
}

-- Turn the whole sky, in degrees, if you want a different view behind your spawn.
local YAW = 0

for face, id in IDS do
	assert(id ~= 0, face .. " still needs its asset ID")
end

local Lighting = game:GetService("Lighting")
local ChangeHistoryService = game:GetService("ChangeHistoryService")

for _, child in Lighting:GetChildren() do
	if child:IsA("Sky") then
		child.Parent = nil
	end
end

local sky = Instance.new("Sky")
sky.Name = "Skywright"
for face, id in IDS do
	sky[face] = "rbxassetid://" .. id
end
-- the sun, moon and stars are already painted into the images
sky.CelestialBodiesShown = false
sky.StarCount = 0
sky.SkyboxOrientation = Vector3.new(0, YAW, 0)
sky.Parent = Lighting

ChangeHistoryService:SetWaypoint("Apply Skywright sky")
print("Skywright sky applied")
`;

export function robloxReadme(prompt: string, size: number): string {
  return `Skywright skybox for Roblox
===========================

"${prompt.replace(/\s+/g, " ").slice(0, 300)}"

Six ${size}x${size} images, named after the Sky properties they belong to:

  SkyboxFt.png  SkyboxBk.png  SkyboxLf.png  SkyboxRt.png  SkyboxUp.png  SkyboxDn.png

How to use it
-------------
1. In Roblox Studio, publish your place (assets can only be uploaded to a published place).
2. Open View > Asset Manager and bulk-import the six PNG files.
3. Right-click each image > Copy Asset ID.
4. Either paste the IDs into ApplySkybox.luau and run it from the Command Bar,
   or insert a Sky into Lighting yourself and paste each ID into the property
   with the same name as the file.

New images go through Roblox moderation, so the sky can take a few minutes to appear.

Good to know
------------
- The files are already rotated and named for Roblox. Upload them as they are.
- Roblox's ring runs the other way from what the names suggest: when you face
  SkyboxFt, SkyboxLf is on your right. That is expected.
- To turn the sky, set YAW in the script or change Sky.SkyboxOrientation (Y is the turn).
- The script hides Roblox's own sun, moon and stars, because the painted sky has its own.
`;
}
