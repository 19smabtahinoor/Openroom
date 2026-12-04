import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { EllipsisVertical, LogOut, Mic, MicOff, MonitorUp, Settings, UserRound, Video, VideoOff, X } from 'lucide-react';
import { Avatar, Logo, MenuItem, Popover, TrackVideo } from '../components/ui';
import { DevicePill, SettingsDialog } from '../components/Devices';
import { useTrackLevel } from '../hooks/misc';
import { getStoredName } from '../lib/utils';
import { useAuthUser } from '../lib/auth';
import { GoogleIcon } from '../components/GoogleIcon';

function whoIsHere(peek) {
  if (!peek) return 'Checking who is here…';
  const { count, names } = peek;
  if (!count) return 'No one else is here';
  if (count === 1) return `${names[0]} is in this call`;
  if (count === 2) return `${names[0]} and ${names[1]} are in this call`;
  return `${names[0]}, ${names[1]} and ${count - 2} more are in this call`;
}

export default function Lobby({ code, media, name, setName, peek, connected, link, onRetry, joining, error, onJoin }) {
  const navigate = useNavigate();
  const auth = useAuthUser();
  const [menuOpen, setMenuOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [editName, setEditName] = useState(!getStoredName() && !auth.isSignedIn);
  const [tip, setTip] = useState(null); // 'mic' | 'cam'
  const level = useTrackLevel(media.audioTrack, media.micOn);
  const nameRef = useRef(null);

  // Pop the device warning open when it first appears, like the reference UI.
  useEffect(() => {
    if (media.errors.mic) setTip('mic');
    else if (media.errors.cam) setTip('cam');
    else setTip(null);
  }, [media.errors.mic, media.errors.cam]);

  useEffect(() => {
    const onKey = (e) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      const k = e.key.toLowerCase();
      if (k === 'd') {
        e.preventDefault();
        media.toggleMic();
      } else if (k === 'e') {
        e.preventDefault();
        media.toggleCam();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [media]);

  const mustKnock = peek && !peek.quickAccess && peek.count > 0;
  const canJoin = connected && name.trim() && !joining;
  const submit = (present) => {
    if (!name.trim()) {
      setEditName(true);
      setTimeout(() => nameRef.current?.focus());
      return;
    }
    onJoin(present);
  };
  const tipError = tip && media.errors[tip];

  return (
    <div className="lobby">
      <header className="lobby-top">
        <button className="plain" onClick={() => navigate('/')} aria-label="Openroom home">
          <Logo size={36} />
        </button>
        {auth.isSignedIn ? (
          <div className="pill-wrap">
            <button
              className="lobby-user"
              onClick={() => setAccountOpen((open) => !open)}
              aria-label="Your account"
              aria-expanded={accountOpen}
              title="Your account"
            >
              <span>
                {auth.user.name}
                <small>{auth.user.email}</small>
              </span>
              <Avatar name={auth.user.name} src={auth.user.imageUrl} size={34} />
            </button>
            <Popover open={accountOpen} onClose={() => setAccountOpen(false)} placement="bottom-end">
              <MenuItem icon={UserRound} onClick={() => (setAccountOpen(false), auth.openProfile())}>
                Manage account
              </MenuItem>
              <MenuItem icon={LogOut} onClick={() => (setAccountOpen(false), auth.signOut())}>
                Sign out
              </MenuItem>
            </Popover>
          </div>
        ) : (
          <div className="lobby-user">
            {name.trim() && !editName && <span>{name}</span>}
            {auth.enabled && (
              <button className="signin-btn" onClick={auth.signInWithGoogle}>
                <GoogleIcon /> Sign in
              </button>
            )}
          </div>
        )}
      </header>

      <main className="lobby-main">
        <section className="lobby-left">
          <div className="preview">
            {media.camOn && media.videoTrack ? (
              <TrackVideo track={media.videoTrack} mirror />
            ) : (
              <div className="preview-msg">
                {media.camLoading ? 'Camera is starting' : media.errors.cam ? media.errors.cam.title : 'Camera is off'}
              </div>
            )}
            <div className="preview-shade" />
            <div className="preview-name">{name.trim()}</div>
            <div className="preview-more pill-wrap">
              <button className="icon-btn light" onClick={() => setMenuOpen((o) => !o)} aria-label="More options">
                <EllipsisVertical size={22} />
              </button>
              <Popover open={menuOpen} onClose={() => setMenuOpen(false)} placement="bottom-end">
                <MenuItem
                  icon={Settings}
                  onClick={() => {
                    setMenuOpen(false);
                    setSettingsOpen(true);
                  }}
                >
                  Settings
                </MenuItem>
              </Popover>
            </div>

            {tipError && (
              <div className={`device-tip tip-${tip}`} role="alert">
                <button className="tip-close" onClick={() => setTip(null)} aria-label="Dismiss">
                  <X size={20} />
                </button>
                <div className="tip-title">
                  <span className="warn-dot">!</span> {tipError.title}
                </div>
                <p>{tipError.detail}</p>
              </div>
            )}

            <div className="preview-controls">
              <div className="ctrl-wrap">
                <button
                  className={`round-btn ${media.micOn ? '' : 'off'}`}
                  onClick={() => (media.errors.mic && !media.audioTrack && tip !== 'mic' ? setTip('mic') : media.toggleMic())}
                  aria-label={media.micOn ? 'Turn off microphone (Ctrl + D)' : 'Turn on microphone (Ctrl + D)'}
                  title={media.micOn ? 'Turn off microphone (Ctrl + D)' : 'Turn on microphone (Ctrl + D)'}
                >
                  {media.micOn ? <Mic size={24} /> : <MicOff size={24} />}
                  {media.micOn && level > 0.04 && (
                    <span className="lvl" style={{ '--l': Math.min(1, level * 2) }}>
                      <i />
                      <i />
                      <i />
                    </span>
                  )}
                </button>
                {media.errors.mic && <span className="warn-badge">!</span>}
              </div>
              <div className="ctrl-wrap">
                <button
                  className={`round-btn ${media.camOn ? '' : 'off'}`}
                  onClick={media.toggleCam}
                  aria-label={media.camOn ? 'Turn off camera (Ctrl + E)' : 'Turn on camera (Ctrl + E)'}
                  title={media.camOn ? 'Turn off camera (Ctrl + E)' : 'Turn on camera (Ctrl + E)'}
                >
                  {media.camOn ? <Video size={24} /> : <VideoOff size={24} />}
                </button>
                {media.errors.cam && <span className="warn-badge">!</span>}
              </div>
            </div>
          </div>

          <div className="device-row">
            <DevicePill media={media} kind="audioinput" />
            <DevicePill media={media} kind="audiooutput" />
            <DevicePill media={media} kind="videoinput" />
          </div>
        </section>

        <section className="lobby-right">
          <h1>Ready to join?</h1>
          {peek?.count > 0 && (
            <div className="here-avatars">
              {peek.names.map((n, i) => (
                <Avatar key={i} name={n} src={peek.avatars?.[i]} size={30} />
              ))}
            </div>
          )}
          <p className="here-text">{whoIsHere(peek)}</p>
          {mustKnock && <p className="knock-text">Someone in the call will need to let you in</p>}
          {auth.failed && (
            <p className="knock-text">Google sign-in couldn't load on this address, so you're joining as a guest.</p>
          )}

          {auth.enabled && !auth.isSignedIn ? (
            <div className="signin-gate">
              <p>Sign in with your Google account to join this meeting</p>
              <button className="google-btn" onClick={auth.signInWithGoogle} disabled={!auth.loaded}>
                <GoogleIcon size={20} /> {auth.loaded ? 'Continue with Google' : 'Loading…'}
              </button>
              <small>People in the call will see your Google name and photo.</small>
              <button className="link-btn" onClick={auth.signIn} disabled={!auth.loaded}>
                Other sign-in options
              </button>
            </div>
          ) : (
            <>
              {editName && !auth.isSignedIn && (
                <form
                  className="name-form"
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (name.trim()) submit(false);
                  }}
                >
                  <input
                    ref={nameRef}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="What's your name?"
                    aria-label="Your name"
                    maxLength={60}
                    autoFocus
                  />
                </form>
              )}

              <button className="btn-primary join-now" onClick={() => submit(false)} disabled={!canJoin && !!name.trim()}>
                {joining ? 'Joining…' : !connected ? 'Connecting…' : mustKnock ? 'Ask to join' : 'Join now'}
              </button>

              <div className="other-options">
                <button className="link-btn" onClick={() => submit(true)} disabled={!canJoin}>
                  <MonitorUp size={18} /> Present
                </button>
                {!editName && !auth.isSignedIn && (
                  <button className="link-btn" onClick={() => setEditName(true)}>
                    Not {name.trim()}? Change name
                  </button>
                )}
              </div>
            </>
          )}
          {!connected && link === 'slow' && (
            <p className="conn-note" role="status">
              Still connecting to the meeting server…
            </p>
          )}
          {!connected && link === 'down' && (
            <div className="conn-note down" role="alert">
              <p>Can't reach the meeting server. Check your internet connection, then try again.</p>
              <button className="link-btn" onClick={onRetry}>
                Try again
              </button>
            </div>
          )}
          {error && <p className="warn small">{error}</p>}
          <p className="code-line">
            Meeting code <strong>{code}</strong>
          </p>
        </section>
      </main>

      <SettingsDialog open={settingsOpen} onClose={() => setSettingsOpen(false)} media={media} />
    </div>
  );
}
