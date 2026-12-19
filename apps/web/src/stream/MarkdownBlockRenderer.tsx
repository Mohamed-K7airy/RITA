import { Fragment, memo, useMemo, type ReactNode } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { cn } from "@/lib/utils";
import { BR_SENTINEL, splitMarkdownBlocks } from "@/stream/markdownBlocks";

function renderWithBreaks(node: ReactNode): ReactNode {
  if (typeof node === "string" && node.includes(BR_SENTINEL)) {
    const parts = node.split(BR_SENTINEL);
    return parts.map((part, i) => (
      <Fragment key={i}>
        {part.trim()}
        {i < parts.length - 1 && <br />}
      </Fragment>
    ));
  }
  if (Array.isArray(node)) {
    return node.map((child, i) => (
      <Fragment key={i}>{renderWithBreaks(child)}</Fragment>
    ));
  }
  return node;
}

const MemoizedMarkdownBlock = memo(function MemoizedMarkdownBlock({
  content,
}: {
  content: string;
}) {
  return (
    <div dir="auto" className="text-start">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          h1: ({ children }) => (
            <h1 className="mb-2 mt-3 text-base font-bold tracking-tight text-foreground first:mt-0">
              {children}
            </h1>
          ),
          h2: ({ children }) => (
            <h2 className="mb-1.5 mt-3 text-[15px] font-semibold tracking-tight text-foreground first:mt-0">
              {children}
            </h2>
          ),
          h3: ({ children }) => (
            <h3 className="mb-1.5 mt-2.5 text-sm font-semibold tracking-tight text-foreground first:mt-0">
              {children}
            </h3>
          ),
          h4: ({ children }) => (
            <h4 className="mb-1 mt-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              {children}
            </h4>
          ),
          p: ({ children }) => (
            <p className="text-sm leading-relaxed text-foreground/95">
              {renderWithBreaks(children)}
            </p>
          ),
          a: ({ href, children }) => (
            <a
              href={href}
              target="_blank"
              rel="noopener noreferrer"
              className="font-medium text-accent-blue underline underline-offset-2 hover:opacity-80"
            >
              {children}
            </a>
          ),
          ul: ({ children }) => (
            <ul className="my-1.5 list-disc space-y-1 ps-5 text-sm leading-relaxed text-foreground/95">
              {children}
            </ul>
          ),
          ol: ({ children }) => (
            <ol className="my-1.5 list-decimal space-y-1 ps-5 text-sm leading-relaxed text-foreground/95">
              {children}
            </ol>
          ),
          blockquote: ({ children }) => (
            <blockquote className="my-2 rounded-e-lg border-s-2 border-accent-blue bg-accent px-3 py-2 text-xs text-foreground">
              {children}
            </blockquote>
          ),
          pre: ({ children }) => (
            <pre
              dir="ltr"
              className="my-2 overflow-x-auto rounded-xl border border-border bg-background p-3.5 font-mono text-xs leading-relaxed text-foreground"
            >
              {children}
            </pre>
          ),
          code: ({ children, className }) => {
            const text = String(children ?? "");
            const isBlock = Boolean(className) || text.includes("\n");
            if (isBlock) {
              return <code className={cn("font-mono", className)}>{children}</code>;
            }
            return (
              <code
                dir="ltr"
                className="bidi-isolate inline-block rounded-md border border-border bg-secondary px-1.5 py-0.5 font-mono text-[12px] text-foreground"
              >
                {children}
              </code>
            );
          },
          table: ({ children }) => (
            <div className="my-2.5 overflow-x-auto rounded-xl border border-border bg-surface">
              <table className="w-full border-collapse text-xs">
                {children}
              </table>
            </div>
          ),
          thead: ({ children }) => (
            <thead className="bg-secondary/70 text-muted-foreground">
              {children}
            </thead>
          ),
          th: ({ children }) => (
            <th className="border-b border-border px-3 py-2 text-start font-semibold">
              {children}
            </th>
          ),
          td: ({ children }) => (
            <td className="border-b border-border px-3 py-2 text-foreground tabular-nums">
              {renderWithBreaks(children)}
            </td>
          ),
          strong: ({ children }) => (
            <strong className="font-semibold text-foreground">{children}</strong>
          ),
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
});

export function MarkdownBlockRenderer({
  content,
  isStreaming = false,
}: {
  content: string;
  isStreaming?: boolean;
}) {
  const blocks = useMemo(() => splitMarkdownBlocks(content), [content]);

  return (
    <div className="space-y-2.5">
      {blocks.map((block, index) => (
        <MemoizedMarkdownBlock key={index} content={block} />
      ))}
      {isStreaming && (
        <span
          aria-hidden="true"
          className="inline-block h-4 w-1.5 animate-pulse rounded-xs bg-accent-blue align-middle"
        />
      )}
    </div>
  );
}
