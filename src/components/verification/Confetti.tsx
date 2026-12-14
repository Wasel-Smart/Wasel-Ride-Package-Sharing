import { useEffect, useRef, useState } from 'react';

const COLORS = ['#00E5FF', '#72C70D', '#FFBE5C', '#FF8A0B', '#FF6B6B', '#A855F7', '#EC4899'];

interface ConfettiPiece {
  x: number;
  y: number;
  size: number;
  color: string;
  velocityX: number;
  velocityY: number;
  rotation: number;
  rotationSpeed: number;
}

export function Confetti({ count = 100, duration = 5000 }: { count?: number; duration?: number }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext('2d');
    if (!canvas || !context || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {return;}

    const scale = window.devicePixelRatio || 1;
    const resize = () => {
      canvas.width = window.innerWidth * scale;
      canvas.height = window.innerHeight * scale;
      context.setTransform(scale, 0, 0, scale, 0, 0);
    };
    resize();
    window.addEventListener('resize', resize);

    const pieces: ConfettiPiece[] = Array.from({ length: Math.max(0, count) }, () => ({
      x: Math.random() * window.innerWidth,
      y: -20 - Math.random() * window.innerHeight * 0.25,
      size: 5 + Math.random() * 7,
      color: COLORS[Math.floor(Math.random() * COLORS.length)] ?? '#00E5FF',
      velocityX: (Math.random() - 0.5) * 2,
      velocityY: 2 + Math.random() * 3,
      rotation: Math.random() * Math.PI,
      rotationSpeed: (Math.random() - 0.5) * 0.15,
    }));

    const startedAt = performance.now();
    let previousAt = startedAt;
    let frame = 0;
    const animate = (now: number) => {
      const elapsed = now - startedAt;
      const delta = Math.min((now - previousAt) / 16.67, 3);
      previousAt = now;
      context.clearRect(0, 0, window.innerWidth, window.innerHeight);
      context.globalAlpha = Math.max(0, 1 - elapsed / duration);
      for (const piece of pieces) {
        piece.x += piece.velocityX * delta;
        piece.y += piece.velocityY * delta;
        piece.rotation += piece.rotationSpeed * delta;
        context.save();
        context.translate(piece.x, piece.y);
        context.rotate(piece.rotation);
        context.fillStyle = piece.color;
        context.fillRect(-piece.size / 2, -piece.size / 2, piece.size, piece.size * 0.7);
        context.restore();
      }
      context.globalAlpha = 1;
      if (elapsed < duration) {frame = requestAnimationFrame(animate);}
      else {context.clearRect(0, 0, window.innerWidth, window.innerHeight);}
    };
    frame = requestAnimationFrame(animate);

    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('resize', resize);
      context.clearRect(0, 0, window.innerWidth, window.innerHeight);
    };
  }, [count, duration]);

  return <canvas ref={canvasRef} className="pointer-events-none fixed inset-0 z-50 h-full w-full" aria-hidden="true" />;
}

export function ConfettiBurst({ trigger = true, count = 50 }: { trigger?: boolean; count?: number }) {
  const [show, setShow] = useState(false);

  useEffect(() => {
    if (!trigger) {
      setShow(false);
      return undefined;
    }
    setShow(true);
    const timer = setTimeout(() => setShow(false), 3000);
    return () => clearTimeout(timer);
  }, [trigger]);

  return show ? <Confetti count={count} duration={3000} /> : null;
}
