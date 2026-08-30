import React, { useEffect, useRef } from "react";

interface AudioVisualizerProps {
  stream: MediaStream | null;
  isRecording: boolean;
  isPaused?: boolean;
  barColor?: string;
  height?: number;
}

export const AudioVisualizer: React.FC<AudioVisualizerProps> = ({
  stream,
  isRecording,
  isPaused = false,
  barColor = "#6366f1",
  height = 70,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const animationFrameRef = useRef<number | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const sourceRef = useRef<MediaStreamAudioSourceNode | null>(null);

  useEffect(() => {
    if (!stream || !isRecording || isPaused) {
      if (animationFrameRef.current) {
        cancelAnimationFrame(animationFrameRef.current);
      }
      // Draw resting wave
      drawIdleWave();
      return;
    }

    try {
      const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
      const ctx = new AudioContextClass();
      audioContextRef.current = ctx;

      const analyser = ctx.createAnalyser();
      analyser.fftSize = 64;
      analyser.smoothingTimeConstant = 0.8;
      analyserRef.current = analyser;

      const source = ctx.createMediaStreamSource(stream);
      source.connect(analyser);
      sourceRef.current = source;

      const bufferLength = analyser.frequencyBinCount;
      const dataArray = new Uint8Array(bufferLength);

      const canvas = canvasRef.current;
      if (!canvas) return;
      const canvasCtx = canvas.getContext("2d");
      if (!canvasCtx) return;

      const render = () => {
        animationFrameRef.current = requestAnimationFrame(render);
        analyser.getByteFrequencyData(dataArray);

        canvasCtx.clearRect(0, 0, canvas.width, canvas.height);

        const barCount = 28;
        const totalWidth = canvas.width;
        const barWidth = Math.max(3, (totalWidth / barCount) - 3);
        let x = 3;

        for (let i = 0; i < barCount; i++) {
          const dataIndex = Math.floor((i / barCount) * bufferLength);
          const rawValue = dataArray[dataIndex] || 0;
          const normalized = rawValue / 255;
          const minHeight = 4;
          const dynamicHeight = Math.max(minHeight, normalized * (canvas.height - 8));

          const gradient = canvasCtx.createLinearGradient(0, canvas.height, 0, 0);
          gradient.addColorStop(0, "#0891b2"); // cyan-600
          gradient.addColorStop(0.5, "#22d3ee"); // cyan-400
          gradient.addColorStop(1, "#67e8f9"); // cyan-300

          canvasCtx.fillStyle = gradient;
          canvasCtx.shadowColor = "rgba(34, 211, 238, 0.4)";
          canvasCtx.shadowBlur = 8;
          const y = (canvas.height - dynamicHeight) / 2;
          
          // Draw rounded pill bar
          canvasCtx.beginPath();
          canvasCtx.roundRect(x, y, barWidth, dynamicHeight, barWidth / 2);
          canvasCtx.fill();
          canvasCtx.shadowBlur = 0; // reset

          x += barWidth + 3;
        }
      };

      render();
    } catch (e) {
      console.warn("Audio visualizer error:", e);
      drawIdleWave();
    }

    return () => {
      if (animationFrameRef.current) {
        cancelAnimationFrame(animationFrameRef.current);
      }
      if (audioContextRef.current && audioContextRef.current.state !== "closed") {
        audioContextRef.current.close().catch(() => {});
      }
    };
  }, [stream, isRecording, isPaused]);

  const drawIdleWave = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const canvasCtx = canvas.getContext("2d");
    if (!canvasCtx) return;

    canvasCtx.clearRect(0, 0, canvas.width, canvas.height);
    const barCount = 28;
    const totalWidth = canvas.width;
    const barWidth = Math.max(3, (totalWidth / barCount) - 3);
    let x = 3;

    for (let i = 0; i < barCount; i++) {
      // Subtle sine wave pattern for idle state
      const idleHeight = 4 + Math.sin(i * 0.4) * 2;
      canvasCtx.fillStyle = "rgba(34, 211, 238, 0.18)";
      const y = (canvas.height - idleHeight) / 2;
      
      canvasCtx.beginPath();
      canvasCtx.roundRect(x, y, barWidth, idleHeight, barWidth / 2);
      canvasCtx.fill();

      x += barWidth + 3;
    }
  };

  useEffect(() => {
    drawIdleWave();
  }, []);

  return (
    <div className="w-full flex items-center justify-center overflow-hidden py-1">
      <canvas
        ref={canvasRef}
        width={320}
        height={height}
        className="w-full max-w-[340px] h-[70px] rounded-lg"
      />
    </div>
  );
};
