import ReactMarkdown, { defaultUrlTransform } from "react-markdown";
import { MENTION_HREF_PREFIX } from "@flowboard/shared";

export function MarkdownView({
    markdown,
    nameById,
}: {
    markdown: string;
    nameById: Map<string, string>; // current member names, by user id
}) {
    return (
        <div className="space-y-2 break-words text-sm text-slate-800">
            <ReactMarkdown
                skipHtml // raw HTML in the text is dropped, never rendered
                disallowedElements={["img"]} // no tracking pixels
                urlTransform={(url) =>
                    // allow our own mention: addresses; everything else goes through the safe default
                    url.startsWith(MENTION_HREF_PREFIX) ? url : defaultUrlTransform(url)
                }
                components={{
                    a({ href, children }) {
                        // A mention: render OUR chip. The name comes from the member list, NOT from the token text.
                        if (href?.startsWith(MENTION_HREF_PREFIX)) {
                            const userId = href.slice(MENTION_HREF_PREFIX.length).toLowerCase();
                            const name = nameById.get(userId);
                            return (
                                <span className="rounded bg-indigo-100 px-1 font-medium text-indigo-800">
                                    @{name ?? "someone"}
                                </span>
                            );
                        }
                        // A normal link.
                        return (
                            <a
                                href={href}
                                target="_blank"
                                rel="noopener noreferrer nofollow"
                                className="text-indigo-600 underline"
                            >
                                {children}
                            </a>
                        );
                    },
                    p: ({ children }) => <p>{children}</p>,
                    ul: ({ children }) => <ul className="list-disc pl-5">{children}</ul>,
                    ol: ({ children }) => <ol className="list-decimal pl-5">{children}</ol>,
                    blockquote: ({ children }) => (
                        <blockquote className="border-l-4 border-slate-300 pl-3 text-slate-600">
                            {children}
                        </blockquote>
                    ),
                    code: ({ children }) => (
                        <code className="rounded bg-slate-100 px-1 font-mono text-xs">
                            {children}
                        </code>
                    ),
                    pre: ({ children }) => (
                        <pre className="overflow-x-auto rounded bg-slate-100 p-2">{children}</pre>
                    ),
                }}
            >
                {markdown}
            </ReactMarkdown>
        </div>
    );
}
