import { afterEach, describe, expect, it, vi } from "vitest";
import {
  STUDENT_IMAGE_MAX_COUNT,
  STUDENT_IMAGE_MAX_EDGE,
  compressImageForUpload,
  fitWithin,
  needsCompression,
} from "@/features/student-shell/image-compress";
import { imageIntakeMessage, planImageIntake } from "@/features/student-shell/image-intake";

const file = (name: string, type: string, bytes = 10) =>
  new File([new Uint8Array(bytes)], name, { type });

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("fitWithin", () => {
  it("shrinks the longer side to the limit and keeps the shape", () => {
    expect(fitWithin({ width: 4000, height: 3000 }, 1600)).toEqual({ width: 1600, height: 1200 });
    expect(fitWithin({ width: 3000, height: 4000 }, 1600)).toEqual({ width: 1200, height: 1600 });
  });

  it("never scales up", () => {
    expect(fitWithin({ width: 800, height: 600 }, 1600)).toEqual({ width: 800, height: 600 });
  });

  it("gives nothing back for a size that is not one", () => {
    expect(fitWithin({ width: 0, height: 10 }, 1600)).toEqual({ width: 0, height: 0 });
    expect(fitWithin({ width: Number.NaN, height: 10 }, 1600)).toEqual({ width: 0, height: 0 });
  });
});

describe("needsCompression", () => {
  const small = { width: 1200, height: 900 };
  it("leaves a small, light picture alone", () => {
    expect(needsCompression({ size: 300_000, type: "image/jpeg" }, small)).toBe(false);
  });

  it("redraws a picture that is too big in pixels or in bytes", () => {
    expect(needsCompression({ size: 300_000, type: "image/jpeg" }, { width: 4032, height: 3024 })).toBe(true);
    expect(needsCompression({ size: 3_000_000, type: "image/jpeg" }, small)).toBe(true);
    expect(needsCompression({ size: 500_000, type: "image/png" }, small)).toBe(true);
  });

  it("never touches an animated GIF", () => {
    expect(needsCompression({ size: 9_000_000, type: "image/gif" }, { width: 4000, height: 4000 })).toBe(false);
  });
});

describe("compressImageForUpload", () => {
  function stubCanvas(blobSize: number) {
    const context = { fillStyle: "", fillRect: vi.fn(), drawImage: vi.fn() };
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(context as never);
    vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation((callback) => {
      callback(new Blob([new Uint8Array(blobSize)], { type: "image/jpeg" }));
    });
    return context;
  }

  it("redraws a big photo smaller, as JPEG", async () => {
    const close = vi.fn();
    vi.stubGlobal("createImageBitmap", vi.fn().mockResolvedValue({ width: 4032, height: 3024, close }));
    const context = stubCanvas(200_000);
    const original = file("IMG_0001.HEIC.png", "image/png", 5_000_000);

    const result = await compressImageForUpload(original);

    expect(result).not.toBe(original);
    expect(result.type).toBe("image/jpeg");
    expect(result.name).toBe("IMG_0001.HEIC.jpg");
    expect(result.size).toBe(200_000);
    expect(context.drawImage).toHaveBeenCalledWith(expect.anything(), 0, 0, STUDENT_IMAGE_MAX_EDGE, 1200);
    // A transparent PNG must not turn black: the canvas is painted white first.
    expect(context.fillRect).toHaveBeenCalled();
    expect(close).toHaveBeenCalled();
  });

  it("keeps the original when the redraw is not smaller", async () => {
    vi.stubGlobal("createImageBitmap", vi.fn().mockResolvedValue({ width: 4032, height: 3024, close: vi.fn() }));
    stubCanvas(9_000_000);
    const original = file("photo.jpg", "image/jpeg", 5_000_000);
    expect(await compressImageForUpload(original)).toBe(original);
  });

  it("keeps a photo that is already small enough", async () => {
    vi.stubGlobal("createImageBitmap", vi.fn().mockResolvedValue({ width: 1000, height: 800, close: vi.fn() }));
    const toBlob = vi.spyOn(HTMLCanvasElement.prototype, "toBlob");
    const original = file("small.jpg", "image/jpeg", 200_000);
    expect(await compressImageForUpload(original)).toBe(original);
    expect(toBlob).not.toHaveBeenCalled();
  });

  it("sends the original when the picture cannot be decoded or drawn", async () => {
    vi.stubGlobal("createImageBitmap", vi.fn().mockRejectedValue(new Error("bad")));
    vi.stubGlobal(
      "Image",
      class {
        onload: (() => void) | null = null;
        onerror: (() => void) | null = null;
        set src(_value: string) {
          queueMicrotask(() => this.onerror?.());
        }
      },
    );
    const original = file("odd.webp", "image/webp", 4_000_000);
    expect(await compressImageForUpload(original)).toBe(original);

    vi.stubGlobal("createImageBitmap", vi.fn().mockResolvedValue({ width: 4032, height: 3024, close: vi.fn() }));
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
    expect(await compressImageForUpload(original)).toBe(original);
  });

  it("passes anything that is not an image straight through", async () => {
    const pdf = file("sheet.pdf", "application/pdf");
    expect(await compressImageForUpload(pdf)).toBe(pdf);
  });
});

describe("planImageIntake", () => {
  const jpg = (name = "a.jpg") => file(name, "image/jpeg");

  it("takes photos when the model can read them", () => {
    expect(planImageIntake({ files: [jpg(), jpg("b.jpg")], existingImages: 0, vision: true })).toEqual({
      accepted: [expect.any(File), expect.any(File)],
      problem: null,
    });
  });

  it("does nothing for nothing", () => {
    expect(planImageIntake({ files: [], existingImages: 0, vision: true })).toEqual({ accepted: [], problem: null });
  });

  it("turns away documents, SVG and anything else that is not a photo", () => {
    expect(planImageIntake({ files: [file("a.pdf", "application/pdf")], existingImages: 0, vision: true })).toEqual({
      accepted: [],
      problem: "not_image",
    });
    expect(planImageIntake({ files: [file("a.svg", "image/svg+xml")], existingImages: 0, vision: true }).problem).toBe("not_image");
    // The photos in a mixed pick still go through, and the rest is reported.
    const mixed = planImageIntake({ files: [jpg(), file("a.docx", "application/vnd.x")], existingImages: 0, vision: true });
    expect(mixed.accepted).toHaveLength(1);
    expect(mixed.problem).toBe("not_image");
  });

  it("stops at the limit for one message", () => {
    const many = Array.from({ length: STUDENT_IMAGE_MAX_COUNT + 2 }, (_, index) => jpg(`${index}.jpg`));
    const first = planImageIntake({ files: many, existingImages: 0, vision: true });
    expect(first.accepted).toHaveLength(STUDENT_IMAGE_MAX_COUNT);
    expect(first.problem).toBe("too_many");
    const topUp = planImageIntake({ files: [jpg(), jpg("b.jpg")], existingImages: STUDENT_IMAGE_MAX_COUNT - 1, vision: true });
    expect(topUp.accepted).toHaveLength(1);
    expect(topUp.problem).toBe("too_many");
    expect(planImageIntake({ files: [jpg()], existingImages: STUDENT_IMAGE_MAX_COUNT, vision: true })).toMatchObject({
      accepted: [],
      problem: "too_many",
    });
  });

  it("refuses a photo the model could not read, instead of accepting and ignoring it", () => {
    expect(planImageIntake({ files: [jpg()], existingImages: 0, vision: false })).toEqual({
      accepted: [],
      problem: "no_vision",
    });
  });
});

describe("imageIntakeMessage", () => {
  const t = ((key: string, options?: { count?: number }) =>
    options?.count !== undefined ? key.replace("{{count}}", String(options.count)) : key) as never;

  it("says each problem in a sentence a student can act on", () => {
    expect(imageIntakeMessage("not_image", t)).toMatch(/photos/i);
    expect(imageIntakeMessage("too_many", t)).toContain(String(STUDENT_IMAGE_MAX_COUNT));
    expect(imageIntakeMessage("no_vision", t)).toMatch(/administrator/i);
  });
});
