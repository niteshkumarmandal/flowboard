import { makeMentionToken } from "@flowboard/shared";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { uuid } from "@/test/fixtures";
import { MarkdownView } from "./MarkdownView";

const bobId = uuid(7);
const names = new Map([[bobId, "Bob"]]);

describe("MarkdownView (security)", () => {
    it("does not render raw HTML such as <script>", () => {
        const { container } = render(
            <MarkdownView markdown={"hi <script>alert(1)</script> there"} nameById={names} />,
        );
        expect(container.querySelector("script")).toBeNull();
    });

    it("removes javascript: link addresses", () => {
        const { container } = render(
            <MarkdownView markdown={"[click me](javascript:alert(1))"} nameById={names} />,
        );
        const link = container.querySelector("a");
        const href = link?.getAttribute("href");
        expect(href === null || href === undefined || href === "").toBe(true);
    });

    it("opens external links safely", () => {
        render(<MarkdownView markdown={"[docs](https://example.com)"} nameById={names} />);
        const link = screen.getByRole("link", { name: "docs" });
        expect(link).toHaveAttribute("target", "_blank");
        expect(link.getAttribute("rel")).toContain("noopener");
    });

    it("does not render images (tracking pixels)", () => {
        const { container } = render(
            <MarkdownView markdown={"![x](https://evil.example/pixel.png)"} nameById={names} />,
        );
        expect(container.querySelector("img")).toBeNull();
    });

    it("shows the REAL name of a mention, ignoring the text the author wrote", () => {
        // The author labels Bob as "CEO", hoping to deceive readers.
        render(<MarkdownView markdown={makeMentionToken(bobId, "CEO")} nameById={names} />);
        expect(screen.getByText("@Bob")).toBeInTheDocument();
        expect(screen.queryByText(/CEO/)).toBeNull();
    });

    it("renders markdown formatting", () => {
        render(<MarkdownView markdown={"**bold** text"} nameById={names} />);
        expect(screen.getByText("bold").tagName).toBe("STRONG");
    });
});
