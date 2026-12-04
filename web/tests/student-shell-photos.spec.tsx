import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { SentPhotos } from "@/features/student-shell/SentPhotos";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string) => key,
    i18n: { language: "en" },
  }),
}));

afterEach(cleanup);

describe("SentPhotos", () => {
  it("draws nothing when no photo was sent", () => {
    const { container } = render(<SentPhotos sources={[]} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("shows each photo large enough to recognise and opens the full picture in its own tab", () => {
    render(
      <SentPhotos
        sources={["/files/attachments/s1/a1/page-1.jpg", "/files/attachments/s1/a2/page-2.jpg"]}
      />,
    );
    const links = screen.getAllByRole("link", { name: "Photo you sent" });
    expect(links).toHaveLength(2);
    expect(links[0]).toHaveAttribute("href", "/files/attachments/s1/a1/page-1.jpg");
    expect(links[0]).toHaveAttribute("target", "_blank");
    expect(links[0].getAttribute("rel")).toContain("noopener");
    const picture = links[0].querySelector("img");
    expect(picture).not.toBeNull();
    // Bigger than the 16 px chip the other accounts get.
    expect(picture?.className).toMatch(/h-28/);
  });

  it("shows a picture that is still a data URL without linking to it", () => {
    render(<SentPhotos sources={["data:image/jpeg;base64,AAAA"]} />);
    expect(screen.queryByRole("link")).toBeNull();
    expect(screen.getByTestId("sent-photos").querySelector("img")).toHaveAttribute(
      "src",
      "data:image/jpeg;base64,AAAA",
    );
  });
});
