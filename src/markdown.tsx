import { Fragment, memo, type ReactNode, type ComponentType } from "react";
import { Lexer, type Token, type MarkedToken, type Tokens } from "marked";

type Props = {
  value: string;
  inline?: boolean;
  Text?: ComponentType<{ value: string }>;
};

// Model output is untrusted. Read Markdown tokens, never insert HTML, load
// images, or pass token attributes to the DOM. Keep source IDs as React controls.
export const Markdown = memo(function Markdown({
  value,
  inline = false,
  Text,
}: Props) {
  const literal = (text: string) => (Text ? <Text value={text} /> : text);
  function prose(text: string) {
    // CommonMark may treat delimiters next to CJK punctuation as literal text.
    // Handle unmatched emphasis around book titles only, outside code and escapes.
    if (!text.includes("*") || !text.includes("《")) return literal(text);
    const parts: ReactNode[] = [];
    let last = 0;
    for (const match of text.matchAll(
      /(?<!\*)(\*{1,2})[ \t]*(《[^《》*\n]+》)[ \t]*\1(?!\*)/g,
    )) {
      const Tag = match[1] === "**" ? "strong" : "em";
      parts.push(
        <Fragment key={match.index}>
          {literal(text.slice(last, match.index))}
          <Tag>{literal(match[2])}</Tag>
        </Fragment>,
      );
      last = match.index + match[0].length;
    }
    return (
      <>
        {parts}
        {literal(text.slice(last))}
      </>
    );
  }
  function nodes(tokens: Token[], depth = 0, linked = false): ReactNode {
    if (depth > 32) return tokens.map((t) => t.raw).join("");
    const child = (items: Token[]) => nodes(items, depth + 1, linked);
    const cells = (row: Tokens.TableCell[]) =>
      row.map((v, i) => {
        const Cell = v.header ? "th" : "td";
        return (
          <Cell key={i} style={v.align ? { textAlign: v.align } : undefined}>
            {child(v.tokens)}
          </Cell>
        );
      });
    return tokens.map((token, i) => {
      const t = token as MarkedToken;
      switch (t.type) {
        case "space":
        case "def":
          return null;
        case "paragraph":
          return <p key={i}>{child(t.tokens)}</p>;
        case "heading":
          return (
            <div
              key={i}
              role="heading"
              aria-level={t.depth}
              className="answerHeading"
            >
              {child(t.tokens)}
            </div>
          );
        case "strong":
          return <strong key={i}>{child(t.tokens)}</strong>;
        case "em":
          return <em key={i}>{child(t.tokens)}</em>;
        case "del":
          return <del key={i}>{child(t.tokens)}</del>;
        case "br":
          return <br key={i} />;
        case "hr":
          return <hr key={i} />;
        case "blockquote":
          return <blockquote key={i}>{child(t.tokens)}</blockquote>;
        case "codespan":
          return <code key={i}>{t.text}</code>;
        case "code":
          return (
            <pre key={i}>
              <code>{t.text}</code>
            </pre>
          );
        case "list":
          return t.ordered ? (
            <ol start={t.start || 1} key={i}>
              {child(t.items)}
            </ol>
          ) : (
            <ul key={i}>{child(t.items)}</ul>
          );
        case "list_item":
          return <li key={i}>{child(t.tokens)}</li>;
        case "checkbox":
          return t.checked ? "☑ " : "☐ ";
        case "table":
          return (
            <div className="timeline" key={i}>
              <table>
                <thead>
                  <tr>{cells(t.header)}</tr>
                </thead>
                <tbody>
                  {t.rows.map((row, j) => (
                    <tr key={j}>{cells(row)}</tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
        case "link": {
          if (Text && /^S?[1-9]\d*$/i.test(t.text))
            return <Fragment key={i}>{literal("[" + t.text + "]")}</Fragment>;
          const url = URL.canParse(t.href) ? new URL(t.href) : null;
          if (
            !linked &&
            url?.protocol === "https:" &&
            !url.username &&
            !url.password
          )
            return (
              <a
                key={i}
                href={url.href}
                target="_blank"
                rel="noopener noreferrer"
              >
                {nodes(t.tokens, depth + 1, true)}
              </a>
            );
          return <Fragment key={i}>{child(t.tokens)}</Fragment>;
        }
        case "text":
          return (
            <Fragment key={i}>
              {t.tokens ? child(t.tokens) : linked ? t.text : prose(t.text)}
            </Fragment>
          );
        case "image":
        case "escape":
        case "html":
          return t.text;
        default:
          return token.raw;
      }
    });
  }
  let body: ReactNode;
  try {
    body = nodes(inline ? Lexer.lexInline(value) : Lexer.lex(value));
  } catch {
    body = literal(value);
  }
  return inline ? <>{body}</> : <div className="word proseAI">{body}</div>;
});
