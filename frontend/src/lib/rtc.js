/*
 * Browser call (audio only) — shared by the staff app and the customer widget.
 * The caller (customer) makes the offer; the colleague answers. Signals go through Noxdock's
 * websocket as {t: 'call.signal', call_id, data: {type: 'offer'|'answer'|'candidate', ...}}.
 */
export function createCall({ callId, iceServers, send, onRemote, onState }) {
  const pc = new RTCPeerConnection({ iceServers: iceServers || [] });
  let local = null;
  const pending = [];
  pc.onicecandidate = (e) => { if (e.candidate) send({ t: 'call.signal', call_id: callId, data: { type: 'candidate', candidate: e.candidate.toJSON() } }); };
  pc.ontrack = (e) => onRemote && onRemote(e.streams[0]);
  pc.onconnectionstatechange = () => onState && onState(pc.connectionState);

  async function mic() {
    local = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }, video: false });
    local.getTracks().forEach((t) => pc.addTrack(t, local));
  }

  return {
    async offer() {
      await mic();
      const o = await pc.createOffer({ offerToReceiveAudio: true });
      await pc.setLocalDescription(o);
      send({ t: 'call.signal', call_id: callId, data: { type: 'offer', sdp: o.sdp } });
    },
    async signal(data) {
      if (!data) return;
      if (data.type === 'offer') {
        if (!local) await mic();
        await pc.setRemoteDescription({ type: 'offer', sdp: data.sdp });
        while (pending.length) await pc.addIceCandidate(pending.shift());
        const a = await pc.createAnswer();
        await pc.setLocalDescription(a);
        send({ t: 'call.signal', call_id: callId, data: { type: 'answer', sdp: a.sdp } });
      } else if (data.type === 'answer') {
        await pc.setRemoteDescription({ type: 'answer', sdp: data.sdp });
        while (pending.length) await pc.addIceCandidate(pending.shift());
      } else if (data.type === 'candidate' && data.candidate) {
        if (pc.remoteDescription) await pc.addIceCandidate(data.candidate).catch(() => {});
        else pending.push(data.candidate);
      }
    },
    mute(on) { local && local.getAudioTracks().forEach((t) => { t.enabled = !on; }); },
    close() { try { local && local.getTracks().forEach((t) => t.stop()); pc.close(); } catch { /* closed */ } },
  };
}

// A soft two-tone ring while a call or chat waits (Web Audio, no asset)
let ringTimer = null;
export function ring(on) {
  if (!on) { clearInterval(ringTimer); ringTimer = null; return; }
  if (ringTimer) return;
  const beep = () => {
    try {
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      [0, 0.22].forEach((delay, i) => {
        const o = ctx.createOscillator(); const g = ctx.createGain();
        o.frequency.value = i ? 660 : 880; o.type = 'sine';
        g.gain.setValueAtTime(0.0001, ctx.currentTime + delay);
        g.gain.exponentialRampToValueAtTime(0.18, ctx.currentTime + delay + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + delay + 0.2);
        o.connect(g); g.connect(ctx.destination); o.start(ctx.currentTime + delay); o.stop(ctx.currentTime + delay + 0.22);
      });
      setTimeout(() => ctx.close(), 800);
    } catch { /* no audio */ }
  };
  beep();
  ringTimer = setInterval(beep, 2400);
}
