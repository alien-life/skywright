/**
 * Looks: a small set of visual styles a skybox can be made in. A look is a directive, not a
 * filter. With a scene plan it goes to the planner, which writes the one style line that all six
 * views share and describes every subject in that style, so the look is consistent around the
 * whole sphere. Without a plan the directive is added to each view's prompt directly.
 */
export interface Look {
  id: string;
  label: string;
  /** What to make it look like; empty = leave the style to the prompt. */
  directive: string;
}

export const LOOKS: Look[] = [
  { id: "auto", label: "As described", directive: "" },
  { id: "photoreal", label: "Photoreal", directive: "Photorealistic: natural light, physically plausible materials, real-camera colour and detail, no stylisation." },
  { id: "anime", label: "Anime", directive: "Anime background art: hand-painted look, clean shapes, saturated but harmonious colour, soft cel-style gradients, towering cumulus clouds, crisp atmospheric light." },
  { id: "cartoon", label: "Cartoon", directive: "Stylised cartoon: bold simplified shapes, chunky readable forms, flat or softly graded colour, bright friendly palette, minimal fine texture." },
  { id: "painterly", label: "Painterly", directive: "Painterly concept art: visible brushwork, simplified detail, rich colour harmony, dramatic atmospheric depth." },
  { id: "lowpoly", label: "Low-poly", directive: "Low-poly 3D game art: faceted geometry, flat-shaded surfaces, simple gradients, clean limited palette, no photographic texture." },
];

export const LOOK_IDS = LOOKS.map((l) => l.id);

export function lookDirective(id: string | undefined): string {
  return LOOKS.find((l) => l.id === id)?.directive ?? "";
}
