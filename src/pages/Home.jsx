import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AudioLines,
  CalendarDays,
  CalendarPlus,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleHelp,
  Copy,
  Keyboard,
  Link,
  LogOut,
  MonitorUp,
  PenLine,
  Plus,
  ShieldCheck,
  Sparkles,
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
import { warmSignal } from '../lib/signal';
import { GoogleIcon } from '../components/GoogleIcon';
import { SiteFooter } from '../components/SiteFooter';
import { Features, Pricing } from '../components/HomeSections';
import { ProBadge } from '../components/Pro';
import { PAYWALL, PRO_URL } from '../lib/pro';
import '@fontsource-variable/bricolage-grotesque/standard.css';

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
    warmSignal();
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
  const proUntil = auth.user?.proUntil || 0;
  const isPro = proUntil > Date.now();
  const hour = now.getHours();
  const greeting = hour < 5 ? 'Up late' : hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';

  return (
    <div className="hx">
      <div className="hx-glow" aria-hidden="true" />

      <header className="hx-nav">
        <Logo size={34} dark />
        <div className="hx-nav-right">
          <nav className="hx-navlinks" aria-label="On this page">
            <a href="#features">Features</a>
            {PAYWALL && <a href="#pricing">Pricing</a>}
          </nav>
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
                  {PAYWALL &&
                    (isPro ? (
                      <ProBadge className="hx-account-pro" />
                    ) : (
                      <a className="hx-account-upgrade" href={PRO_URL} target="_blank" rel="noreferrer">
                        <Sparkles size={14} /> Get Openroom Pro
                      </a>
                    ))}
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
            {greetingName && (
              <p className="hx-hello">
                {greeting}, {greetingName}
              </p>
            )}
            <h1>Meetings that end when you do.</h1>
            <p className="hx-lede">
              Video calls in your browser, with nothing to install and no 60-minute cutoff. Stay in the room for as long
              as the conversation needs.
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
                <Keyboard size={18} aria-hidden="true" />
                <input
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  placeholder="Enter a code or link"
                  aria-label="Enter a code or link"
                />
                <button type="submit" disabled={!code.trim()}>
                  Join
                </button>
              </form>
            </div>

            <ul className="hx-points">
              <li>
                <ShieldCheck size={16} /> Video goes straight between you, not through our servers
              </li>
              <li>
                <AudioLines size={16} /> Noise cancellation for busy rooms
              </li>
              <li>
                <MonitorUp size={16} /> Screen sharing, chat and captions
              </li>
              <li>
                <PenLine size={16} />
                <span>
                  {PAYWALL ? (
                    <>
                      Whiteboard and AI meeting notes with <a href="#pricing">Pro</a>
                    </>
                  ) : (
                    'Shared whiteboard and AI meeting notes'
                  )}
                </span>
              </li>
            </ul>

            <MeetingLedger />
          </div>

          <div className="hx-day-panel">
            <DayDial now={now} day={day} meetings={dayMeetings} onJoin={(c) => navigate(`/${c}`)} />
            <div className="hx-week" role="group" aria-label="Choose a day">
              <button className="hx-icon sm" aria-label="Previous week" onClick={() => setWeekStart(new Date(weekStart.getTime() - 7 * DAY))}>
                <ChevronLeft size={18} />
              </button>
              {days.map((d) => (
                <button
                  key={d.toISOString()}
                  className={`hx-day ${sameDay(d, day) ? 'on' : ''} ${sameDay(d, now) ? 'today' : ''}`}
                  aria-pressed={sameDay(d, day)}
                  aria-label={d.toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' })}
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
          </div>
        </section>

        <section className="hx-lower">
          <div className="hx-agenda">
            <div className="hx-sec-head">
              <h2>
                {sameDay(day, now) ? 'Today' : day.toLocaleDateString([], { weekday: 'long' })}
                <span>{day.toLocaleDateString([], { month: 'long', day: 'numeric' })}</span>
              </h2>
              <div className="hx-sec-tools">
                <button className="hx-icon sm" aria-label="Pick a date" title="Pick a date" onClick={() => dateRef.current?.showPicker?.()}>
                  <CalendarDays size={17} />
                </button>
                <input
                  ref={dateRef}
                  type="date"
                  className="hidden-date"
                  tabIndex={-1}
                  aria-hidden="true"
                  value={toDateInput(day)}
                  onChange={(e) => {
                    if (!e.target.value) return;
                    const [y, m, d] = e.target.value.split('-').map(Number);
                    const nd = new Date(y, m - 1, d);
                    setDay(nd);
                    setWeekStart(startOfWeek(nd));
                  }}
                />
                <button className="hx-ghost" onClick={openSchedule}>
                  <Plus size={16} /> Schedule
                </button>
              </div>
            </div>

            {dayMeetings.length ? (
              <ul className="hx-rows">
                {dayMeetings.map((m) => {
                  const s = new Date(m.start);
                  const e = new Date(m.end);
                  const live = now >= s && now <= e;
                  const past = now > e;
                  const minsAway = Math.round((s - now) / 60000);
                  const soon = !live && !past && minsAway <= 60;
                  const progress = live ? Math.min(1, (now - s) / Math.max(1, e - s)) : 0;
                  return (
                    <li key={m.id} className={`hx-row ${live ? 'is-live' : ''} ${past ? 'is-past' : ''}`}>
                      <div className="hx-time">
                        {live ? (
                          <strong className="hx-now">
                            <i aria-hidden="true" /> Now
                          </strong>
                        ) : (
                          <strong>{formatTime(s)}</strong>
                        )}
                        <span>
                          {live ? `until ${formatTime(e)}` : soon ? `in ${Math.max(1, minsAway)} min` : `to ${formatTime(e)}`}
                        </span>
                      </div>
                      <div className="hx-row-main">
                        <strong>{m.title}</strong>
                        {live ? (
                          <div className="hx-progress">
                            <span className="hx-progress-track" aria-hidden="true">
                              <span style={{ width: `${progress * 100}%` }} />
                            </span>
                            <span>{startedAgo(now - s)}</span>
                          </div>
                        ) : (
                          <span>{shortLink(m.code)}</span>
                        )}
                      </div>
                      <button className="hx-icon sm" aria-label={`Copy link for ${m.title}`} onClick={() => copy(m.code)}>
                        <Copy size={16} />
                      </button>
                      <button className="hx-icon sm" aria-label={`Delete ${m.title}`} onClick={() => saveSchedule(schedule.filter((x) => x.id !== m.id))}>
                        <Trash2 size={16} />
                      </button>
                      <button className="hx-join-sm" onClick={() => navigate(`/${m.code}`)}>
                        {live ? 'Join now' : 'Join'}
                      </button>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <div className="hx-empty">
                <p>Nothing planned for this day.</p>
                <button className="hx-link" onClick={openSchedule}>
                  Schedule a meeting
                </button>
              </div>
            )}
          </div>

          <div className="hx-recent">
            <div className="hx-sec-head">
              <h2>Recent rooms</h2>
            </div>
            {recent.length ? (
              <ul className="hx-rows">
                {recent.map((r) => (
                  <li key={r.code} className="hx-row">
                    <span className="hx-room-dot" style={{ '--h': [...r.code].reduce((a, c) => a + c.charCodeAt(0), 0) % 360 }} />
                    <div className="hx-row-main">
                      <strong>{r.code}</strong>
                      <span>{timeAgo(r.at, now)}</span>
                    </div>
                    <button className="hx-icon sm" aria-label={`Copy link for ${r.code}`} onClick={() => copy(r.code)}>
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
                <p>Rooms you join will show up here.</p>
              </div>
            )}
          </div>
        </section>

        <Features />
        {PAYWALL && <Pricing onStart={instant} proUntil={proUntil} signedIn={auth.isSignedIn} />}
      </main>

      <SiteFooter />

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

/*
 * Time everyone has spent in Openroom meetings, from /api/stats. While people
 * are in calls the total keeps counting up, one second per person per second.
 */
function MeetingLedger() {
  const [stats, setStats] = useState(null);
  const [, tick] = useState(0);
  useEffect(() => {
    let stop = false;
    const load = () =>
      fetch('/api/stats')
        .then((r) => (r.ok ? r.json() : null))
        .then((s) => !stop && s && setStats({ ...s, receivedAt: Date.now() }))
        .catch(() => {});
    load();
    const poll = setInterval(load, 60_000);
    return () => {
      stop = true;
      clearInterval(poll);
    };
  }, []);
  const live = stats?.peopleNow > 0;
  useEffect(() => {
    if (!live) return;
    const id = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(id);
  }, [live]);

  if (!stats) return null;
  const personMs = stats.personMs + stats.livePersonMs + stats.peopleNow * (Date.now() - stats.receivedAt);
  const meetings = stats.meetings + stats.meetingsNow;
  if (personMs < 60_000 && !meetings) return null; // nothing worth showing yet

  return (
    <div className="hx-ledger">
      <p>
        People have spent <span className="hx-ledger-time">{clock(personMs, live)}</span> in Openroom meetings, across{' '}
        <strong>{plural(meetings, 'meeting')}</strong>
        {stats.longestMs >= 3_600_000 ? (
          <>
            . The longest ran <strong>{duration(stats.longestMs)}</strong>.
          </>
        ) : (
          '.'
        )}
      </p>
      {live && (
        <p className="hx-ledger-now">
          <i aria-hidden="true" />
          {plural(stats.peopleNow, 'person', 'people')} in {plural(stats.meetingsNow, 'meeting')} right now
        </p>
      )}
    </div>
  );
}

const plural = (n, one, many = `${one}s`) => `${n.toLocaleString()} ${n === 1 ? one : many}`;

/** 1,284 h 07 min 12 s (seconds only while it's counting) */
function clock(ms, withSeconds) {
  const s = Math.floor(ms / 1000);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const pad = (n) => String(n).padStart(2, '0');
  const parts = [];
  if (h) parts.push(`${h.toLocaleString()} h`);
  parts.push(`${h ? pad(m) : m} min`);
  if (withSeconds) parts.push(`${pad(s % 60)} s`);
  return parts.join(' ');
}

/** 6 h 12 min */
function duration(ms) {
  const m = Math.round(ms / 60_000);
  return m >= 60 ? `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}` : `${m} min`;
}

function startedAgo(ms) {
  const mins = Math.floor(ms / 60000);
  if (mins < 1) return 'Started just now';
  if (mins < 60) return `Started ${mins} min ago`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return `Started ${h} hr${m ? ` ${m} min` : ''} ago`;
}

function timeAgo(at, now) {
  const mins = Math.round((now.getTime() - at) / 60000);
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins} min ago`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `${hrs} hr ago`;
  const days = Math.round(hrs / 24);
  if (days === 1) return 'Yesterday';
  if (days < 7) return `${days} days ago`;
  return new Date(at).toLocaleDateString([], { month: 'short', day: 'numeric' });
}

/*
 * The day as a 24-hour ring: midnight at the bottom, noon at the top, so the
 * daylight half is the upper arc. Scheduled meetings sit on the ring and the
 * lit track shows how much of today has passed.
 */
const C = 220;
const RING = 168;
const hourPoint = (h, r) => {
  const a = (h / 24) * Math.PI * 2 + Math.PI / 2;
  return [C + r * Math.cos(a), C + r * Math.sin(a)];
};
const arcPath = (h1, h2, r) => {
  const span = Math.min(Math.max(h2 - h1, 0.05), 23.99);
  const [x1, y1] = hourPoint(h1, r);
  const [x2, y2] = hourPoint(h1 + span, r);
  return `M ${x1.toFixed(2)} ${y1.toFixed(2)} A ${r} ${r} 0 ${span > 12 ? 1 : 0} 1 ${x2.toFixed(2)} ${y2.toFixed(2)}`;
};
const timeParts = (d) => {
  const parts = new Intl.DateTimeFormat([], { hour: 'numeric', minute: '2-digit' }).formatToParts(d);
  return {
    main: parts.filter((p) => p.type !== 'dayPeriod').map((p) => p.value).join('').trim(),
    period: parts.find((p) => p.type === 'dayPeriod')?.value || '',
  };
};

function DayDial({ now, day, meetings, onJoin }) {
  const isToday = sameDay(day, now);
  const dayStart = startOfDay(day).getTime();
  const toH = (t) => Math.min(24, Math.max(0, (t - dayStart) / 3600000));
  const nowH = toH(now.getTime());
  const [mx, my] = hourPoint(nowH, RING);
  const live = isToday ? meetings.find((m) => now >= new Date(m.start) && now <= new Date(m.end)) : null;
  const next = isToday ? meetings.find((m) => new Date(m.start) > now) : null;
  const t = timeParts(now);

  const labels = [
    [0, 'Midnight'],
    [6, '6 AM'],
    [12, 'Noon'],
    [18, '6 PM'],
  ];

  let status;
  if (!isToday) {
    status = (
      <>
        <strong className="hx-dial-big sm">{day.toLocaleDateString([], { weekday: 'short' })}</strong>
        <span>{meetings.length ? `${meetings.length} meeting${meetings.length > 1 ? 's' : ''} planned` : 'Nothing planned'}</span>
      </>
    );
  } else {
    status = (
      <>
        <strong className="hx-dial-big">
          {t.main}
          {t.period && <small>{t.period}</small>}
        </strong>
        {live ? (
          <button className="hx-dial-join" onClick={() => onJoin(live.code)}>
            Join {live.title}
          </button>
        ) : next ? (
          <span>
            Next: {next.title}, {formatTime(new Date(next.start))}
          </span>
        ) : (
          <span>The rest of today is open</span>
        )}
      </>
    );
  }

  return (
    <div className="hx-dial">
      <svg viewBox="0 0 440 440" role="img" aria-label={`Your day: ${meetings.length} scheduled meeting${meetings.length === 1 ? '' : 's'}`}>
        <defs>
          <radialGradient id="hx-dial-face" cx="50%" cy="42%" r="60%">
            <stop offset="0%" stopColor="#1d2539" />
            <stop offset="100%" stopColor="#121827" />
          </radialGradient>
        </defs>
        <circle cx={C} cy={C} r={RING + 30} fill="url(#hx-dial-face)" />
        {/* daylight and night halves */}
        <path d={arcPath(6, 18, RING + 30)} className="hx-dial-sky day" />
        <path d={arcPath(18, 30, RING + 30)} className="hx-dial-sky night" />
        <circle cx={C} cy={C} r={RING} className="hx-dial-track" />
        {Array.from({ length: 24 }, (_, h) => {
          const major = h % 6 === 0;
          const [x1, y1] = hourPoint(h, RING + 16);
          const [x2, y2] = hourPoint(h, RING + (major ? 26 : 21));
          return <line key={h} x1={x1} y1={y1} x2={x2} y2={y2} className={`hx-dial-tick ${major ? 'major' : ''}`} />;
        })}
        {labels.map(([h, l]) => {
          const [x, y] = hourPoint(h, RING - 34);
          return (
            <text key={h} x={x} y={y} className="hx-dial-label" textAnchor="middle" dominantBaseline="middle">
              {l}
            </text>
          );
        })}
        {isToday && <path d={arcPath(0, nowH, RING)} className="hx-dial-elapsed" pathLength="1" />}
        {meetings.map((m) => {
          const s = toH(new Date(m.start).getTime());
          const e = toH(new Date(m.end).getTime());
          const done = isToday && new Date(m.end) < now;
          return (
            <path key={m.id} d={arcPath(s, e, RING)} className={`hx-dial-meeting ${done ? 'done' : ''}`}>
              <title>
                {m.title}, {formatTime(new Date(m.start))} to {formatTime(new Date(m.end))}
              </title>
            </path>
          );
        })}
        {isToday && (
          <g className="hx-dial-now">
            <circle cx={mx} cy={my} r="15" className="halo" />
            <circle cx={mx} cy={my} r="8" className="dot" />
          </g>
        )}
      </svg>
      <div className="hx-dial-center">{status}</div>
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
