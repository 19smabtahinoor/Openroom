import { useState } from 'react';
import {
  Captions,
  ChevronUp,
  Circle,
  CircleStop,
  Copy,
  EllipsisVertical,
  Hand,
  Info,
  LayoutGrid,
  Maximize,
  MessageSquareText,
  Mic,
  MicOff,
  Minimize,
  MonitorUp,
  MonitorX,
  PhoneOff,
  PenLine,
  PictureInPicture2,
  Settings,
  Shield,
  SmilePlus,
  Sparkles,
  Users,
  Video,
  VideoOff,
  Volume2,
} from 'lucide-react';
import { MenuItem, Popover } from './ui';
import { DeviceMenu, NoiseMenu } from './Devices';
import { formatTime, REACTIONS } from '../lib/utils';
import { useClock } from '../hooks/misc';

function Btn({ on = true, danger, active, label, onClick, children, badge, warn, className = '', disabled }) {
  return (
    <span className="cb-wrap">
      <button
        className={`cb-btn ${on ? '' : 'off'} ${active ? 'active' : ''} ${danger ? 'danger' : ''} ${className}`}
        onClick={onClick}
        aria-label={label}
        aria-pressed={active || undefined}
        title={label}
        disabled={disabled}
      >
        {children}
      </button>
      {warn && <span className="warn-badge">!</span>}
      {badge ? <span className="cb-badge">{badge}</span> : null}
    </span>
  );
}

function RecTimer({ since }) {
  const now = useClock(1000);
  const secs = Math.max(0, Math.floor((now.getTime() - since) / 1000));
  const h = Math.floor(secs / 3600);
  const m = String(Math.floor((secs % 3600) / 60)).padStart(h ? 2 : 1, '0');
  const ss = String(secs % 60).padStart(2, '0');
  return <span className="cb-rec-time">{h ? `${h}:${m}:${ss}` : `${m}:${ss}`}</span>;
}

export default function ControlBar(c) {
  const now = useClock(5000);
  const [pop, setPop] = useState(null); // 'mic' | 'cam' | 'more' | 'leave'
  const toggle = (k) => setPop((p) => (p === k ? null : k));
  const close = () => setPop(null);
  const { media } = c;

  return (
    <footer className="controlbar">
      <div className="cb-left">
        <span className="cb-time">{formatTime(now)}</span>
        <span className="cb-sep" />
        <span className="cb-code">{c.code}</span>
        {c.recording ? (
          <button className="cb-rec" onClick={c.onRecord} title="Stop recording">
            <i aria-hidden="true" /> <RecTimer since={c.recording.startedAt} />
            <CircleStop size={16} />
          </button>
        ) : c.othersRecording?.length ? (
          <span className="cb-rec others" title={`${c.othersRecording.join(', ')} ${c.othersRecording.length > 1 ? 'are' : 'is'} recording`}>
            <i aria-hidden="true" /> Recording
          </span>
        ) : null}
        {c.notesOn && (
          <button className="cb-notes" onClick={() => c.onPanel('notes')} title="AI notes are on: what people say is transcribed">
            <Sparkles size={14} /> AI notes on
          </button>
        )}
      </div>

      <div className="cb-center">
        <div className="cb-group">
          <button className="cb-caret" onClick={() => toggle('mic')} aria-label="Audio settings">
            <ChevronUp size={18} />
          </button>
          <Btn
            on={media.micOn}
            warn={!!media.errors.mic}
            onClick={c.onToggleMic}
            label={media.micOn ? 'Turn off microphone (Ctrl + D)' : 'Turn on microphone (Ctrl + D)'}
          >
            {media.micOn ? <Mic size={22} /> : <MicOff size={22} />}
          </Btn>
          <Popover open={pop === 'mic'} onClose={close} className="dark device-pop">
            <DeviceMenu media={media} kinds={['audioinput', 'audiooutput']} />
            <NoiseMenu media={media} />
          </Popover>
        </div>

        <div className="cb-group">
          <button className="cb-caret" onClick={() => toggle('cam')} aria-label="Video settings">
            <ChevronUp size={18} />
          </button>
          <Btn on={media.camOn} warn={!!media.errors.cam} onClick={c.onToggleCam} label={media.camOn ? 'Turn off camera (Ctrl + E)' : 'Turn on camera (Ctrl + E)'}>
            {media.camOn ? <Video size={22} /> : <VideoOff size={22} />}
          </Btn>
          <Popover open={pop === 'cam'} onClose={close} className="dark device-pop">
            <DeviceMenu media={media} kinds={['videoinput']} />
          </Popover>
        </div>

        <span className="cb-div" aria-hidden="true" />

        <Btn
          active={c.ccOn}
          onClick={c.onToggleCc}
          label={c.ccSupported ? (c.ccOn ? 'Turn off captions' : 'Turn on captions') : 'Captions need Chrome or Edge'}
          disabled={!c.ccSupported}
          className="hide-sm"
        >
          <Captions size={22} />
        </Btn>

        <Btn active={c.reactionsOpen} onClick={c.onToggleReactions} label="Send a reaction" className="hide-xs">
          <SmilePlus size={22} />
        </Btn>

        <Btn
          active={c.presenting || c.sharingAudio}
          onClick={c.presenting || c.sharingAudio ? c.onStopShare : c.onStartShare}
          label={c.presenting ? 'Stop presenting' : c.sharingAudio ? 'Stop sharing audio' : 'Present screen with audio'}
          className="hide-xs"
        >
          {c.presenting || c.sharingAudio ? <MonitorX size={22} /> : <MonitorUp size={22} />}
        </Btn>

        <Btn active={c.boardOpen} onClick={c.onBoard} label={c.boardOpen ? 'Back to videos' : 'Whiteboard'} className="hide-sm">
          <PenLine size={22} />
        </Btn>

        <Btn active={c.hand} onClick={c.onToggleHand} label={c.hand ? 'Lower hand (Ctrl + Alt + H)' : 'Raise hand (Ctrl + Alt + H)'}>
          <Hand size={22} />
        </Btn>

        <span className="cb-wrap">
          <Btn onClick={() => toggle('more')} label="More options">
            <EllipsisVertical size={22} />
          </Btn>
          {c.unread ? <span className="cb-badge more-badge">{c.unread}</span> : null}
          <Popover open={pop === 'more'} onClose={close} className="dark more-menu">
            {/* On phones the panel buttons on the right don't fit, so they live here. */}
            <div className="more-sm">
              <MenuItem icon={Users} onClick={() => (close(), c.onPanel('people'))}>
                People ({c.peopleCount})
              </MenuItem>
              <MenuItem icon={MessageSquareText} onClick={() => (close(), c.onPanel('chat'))}>
                {c.unread ? `Chat (${c.unread} new)` : 'Chat'}
              </MenuItem>
              <MenuItem icon={Info} onClick={() => (close(), c.onPanel('info'))}>
                Meeting details
              </MenuItem>
              {c.isHost && (
                <MenuItem icon={Shield} onClick={() => (close(), c.onPanel('host'))}>
                  Host controls
                </MenuItem>
              )}
            </div>
            <MenuItem icon={LayoutGrid} onClick={() => (close(), c.onLayout())}>
              Change layout
            </MenuItem>
            <MenuItem icon={c.fullscreen ? Minimize : Maximize} onClick={() => (close(), c.onFullscreen())}>
              {c.fullscreen ? 'Exit full screen' : 'Full screen'}
            </MenuItem>
            <MenuItem icon={Captions} disabled={!c.ccSupported} onClick={() => (close(), c.onToggleCc())}>
              {c.ccOn ? 'Turn off captions' : 'Turn on captions'}
            </MenuItem>
            <MenuItem icon={SmilePlus} onClick={() => (close(), c.onToggleReactions())}>
              Reactions
            </MenuItem>
            {c.presenting || c.sharingAudio ? (
              <MenuItem icon={MonitorX} onClick={() => (close(), c.onStopShare())}>
                Stop sharing
              </MenuItem>
            ) : (
              <>
                <MenuItem icon={MonitorUp} onClick={() => (close(), c.onStartShare())} hint="Choose a tab and enable its audio">
                  Share screen with audio
                </MenuItem>
                <MenuItem icon={MonitorUp} onClick={() => (close(), c.onStartShareSilent())}>
                  Share screen only
                </MenuItem>
                <MenuItem icon={Volume2} onClick={() => (close(), c.onStartAudioOnly())} hint="Choose a browser tab with audio">
                  Share audio only
                </MenuItem>
              </>
            )}
            <MenuItem icon={PenLine} onClick={() => (close(), c.onBoard())} hint={c.selfPro ? undefined : 'Opening it needs Pro'}>
              {c.boardOpen ? 'Back to videos' : 'Whiteboard'}
            </MenuItem>
            <MenuItem icon={Sparkles} onClick={() => (close(), c.onPanel('notes'))}>
              AI notes
            </MenuItem>
            <MenuItem icon={PictureInPicture2} disabled={!c.pipSupported} onClick={() => (close(), c.onPip())}>
              {!c.pipSupported ? 'Mini window needs Chrome or Edge' : c.pipOpen ? 'Close mini window' : 'Open mini window'}
            </MenuItem>
            <MenuItem icon={c.recording ? CircleStop : Circle} disabled={!c.recSupported} onClick={() => (close(), c.onRecord())}>
              {!c.recSupported ? 'Recording needs a desktop browser' : c.recording ? 'Stop recording' : 'Record meeting'}
            </MenuItem>
            <MenuItem icon={Copy} onClick={() => (close(), c.onCopy())}>
              Copy meeting link
            </MenuItem>
            <MenuItem icon={Settings} onClick={() => (close(), c.onSettings())}>
              Settings
            </MenuItem>
          </Popover>
        </span>

        <span className="cb-div" aria-hidden="true" />

        <span className="cb-wrap">
          <button className="cb-leave" onClick={c.onLeaveClick} aria-label="Leave call" title="Leave call">
            <PhoneOff size={22} />
          </button>
          <Popover open={c.leaveOpen} onClose={c.onLeaveClose} className="dark leave-menu">
            <div className="menu-title">Leave the call?</div>
            <MenuItem icon={PhoneOff} onClick={c.onJustLeave}>
              Just leave the call
            </MenuItem>
            <MenuItem icon={Users} danger onClick={c.onEndForAll}>
              End the call for everyone
            </MenuItem>
          </Popover>
        </span>

        {c.reactionsOpen && (
          <div className="reaction-bar" role="toolbar" aria-label="Reactions">
            {REACTIONS.map((e) => (
              <button key={e} onClick={() => c.onReact(e)} aria-label={`React ${e}`} disabled={!c.canReact}>
                {e}
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="cb-right">
        <div className="cb-side">
          <Btn className="flat" active={c.panel === 'info'} onClick={() => c.onPanel('info')} label="Meeting details">
            <Info size={22} />
          </Btn>
          <Btn className="flat" active={c.panel === 'people'} onClick={() => c.onPanel('people')} label="Show everyone (Ctrl + Alt + P)" badge={c.peopleCount}>
            <Users size={22} />
          </Btn>
          <Btn className="flat" active={c.panel === 'chat'} onClick={() => c.onPanel('chat')} label="Chat with everyone (Ctrl + Alt + C)" badge={c.unread || null}>
            <MessageSquareText size={22} />
          </Btn>
          <Btn className={`flat ${c.notesOn ? 'notes-on' : ''}`} active={c.panel === 'notes'} onClick={() => c.onPanel('notes')} label="AI notes (Ctrl + Alt + N)">
            <Sparkles size={22} />
          </Btn>
          {c.isHost && (
            <Btn className="flat" active={c.panel === 'host'} onClick={() => c.onPanel('host')} label="Host controls">
              <Shield size={22} />
            </Btn>
          )}
        </div>
      </div>
    </footer>
  );
}
