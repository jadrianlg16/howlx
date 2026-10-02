'use client';

import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';

/**
 * The one way this application renders model output.
 *
 * Models write Markdown whether or not anyone asked them to, so every place
 * that shows model text (the assistant, the RAG source panel, Client Insight,
 * the Feedback Manager summary) goes through this component.
 *
 * Model output here is derived from customer call transcripts, so it is
 * untrusted: a caller who reads an HTML tag aloud must not be able to write
 * into the DOM. react-markdown builds a React element tree and never parses
 * HTML out of the source text, so that injection path is closed by
 * construction rather than by a blocklist. `remark-gfm` adds tables,
 * strikethrough and task lists, which is most of what a model actually emits.
 *
 * Styling is explicit per element rather than a typography plugin, because the
 * places this renders (a chat bubble, a source panel, a report) have different
 * type scales.
 */

interface Props {
  children: string;
  /** Extra classes for the wrapper, e.g. to set the base type size. */
  className?: string;
}

export const Markdown: React.FC<Props> = ({ children, className = '' }) => (
  <div className={`markdown break-words ${className}`}>
    <ReactMarkdown
      remarkPlugins={[remarkGfm]}
      components={{
        h1: (props) => <h1 className="text-lg font-bold mt-4 mb-2 first:mt-0" {...props} />,
        h2: (props) => <h2 className="text-base font-bold mt-4 mb-2 first:mt-0" {...props} />,
        h3: (props) => <h3 className="text-sm font-semibold mt-3 mb-1.5 first:mt-0" {...props} />,
        p: (props) => <p className="mb-2 last:mb-0 leading-relaxed" {...props} />,
        ul: (props) => <ul className="list-disc pl-5 mb-2 space-y-1" {...props} />,
        ol: (props) => <ol className="list-decimal pl-5 mb-2 space-y-1" {...props} />,
        li: (props) => <li className="leading-relaxed" {...props} />,
        strong: (props) => <strong className="font-semibold" {...props} />,
        em: (props) => <em className="italic" {...props} />,
        blockquote: (props) => (
          <blockquote className="border-l-2 border-gray-300 pl-3 italic my-2" {...props} />
        ),
        code: ({ className: cls, children: code, ...rest }) => {
          // react-markdown distinguishes the two by whether a language class is
          // present; a fenced block gets one, inline code does not.
          const isBlock = /language-/.test(cls ?? '');
          return isBlock ? (
            <code
              className="block bg-gray-900 text-gray-100 rounded-md p-3 my-2 overflow-x-auto text-xs"
              {...rest}
            >
              {code}
            </code>
          ) : (
            <code className="bg-gray-100 rounded px-1 py-0.5 text-[0.9em]" {...rest}>
              {code}
            </code>
          );
        },
        pre: (props) => <pre className="my-0" {...props} />,
        hr: () => <hr className="my-3 border-gray-200" />,
        // Tables can be wider than a phone, so the table scrolls inside its own
        // box rather than making the whole page scroll sideways.
        table: (props) => (
          <div className="overflow-x-auto my-2">
            <table className="min-w-full text-left border-collapse" {...props} />
          </div>
        ),
        th: (props) => (
          <th className="border-b border-gray-300 px-2 py-1 font-semibold" {...props} />
        ),
        td: (props) => <td className="border-b border-gray-100 px-2 py-1" {...props} />,
        a: (props) => (
          // Model output is untrusted text; noopener/noreferrer keeps a link it
          // invents from reaching back through window.opener.
          <a
            className="text-purple-700 underline hover:text-purple-900"
            target="_blank"
            rel="noopener noreferrer nofollow"
            {...props}
          />
        ),
      }}
    >
      {children}
    </ReactMarkdown>
  </div>
);
