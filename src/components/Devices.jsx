import { useEffect, useState } from 'react';
import {
  AudioLines,
  AudioWaveform,
  ChevronDown,
  LogOut,
  Mic,
  MicOff,
  Play,
  ShieldCheck,
  UserRound,
  Video,
  VideoOff,
  Volume2,
  X,
} from 'lucide-react';
import { Avatar, LogoMark, MenuItem, Popover, Switch, TrackVideo } from './ui';
import { GoogleIcon } from './GoogleIcon';
import { useAuthUser } from '../lib/auth';
import { audioCtx, useTrackLevel } from '../hooks/misc';

const KIND = {
  audioinput: { title: 'Microphone', icon: Mic, off: MicOff, empty: 'Mic not found' },
  audiooutput: { title: 'Speakers', icon: Volume2, off: Volume2, empty: 'Default speaker' },
  videoinput: { title: 'Camera', icon: Video, off: VideoOff, empty: 'Camera not found' },
};

export function labelFor(media, kind) {
  const list = media.devices[kind];
  if (!list.length) return KIND[kind].empty;
  const cur = list.find((d) => d.id === media.selected[kind]) || list[0];
  return cur.label;
}

export const NOISE_LEVELS = [
  { id: 'off', title: 'Off', sub: 'No noise filtering. Best for music or instruments.' },
  { id: 'standard', title: 'Standard', sub: "Your browser's built-in noise suppression. Uses the least battery." },
  { id: 'strong', title: 'Strong (AI)', sub: 'An AI model keeps your voice and removes everything else: fans, traffic, typing, TV and people nearby.' },
];

/** Quick noise-cancellation picker for the in-call mic menu. */
export function NoiseMenu({ media }) {
  return (
    <div className="menu-section">
      <div className="menu-title">Noise cancellation</div>
      {NOISE_LEVELS.map((l) => (
        <MenuItem key={l.id} checked={media.audioOpts.noise === l.id} onClick={() => media.setAudioOptions({ noise: l.id })}>
          {l.title}
        </MenuItem>
      ))}
    </div>
  );
}

/** Device options for one or more device kinds, inside a menu. */
export function DeviceMenu({ media, kinds }) {
  return kinds.map((kind) => (
    <div key={kind} className="menu-section">
      <div className="menu-title">{KIND[kind].title}</div>
      {media.devices[kind].length === 0 && <div className="menu-empty">{KIND[kind].empty}</div>}
      {media.devices[kind].map((d, i) => (
        <MenuItem
          key={d.id}
          checked={media.selected[kind] ? media.selected[kind] === d.id : i === 0}
          onClick={() => media.selectDevice(kind, d.id)}
        >
          {d.label}
        </MenuItem>
      ))}
    </div>
  ));
}

/** Rounded pill with a dropdown, as shown under the lobby preview. */
export function DevicePill({ media, kind }) {
  const [open, setOpen] = useState(false);
  const missing = media.devices[kind].length === 0 && kind !== 'audiooutput';
  const Icon = missing ? KIND[kind].off : KIND[kind].icon;
  if (kind === 'audiooutput' && !('setSinkId' in HTMLMediaElement.prototype) && !media.devices.audiooutput.length) {
    return null;
  }
  return (
    <div className="pill-wrap">
      <button className="device-pill" onClick={() => setOpen((o) => !o)} aria-haspopup="menu" aria-expanded={open}>
        <Icon size={18} />
        <span className="ellipsis">{labelFor(media, kind)}</span>
        <ChevronDown size={18} />
      </button>
      <Popover open={open} onClose={() => setOpen(false)} placement="bottom" className="device-pop">
        <DeviceMenu media={media} kinds={[kind]} />
      </Popover>
    </div>
  );
}

function Select({ media, kind }) {
  const list = media.devices[kind];
  return (
    <label className="field">
      <span>{KIND[kind].title}</span>
      <select
        value={media.selected[kind] || list[0]?.id || ''}
        onChange={(e) => media.selectDevice(kind, e.target.value)}
        disabled={!list.length}
      >
        {!list.length && <option value="">{KIND[kind].empty}</option>}
        {list.map((d) => (
          <option key={d.id} value={d.id}>
            {d.label}
          </option>
        ))}
      </select>
    </label>
  );
}

function playTestSound(sinkId) {
  const ctx = audioCtx();
  const dest = ctx.createMediaStreamDestination();
  const audio = new Audio();
  audio.srcObject = dest.stream;
  if (sinkId && audio.setSinkId) audio.setSinkId(sinkId).catch(() => {});
  audio.play().catch(() => {});
  [523, 659, 784].forEach((f, i) => {
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.frequency.value = f;
    o.connect(g).connect(dest);
    const t = ctx.currentTime + i * 0.22;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.25, t + 0.03);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.5);
    o.start(t);
    o.stop(t + 0.55);
  });
  setTimeout(() => (audio.srcObject = null), 1500);
}

const SECTIONS = [
  { id: 'audio', title: 'Audio', sub: 'Mic, speakers & noise', icon: Volume2, desc: 'Choose your devices and how your voice is cleaned up.' },
  { id: 'video', title: 'Video', sub: 'Camera & preview', icon: Video, desc: 'Pick a camera and check how you look.' },
  { id: 'account', title: 'Account', sub: 'Sign-in & profile', icon: UserRound, desc: 'Sign in so people see your real name and photo.' },
];
const NOISE_ICONS = { off: AudioWaveform, standard: AudioLines, strong: ShieldCheck };

function LevelBars({ level, active }) {
  const lit = active ? Math.round(Math.min(1, level * 1.6) * 16) : 0;
  return (
    <div className="os-level" aria-label="Microphone level">
      {Array.from({ length: 16 }, (_, i) => (
        <i key={i} className={i < lit ? 'on' : ''} />
      ))}
    </div>
  );
}

function Card({ title, icon: Icon, children, aside }) {
  return (
    <div className="os-card">
      <div className="os-card-head">
        <h3>
          {Icon && <Icon size={17} />} {title}
        </h3>
        {aside}
      </div>
      {children}
    </div>
  );
}

export function SettingsDialog({ open, onClose, media }) {
  const [tab, setTab] = useState('audio');
  const auth = useAuthUser();
  const level = useTrackLevel(open ? media.audioTrack : null, media.micOn);

  useEffect(() => {
    if (!open) return;
    const onKey = (e) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;
  const section = SECTIONS.find((x) => x.id === tab);
  const signIn = () => {
    onClose();
    auth.signInWithGoogle();
  };

  return (
    <div className="os-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="os" role="dialog" aria-modal="true" aria-label="Settings">
        <aside className="os-rail">
          <div className="os-brand">
            <LogoMark size={30} tone="light" />
            <span>Settings</span>
          </div>
          <nav className="os-nav">
            {SECTIONS.map((x) => (
              <button key={x.id} className={tab === x.id ? 'active' : ''} onClick={() => setTab(x.id)}>
                <span className="os-ico">
                  <x.icon size={18} />
                </span>
                <span className="os-nav-text">
                  <strong>{x.title}</strong>
                  <small>{x.sub}</small>
                </span>
              </button>
            ))}
          </nav>
          <div className="os-rail-foot">
            {auth.isSignedIn ? (
              <>
                <Avatar name={auth.user.name} src={auth.user.imageUrl} size={30} />
                <span className="ellipsis">{auth.user.name}</span>
              </>
            ) : (
              <span className="os-guest">Joined as a guest</span>
            )}
          </div>
        </aside>

        <section className="os-main">
          <header className="os-head">
            <div>
              <h2>{section.title}</h2>
              <p>{section.desc}</p>
            </div>
            <button className="os-close" onClick={onClose} aria-label="Close settings">
              <X size={20} />
            </button>
          </header>

          <div className="os-body">
            {tab === 'audio' && (
              <>
                <Card title="Microphone" icon={Mic} aside={<LevelBars level={level} active={media.micOn} />}>
                  <Select media={media} kind="audioinput" />
                  {media.errors.mic ? (
                    <p className="os-alert">
                      <strong>{media.errors.mic.title}.</strong> {media.errors.mic.detail}
                    </p>
                  ) : (
                    !media.micOn && <p className="os-hint">You're muted. Unmute to see your level.</p>
                  )}
                </Card>

                <Card title="Noise cancellation" icon={AudioLines}>
                  <div className="os-segments" role="radiogroup" aria-label="Noise cancellation">
                    {NOISE_LEVELS.map((l) => {
                      const Icon = NOISE_ICONS[l.id];
                      const on = media.audioOpts.noise === l.id;
                      return (
                        <button
                          key={l.id}
                          role="radio"
                          aria-checked={on}
                          className={`os-seg ${on ? 'on' : ''}`}
                          onClick={() => media.setAudioOptions({ noise: l.id })}
                        >
                          <Icon size={20} />
                          <strong>{l.title}</strong>
                          <small>{l.sub}</small>
                        </button>
                      );
                    })}
                  </div>
                  <div className="os-row">
                    <span>
                      <strong>Echo cancellation</strong>
                      <small>Stops others hearing themselves through your speakers</small>
                    </span>
                    <Switch checked={media.audioOpts.echo} onChange={(v) => media.setAudioOptions({ echo: v })} label="Echo cancellation" />
                  </div>
                  <div className="os-row">
                    <span>
                      <strong>Automatic volume</strong>
                      <small>Keeps your voice at a steady level</small>
                    </span>
                    <Switch checked={media.audioOpts.agc} onChange={(v) => media.setAudioOptions({ agc: v })} label="Automatic volume" />
                  </div>
                </Card>

                <Card title="Speakers" icon={Volume2}>
                  <div className="os-inline">
                    <Select media={media} kind="audiooutput" />
                    <button className="os-btn ghost" onClick={() => playTestSound(media.selected.audiooutput)}>
                      <Play size={16} /> Test
                    </button>
                  </div>
                </Card>
              </>
            )}

            {tab === 'video' && (
              <Card title="Camera" icon={Video}>
                <Select media={media} kind="videoinput" />
                <div className="os-preview">
                  {media.videoTrack ? (
                    <TrackVideo track={media.videoTrack} mirror />
                  ) : (
                    <div className="os-preview-off">
                      <VideoOff size={28} />
                      <span>{media.errors.cam ? media.errors.cam.title : 'Camera is off'}</span>
                      {!media.errors.cam && (
                        <button className="os-btn" onClick={() => media.setCam(true)}>
                          Turn on camera
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </Card>
            )}

            {tab === 'account' &&
              (!auth.enabled ? (
                <Card title="Sign-in is not set up" icon={UserRound}>
                  <p className="os-hint">
                    Add a Clerk publishable key as <code>VITE_CLERK_PUBLISHABLE_KEY</code> in <code>.env</code> to turn on
                    Google sign-in. Until then everyone joins as a guest.
                  </p>
                </Card>
              ) : auth.isSignedIn ? (
                <Card title="Signed in" icon={UserRound}>
                  <div className="os-profile">
                    <Avatar name={auth.user.name} src={auth.user.imageUrl} size={64} />
                    <div>
                      <strong>{auth.user.name}</strong>
                      <span>{auth.user.email}</span>
                    </div>
                  </div>
                  <div className="os-inline">
                    <button
                      className="os-btn ghost"
                      onClick={() => {
                        onClose();
                        auth.openProfile();
                      }}
                    >
                      <UserRound size={16} /> Manage account
                    </button>
                    <button className="os-btn ghost" onClick={auth.signOut}>
                      <LogOut size={16} /> Sign out
                    </button>
                  </div>
                </Card>
              ) : (
                <Card title="You're a guest" icon={UserRound}>
                  <p className="os-hint">Sign in to join with your name and profile photo, every time, on any device.</p>
                  <button className="os-google" onClick={signIn}>
                    <GoogleIcon size={20} /> Continue with Google
                  </button>
                </Card>
              ))}
          </div>
        </section>
      </div>
    </div>
  );
}
