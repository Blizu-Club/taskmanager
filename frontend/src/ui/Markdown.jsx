import { Fragment, useMemo } from 'react';
import { Link } from 'react-router-dom';
import { parseMarkdown } from '../markdown.js';
import { taskUrl } from '../format.js';
import { useImageViewer } from './ImageViewer.jsx';

function Inline({ parts }) {
  const openImage = useImageViewer();
  return parts.map((part, i) => {
    switch (part.type) {
      case 'code': return <code key={i}>{part.text}</code>;
      case 'strong': return <strong key={i}>{part.text}</strong>;
      case 'em': return <em key={i}>{part.text}</em>;
      case 'link': return <a key={i} href={part.url} target="_blank" rel="noopener noreferrer">{part.text}</a>;
      case 'task': return <Link key={i} to={taskUrl(part.code)}>{part.text}</Link>;
      case 'image': return (
        <button key={i} type="button" className="md__image" onClick={() => openImage(part.url)} aria-label="Открыть картинку">
          <img src={part.url} alt="" loading="lazy" />
        </button>
      );
      default: return part.text;
    }
  });
}

export default function Markdown({ text }) {
  const blocks = useMemo(() => parseMarkdown(text), [text]);
  return (
    <div className="md">
      {blocks.map((block, i) => {
        if (block.type === 'pre') return <pre key={i}><code>{block.text}</code></pre>;
        if (block.type === 'h') return <h4 key={i}><Inline parts={block.content} /></h4>;
        if (block.type === 'p') {
          // Перенос строки остаётся там, где его поставил человек.
          return <p key={i}>{block.lines.map((line, j) => <Fragment key={j}>{j > 0 && <br />}<Inline parts={line} /></Fragment>)}</p>;
        }
        const List = block.type;
        return <List key={i} start={block.type === 'ol' ? block.start : undefined}>{block.items.map((item, j) => <li key={j}><Inline parts={item} /></li>)}</List>;
      })}
    </div>
  );
}
