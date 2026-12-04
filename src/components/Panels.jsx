import { Fragment, useEffect, useRef, useState } from 'react';
import {
  Copy,
  EllipsisVertical,
  Hand,
  MessageSquareText,
  Mic,
  MicOff,
  Pin,
  PinOff,
  Search,
  SendHorizontal,
  Shield,
  UserMinus,
  UserPlus,
  X,
} from 'lucide-react';
import { Avatar, MenuItem, Popover, Switch } from './ui';
import { formatTime, meetingLink } from '../lib/utils';
import { PAYWALL } from '../lib/pro';

export function Panel({ title, onClose, children }) {
  return (
    <aside className="panel" aria-label={title}>
      <div className="panel-head">
        <h2>{title}</h2>
        <button className="icon-btn" onClick={onClose} aria-label="Close">
          <X size={22} />
        </button>
      </div>
      {children}
    </aside>
  );
}

/* ----------------------------------------------------------------- chat */

const URL_RE = /(https?:\/\/[^\s]+)/g;
function Linkify({ text }) {
  return text.split(URL_RE).map((part, i) =>
    i % 2 ? (
      <a key={i} href={part} target="_blank" rel="noreferrer noopener">
        {part}
      </a>
    ) : (
      <Fragment key={i}>{part}</Fragment>
    ),
  );
}

export function ChatPanel({ messages, selfId, onSend, onClose, canChat, isHost, chatEnabled, onToggleChat }) {
  const [text, setText] = useState('');
  const listRef = useRef(null);
  const inputRef = useRef(null);

  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages.length]);
  useEffect(() => inputRef.current?.focus(), []);

  const send = (e) => {
    e.preventDefault();
    const t = text.trim();
    if (!t) return;
    onSend(t);
    setText('');
  };

  return (
    <Panel title="In-call messages" onClose={onClose}>
      {isHost && (
        <div className="panel-toggle">
          <span>Let participants send messages</span>
          <Switch checked={chatEnabled} onChange={onToggleChat} label="Let participants send messages" />
        </div>
      )}
      <div className="chat-note">
        <MessageSquareText size={16} />
        <span>
          Messages are visible to everyone in the call and to people who join later. They're deleted when the
          meeting room closes.
        </span>
      </div>
      <div className="chat-list" ref={listRef}>
        {messages.length === 0 && (
          <div className="chat-empty">
            <ChatArt />
            <p>No chat messages yet</p>
          </div>
        )}
        {messages.map((m, i) => {
          const prev = messages[i - 1];
          const grouped = prev && prev.from === m.from && m.ts - prev.ts < 60000;
          return (
            <div key={m.id} className={`chat-msg ${grouped ? 'grouped' : ''}`}>
              {!grouped && (
                <div className="chat-meta">
                  <strong>{m.from === selfId ? 'You' : m.name}</strong>
                  <span>{formatTime(new Date(m.ts))}</span>
                </div>
              )}
              <div className="chat-text">
                <Linkify text={m.text} />
              </div>
            </div>
          );
        })}
      </div>
      <form className="chat-input" onSubmit={send}>
        <input
          ref={inputRef}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={canChat ? 'Send a message' : 'The host turned off chat'}
          disabled={!canChat}
          maxLength={2000}
          aria-label="Send a message"
        />
        <button type="submit" className="icon-btn" disabled={!canChat || !text.trim()} aria-label="Send message">
          <SendHorizontal size={20} />
        </button>
      </form>
    </Panel>
  );
}

function ChatArt() {
  return (
    <svg viewBox="0 0 200 140" width="170" aria-hidden="true">
      <rect x="30" y="20" width="80" height="50" rx="12" fill="none" stroke="#8ab4f8" strokeWidth="2.5" />
      <path d="M50 70l-6 16 22-16" fill="none" stroke="#8ab4f8" strokeWidth="2.5" strokeLinejoin="round" />
      <rect x="90" y="56" width="80" height="46" rx="12" fill="#8ab4f8" opacity=".25" />
      <path d="M150 102l8 14-22-14" fill="#8ab4f8" opacity=".25" />
      <circle cx="56" cy="45" r="4" fill="#8ab4f8" />
      <circle cx="70" cy="45" r="4" fill="#8ab4f8" />
      <circle cx="84" cy="45" r="4" fill="#8ab4f8" />
    </svg>
  );
}

/* --------------------------------------------------------------- people */

export function PeoplePanel({ people, selfId, hostId, isHost, pinnedId, waiting, onClose, onCopy, onPin, host }) {
  const [q, setQ] = useState('');
  const [menu, setMenu] = useState(null);
  const filtered = people.filter((p) => p.name.toLowerCase().includes(q.trim().toLowerCase()));
  const hands = people.filter((p) => p.hand).sort((a, b) => (a.handAt || 0) - (b.handAt || 0));

  return (
    <Panel title="People" onClose={onClose}>
      <button className="add-people" onClick={onCopy}>
        <UserPlus size={20} /> Add people
      </button>
      <label className="search">
        <Search size={18} />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search for people" />
      </label>

      <div className="people-scroll">
        {isHost && waiting.length > 0 && (
          <section className="people-group">
            <h3>Waiting to join · {waiting.length}</h3>
            {waiting.map((w) => (
              <div key={w.id} className="person">
                <Avatar name={w.name} src={w.avatar} size={36} />
                <div className="person-name">{w.name}</div>
                <button className="btn-text sm" onClick={() => host.admit(w.id, false)}>
                  Deny
                </button>
                <button className="btn-text sm" onClick={() => host.admit(w.id, true)}>
                  Admit
                </button>
              </div>
            ))}
            {waiting.length > 1 && (
              <button className="btn-text sm block" onClick={() => waiting.forEach((w) => host.admit(w.id, true))}>
                Admit all
              </button>
            )}
          </section>
        )}

        {hands.length > 0 && (
          <section className="people-group">
            <h3>
              Raised hands · {hands.length}
              {isHost && (
                <button className="btn-text sm" onClick={host.lowerHands}>
                  Lower all
                </button>
              )}
            </h3>
            {hands.map((p) => (
              <div key={p.id} className="person">
                <span className="hand-icon">
                  <Hand size={18} />
                </span>
                <div className="person-name">{p.id === selfId ? `${p.name} (You)` : p.name}</div>
              </div>
            ))}
          </section>
        )}

        <section className="people-group">
          <h3>In the meeting · {people.length}</h3>
          {filtered.map((p) => (
            <div key={p.id} className="person">
              <Avatar name={p.name} src={p.avatar} size={36} />
              <div className="person-name">
                {p.name}
                {p.id === selfId && ' (You)'}
                {p.id === hostId && <small>Meeting host</small>}
              </div>
              <span className={`person-mic ${p.audio ? (p.speaking ? 'talking' : '') : 'off'}`}>
                {p.audio ? <Mic size={18} /> : <MicOff size={18} />}
              </span>
              <div className="pill-wrap">
                <button className="icon-btn" aria-label={`More actions for ${p.name}`} onClick={() => setMenu(menu === p.id ? null : p.id)}>
                  <EllipsisVertical size={20} />
                </button>
                <Popover open={menu === p.id} onClose={() => setMenu(null)} placement="bottom-end">
                  <MenuItem
                    icon={pinnedId === p.id ? PinOff : Pin}
                    onClick={() => {
                      onPin(p.id);
                      setMenu(null);
                    }}
                  >
                    {pinnedId === p.id ? 'Unpin' : 'Pin to the screen'}
                  </MenuItem>
                  {isHost && p.id !== selfId && (
                    <>
                      <MenuItem
                        icon={MicOff}
                        disabled={!p.audio}
                        onClick={() => {
                          host.mute(p.id);
                          setMenu(null);
                        }}
                      >
                        Mute
                      </MenuItem>
                      <MenuItem
                        icon={Shield}
                        onClick={() => {
                          host.transfer(p.id);
                          setMenu(null);
                        }}
                      >
                        Make host
                      </MenuItem>
                      <MenuItem
                        icon={UserMinus}
                        danger
                        onClick={() => {
                          host.remove(p.id);
                          setMenu(null);
                        }}
                      >
                        Remove from the call
                      </MenuItem>
                    </>
                  )}
                </Popover>
              </div>
            </div>
          ))}
        </section>
      </div>
    </Panel>
  );
}

/* ----------------------------------------------------------------- info */

export function InfoPanel({ code, onClose, onCopy, createdAt }) {
  return (
    <Panel title="Meeting details" onClose={onClose}>
      <div className="info-body">
        <h3>Joining info</h3>
        <p className="info-link">{meetingLink(code)}</p>
        <button className="btn-text with-icon" onClick={onCopy}>
          <Copy size={18} /> Copy joining info
        </button>
        <hr />
        <h3>Meeting code</h3>
        <p className="info-code">{code}</p>
        {createdAt && <p className="muted small">Room open since {formatTime(new Date(createdAt))}</p>}
        <hr />
        <h3>Duration</h3>
        <p className="muted small">
          No time limit. This meeting stays open for as long as at least one person is in it.
        </p>
      </div>
    </Panel>
  );
}

/* ---------------------------------------------------------------- host */

export function HostPanel({ settings, onChange, onClose, onEnd }) {
  const row = (key, title, sub) => (
    <div className="host-row" key={key}>
      <div>
        <strong>{title}</strong>
        {sub && <small>{sub}</small>}
      </div>
      <Switch checked={settings[key] !== false} onChange={(v) => onChange({ [key]: v })} label={title} />
    </div>
  );
  return (
    <Panel title="Host controls" onClose={onClose}>
      <div className="host-body">
        <p className="muted small">Use these settings to keep control of the meeting. Only hosts have access to these controls.</p>
        <h3>Meeting moderation</h3>
        {row('quickAccess', 'Quick access', settings.quickAccess ? 'Anyone with the link can join without asking' : 'People must ask to join and be admitted')}
        <h3>Let everyone</h3>
        {row('screenshare', 'Share their screen')}
        {row('chat', 'Send chat messages')}
        {row('reactions', 'Send reactions')}
        {row('mic', 'Turn on their microphone')}
        {row('video', 'Turn on their video')}
        {row('whiteboard', 'Open and draw on the whiteboard', PAYWALL ? 'A Pro member opens it; this lets everyone draw' : undefined)}
        {row('notes', 'Turn AI notes on or off', PAYWALL ? 'Starting notes needs a Pro member' : undefined)}
        <hr />
        <button className="btn-danger" onClick={onEnd}>
          End meeting for everyone
        </button>
      </div>
    </Panel>
  );
}
