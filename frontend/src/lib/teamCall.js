/*
 * A call with a colleague: audio, and a screen share either side can switch on and off during the call.
 * "Perfect negotiation": both sides may renegotiate (sharing adds/removes a video track); the callee is polite.
 * Signals go over Noxdock's staff websocket as {t: 'icall.signal', call_id, data: {description} | {candidate}}.
 */
export function createTeamCall({ callId, polite, iceServers, send, onRemoteAudio, onRemoteScreen, onState }) {
  const pc = new RTCPeerConnection({ iceServers: iceServers || [] });
  let mic = null;
  let screen = null;
  let screenSender = null;
  let makingOffer = false;
  let ignoreOffer = false;
  const signal = (data) => send({ t: 'icall.signal', call_id: callId, data });

  pc.onicecandidate = ({ candidate }) => { if (candidate) signal({ candidate: candidate.toJSON() }); };
  pc.onconnectionstatechange = () => onState && onState(pc.connectionState);
  pc.ontrack = ({ track, streams }) => {
    if (track.kind === 'audio') onRemoteAudio && onRemoteAudio(streams[0] || new MediaStream([track]));
    if (track.kind === 'video') {
      const s = new MediaStream([track]);
      onRemoteScreen && onRemoteScreen(s);
      track.onended = () => onRemoteScreen && onRemoteScreen(null);
      track.onmute = () => onRemoteScreen && onRemoteScreen(null);
      track.onunmute = () => onRemoteScreen && onRemoteScreen(s);
    }
  };
  pc.onnegotiationneeded = async () => {
    try {
      makingOffer = true;
      await pc.setLocalDescription();
      signal({ description: pc.localDescription.toJSON() });
    } catch (e) { console.error(e); } finally { makingOffer = false; }
  };

  return {
    async start() {
      mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }, video: false });
      mic.getTracks().forEach((t) => pc.addTrack(t, mic));   // the caller's addTrack starts the negotiation
    },
    async signal({ description, candidate }) {
      try {
        if (description) {
          const collision = description.type === 'offer' && (makingOffer || pc.signalingState !== 'stable');
          ignoreOffer = !polite && collision;
          if (ignoreOffer) return;
          await pc.setRemoteDescription(description);
          if (description.type === 'offer') {
            await pc.setLocalDescription();
            signal({ description: pc.localDescription.toJSON() });
          }
        } else if (candidate) {
          try { await pc.addIceCandidate(candidate); } catch (e) { if (!ignoreOffer) throw e; }
        }
      } catch (e) { console.error(e); }
    },
    async shareScreen() {
      screen = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 15 }, audio: false });
      const track = screen.getVideoTracks()[0];
      track.contentHint = 'detail';
      screenSender = pc.addTrack(track, screen);
      track.onended = () => this.stopScreen();        // the browser's own "Stop sharing" button
      send({ t: 'icall.share', call_id: callId, on: true });
      return screen;
    },
    stopScreen() {
      if (!screen) return;
      screen.getTracks().forEach((t) => t.stop());
      try { if (screenSender) pc.removeTrack(screenSender); } catch { /* closed */ }
      screen = null; screenSender = null;
      send({ t: 'icall.share', call_id: callId, on: false });
    },
    sharing: () => !!screen,
    mute(on) { mic && mic.getAudioTracks().forEach((t) => { t.enabled = !on; }); },
    close() {
      try { [mic, screen].forEach((s) => s && s.getTracks().forEach((t) => t.stop())); pc.close(); } catch { /* closed */ }
    },
  };
}
