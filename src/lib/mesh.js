/**
 * Full-mesh WebRTC manager.
 *
 * Every connection carries exactly one audio and one video transceiver, set up
 * once. Turning the camera on/off, switching devices and screen sharing all use
 * replaceTrack(), so no renegotiation is needed and there is no offer glare.
 * The participant who joins later always makes the offer.
 */
export class Mesh {
  constructor(socket, iceServers, { onStreams, onConnState } = {}) {
    this.socket = socket;
    this.iceServers = iceServers;
    this.onStreams = onStreams;
    this.onConnState = onConnState;
    this.peers = new Map();
    this.chains = new Map();
    this.tracks = { audio: null, video: null };
    this.closed = false;
    this._onSignal = ({ from, data }) => {
      const prev = this.chains.get(from) || Promise.resolve();
      const next = prev.then(() => this.handleSignal(from, data)).catch((e) => console.warn('[mesh] signal', e));
      this.chains.set(from, next);
    };
    socket.on('signal', this._onSignal);
  }

  send(to, data) {
    this.socket.emit('signal', { to, data });
  }

  emitStreams() {
    if (this.closed) return;
    const out = {};
    for (const [id, p] of this.peers) out[id] = p.stream;
    this.onStreams?.(out);
  }

  create(id, initiator) {
    if (this.peers.has(id)) return this.peers.get(id);
    const pc = new RTCPeerConnection({ iceServers: this.iceServers, bundlePolicy: 'max-bundle' });
    const peer = {
      id,
      pc,
      initiator,
      stream: new MediaStream(),
      senders: {},
      queue: [],
      timer: null,
      connectTimer: null,
      connectRetries: 0,
    };
    this.peers.set(id, peer);

    const watchConnecting = () => {
      clearTimeout(peer.connectTimer);
      peer.connectTimer = setTimeout(() => {
        if (!['connecting', 'failed'].includes(pc.connectionState)) return;
        if (peer.connectRetries >= 3) {
          this.onConnState?.(id, 'failed');
          return;
        }
        peer.connectRetries += 1;
        this.restart(peer);
        watchConnecting();
      }, 8_000 + peer.connectRetries * 4_000);
    };

    pc.onicecandidate = (e) => {
      if (e.candidate) this.send(id, { candidate: e.candidate.toJSON() });
    };
    pc.ontrack = (e) => {
      const keep = peer.stream.getTracks().filter((t) => t.kind !== e.track.kind);
      peer.stream = new MediaStream([...keep, e.track]);
      e.track.onunmute = () => this.emitStreams();
      this.emitStreams();
    };
    pc.onconnectionstatechange = () => {
      const s = pc.connectionState;
      this.onConnState?.(id, s);
      clearTimeout(peer.timer);
      clearTimeout(peer.connectTimer);
      if (s === 'connected') {
        peer.connectRetries = 0;
        this.applyBitrate();
      } else if (s === 'failed') {
        this.restart(peer);
        watchConnecting();
      }
      else if (s === 'disconnected') {
        peer.timer = setTimeout(() => pc.connectionState === 'disconnected' && this.restart(peer), 3000);
      } else if (s === 'connecting') watchConnecting();
    };

    if (initiator) {
      for (const kind of ['audio', 'video']) {
        const tr = pc.addTransceiver(this.tracks[kind] || kind, { direction: 'sendrecv' });
        peer.senders[kind] = tr.sender;
      }
      this.applyBitrate();
      this.offer(peer);
    }
    return peer;
  }

  restart(peer) {
    if (this.closed || !this.peers.has(peer.id)) return;
    if (peer.initiator) this.offer(peer, true);
    else this.send(peer.id, { restart: true });
  }

  async offer(peer, iceRestart = false) {
    const { pc } = peer;
    if (pc.signalingState !== 'stable') return;
    const offer = await pc.createOffer({ iceRestart });
    await pc.setLocalDescription(offer);
    this.send(peer.id, { sdp: pc.localDescription.toJSON() });
  }

  async handleSignal(from, data) {
    if (this.closed || !data) return;
    let peer = this.peers.get(from);

    if (data.sdp?.type === 'offer') {
      if (!peer) peer = this.create(from, false);
      const { pc } = peer;
      await pc.setRemoteDescription(data.sdp);
      for (const tr of pc.getTransceivers()) {
        const kind = tr.receiver.track.kind;
        if (peer.senders[kind]) continue;
        tr.direction = 'sendrecv';
        peer.senders[kind] = tr.sender;
        await tr.sender.replaceTrack(this.tracks[kind]);
      }
      this.applyBitrate();
      await pc.setLocalDescription(await pc.createAnswer());
      this.send(from, { sdp: pc.localDescription.toJSON() });
      await this.flush(peer);
    } else if (data.sdp?.type === 'answer' && peer) {
      if (peer.pc.signalingState === 'have-local-offer') await peer.pc.setRemoteDescription(data.sdp);
      await this.flush(peer);
    } else if (data.candidate && peer) {
      if (peer.pc.remoteDescription) await peer.pc.addIceCandidate(data.candidate).catch(() => {});
      else peer.queue.push(data.candidate);
    } else if (data.restart && peer?.initiator) {
      await this.offer(peer, true);
    } else if (data.resync) {
      // The other side lost our offer (it was briefly offline): offer again.
      if (!peer) peer = this.create(from, true);
      else if (peer.initiator) {
        if (peer.pc.signalingState === 'have-local-offer') await peer.pc.setLocalDescription({ type: 'rollback' });
        await this.offer(peer, true);
      }
    }
  }

  async flush(peer) {
    const q = peer.queue.splice(0);
    for (const c of q) await peer.pc.addIceCandidate(c).catch(() => {});
  }

  setTrack(kind, track) {
    this.tracks[kind] = track || null;
    for (const p of this.peers.values()) p.senders[kind]?.replaceTrack(track || null).catch(() => {});
  }

  /**
   * Voice first: audio gets a generous Opus bitrate and high network priority,
   * so it stays clear even when video has to back off. Video bitrate drops as
   * the mesh grows to keep everyone's uplink sane.
   */
  applyBitrate() {
    const n = Math.max(1, this.peers.size);
    // Full mesh duplicates video to each peer. Keep video below typical
    // home uplink capacity so it doesn't crowd out conversational audio.
    const max = n === 1 ? 750_000 : n <= 3 ? 400_000 : n <= 7 ? 220_000 : 140_000;
    for (const p of this.peers.values()) {
      const a = p.senders.audio;
      if (a) {
        const ap = a.getParameters();
        if (ap.encodings?.length) {
          ap.encodings[0].maxBitrate = 64_000;
          ap.encodings[0].priority = 'high';
          ap.encodings[0].networkPriority = 'high';
          a.setParameters(ap).catch(() => {});
        }
      }
    }
    for (const p of this.peers.values()) {
      const s = p.senders.video;
      if (!s) continue;
      const params = s.getParameters();
      if (!params.encodings?.length) continue;
      params.encodings[0].maxBitrate = max;
      params.encodings[0].priority = 'low';
      params.encodings[0].networkPriority = 'low';
      s.setParameters(params).catch(() => {});
    }
  }

  getAudioLevels() {
    const out = {};
    for (const [id, p] of this.peers) {
      const r = p.pc.getReceivers().find((x) => x.track?.kind === 'audio');
      const src = r?.getSynchronizationSources?.()[0];
      out[id] = src?.audioLevel || 0;
    }
    return out;
  }

  remove(id) {
    const p = this.peers.get(id);
    if (!p) return;
    clearTimeout(p.timer);
    clearTimeout(p.connectTimer);
    p.pc.close();
    this.peers.delete(id);
    this.chains.delete(id);
    this.applyBitrate();
    this.emitStreams();
  }

  reset() {
    for (const id of [...this.peers.keys()]) this.remove(id);
  }

  close() {
    this.reset();
    this.closed = true;
    this.socket.off('signal', this._onSignal);
  }
}
