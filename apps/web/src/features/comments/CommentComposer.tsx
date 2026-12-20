import { CreateCommentSchema, type Member } from "@flowboard/shared";
import { useId, useRef, useState } from "react";
import {
    applyMention,
    filterMembers,
    findMentionQuery,
    type MentionQuery,
} from "@/lib/mentionTyping";
import { isApiError } from "@/lib/http";
import { cn } from "@/lib/cn";
import { Button } from "@/ui/Button";

interface CommentComposerProps {
    members: Member[];
    initialValue?: string;
    submitLabel?: string;
    onSubmit: (body: string) => Promise<unknown>;
    onCancel?: () => void;
}

export function CommentComposer({
    members,
    initialValue = "",
    submitLabel = "Comment",
    onSubmit,
    onCancel,
}: CommentComposerProps) {
    const [text, setText] = useState(initialValue);
    const [caret, setCaret] = useState(initialValue.length);
    const [highlight, setHighlight] = useState(0);
    const [error, setError] = useState<string | null>(null);
    const [saving, setSaving] = useState(false);
    const textareaRef = useRef<HTMLTextAreaElement>(null);
    const listId = useId();

    // Is the caret right after an "@word"? Then show matching members.
    const mention: MentionQuery | null = findMentionQuery(text, caret);
    const suggestions = mention
        ? filterMembers(
              members.map((m) => ({ userId: m.userId, name: m.name })),
              mention.query,
          )
        : [];
    const listOpen = mention !== null && suggestions.length > 0;

    const syncCaret = () => setCaret(textareaRef.current?.selectionStart ?? text.length);

    const pick = (index: number) => {
        const member = suggestions[index];
        if (!member || !mention) return;
        const result = applyMention(text, caret, mention, member);
        setText(result.text);
        setCaret(result.caret);
        setHighlight(0);
        // Put the caret right after the inserted mention, once React has updated the textarea.
        requestAnimationFrame(() =>
            textareaRef.current?.setSelectionRange(result.caret, result.caret),
        );
    };

    const submit = async () => {
        const parsed = CreateCommentSchema.safeParse({ body: text });
        if (!parsed.success) {
            setError(parsed.error.issues[0]?.message ?? "Invalid comment");
            return;
        }
        setError(null);
        setSaving(true);
        try {
            await onSubmit(parsed.data.body);
            setText("");
            setCaret(0);
        } catch (err) {
            setError(isApiError(err) ? err.message : "Could not post the comment.");
        } finally {
            setSaving(false);
        }
    };

    const onKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
        if (listOpen) {
            if (event.key === "ArrowDown") {
                event.preventDefault();
                setHighlight((h) => (h + 1) % suggestions.length);
                return;
            }
            if (event.key === "ArrowUp") {
                event.preventDefault();
                setHighlight((h) => (h - 1 + suggestions.length) % suggestions.length);
                return;
            }
            if (event.key === "Enter" || event.key === "Tab") {
                event.preventDefault();
                pick(highlight);
                return;
            }
            if (event.key === "Escape") {
                event.preventDefault();
                setCaret(0); // closes the list (no "@word" right before position 0)
                return;
            }
        }
        // Ctrl/Cmd + Enter sends.
        if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
            event.preventDefault();
            void submit();
        }
    };

    return (
        <div className="space-y-2">
            <div className="relative">
                <textarea
                    ref={textareaRef}
                    aria-label="Write a comment"
                    aria-autocomplete="list"
                    aria-controls={listOpen ? listId : undefined}
                    aria-activedescendant={listOpen ? `${listId}-${highlight}` : undefined}
                    rows={3}
                    value={text}
                    placeholder="Write a comment... use @ to mention someone. Markdown is supported."
                    onChange={(event) => {
                        setText(event.target.value);
                        setCaret(event.target.selectionStart);
                        setHighlight(0);
                    }}
                    onKeyDown={onKeyDown}
                    onKeyUp={syncCaret}
                    onClick={syncCaret}
                    className="block w-full rounded-md border border-slate-300 px-3 py-2 text-sm shadow-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />

                {listOpen && (
                    <ul
                        id={listId}
                        role="listbox"
                        aria-label="Mention suggestions"
                        className="absolute left-0 top-full z-10 mt-1 w-64 overflow-hidden rounded-md border border-slate-200 bg-white shadow-lg"
                    >
                        {suggestions.map((member, index) => (
                            <li
                                key={member.userId}
                                id={`${listId}-${index}`}
                                role="option"
                                aria-selected={index === highlight}
                                onMouseDown={(event) => {
                                    event.preventDefault(); // keep focus in the textarea
                                    pick(index);
                                }}
                                className={cn(
                                    "cursor-pointer px-3 py-1.5 text-sm",
                                    index === highlight && "bg-indigo-50",
                                )}
                            >
                                {member.name}
                            </li>
                        ))}
                    </ul>
                )}
            </div>

            {error && (
                <p role="alert" className="text-sm text-red-600">
                    {error}
                </p>
            )}

            <div className="flex items-center gap-2">
                <Button
                    size="sm"
                    loading={saving}
                    disabled={text.trim() === ""}
                    onClick={() => void submit()}
                >
                    {submitLabel}
                </Button>
                {onCancel && (
                    <Button size="sm" variant="ghost" onClick={onCancel}>
                        Cancel
                    </Button>
                )}
                <span className="ml-auto text-xs text-slate-400">Ctrl+Enter to send</span>
            </div>
        </div>
    );
}
