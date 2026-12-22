import * as React from "react";
import type { ReactNode } from "react";

function inline(text: string): ReactNode[] {
  return text.split(/(\[[^\]\n]+\]\([^\s)]+\))/g).map((part, index) => {
    const match = /^\[([^\]]+)\]\(([^\s)]+)\)$/.exec(part);
    if (!match) return part;
    const href = match[2];
    if (href.includes(String.fromCharCode(92)) || Array.from(href).some(char => char.charCodeAt(0) < 32)) return part;
    if (!/^\/(?!\/)/.test(href) && !/^https:\/\//i.test(href) && !/^mailto:[^\s]+$/i.test(href)) return part;
    return <a key={index} href={href} rel={href.startsWith("https://") ? "noreferrer" : undefined}>{match[1]}</a>;
  });
}

const numbered = /^(\d+)[.)]\s+(.+)$/;
const subsection = /^(\d+(?:\.\d+)+)[.)]?\s+(.+)$/;
const bullet = /^[-*]\s+(.+)$/;
const markdownHeading = /^(#{1,3})\s+(.+)$/;

function isStructured(line: string) {
  return numbered.test(line) || subsection.test(line) || bullet.test(line) || markdownHeading.test(line);
}

export function PolicyBody({ content, className }: { content: string; className?: string }) {
  const blocks = content.replace(/\r\n?/g, "\n").split(/\n\s*\n/)
    .map(block => block.split("\n").map(line => line.trim()).filter(Boolean)).filter(lines => lines.length);
  const elements: ReactNode[] = [];
  let key = 0;
  for (let b = 0; b < blocks.length; b++) {
    const lines = blocks[b];
    for (let i = 0; i < lines.length;) {
      const line = lines[i];
      const md = markdownHeading.exec(line);
      const sub = subsection.exec(line);
      const number = numbered.exec(line);
      const next = lines[i + 1] ?? blocks[b + 1]?.[0];
      // A standalone numbered title followed by explanatory prose is a heading.
      const title = number && next && (!isStructured(next) || bullet.test(next)) &&
        (i + 1 === lines.length || i === 0);
      if (md || sub || title) {
        const text = md ? md[2] : line;
        elements.push((sub || (md && md[1].length === 3))
          ? <h3 key={key++}>{inline(text)}</h3> : <h2 key={key++}>{inline(text)}</h2>);
        i++;
      } else if (number) {
        const items: { number: number; text: string }[] = [];
        while (i < lines.length) {
          const item = numbered.exec(lines[i]);
          if (!item) break;
          items.push({ number: Number(item[1]), text: item[2] });
          i++;
        }
        elements.push(<ol key={key++} start={items[0].number}>{items.map((item, index) =>
          <li key={index} value={item.number}>{inline(item.text)}</li>)}</ol>);
      } else if (bullet.test(line)) {
        const items: string[] = [];
        while (i < lines.length) {
          const item = bullet.exec(lines[i]);
          if (!item) break;
          items.push(item[1]);
          i++;
        }
        elements.push(<ul key={key++}>{items.map((item, index) => <li key={index}>{inline(item)}</li>)}</ul>);
      } else {
        const paragraph = [line];
        i++;
        while (i < lines.length && !isStructured(lines[i])) paragraph.push(lines[i++]);
        elements.push(<p key={key++}>{paragraph.map((text, index) =>
          <span key={index}>{index > 0 && <br/>}{inline(text)}</span>)}</p>);
      }
    }
  }
  return <div className={className}>{elements}</div>;
}
