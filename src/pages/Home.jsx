import { useEffect, useMemo, useRef, useState } from 'react';
import { Link as RouterLink, useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  AudioLines,
  CalendarDays,
  CalendarPlus,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleHelp,
  Copy,
  History,
  Link,
  LogOut,
  Mic,
  MonitorUp,
  Plus,
  ShieldCheck,
  Trash2,
  UserRound,
  Video,
} from 'lucide-react';
import { Avatar, Dialog, Logo, MenuItem, Popover, Toasts, useToasts } from '../components/ui';
import { useClock } from '../hooks/misc';
import {
  copyText,
  formatTime,
  generateCode,
  getStoredName,
  meetingLink,
  parseCode,
  readJSON,
  setStoredName,
  writeJSON,
} from '../lib/utils';
import { useAuthUser } from '../lib/auth';
import { GoogleIcon } from '../components/GoogleIcon';
import '@fontsource-variable/bricolage-grotesque';

const DAY = 86400000;
const startOfDay = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const startOfWeek = (d) => new Date(startOfDay(d).getTime() - d.getDay() * DAY);
const sameDay = (a, b) => startOfDay(a).getTime() === startOfDay(b).getTime();
const toDateInput = (d) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const shortLink = (code) => meetingLink(code).replace(/^https?:\/\//, '');

export default function Home() {
  const navigate = useNavigate();
  const auth = useAuthUser();
  const now = useClock(1000);
  const { toasts, push, dismiss } = useToasts();
  const [code, setCode] = useState('');
  const [newOpen, setNewOpen] = useState(false);
  const [acctOpen, setAcctOpen] = useState(false);
  const [laterCode, setLaterCode] = useState(null);
  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [nameOpen, setNameOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [name, setName] = useState(getStoredName());
  const [day, setDay] = useState(() => startOfDay(new Date()));
  const [weekStart, setWeekStart] = useState(() => startOfWeek(new Date()));
  const [schedule, setSchedule] = useState(() => readJSON('openroom.schedule', []));
  const recent = useMemo(() => readJSON('openroom.recent', []).slice(0, 6), []);
  const dateRef = useRef(null);

  useEffect(() => {
    document.title = 'Openroom: meetings without time limits';
    document.documentElement.classList.add('theme-dark');
    return () => document.documentElement.classList.remove('theme-dark');
  }, []);

  const parsed = parseCode(code);
  const join = (e) => {
    e?.preventDefault();
    if (parsed) navigate(`/${parsed}`);
    else push({ text: 'Check your meeting code. Codes look like abc-defg-hij.' });
  };
  const instant = () => navigate(`/${generateCode()}`);
  const later = () => {
    setNewOpen(false);
    setLaterCode(generateCode());
  };
  const openSchedule = () => {
    setNewOpen(false);
    setScheduleOpen(true);
  };
  const saveSchedule = (list) => {
    setSchedule(list);
    writeJSON('openroom.schedule', list);
  };
  const copy = async (c) => {
    await copyText(meetingLink(c));
    push('Meeting link copied');
  };

  const days = Array.from({ length: 7 }, (_, i) => new Date(weekStart.getTime() + i * DAY));
  const dayMeetings = schedule
    .filter((m) => sameDay(new Date(m.start), day))
    .sort((a, b) => new Date(a.start) - new Date(b.start));
  const greetingName = auth.user?.name?.split(' ')[0] || name.split(' ')[0];
  const hour = now.getHours();
  const greeting = hour < 5 ? 'Up late' : hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';

  return (
    <div className="hx">
      <div className="hx-glow" aria-hidden="true" />

      <header className="hx-nav">
        <Logo size={34} dark />
        <div className="hx-nav-right">
          <span className="hx-clock">
            {formatTime(now)} <i /> {now.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' })}
          </span>
          <button className="hx-icon" aria-label="Keyboard shortcuts" title="Keyboard shortcuts" onClick={() => setHelpOpen(true)}>
            <CircleHelp size={20} />
          </button>
          {auth.isSignedIn ? (
            <div className="pill-wrap">
              <button className="hx-avatar" onClick={() => setAcctOpen((o) => !o)} aria-label="Your account">
                <Avatar name={auth.user.name} src={auth.user.imageUrl} size={34} />
              </button>
              <Popover open={acctOpen} onClose={() => setAcctOpen(false)} placement="bottom-end" className="dark hx-account">
                <div className="hx-account-head">
                  <Avatar name={auth.user.name} src={auth.user.imageUrl} size={52} />
                  <strong>{auth.user.name}</strong>
                  <span>{auth.user.email}</span>
                </div>
                <MenuItem icon={UserRound} onClick={() => (setAcctOpen(false), auth.openProfile())}>
                  Manage account
                </MenuItem>
                <MenuItem icon={LogOut} onClick={() => (setAcctOpen(false), auth.signOut())}>
                  Sign out
                </MenuItem>
              </Popover>
            </div>
          ) : auth.enabled ? (
            <button className="hx-signin" onClick={auth.signInWithGoogle}>
              <GoogleIcon size={18} /> Sign in
            </button>
          ) : (
            <button className="hx-avatar" onClick={() => setNameOpen(true)} aria-label="Your name" title="Change your display name">
              <Avatar name={name || 'Guest'} size={34} />
            </button>
          )}
        </div>
      </header>

      <main className="hx-main">
        <section className="hx-hero">
          <div className="hx-copy">
            <span className="hx-chip">
              <i /> No time limits · free forever
            </span>
            <h1>
              Meetings that end
              <br />
              <em>when you do.</em>
            </h1>
            <p className="hx-lede">
              {greetingName ? `${greeting}, ${greetingName}. ` : ''}
              Video calls right in your browser, with no downloads and no 60-minute cutoff. Talk for as long as you need.
            </p>

            <div className="hx-actions">
              <div className="hx-split pill-wrap">
                <button className="hx-primary" onClick={instant}>
                  <Video size={20} /> Start a meeting
                </button>
                <button className="hx-primary-more" onClick={() => setNewOpen((o) => !o)} aria-label="More ways to start">
                  <ChevronDown size={20} />
                </button>
                <Popover open={newOpen} onClose={() => setNewOpen(false)} placement="bottom" className="dark hx-newmenu">
                  <MenuItem icon={Plus} onClick={instant}>
                    Start an instant meeting
                  </MenuItem>
                  <MenuItem icon={Link} onClick={later}>
                    Create a link for later
                  </MenuItem>
                  <MenuItem icon={CalendarPlus} onClick={openSchedule}>
                    Schedule a meeting
                  </MenuItem>
                </Popover>
              </div>

              <form className="hx-join" onSubmit={join}>
                <input
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  placeholder="Enter a code or link"
                  aria-label="Enter a code or link"
                />
                <button type="submit" disabled={!code.trim()} aria-label="Join meeting">
                  Join <ArrowRight size={16} />
                </button>
              </form>
            </div>

            <ul className="hx-points">
              <li>
                <ShieldCheck size={16} /> Peer-to-peer video
              </li>
              <li>
                <AudioLines size={16} /> Noise cancellation
              </li>
              <li>
                <MonitorUp size={16} /> Screen sharing &amp; chat
              </li>
            </ul>
          </div>

          <RoomPreview now={now} />
        </section>

        <section className="hx-grid">
          <div className="hx-card">
            <div className="hx-card-head">
              <div className="hx-card-title">
                <CalendarDays size={18} />
                <h2>{sameDay(day, now) ? 'Today' : day.toLocaleDateString([], { weekday: 'long' })}</h2>
                <span>{day.toLocaleDateString([], { month: 'long', day: 'numeric' })}</span>
                <button className="hx-icon sm" aria-label="Pick a date" onClick={() => dateRef.current?.showPicker?.()}>
                  <ChevronDown size={16} />
                </button>
                <input
                  ref={dateRef}
                  type="date"
                  className="hidden-date"
                  value={toDateInput(day)}
                  onChange={(e) => {
                    if (!e.target.value) return;
                    const [y, m, d] = e.target.value.split('-').map(Number);
                    const nd = new Date(y, m - 1, d);
                    setDay(nd);
                    setWeekStart(startOfWeek(nd));
                  }}
                />
              </div>
              <button className="hx-ghost" onClick={openSchedule}>
                <Plus size={16} /> Schedule
              </button>
            </div>

            <div className="hx-week">
              <button className="hx-icon sm" aria-label="Previous week" onClick={() => setWeekStart(new Date(weekStart.getTime() - 7 * DAY))}>
                <ChevronLeft size={18} />
              </button>
              {days.map((d) => (
                <button
                  key={d.toISOString()}
                  className={`hx-day ${sameDay(d, day) ? 'on' : ''} ${sameDay(d, now) ? 'today' : ''}`}
                  onClick={() => setDay(d)}
                >
                  <small>{d.toLocaleDateString([], { weekday: 'narrow' })}</small>
                  <span>{d.getDate()}</span>
                  {schedule.some((m) => sameDay(new Date(m.start), d)) && <i />}
                </button>
              ))}
              <button className="hx-icon sm" aria-label="Next week" onClick={() => setWeekStart(new Date(weekStart.getTime() + 7 * DAY))}>
                <ChevronRight size={18} />
              </button>
            </div>

            {dayMeetings.length ? (
              <ul className="hx-list">
                {dayMeetings.map((m) => {
                  const s = new Date(m.start);
                  const e = new Date(m.end);
                  const live = now >= s && now <= e;
                  return (
                    <li key={m.id} className="hx-item">
                      <div className="hx-time">
                        <strong>{formatTime(s)}</strong>
                        <span>{formatTime(e)}</span>
                      </div>
                      <div className="hx-item-main">
                        <strong>
                          {m.title} {live && <em className="hx-live">Live</em>}
                        </strong>
                        <span>{shortLink(m.code)}</span>
                      </div>
                      <button className="hx-icon sm" aria-label="Copy link" onClick={() => copy(m.code)}>
                        <Copy size={16} />
                      </button>
                      <button className="hx-icon sm" aria-label="Delete meeting" onClick={() => saveSchedule(schedule.filter((x) => x.id !== m.id))}>
                        <Trash2 size={16} />
                      </button>
                      <button className="hx-join-sm" onClick={() => navigate(`/${m.code}`)}>
                        Join
                      </button>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <div className="hx-empty">
                <CalendarDays size={26} />
                <strong>Nothing scheduled</strong>
                <span>Enjoy the free time, or plan a call ahead.</span>
              </div>
            )}
          </div>

          <div className="hx-card">
            <div className="hx-card-head">
              <div className="hx-card-title">
                <History size={18} />
                <h2>Recent rooms</h2>
              </div>
            </div>
            {recent.length ? (
              <ul className="hx-list">
                {recent.map((r) => (
                  <li key={r.code} className="hx-item">
                    <span className="hx-room-dot" style={{ '--h': [...r.code].reduce((a, c) => a + c.charCodeAt(0), 0) % 360 }} />
                    <div className="hx-item-main">
                      <strong>{r.code}</strong>
                      <span>{new Date(r.at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}</span>
                    </div>
                    <button className="hx-icon sm" aria-label="Copy link" onClick={() => copy(r.code)}>
                      <Copy size={16} />
                    </button>
                    <button className="hx-join-sm" onClick={() => navigate(`/${r.code}`)}>
                      Rejoin
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <div className="hx-empty">
                <History size={26} />
                <strong>No rooms yet</strong>
                <span>Meetings you join will show up here.</span>
              </div>
            )}
          </div>
        </section>
      </main>

      <footer className="hx-foot">
        <Logo size={20} dark withText={false} />
        <span>Openroom · built for long conversations</span>
        <RouterLink to="/privacy">Privacy</RouterLink>
        <RouterLink to="/terms">Terms</RouterLink>
      </footer>

      <Dialog open={!!laterCode} onClose={() => setLaterCode(null)} title="Your meeting link" dark>
        <p className="muted">Share this link with the people you want to meet. It works whenever you're ready.</p>
        <div className="copy-row dark">
          <span>{laterCode && shortLink(laterCode)}</span>
          <button className="icon-btn" aria-label="Copy link" onClick={() => copy(laterCode)}>
            <Copy size={18} />
          </button>
        </div>
        <div className="dialog-actions">
          <button className="hx-ghost" onClick={() => navigate(`/${laterCode}`)}>
            Join now <ArrowRight size={16} />
          </button>
        </div>
      </Dialog>

      <ScheduleDialog
        open={scheduleOpen}
        day={day}
        onClose={() => setScheduleOpen(false)}
        onSave={(m) => {
          saveSchedule([...schedule, m]);
          setScheduleOpen(false);
          const d = new Date(m.start);
          setDay(startOfDay(d));
          setWeekStart(startOfWeek(d));
          push('Meeting scheduled');
        }}
      />

      <NameDialog
        open={nameOpen}
        name={name}
        onClose={() => setNameOpen(false)}
        onSave={(n) => {
          setStoredName(n);
          setName(n);
          setNameOpen(false);
        }}
      />

      <Dialog open={helpOpen} onClose={() => setHelpOpen(false)} title="Keyboard shortcuts" dark>
        <ul className="shortcuts">
          <li><kbd>Ctrl</kbd> + <kbd>D</kbd> <span>Turn microphone on/off</span></li>
          <li><kbd>Ctrl</kbd> + <kbd>E</kbd> <span>Turn camera on/off</span></li>
          <li><kbd>Ctrl</kbd> + <kbd>Alt</kbd> + <kbd>H</kbd> <span>Raise / lower hand</span></li>
          <li><kbd>Ctrl</kbd> + <kbd>Alt</kbd> + <kbd>C</kbd> <span>Open chat</span></li>
          <li><kbd>Ctrl</kbd> + <kbd>Alt</kbd> + <kbd>P</kbd> <span>Show people</span></li>
          <li><kbd>Space</kbd> (hold) <span>Push to talk while muted</span></li>
        </ul>
      </Dialog>

      <Toasts toasts={toasts} dismiss={dismiss} />
    </div>
  );
}

/** Decorative live-call preview. Its timer keeps climbing to make the point: no cutoff. */
function RoomPreview({ now }) {
  const start = useRef(Date.now() - (6 * 3600 + 12 * 60 + 7) * 1000).current;
  const secs = Math.max(0, Math.floor((now.getTime() - start) / 1000));
  const hh = Math.floor(secs / 3600);
  const mm = String(Math.floor((secs % 3600) / 60)).padStart(2, '0');
  const ss = String(secs % 60).padStart(2, '0');
  const people = [
    { n: 'Nadia', h: 262 },
    { n: 'Rafi', h: 28, talking: true },
    { n: 'Tanvir', h: 168 },
    { n: 'Mim', h: 330 },
  ];
  return (
    <div className="hx-preview" aria-hidden="true">
      <div className="hx-preview-top">
        <span className="hx-rec">
          <i /> Live · {hh}:{mm}:{ss}
        </span>
        <span className="hx-preview-code">wkd-plan-room</span>
      </div>
      <div className="hx-tiles">
        {people.map((p) => (
          <div key={p.n} className={`hx-tile ${p.talking ? 'talking' : ''}`} style={{ '--h': p.h }}>
            <span className="hx-tile-face">{p.n[0]}</span>
            <span className="hx-tile-name">
              {p.talking && <AudioLines size={12} />} {p.n}
            </span>
          </div>
        ))}
      </div>
      <div className="hx-preview-bar">
        <span>
          <Mic size={15} />
        </span>
        <span>
          <Video size={15} />
        </span>
        <span>
          <MonitorUp size={15} />
        </span>
        <span className="end" />
      </div>
      <div className="hx-float hx-float-a">
        <span>🎉</span> Still going strong
      </div>
      <div className="hx-float hx-float-b">
        <ShieldCheck size={14} /> No time limit
      </div>
    </div>
  );
}

function ScheduleDialog({ open, day, onClose, onSave }) {
  const [title, setTitle] = useState('');
  const [date, setDate] = useState('');
  const [start, setStart] = useState('');
  const [end, setEnd] = useState('');
  useEffect(() => {
    if (!open) return;
    const n = new Date();
    const base = sameDay(day, n) ? n : new Date(day.getTime() + 9 * 3600000);
    const s = new Date(Math.ceil(base.getTime() / 1800000) * 1800000);
    const e = new Date(s.getTime() + 3600000);
    const hm = (d) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    setTitle('');
    setDate(toDateInput(s));
    setStart(hm(s));
    setEnd(hm(e));
  }, [open, day]);

  const submit = (ev) => {
    ev.preventDefault();
    const [y, m, d] = date.split('-').map(Number);
    const [sh, sm] = start.split(':').map(Number);
    const [eh, em] = end.split(':').map(Number);
    const s = new Date(y, m - 1, d, sh, sm);
    let e = new Date(y, m - 1, d, eh, em);
    if (e <= s) e = new Date(e.getTime() + DAY);
    onSave({
      id: crypto.randomUUID(),
      title: title.trim() || 'Openroom meeting',
      code: generateCode(),
      start: s.toISOString(),
      end: e.toISOString(),
    });
  };

  return (
    <Dialog open={open} onClose={onClose} title="Schedule a meeting" dark>
      <form className="form" onSubmit={submit}>
        <label className="field">
          <span>Title</span>
          <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Openroom meeting" autoFocus />
        </label>
        <label className="field">
          <span>Date</span>
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
        </label>
        <div className="field-pair">
          <label className="field">
            <span>Starts</span>
            <input type="time" value={start} onChange={(e) => setStart(e.target.value)} required />
          </label>
          <label className="field">
            <span>Ends</span>
            <input type="time" value={end} onChange={(e) => setEnd(e.target.value)} required />
          </label>
        </div>
        <p className="muted small">The end time is only for your calendar. The meeting itself never cuts off.</p>
        <div className="dialog-actions">
          <button type="button" className="hx-ghost" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="hx-primary sm">
            Save
          </button>
        </div>
      </form>
    </Dialog>
  );
}

export function NameDialog({ open, name, onClose, onSave }) {
  const [value, setValue] = useState(name);
  useEffect(() => {
    if (open) setValue(name);
  }, [open, name]);
  return (
    <Dialog open={open} onClose={onClose} title="Your name" dark>
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          if (value.trim()) onSave(value.trim());
        }}
      >
        <p className="muted">This is how other people see you in meetings.</p>
        <label className="field">
          <span>Name</span>
          <input value={value} onChange={(e) => setValue(e.target.value)} maxLength={60} autoFocus />
        </label>
        <div className="dialog-actions">
          <button type="button" className="hx-ghost" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="hx-primary sm" disabled={!value.trim()}>
            Save
          </button>
        </div>
      </form>
    </Dialog>
  );
}
