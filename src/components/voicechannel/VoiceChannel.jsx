import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  LiveKitRoom,
  useConnectionState,
  useLocalParticipant,
  useParticipants,
  useRoomContext,
} from '@livekit/components-react';
import { ConnectionState, Track } from 'livekit-client';
import '@livekit/components-styles';
import VoiceService from '../../services/VoiceService';
import { useScreenShare } from '../../hooks/useScreenShare';
import VoiceAudioRenderer from './VoiceAudioRenderer';

import rnnoiseWasmPath from '@sapphi-red/web-noise-suppressor/rnnoise.wasm?url';
import rnnoiseSimdWasmPath from '@sapphi-red/web-noise-suppressor/rnnoise_simd.wasm?url';
import rnnoiseWorkletPath from '@sapphi-red/web-noise-suppressor/rnnoiseWorklet.js?url';

// WASM ikili önbelleği — processor yeniden başlatılırken tekrar indirilmez
let _cachedWasmBinary = null;
async function getRnnoiseWasm() {
  if (!_cachedWasmBinary) {
    const { loadRnnoise } = await import('@sapphi-red/web-noise-suppressor');
    _cachedWasmBinary = await loadRnnoise({ url: rnnoiseWasmPath, simdUrl: rnnoiseSimdWasmPath });
  }
  return _cachedWasmBinary;
}

class MicrophoneAudioProcessor {
  name = 'microphone-audio';
  processedTrack = undefined;
  #audioContext;
  #graph;
  #gainValue = 1;
  #isolationEnabled = false;
  #isolationUpdate = Promise.resolve();

  async init({ track, audioContext }) {
    this.#audioContext = audioContext;
    const source = audioContext.createMediaStreamSource(new MediaStream([track]));
    const gain = audioContext.createGain();
    gain.gain.value = this.#gainValue;
    const destination = audioContext.createMediaStreamDestination();

    source.connect(gain);
    gain.connect(destination);
    this.#graph = { track, source, gain, output: gain, filter: null, filterUnavailable: false };
    this.processedTrack = destination.stream.getAudioTracks()[0];
    this.#syncIsolation();
  }

  async restart(options) {
    this.destroy();
    // LiveKit mikrofonu değiştirirken restart'a AudioContext göndermeyebilir.
    await this.init({ ...options, audioContext: options.audioContext ?? this.#audioContext });
  }

  destroy() {
    const graph = this.#graph;
    this.#graph = undefined;
    if (!graph) return;

    graph.source.disconnect();
    graph.filter?.disconnect();
    graph.filter?.destroy();
    graph.gain.disconnect();
    this.processedTrack?.stop();
    this.processedTrack = undefined;
  }

  setGain(value) {
    this.#gainValue = value;
    if (this.#graph) this.#graph.gain.gain.value = value;
  }

  setIsolationEnabled(enabled) {
    if (this.#isolationEnabled === enabled) return;
    this.#isolationEnabled = enabled;
    this.#syncIsolation();
  }

  #setPath(graph, output) {
    if (graph.output === output) return;
    graph.source.disconnect();
    if (graph.output !== graph.gain) graph.output.disconnect();
    if (output !== graph.gain) output.connect(graph.gain);
    graph.source.connect(output);
    graph.output = output;
  }

  async #loadFilter(graph) {
    const audioContext = this.#audioContext;
    // RNNoise 48 kHz bekler. Diğer hızlarda tarayıcı bastırması kullanılır.
    if (audioContext.sampleRate !== 48_000 || !audioContext.audioWorklet) {
      graph.filterUnavailable = true;
      return;
    }

    try {
      const wasmBinary = await getRnnoiseWasm();
      const { RnnoiseWorkletNode } = await import('@sapphi-red/web-noise-suppressor');
      await audioContext.audioWorklet.addModule(rnnoiseWorkletPath);
      if (this.#graph !== graph) return;

      const filter = new RnnoiseWorkletNode(audioContext, { wasmBinary, maxChannels: 1 });
      graph.filter = filter;
      filter.addEventListener('processorerror', () => {
        if (this.#graph !== graph) return;
        this.#setPath(graph, graph.gain);
        filter.destroy();
        graph.filter = null;
        graph.filterUnavailable = true;
        this.#syncIsolation();
      }, { once: true });
    } catch (err) {
      graph.filterUnavailable = true;
      console.warn('RNNoise başlatılamadı, tarayıcı gürültü bastırması kullanılacak:', err);
    }
  }

  #syncIsolation() {
    const graph = this.#graph;
    if (!graph) return;

    this.#isolationUpdate = this.#isolationUpdate.then(async () => {
      if (this.#graph !== graph) return;
      if (this.#isolationEnabled && !graph.filter && !graph.filterUnavailable) {
        await this.#loadFilter(graph);
      }
      if (this.#graph !== graph) return;

      const filter = this.#isolationEnabled ? graph.filter : null;
      if (!filter) this.#setPath(graph, graph.gain);

      const { track } = graph;
      const noiseSuppression = !filter;
      if (track.getSettings().noiseSuppression !== noiseSuppression) {
        try {
          await track.applyConstraints({ ...track.getConstraints(), noiseSuppression });
        } catch (err) {
          console.warn('Mikrofon gürültü bastırma ayarı uygulanamadı:', err);
        }
      }

      if (
        this.#graph === graph &&
        this.#isolationEnabled &&
        filter &&
        graph.filter === filter &&
        track.getSettings().noiseSuppression !== true
      ) {
        this.#setPath(graph, filter);
      }
    }).catch((err) => {
      console.warn('Mikrofon izolasyonu güncellenemedi:', err);
    });
  }
}

/**
 * ── MİKROFON, KONTROL VE EKRAN PAYLAŞIMI KÖPRÜSÜ ──
 */
function VoiceRoomBridge({
  onVoiceStateChange,
  onMicrophoneUnavailable,
  onScreenShareStarted,
  inputDevice,
  outputDevice,
  inputVolume,
  isMicMuted,
  noiseSuppressionEnabled,
}) {
  const { localParticipant, isMicrophoneEnabled, microphoneTrack } = useLocalParticipant();
  const participants = useParticipants();
  const room = useRoomContext();
  const connectionState = useConnectionState(room);

  const processorRef = useRef(null);
  const audioTrack = microphoneTrack?.track;

  const {
    isScreenSharing,
    remoteScreenShares,
    isStartingScreenShare,
    screenShareError,
    startScreenShare,
    stopScreenShare,
  } = useScreenShare({ onStarted: onScreenShareStarted });

  // Odaya önce mikrofonsuz bağlanılır. ICE bağlantısı tamamlandıktan sonra
  // global mute durumu LiveKit'e uygulanır. Böylece tarayıcı mikrofon iznini
  // reddetse bile kullanıcı kanala dinleyici olarak katılabilir.
  useEffect(() => {
    if (!localParticipant || connectionState !== ConnectionState.Connected) return undefined;

    const shouldEnable = !isMicMuted;
    if (isMicrophoneEnabled === shouldEnable) return undefined;

    let cancelled = false;
    localParticipant.setMicrophoneEnabled(shouldEnable).catch((error) => {
      if (!cancelled && shouldEnable) onMicrophoneUnavailable?.(error);
    });

    return () => {
      cancelled = true;
    };
  }, [
    connectionState,
    isMicMuted,
    isMicrophoneEnabled,
    localParticipant,
    onMicrophoneUnavailable,
  ]);

  // 1. GİRİŞ CİHAZI (MİKROFON) DEĞİŞİMİ
  useEffect(() => {
    if (!inputDevice || room.state !== 'connected') return;
    room.switchActiveDevice('audioinput', inputDevice).catch(err => {
      console.warn("Giriş cihazı değiştirilemedi:", err);
    });
  }, [inputDevice, room]);

  // 2. ÇIKIŞ CİHAZI (HOPARLÖR) DEĞİŞİMİ
  useEffect(() => {
    if (!outputDevice || room.state !== 'connected') return;
    room.switchActiveDevice('audiooutput', outputDevice).catch(err => {
      console.warn("Çıkış cihazı değiştirilemedi:", err);
    });
  }, [outputDevice, room]);

  // İşlemci mikrofon kanalına bağlıdır. Ayar değişiklikleri kanalı yeniden başlatmaz.
  useEffect(() => {
    if (!audioTrack) return;

    const processor = new MicrophoneAudioProcessor();
    processorRef.current = processor;
    audioTrack.setProcessor(processor).catch((err) => {
      console.warn('Mikrofon ses işlemcisi başlatılamadı:', err);
    });
    return () => {
      processorRef.current = null;
      audioTrack.stopProcessor().catch((err) => {
        console.warn('Mikrofon ses işlemcisi durdurulamadı:', err);
      });
    };
  }, [audioTrack]);

  useEffect(() => {
    processorRef.current?.setGain(inputVolume / 100);
    processorRef.current?.setIsolationEnabled(noiseSuppressionEnabled);
  }, [audioTrack, inputVolume, noiseSuppressionEnabled]);

  const toggleMute = useCallback(() => {
    localParticipant.setMicrophoneEnabled(!isMicrophoneEnabled);
  }, [localParticipant, isMicrophoneEnabled]);

  const disconnect = useCallback(() => {
    room.disconnect();
  }, [room]);

  useEffect(() => {
    if (!onVoiceStateChange) return;

    // LocalParticipant nesnesi sinyalleşme sırasında da oluşur. Presence'a
    // katılımı ancak ICE/peer connection gerçekten kurulduktan sonra bildir;
    // aksi halde başarısız bir bağlantı kısa süreliğine "bağlandı" görünür.
    if (connectionState !== ConnectionState.Connected) {
      onVoiceStateChange(null);
      return;
    }

    const participantInfo = participants.map((p) => ({
      identity: p.identity,
      name: p.name || p.identity,
      isMuted: !p.isMicrophoneEnabled,
      isSpeaking: p.isSpeaking,
      isLocal: p === localParticipant,
      isScreenSharing: (() => {
        const pub = p.getTrackPublication(Track.Source.ScreenShare);
        return !!(pub && pub.track);
      })(),
    }));

    onVoiceStateChange({
      isMuted: isMicMuted,
      participants: participantInfo,
      toggleMute,
      disconnect,
      isScreenSharing,
      startScreenShare,
      stopScreenShare,
      remoteScreenShares,
      isStartingScreenShare,
      screenShareError,
    });
  }, [
    isMicrophoneEnabled,
    participants,
    toggleMute,
    disconnect,
    onVoiceStateChange,
    localParticipant,
    isScreenSharing,
    startScreenShare,
    stopScreenShare,
    remoteScreenShares,
    isStartingScreenShare,
    screenShareError,
    isMicMuted,
    connectionState,
  ]);

  return null;
}

/**
 * ── ANA VOICE CHANNEL BİLEŞENİ ──
 */
const VoiceChannel = ({
  roomId, clanId, userId, userName, onLeaveRoom, onVoiceStateChange,
  onMicrophoneUnavailable,
  onScreenShareStarted,
  inputDevice, outputDevice, inputVolume, outputVolume, isMicMuted,
  userVolumes, noiseSuppressionEnabled,
}) => {
  const [token, setToken] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const serverUrl = import.meta.env.VITE_LIVEKIT_URL || 'ws://192.168.5.122:7880';

  useEffect(() => {
    const abortController = new AbortController();

    const fetchToken = async () => {
      try {
        setLoading(true);
        setError(null);
        const data = await VoiceService.joinRoom(roomId, clanId, abortController.signal);
        if (data && data.token) setToken(data.token);
        else throw new Error('Odadan geçerli bir token alınamadı.');
      } catch (err) {
        if (err.name !== 'AbortError') setError(err.message);
      } finally {
        setLoading(false);
      }
    };

    if (roomId && userId && userName) fetchToken();
    else {
      setLoading(false);
      setError('Bağlanmak için roomId, userId ve userName bilgileri gereklidir.');
    }

    return () => abortController.abort();
  }, [roomId, clanId, userId, userName]);

  const handleDisconnect = () => {
    setToken(null);
    if (onVoiceStateChange) onVoiceStateChange(null);
    if (onLeaveRoom) onLeaveRoom();
  };

  if (loading) return <div className="flex justify-center items-center p-8 h-full"><p className="text-gray-400">Bağlanıyor...</p></div>;
  if (error) return <div className="flex flex-col justify-center items-center p-8"><p className="text-red-500 mb-4">{error}</p></div>;
  if (!token) return null;

  return (
    <LiveKitRoom
      video={false}
      audio={false}
      token={token}
      serverUrl={serverUrl}
      connect={true}
      onDisconnected={handleDisconnect}
      options={{
        audioCaptureDefaults: {
          deviceId: inputDevice || undefined,
          echoCancellation: true,
          // RNNoise hazır olana kadar tarayıcı bastırması kullanılabilir.
          noiseSuppression: true,
          // Kısık mikrofonların konuşma seviyesine çekilmesi için gerekli
          autoGainControl: true,
          suppressLocalAudioPlayback: true
        },
      }}
      style={{ position: 'absolute', width: 0, height: 0, overflow: 'hidden' }}
    >
      <VoiceAudioRenderer
        volume={typeof outputVolume === 'number' ? outputVolume / 100 : 1}
        userVolumes={userVolumes || {}}
      />

      <VoiceRoomBridge
        onVoiceStateChange={onVoiceStateChange}
        onMicrophoneUnavailable={onMicrophoneUnavailable}
        onScreenShareStarted={onScreenShareStarted}
        inputDevice={inputDevice}
        outputDevice={outputDevice}
        inputVolume={inputVolume}
        isMicMuted={isMicMuted}
        noiseSuppressionEnabled={noiseSuppressionEnabled}
      />
    </LiveKitRoom>
  );
};

export default VoiceChannel;
