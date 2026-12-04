import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, Check, Copy, Download, FileText, RefreshCw, Sparkles } from 'lucide-react';
import { Panel } from './Panels';
import { ProBadge } from './Pro';
import { copyText, formatTime } from '../lib/utils';

/** The summary as Markdown, for copying or saving. */
export function notesMarkdown(summary, lines, code) {
  const out = [`# ${summary?.title || 'Meeting notes'}`, '', `Openroom meeting ${code}`];
  if (summary) {
    out.push('', summary.summary);
    const list = (title, items) => items?.length && out.push('', `## ${title}`, '', ...items.map((i) => `- ${i}`));
    list('Key points', summary.key_points);
    list('Decisions', summary.decisions);
    list(
      'Action items',
      summary.action_items?.map((a) => `[ ] ${a.task}${a.owner ? ` (${a.owner})` : ''}${a.due ? `, due ${a.due}` : ''}`),
    );
    list('Open questions', summary.open_questions);
  }
  if (lines?.length) {
    out.push('', '## Transcript', '');
    for (const l of lines) out.push(`**${l.name}** (${formatTime(new Date(l.ts))}): ${l.text}  `);
  }
  return out.join('\n') + '\n';
}

function Section({ title, items, render = (x) => x }) {
  if (!items?.length) return null;
  return (
    <section className="notes-sec">
      <h3>{title}</h3>
      <ul>
        {items.map((x, i) => (
          <li key={i}>{render(x)}</li>
        ))}
      </ul>
    </section>
  );
}

export default function NotesPanel({
  code,
  notes,
  lines,
  summary,
  selfId,
  selfPro,
  canToggle,
  supported,
  micOn,
  writing,
  error,
  onToggle,
  onWrite,
  onLoad,
  onClose,
  onPro,
}) {
  const [tab, setTab] = useState(summary ? 'summary' : 'transcript');
  const [copied, setCopied] = useState(false);
  const listRef = useRef(null);

  useEffect(() => {
    onLoad();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (summary) setTab('summary');
  }, [summary]);
  // Keep the transcript scrolled to the newest line, unless you scrolled up to read.
  useEffect(() => {
    const el = listRef.current;
    if (el && tab === 'transcript' && el.scrollHeight - el.scrollTop - el.clientHeight < 160) el.scrollTop = el.scrollHeight;
  }, [lines.length, tab]);
  useEffect(() => {
    if (tab === 'summary' && listRef.current) listRef.current.scrollTop = 0;
  }, [tab, summary]);

  const on = !!notes?.on;
  const start = () => (selfPro ? onToggle(true) : onPro('Turning on AI notes is part of Openroom Pro.'));
  const write = () => (selfPro ? onWrite() : onPro('Writing a summary with AI is part of Openroom Pro.'));
  const copy = async () => {
    await copyText(notesMarkdown(summary, null, code));
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };
  const download = () => {
    const blob = new Blob([notesMarkdown(summary, lines, code)], { type: 'text/markdown' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `openroom-notes-${code}.md`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  };

  return (
    <Panel title="AI notes" onClose={onClose}>
      <div className={`notes-status ${on ? 'on' : ''}`}>
        {on ? (
          <>
            <span className="notes-live" aria-hidden="true" />
            <div>
              <strong>Taking notes</strong>
              <small>
                Since {formatTime(new Date(notes.since))}, turned on by {notes.by === selfId ? 'you' : notes.name}
              </small>
            </div>
            {canToggle && (
              <button className="notes-ghost" onClick={() => onToggle(false)}>
                Stop
              </button>
            )}
          </>
        ) : (
          <>
            <Sparkles size={20} className="notes-spark" />
            <div>
              <strong>Let AI take the notes</strong>
              <small>What people say is transcribed live. Google Gemini then writes a summary with decisions and action items.</small>
            </div>
          </>
        )}
      </div>
      {!on && (
        <button className="notes-primary wide" onClick={start} disabled={!canToggle}>
          {canToggle ? 'Start taking notes' : 'The host turned off AI notes'}
          {!selfPro && canToggle && <ProBadge />}
        </button>
      )}
      {on && !supported && (
        <p className="notes-warn">
          <AlertTriangle size={16} /> This browser can't transcribe speech, so what you say won't be in the notes. Use
          Chrome or Edge.
        </p>
      )}
      {on && supported && !micOn && <p className="notes-hint">Your microphone is off, so nothing from you is being transcribed.</p>}

      <div className="notes-tabs" role="tablist">
        <button role="tab" aria-selected={tab === 'summary'} className={tab === 'summary' ? 'on' : ''} onClick={() => setTab('summary')}>
          Summary
        </button>
        <button role="tab" aria-selected={tab === 'transcript'} className={tab === 'transcript' ? 'on' : ''} onClick={() => setTab('transcript')}>
          Transcript {lines.length > 0 && <em>{lines.length}</em>}
        </button>
      </div>

      <div className="notes-body" ref={listRef}>
        {tab === 'summary' ? (
          <>
            {writing && (
              <div className="notes-writing">
                <span className="notes-dots" aria-hidden="true">
                  <i />
                  <i />
                  <i />
                </span>
                Gemini is reading the transcript and writing the notes. This takes up to a minute.
              </div>
            )}
            {error && !writing && (
              <p className="notes-warn">
                <AlertTriangle size={16} /> {error}
              </p>
            )}
            {summary ? (
              <article className="notes-summary">
                <h2>{summary.title}</h2>
                <p className="notes-meta">
                  Written at {formatTime(new Date(summary.at))} from {summary.lines} transcript lines
                </p>
                <p>{summary.summary}</p>
                <Section title="Key points" items={summary.key_points} />
                <Section title="Decisions" items={summary.decisions} />
                <Section
                  title="Action items"
                  items={summary.action_items}
                  render={(a) => (
                    <span className="notes-action">
                      <span>{a.task}</span>
                      {(a.owner || a.due) && <small>{[a.owner, a.due && `due ${a.due}`].filter(Boolean).join(', ')}</small>}
                    </span>
                  )}
                />
                <Section title="Open questions" items={summary.open_questions} />
              </article>
            ) : (
              !writing && (
                <div className="notes-empty">
                  <FileText size={28} />
                  <p>{lines.length ? 'The transcript is ready to be summarized.' : 'No summary yet. Turn on notes and talk for a few minutes.'}</p>
                </div>
              )
            )}
          </>
        ) : lines.length ? (
          <ol className="notes-lines">
            {lines.map((l, i) => {
              const grouped = lines[i - 1]?.from === l.from && l.ts - lines[i - 1].ts < 120_000;
              return (
                <li key={l.id} className={grouped ? 'grouped' : ''}>
                  {!grouped && (
                    <div className="notes-who">
                      <strong>{l.from === selfId ? 'You' : l.name}</strong>
                      <span>{formatTime(new Date(l.ts))}</span>
                    </div>
                  )}
                  <p>{l.text}</p>
                </li>
              );
            })}
          </ol>
        ) : (
          <div className="notes-empty">
            <FileText size={28} />
            <p>{on ? 'Listening. Lines appear here as people speak.' : 'The transcript appears here once notes are on.'}</p>
          </div>
        )}
      </div>

      <div className="notes-foot">
        {summary && (
          <div className="notes-row">
            <button className="notes-ghost" onClick={copy}>
              {copied ? <Check size={16} /> : <Copy size={16} />} {copied ? 'Copied' : 'Copy'}
            </button>
            <button className="notes-ghost" onClick={download}>
              <Download size={16} /> Download
            </button>
          </div>
        )}
        <button className="notes-primary" onClick={write} disabled={writing || !lines.length}>
          {summary ? <RefreshCw size={16} /> : <Sparkles size={16} />}
          {writing ? 'Writing…' : summary ? 'Update summary' : 'Write summary'}
          {!selfPro && <ProBadge />}
        </button>
        <small className="notes-fine">
          Each person's browser transcribes their own voice. Transcripts are sent to Google Gemini to write the summary, and
          are deleted when the meeting room closes.
        </small>
      </div>
    </Panel>
  );
}
