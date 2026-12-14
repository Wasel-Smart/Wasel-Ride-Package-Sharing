import { useEffect, useRef, useState } from 'react';
import { AlertCircle, Camera, CheckCircle2, RotateCcw, X, LoaderCircle } from 'lucide-react';
import { Button } from '../../components/ui/button';
import { Card, CardContent } from '../../components/ui/card';

interface CameraCaptureProps {
  onCapture: (file: File) => void;
  onCancel: () => void;
  facingMode?: 'user' | 'environment';
  aspectRatio?: number;
  showFaceGuide?: boolean;
}

export function CameraCapture({
  onCapture,
  onCancel,
  facingMode = 'user',
  aspectRatio = 1,
  showFaceGuide = true,
}: CameraCaptureProps) {
  const [activeFacingMode, setActiveFacingMode] = useState(facingMode);
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [captured, setCaptured] = useState<Blob | null>(null);
  const [permissionDenied, setPermissionDenied] = useState(false);
  const [isCapturing, setIsCapturing] = useState(false);
  const animationRef = useRef<number | undefined>(undefined);

  useEffect(() => {
    let cancelled = false;
    const initCamera = async () => {
      try {
        const mediaStream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: activeFacingMode,
            width: { ideal: 1280 },
            height: { ideal: 720 },
            aspectRatio,
          },
          audio: false,
        });
        if (cancelled) {
          mediaStream.getTracks().forEach(track => track.stop());
          return;
        }
        setStream(mediaStream);
        setPermissionDenied(false);
      } catch (err) {
        if (cancelled) {return;}
        setPermissionDenied(true);
        setError(err instanceof Error ? err.message : 'Camera access denied');
      }
    };

    initCamera();

    return () => {
      cancelled = true;
      if (animationRef.current) {cancelAnimationFrame(animationRef.current);}
    };
  }, [activeFacingMode, aspectRatio]);

  useEffect(() => () => {
    stream?.getTracks().forEach(track => track.stop());
  }, [stream]);

  const capture = async () => {
    if (!videoRef.current || !canvasRef.current || isCapturing) {return;}

    setIsCapturing(true);
    try {
      if (animationRef.current) {cancelAnimationFrame(animationRef.current);}
      const video = videoRef.current;
      const canvas = canvasRef.current;
      const ctx = canvas.getContext('2d', { willReadFrequently: true })!;

      const size = Math.min(video.videoWidth, video.videoHeight);
      const sx = (video.videoWidth - size) / 2;
      const sy = (video.videoHeight - size) / 2;

      canvas.width = size;
      canvas.height = size;
      ctx.drawImage(video, sx, sy, size, size, 0, 0, size, size);

      canvas.toBlob(blob => {
        if (blob) {
          setCaptured(blob);
        }
        setIsCapturing(false);
      }, 'image/jpeg', 0.9);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Capture failed');
      setIsCapturing(false);
    }
  };

  const retake = () => {
    setCaptured(null);
  };

  const switchCamera = async () => {
    if (animationRef.current) {cancelAnimationFrame(animationRef.current);}
    setStream(null);
    setActiveFacingMode(current => current === 'user' ? 'environment' : 'user');
    setError(null);
  };

  const drawFaceGuide = () => {
    if (!videoRef.current || !canvasRef.current || !showFaceGuide) {return;}

    const video = videoRef.current;
    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d')!;

    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    ctx.drawImage(video, 0, 0);

    const centerX = canvas.width / 2;
    const centerY = canvas.height / 2;
    const radius = Math.min(canvas.width, canvas.height) * 0.35;

    ctx.save();
    ctx.globalCompositeOperation = 'destination-out';
    ctx.beginPath();
    ctx.ellipse(centerX, centerY - radius * 0.1, radius, radius * 1.2, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    ctx.strokeStyle = '#00E5FF';
    ctx.lineWidth = 3;
    ctx.setLineDash([10, 10]);
    ctx.beginPath();
    ctx.ellipse(centerX, centerY - radius * 0.1, radius, radius * 1.2, 0, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = '#00E5FF';
    ctx.font = '14px system-ui';
    ctx.textAlign = 'center';
    ctx.fillText('Align your face within the oval', centerX, centerY + radius * 1.4);

    animationRef.current = requestAnimationFrame(drawFaceGuide);
  };

  useEffect(() => {
    if (stream && videoRef.current && !captured) {
      videoRef.current.srcObject = stream;
      videoRef.current.play();
      if (showFaceGuide) {drawFaceGuide();}
    }
    return () => {
      if (animationRef.current) {cancelAnimationFrame(animationRef.current);}
    };
  }, [stream, captured, showFaceGuide]);

  if (permissionDenied) {
    return (
      <Card className="text-center">
        <CardContent className="py-12 px-6 space-y-4">
          <div className="mx-auto w-16 h-16 rounded-full bg-red-100 flex items-center justify-center">
            <X className="h-8 w-8 text-red-600" />
          </div>
          <h3 className="text-lg font-semibold">{t('camera.permissionDenied')}</h3>
          <p className="text-sm text-muted-foreground">{t('camera.permissionDescription')}</p>
          <div className="flex gap-3 justify-center">
            <Button variant="outline" onClick={onCancel}>
              <X className="h-4 w-4" /> {t('camera.cancel')}
            </Button>
          </div>
        </CardContent>
      </Card>
    );
  }

  if (!stream) {
    return (
      <Card className="text-center">
        <CardContent className="py-12 px-6">
          <LoaderCircle className="mx-auto h-8 w-8 animate-spin text-primary" />
          <p className="mt-3 text-sm text-muted-foreground">{t('camera.starting')}</p>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="relative">
      <div className="relative aspect-square overflow-hidden rounded-2xl bg-black">
        <video
          ref={videoRef}
          className="w-full h-full object-cover"
          playsInline
          autoPlay
          muted
          aria-hidden="true"
        />
        {showFaceGuide && !captured && (
          <canvas
            ref={canvasRef}
            className="absolute inset-0 w-full h-full pointer-events-none"
            aria-hidden="true"
          />
        )}
        {captured && (
          <canvas
            ref={canvasRef}
            className="absolute inset-0 w-full h-full"
            aria-hidden="true"
          />
        )}
      </div>

      <div className="absolute bottom-0 left-0 right-0 p-4 md:p-6 bg-gradient-to-t from-black/80 to-transparent">
        <div className="mx-auto max-w-xl space-y-4">
          {!captured ? (
            <div className="flex items-center justify-center gap-4">
              <Button
                variant="ghost"
                size="icon"
                className="h-12 w-12 rounded-full bg-white/10 text-white hover:bg-white/20"
                onClick={switchCamera}
                aria-label={t('camera.switchCamera')}
              >
                <RotateCcw className="h-5 w-5" />
              </Button>

              <Button
                onClick={capture}
                disabled={isCapturing}
                size="lg"
                className="h-16 w-16 rounded-full bg-primary text-primary-foreground shadow-xl hover:scale-105 transition-transform"
                aria-label={t('camera.capture')}
              >
                {isCapturing ? (
                  <LoaderCircle className="h-6 w-6 animate-spin" />
                ) : (
                  <span className="relative">
                    <span className="absolute inset-0 rounded-full border-4 border-white/30 animate-ping" />
                    <Camera className="h-7 w-7 relative" />
                  </span>
                )}
              </Button>

              <Button
                variant="ghost"
                size="icon"
                className="h-12 w-12 rounded-full bg-white/10 text-white hover:bg-white/20"
                onClick={onCancel}
                aria-label={t('camera.cancel')}
              >
                <X className="h-5 w-5" />
              </Button>
            </div>
          ) : (
            <div className="flex items-center justify-center gap-4">
              <Button variant="outline" onClick={retake} className="gap-2 min-w-[140px]">
                <RotateCcw className="h-4 w-4" /> {t('camera.retake')}
              </Button>
              <Button onClick={() => onCapture(new File([captured!], `capture-${Date.now()}.jpg`, { type: 'image/jpeg' }))} className="gap-2 min-w-[140px] bg-emerald-600 hover:bg-emerald-600/90">
                <CheckCircle2 className="h-4 w-4" /> {t('camera.usePhoto')}
              </Button>
            </div>
          )}

          <p className="text-center text-xs text-white/70">
            {showFaceGuide && !captured ? t('camera.faceGuideHint') : t('camera.photoCaptured')}
          </p>
        </div>
      </div>

      {error && (
        <div className="absolute top-4 left-4 right-4 z-10">
          <div className="mx-auto max-w-xl rounded-md border border-red-500/40 bg-red-500/10 p-3 text-sm text-red-100 flex items-center gap-2">
            <AlertCircle className="h-4 w-4" />
            <span>{error}</span>
          </div>
        </div>
      )}
    </div>
  );
}

function t(key: string): string {
  const translations: Record<string, string> = {
    'camera.permissionDenied': 'Camera Access Denied',
    'camera.permissionDescription': 'Please enable camera access in your browser settings to take a selfie.',
    'camera.cancel': 'Cancel',
    'camera.starting': 'Starting camera...',
    'camera.switchCamera': 'Switch camera',
    'camera.capture': 'Take photo',
    'camera.retake': 'Retake',
    'camera.usePhoto': 'Use photo',
    'camera.faceGuideHint': 'Position your face within the oval guide',
    'camera.photoCaptured': 'Photo captured - review and confirm',
  };
  return translations[key] || key;
}
