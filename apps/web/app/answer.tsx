import type { ReactNode } from "react";
import type { Recommendations } from "@twiggy/shared";
import { money } from "./api";

// Closed subset of Markdown. All text is escaped by React, including HTML and link targets.
function inline(text: string) {
  return text
    .split(/(\*\*[^*\n]+\*\*|__[^_\n]+__)/)
    .map((chunk, i) =>
      i % 2 ? <strong key={i}>{chunk.slice(2, -2)}</strong> : chunk,
    );
}
function cells(line: string) {
  return line
    .trim()
    .replace(/^\||\|$/g, "")
    .split("|")
    .map((s) => s.trim());
}
export function Answer({ text }: { text: string }) {
  const lines = text
    .replace(/\r\n?|\\n/g, "\n")
    .replace(/\\([*_|])/g, "$1")
    .split("\n")
    .flatMap((line) =>
      line.includes("|")
        ? [line.replace(/<br\s*\/?>/gi, "\u2028")]
        : line.split(/<br\s*\/?>/gi),
    );
  const blocks: ReactNode[] = [];
  for (let i = 0; i < lines.length;) {
    const start = i;
    const line = lines[i] ?? "";
    if (!line.trim()) {
      i++;
      continue;
    }
    if (
      line.includes("|") &&
      lines[i + 1]?.includes("|") &&
      cells(lines[i + 1]!).every((s) => /^:?-{2,}:?$/.test(s))
    ) {
      const headers = cells(line);
      i += 2;
      const rows: string[][] = [];
      while (lines[i]?.includes("|")) rows.push(cells(lines[i++]!));
      blocks.push(
        <div
          key={start}
          className="table-scroll"
          tabIndex={0}
          role="region"
          aria-label="Comparison"
        >
          <table>
            <thead>
              <tr>
                {headers.map((h, n) => (
                  <th key={n} scope="col">
                    {inline(h)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, j) => (
                <tr key={j}>
                  {row.map((v, k) => (
                    <td key={k}>{inline(v)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>,
      );
      continue;
    }
    const ordered = /^\s*\d+[.)]\s+/;
    const marker = ordered.test(line) ? ordered : /^\s*[-*+]\s+/;
    if (marker.test(line)) {
      const List = marker === ordered ? "ol" : "ul";
      const list: ReactNode[] = [];
      while (lines[i] && marker.test(lines[i]!)) {
        list.push(<li key={i}>{inline(lines[i]!.replace(marker, ""))}</li>);
        i++;
      }
      blocks.push(<List key={start}>{list}</List>);
      continue;
    }
    blocks.push(<p key={start}>{inline(line)}</p>);
    i++;
  }
  return <div className="answer">{blocks}</div>;
}

export function Choices({
  data,
  onSelect,
}: {
  data: Recommendations;
  onSelect?: (id: string) => void;
}) {
  return (
    <div className="choices">
      {data.items.map((item) => (
        <div className="choice" key={item.id}>
          <div>
            <strong>{item.name}</strong>
            <small>
              {item.restaurantName} · {item.id}
            </small>
            <span>
              {money(item.pricePaise)} · {item.estimatedEtaMinutes} min estimate
            </span>
          </div>
          {onSelect && (
            <button
              className="btn soft"
              aria-label={
                "Add " + item.name + " from " + item.restaurantName + " to cart"
              }
              onClick={() => onSelect(item.id)}
            >
              Add to cart
            </button>
          )}
        </div>
      ))}
    </div>
  );
}
