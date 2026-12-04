/**
 * Shrink a photo before it is sent.
 *
 * A phone photo is 3-8 MB and 4000+ px wide; a model reads a homework page
 * perfectly well at 1600 px, and the request body, the student's mobile data
 * and the plan's token bill all grow with the file. So a student's photos are
 * redrawn at a reasonable size as JPEG in the browser. Anything that cannot be
 * decoded here (no canvas, an odd format) goes through untouched: the server
 * still enforces its own limits.
 */
export const STUDENT_IMAGE_MAX_EDGE = 1600;
export const STUDENT_IMAGE_QUALITY = 0.82;
/** Photos per message. The server allows more across a whole conversation. */
export const STUDENT_IMAGE_MAX_COUNT = 4;
/** Below this and within the edge limit, a file is sent as it is. */
const KEEP_AS_IS_BYTES = 1_200_000;

export interface ImageSize {
  width: number;
  height: number;
}

/** *size* scaled down (never up) so its longer side is at most *maxEdge*. */
export function fitWithin(size: ImageSize, maxEdge: number): ImageSize {
  const { width, height } = size;
  if (!(width > 0) || !(height > 0)) return { width: 0, height: 0 };
  const longest = Math.max(width, height);
  if (longest <= maxEdge) return { width: Math.round(width), height: Math.round(height) };
  const scale = maxEdge / longest;
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

/** Whether a picked file needs redrawing at all. */
export function needsCompression(file: { size: number; type: string }, size: ImageSize): boolean {
  if (file.type === "image/gif") return false;
  const fitted = fitWithin(size, STUDENT_IMAGE_MAX_EDGE);
  const resized = fitted.width !== Math.round(size.width) || fitted.height !== Math.round(size.height);
  const heavyPng = file.type === "image/png" && file.size > 400_000;
  return resized || file.size > KEEP_AS_IS_BYTES || heavyPng;
}

async function decode(file: File): Promise<{ source: CanvasImageSource; size: ImageSize; release: () => void }> {
  try {
    // `from-image` applies the camera's EXIF rotation, which a canvas redraw
    // would otherwise bake in sideways.
    const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
    return {
      source: bitmap,
      size: { width: bitmap.width, height: bitmap.height },
      release: () => bitmap.close(),
    };
  } catch {
    const url = URL.createObjectURL(file);
    const image = await new Promise<HTMLImageElement>((resolve, reject) => {
      const element = new Image();
      element.onload = () => resolve(element);
      element.onerror = () => reject(new Error("Could not decode image"));
      element.src = url;
    }).catch((error) => {
      URL.revokeObjectURL(url);
      throw error;
    });
    return {
      source: image,
      size: { width: image.naturalWidth, height: image.naturalHeight },
      release: () => URL.revokeObjectURL(url),
    };
  }
}

function jpegName(name: string): string {
  const base = name.replace(/\.[^.]+$/, "") || "photo";
  return `${base}.jpg`;
}

/** A decode that never answers must not leave a student staring at a spinner. */
const DECODE_TIMEOUT_MS = 10_000;

function withTimeout<T>(work: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("Timed out decoding image")), ms);
    work.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

/** The file to send for *file*: redrawn smaller as JPEG, or the file itself. */
export async function compressImageForUpload(file: File): Promise<File> {
  if (typeof document === "undefined" || !file.type.startsWith("image/")) return file;
  try {
    const decoded = await withTimeout(decode(file), DECODE_TIMEOUT_MS);
    try {
      if (!needsCompression(file, decoded.size)) return file;
      const target = fitWithin(decoded.size, STUDENT_IMAGE_MAX_EDGE);
      const canvas = document.createElement("canvas");
      canvas.width = target.width;
      canvas.height = target.height;
      const context = canvas.getContext("2d");
      if (!context) return file;
      // JPEG has no alpha: a transparent PNG would turn black without this.
      context.fillStyle = "#ffffff";
      context.fillRect(0, 0, target.width, target.height);
      context.drawImage(decoded.source, 0, 0, target.width, target.height);
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, "image/jpeg", STUDENT_IMAGE_QUALITY),
      );
      // Never make things worse: keep the original if the redraw is not smaller.
      if (!blob || blob.size >= file.size) return file;
      return new File([blob], jpegName(file.name), {
        type: "image/jpeg",
        lastModified: file.lastModified,
      });
    } finally {
      decoded.release();
    }
  } catch {
    return file;
  }
}
