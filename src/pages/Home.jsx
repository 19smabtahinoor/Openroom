import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  CircleHelp,
  Clock,
  Copy,
  History,
  LogOut,
  UserRound,
  Infinity as InfinityIcon,
  Keyboard,
  Link,
  Plus,
  Settings,
  Trash2,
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

const DAY = 86400000;
const startOfDay = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const startOfWeek = (d) => new Date(startOfDay(d).getTime() - d.getDay() * DAY);
const sameDay = (a, b) => startOfDay(a).getTime() === startOfDay(b).getTime();
const toDateInput = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export default function Home() {
  const navigate = useNavigate();
  const auth = useAuthUser();
  const [acctOpen, setAcctOpen] = useState(false);
  const now = useClock(10000);
  const { toasts, push, dismiss } = useToasts();
  const [code, setCode] = useState('');
  const [newOpen, setNewOpen] = useState(false);
  const [newOpen2, setNewOpen2] = useState(false);
  const [laterCode, setLaterCode] = useState(null);
  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [nameOpen, setNameOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [name, setName] = useState(getStoredName());
  const [tab, setTab] = useState('meetings');
  const [day, setDay] = useState(() => startOfDay(new Date()));
  const [weekStart, setWeekStart] = useState(() => startOfWeek(new Date()));
  const [schedule, setSchedule] = useState(() => readJSON('openroom.schedule', []));
  const recent = useMemo(() => readJSON('openroom.recent', []), []);
  const dateRef = useRef(null);

  useEffect(() => {
    document.title = 'Openroom';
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
    setNewOpen2(false);
    setLaterCode(generateCode());
  };
  const openSchedule = () => {
    setNewOpen(false);
    setNewOpen2(false);
    setScheduleOpen(true);
  };

  const saveSchedule = (list) => {
    setSchedule(list);
    writeJSON('openroom.schedule', list);
  };

  const days = Array.from({ length: 7 }, (_, i) => new Date(weekStart.getTime() + i * DAY));
  const todays = schedule
    .filter((m) => sameDay(new Date(m.start), day))
    .sort((a, b) => new Date(a.start) - new Date(b.start));
  const isToday = sameDay(day, now);

  const copy = async (c) => {
    await copyText(meetingLink(c));
    push('Meeting link copied');
  };

  const NewMenu = ({ open, setOpen }) => (
    <Popover open={open} onClose={() => setOpen(false)} placement="bottom" className="new-menu">
      <MenuItem icon={Link} onClick={later}>
        Create a meeting for later
      </MenuItem>
      <MenuItem icon={Plus} onClick={instant}>
        Start an instant meeting
      </MenuItem>
      <MenuItem icon={CalendarDays} onClick={openSchedule}>
        Schedule a meeting
      </MenuItem>
    </Popover>
  );

  return (
    <div className="home">
      <header className="home-top">
        <Logo size={38} />
        <form className="join-box" onSubmit={join}>
          <Keyboard size={22} className="join-icon" />
          <input
            value={code}
            onChange={(e) => setCode(e.target.value)}
            placeholder="Enter a code or link"
            aria-label="Enter a code or link"
          />
          <button type="submit" className="join-btn" disabled={!code.trim()}>
            Join
          </button>
        </form>
        <div className="pill-wrap">
          <button className="new-btn" onClick={() => setNewOpen((o) => !o)}>
            <Video size={20} /> New
          </button>
          <NewMenu open={newOpen} setOpen={setNewOpen} />
        </div>
        <div className="home-top-right">
          <span className="home-clock">
            {formatTime(now)} • {now.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' })}
          </span>
          <button className="icon-btn" aria-label="Help" onClick={() => setHelpOpen(true)}>
            <CircleHelp size={22} />
          </button>
          {!auth.isSignedIn && (
            <button className="icon-btn" aria-label="Your name" title="Change your display name" onClick={() => setNameOpen(true)}>
              <Settings size={22} />
            </button>
          )}
          {auth.isSignedIn ? (
            <div className="pill-wrap">
              <button className="avatar-btn" onClick={() => setAcctOpen((o) => !o)} aria-label="Your account">
                <Avatar name={auth.user.name} src={auth.user.imageUrl} size={34} />
              </button>
              <Popover open={acctOpen} onClose={() => setAcctOpen(false)} placement="bottom-end" className="account-menu">
                <div className="account-head">
                  <Avatar name={auth.user.name} src={auth.user.imageUrl} size={56} />
                  <strong>Hi, {auth.user.name.split(' ')[0]}!</strong>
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
            <button className="signin-btn" onClick={auth.signInWithGoogle}>
              <GoogleIcon /> Sign in
            </button>
          ) : (
            <button className="avatar-btn" onClick={() => setNameOpen(true)} aria-label="Your name">
              <Avatar name={name || 'Guest'} size={34} />
            </button>
          )}
        </div>
      </header>

      <div className="home-body">
        <nav className="home-rail">
          <button className={tab === 'meetings' ? 'active' : ''} onClick={() => setTab('meetings')}>
            <span className="rail-icon">
              <CalendarDays size={22} />
            </span>
            Meetings
          </button>
          <button className={tab === 'recent' ? 'active' : ''} onClick={() => setTab('recent')}>
            <span className="rail-icon">
              <History size={22} />
            </span>
            Recent
          </button>
        </nav>

        <main className="home-main">
          {tab === 'meetings' ? (
            <>
              <div className="day-row">
                <div className="day-title">
                  <h1>{day.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' })}</h1>
                  <button className="icon-btn" aria-label="Pick a date" onClick={() => dateRef.current?.showPicker?.()}>
                    <CalendarDays size={22} />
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
                <div className="week">
                  <button className="icon-btn" aria-label="Previous week" onClick={() => setWeekStart(new Date(weekStart.getTime() - 7 * DAY))}>
                    <ChevronLeft size={22} />
                  </button>
                  {days.map((d) => (
                    <button
                      key={d.toISOString()}
                      className={`week-day ${sameDay(d, day) ? 'selected' : ''} ${sameDay(d, now) ? 'today' : ''}`}
                      onClick={() => setDay(d)}
                    >
                      <small>{d.toLocaleDateString([], { weekday: 'short' }).toUpperCase()}</small>
                      <span>{d.getDate()}</span>
                      {schedule.some((m) => sameDay(new Date(m.start), d)) && <i className="dot" />}
                    </button>
                  ))}
                  <button className="icon-btn" aria-label="Next week" onClick={() => setWeekStart(new Date(weekStart.getTime() + 7 * DAY))}>
                    <ChevronRight size={22} />
                  </button>
                </div>
              </div>

              <div className="banner">
                <span className="banner-icon">
                  <InfinityIcon size={22} />
                </span>
                <div>
                  <strong>No time limits, ever</strong>
                  <span>Openroom meetings run as long as you like, whether that's two people or a whole group, all day.</span>
                </div>
                <button className="btn-text" onClick={instant}>
                  Start now
                </button>
              </div>

              {todays.length ? (
                <ul className="meeting-list">
                  {todays.map((m) => {
                    const s = new Date(m.start);
                    const e = new Date(m.end);
                    const live = now >= s && now <= e;
                    return (
                      <li key={m.id} className="meeting-card">
                        <div className="meeting-time">
                          <Clock size={18} />
                          {formatTime(s)} – {formatTime(e)}
                          {live && <span className="live">Now</span>}
                        </div>
                        <div className="meeting-info">
                          <strong>{m.title}</strong>
                          <span>{meetingLink(m.code).replace(/^https?:\/\//, '')}</span>
                        </div>
                        <div className="meeting-actions">
                          <button className="icon-btn" aria-label="Copy link" onClick={() => copy(m.code)}>
                            <Copy size={20} />
                          </button>
                          <button
                            className="icon-btn"
                            aria-label="Delete meeting"
                            onClick={() => saveSchedule(schedule.filter((x) => x.id !== m.id))}
                          >
                            <Trash2 size={20} />
                          </button>
                          <button className="btn-primary sm" onClick={() => navigate(`/${m.code}`)}>
                            Join
                          </button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <div className="empty">
                  <EmptyArt />
                  <h2>{isToday ? 'No meetings scheduled for today' : 'No meetings scheduled'}</h2>
                  <p>Schedule a meeting or enjoy the free time</p>
                  <div className="pill-wrap">
                    <button className="new-btn big" onClick={() => setNewOpen2((o) => !o)}>
                      <Video size={20} /> New
                    </button>
                    <NewMenu open={newOpen2} setOpen={setNewOpen2} />
                  </div>
                </div>
              )}
            </>
          ) : (
            <section className="recent">
              <h1>Recent meetings</h1>
              {recent.length ? (
                <ul className="meeting-list">
                  {recent.map((r) => (
                    <li key={r.code} className="meeting-card">
                      <div className="meeting-time">
                        <History size={18} />
                        {new Date(r.at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}
                      </div>
                      <div className="meeting-info">
                        <strong>{r.code}</strong>
                        <span>{meetingLink(r.code).replace(/^https?:\/\//, '')}</span>
                      </div>
                      <div className="meeting-actions">
                        <button className="icon-btn" aria-label="Copy link" onClick={() => copy(r.code)}>
                          <Copy size={20} />
                        </button>
                        <button className="btn-primary sm" onClick={() => navigate(`/${r.code}`)}>
                          Rejoin
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              ) : (
                <div className="empty">
                  <EmptyArt />
                  <h2>No recent meetings</h2>
                  <p>Meetings you join will show up here</p>
                </div>
              )}
            </section>
          )}
        </main>
      </div>

      <Dialog open={!!laterCode} onClose={() => setLaterCode(null)} title="Here's your joining info">
        <p className="muted">Send this link to people you want to meet with. Save it so you can use it later too.</p>
        <div className="copy-row">
          <span>{laterCode && meetingLink(laterCode).replace(/^https?:\/\//, '')}</span>
          <button className="icon-btn" aria-label="Copy link" onClick={() => copy(laterCode)}>
            <Copy size={20} />
          </button>
        </div>
        <div className="dialog-actions">
          <button className="btn-text" onClick={() => navigate(`/${laterCode}`)}>
            Join now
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

      <Dialog open={helpOpen} onClose={() => setHelpOpen(false)} title="Keyboard shortcuts">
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
    onSave({ id: crypto.randomUUID(), title: title.trim() || 'Openroom meeting', code: generateCode(), start: s.toISOString(), end: e.toISOString() });
  };

  return (
    <Dialog open={open} onClose={onClose} title="Schedule a meeting">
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
        <p className="muted small">The end time is just for your calendar. The meeting itself never cuts off.</p>
        <div className="dialog-actions">
          <button type="button" className="btn-text" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn-primary sm">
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
    <Dialog open={open} onClose={onClose} title="Your name">
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          if (value.trim()) onSave(value.trim());
        }}
      >
        <p className="muted">This is how other people will see you in meetings.</p>
        <label className="field">
          <span>Name</span>
          <input value={value} onChange={(e) => setValue(e.target.value)} maxLength={60} autoFocus />
        </label>
        <div className="dialog-actions">
          <button type="button" className="btn-text" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn-primary sm" disabled={!value.trim()}>
            Save
          </button>
        </div>
      </form>
    </Dialog>
  );
}

function EmptyArt() {
  return (
    <svg className="empty-art" viewBox="0 0 320 180" aria-hidden="true">
      <path d="M40 160h240" stroke="#202124" strokeWidth="2" strokeLinecap="round" />
      <path d="M60 160c0-30 14-52 34-52s28 20 28 52z" fill="#c9dcff" stroke="#202124" strokeWidth="2" />
      <rect x="132" y="112" width="44" height="40" rx="10" fill="url(#cup)" stroke="#202124" strokeWidth="2" />
      <path d="M176 122c12 0 12 20 0 20" fill="none" stroke="#202124" strokeWidth="2" />
      <path d="M146 104c-8-10 8-16 0-28M160 104c-8-10 8-16 0-28" fill="none" stroke="#202124" strokeWidth="2" strokeLinecap="round" />
      <path d="M196 160l18-74h70l-18 74z" fill="#fff" stroke="#202124" strokeWidth="2" />
      <rect x="220" y="104" width="34" height="24" rx="6" fill="#18b29a" opacity=".85" />
      <path d="M254 110l10-6v24l-10-6z" fill="#4f8cff" />
      <circle cx="268" cy="40" r="10" fill="#ffcf3d" />
      <path d="M96 60c20-30 50-30 66-10s40 10 52-12" fill="none" stroke="#202124" strokeWidth="2" strokeLinecap="round" />
      <defs>
        <linearGradient id="cup" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#ffe066" />
          <stop offset="1" stopColor="#ff9ec7" />
        </linearGradient>
      </defs>
    </svg>
  );
}
