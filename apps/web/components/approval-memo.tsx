import { DOUBLE_MEMO_HEADING, memoParts } from "@heart-and-hustle/shared";

/** Organizer instructions for a double ticket whose outside guest needs approval. */
export function ApprovalMemo({ memo }: { memo: string }) {
  return (
    <aside
      aria-label={DOUBLE_MEMO_HEADING}
      className="flex gap-3 rounded-xl border border-l-4 border-slate-200 border-l-hh-primary bg-white px-4 py-3 text-left"
    >
      <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="mt-0.5 h-5 w-5 shrink-0 text-hh-primary">
        <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
        <path d="M14 3v5h5M9 13h6M9 17h4" />
      </svg>
      <div className="min-w-0">
        <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
          {DOUBLE_MEMO_HEADING} · From the organizer
        </p>
        <p className="mt-1 whitespace-pre-line break-words text-sm leading-relaxed text-slate-800">
          {memoParts(memo).map((part, i) =>
            part.href ? (
              <a key={i} href={part.href} target="_blank" rel="noopener noreferrer nofollow" className="font-medium text-hh-primary underline">
                {part.text}
              </a>
            ) : (
              <span key={i}>{part.text}</span>
            )
          )}
        </p>
      </div>
    </aside>
  );
}
