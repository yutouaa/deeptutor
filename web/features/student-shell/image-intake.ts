import type { TFunction } from "i18next";
import { STUDENT_IMAGE_MAX_COUNT } from "./image-compress";

/**
 * Which of the files a student picked, dropped or pasted may ride the next
 * message. Photographing a problem is the main way they talk to the tutor, so
 * images are the only attachment; everything else is turned away with a plain
 * sentence rather than silently ignored.
 */
export type ImageIntakeProblem =
  /** Something that is not a photo or picture. */
  | "not_image"
  /** More than fit in one message. */
  | "too_many"
  /** The plan's model cannot read images, so a photo would be ignored. */
  | "no_vision";

export interface ImageIntake {
  accepted: File[];
  problem: ImageIntakeProblem | null;
}

function isRasterImage(file: { type: string; name: string }): boolean {
  if (!file.type.startsWith("image/")) return false;
  // An SVG is markup, not a photo: it is neither compressed nor read by a vision model.
  return file.type !== "image/svg+xml" && !/\.svg$/i.test(file.name);
}

export function planImageIntake({
  files,
  existingImages,
  vision,
}: {
  files: readonly File[];
  /** Photos already waiting in the message. */
  existingImages: number;
  /** Whether the student's model reads images. */
  vision: boolean;
}): ImageIntake {
  if (files.length === 0) return { accepted: [], problem: null };
  const images = files.filter(isRasterImage);
  if (images.length === 0) return { accepted: [], problem: "not_image" };
  if (!vision) return { accepted: [], problem: "no_vision" };
  const room = Math.max(0, STUDENT_IMAGE_MAX_COUNT - existingImages);
  const accepted = images.slice(0, room);
  if (images.length > room) return { accepted, problem: "too_many" };
  return { accepted, problem: images.length < files.length ? "not_image" : null };
}

export function imageIntakeMessage(problem: ImageIntakeProblem, t: TFunction): string {
  switch (problem) {
    case "not_image":
      return t("Only photos and pictures can be added.");
    case "too_many":
      return t("You can add up to {{count}} photos to one message.", {
        count: STUDENT_IMAGE_MAX_COUNT,
      });
    case "no_vision":
      return t("Your plan's model can't read photos yet. Please contact the administrator.");
  }
}
