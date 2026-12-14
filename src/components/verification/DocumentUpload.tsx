import { useEffect, useState, type ChangeEvent } from 'react';
import { Camera, FileCheck2, FileText, ImagePlus, Trash2, Upload } from 'lucide-react';
import { Button } from '../ui/button';
import { Card, CardContent } from '../ui/card';
import { CameraCapture } from './CameraCapture';

interface DocumentRequirement {
  type: string;
  label: string;
  description: string;
  accept: string;
  icon: React.ReactNode;
  why: string;
  captureMode: 'camera' | 'upload' | 'both';
  required: boolean;
}

interface DocumentUploadProps {
  requirement: DocumentRequirement;
  file: File | null;
  onChange: (file: File | null) => void;
  disabled?: boolean;
}

const MAX_DOCUMENT_SIZE = 10 * 1024 * 1024;

export function DocumentUpload({ requirement, file, onChange, disabled = false }: DocumentUploadProps) {
  const [cameraOpen, setCameraOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!file?.type.startsWith('image/')) {
      setPreviewUrl(null);
      return undefined;
    }
    const url = URL.createObjectURL(file);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  const acceptFile = (candidate: File | undefined) => {
    if (!candidate) {return;}
    const allowedTypes = requirement.accept.split(',').map(value => value.trim());
    const accepted = allowedTypes.some(type =>
      type.endsWith('/*') ? candidate.type.startsWith(type.slice(0, -1)) : candidate.type === type,
    );
    if (!accepted) {
      setError('Choose a file in the accepted format.');
      return;
    }
    if (candidate.size > MAX_DOCUMENT_SIZE) {
      setError('Files must be 10 MB or smaller.');
      return;
    }
    if (candidate.size === 0) {
      setError('This file is empty. Choose another document.');
      return;
    }
    setError(null);
    onChange(candidate);
  };

  const onSelect = (event: ChangeEvent<HTMLInputElement>) => {
    acceptFile(event.target.files?.[0]);
    event.target.value = '';
  };

  return (
    <Card className={file ? 'border-emerald-500/40' : undefined}>
      <CardContent className="space-y-3 p-4">
        <div className="flex items-start gap-3">
          <span className="mt-0.5 text-primary" aria-hidden="true">{requirement.icon}</span>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <h3 className="text-sm font-semibold">{requirement.label}</h3>
              <span className="text-xs text-muted-foreground">{requirement.required ? 'Required' : 'Optional'}</span>
            </div>
            <p className="mt-1 text-xs text-muted-foreground">{requirement.description}</p>
            <p className="mt-1 text-xs text-muted-foreground">{requirement.why}</p>
          </div>
        </div>

        {file ? (
          <div className="space-y-2">
            {previewUrl && (
              <img src={previewUrl} alt={`${requirement.label} preview`} className="h-32 w-full rounded-md object-cover" />
            )}
            <div className="flex items-center gap-2 rounded-md bg-muted p-2 text-xs">
              <FileCheck2 className="h-4 w-4 shrink-0 text-emerald-600" />
              <span className="min-w-0 flex-1 truncate">{file.name}</span>
              <span className="shrink-0 text-muted-foreground">{Math.max(1, Math.round(file.size / 1024))} KB</span>
            </div>
            <Button type="button" variant="outline" size="sm" disabled={disabled} onClick={() => onChange(null)} className="w-full gap-2">
              <Trash2 className="h-4 w-4" /> Remove file
            </Button>
          </div>
        ) : (
          <div className="flex flex-wrap gap-2">
            {requirement.captureMode !== 'camera' && (
              <label className="flex-1">
                <span className="sr-only">Upload {requirement.label}</span>
                <input type="file" className="sr-only" accept={requirement.accept} disabled={disabled} onChange={onSelect} />
                <span className={`inline-flex h-9 w-full cursor-pointer items-center justify-center gap-2 rounded-md border border-input bg-background px-3 text-sm font-medium ${disabled ? 'pointer-events-none opacity-50' : 'hover:bg-accent'}`}>
                  <Upload className="h-4 w-4" /> Choose file
                </span>
              </label>
            )}
            {requirement.captureMode !== 'upload' && (
              <Button type="button" variant="outline" disabled={disabled} onClick={() => setCameraOpen(true)} className="flex-1 gap-2">
                {requirement.captureMode === 'camera' ? <Camera className="h-4 w-4" /> : <ImagePlus className="h-4 w-4" />}
                {requirement.captureMode === 'camera' ? 'Take photo' : 'Use camera'}
              </Button>
            )}
            {requirement.captureMode === 'upload' && <FileText className="sr-only" aria-hidden="true" />}
          </div>
        )}

        {error && <p className="text-xs text-destructive" role="alert">{error}</p>}
      </CardContent>

      {cameraOpen && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center overflow-y-auto bg-black/80 p-4" role="dialog" aria-modal="true" aria-label={`Capture ${requirement.label}`}>
          <div className="w-full max-w-xl">
            <CameraCapture
              facingMode={requirement.type === 'selfie' ? 'user' : 'environment'}
              showFaceGuide={requirement.type === 'selfie'}
              onCapture={captured => {
                acceptFile(captured);
                setCameraOpen(false);
              }}
              onCancel={() => setCameraOpen(false)}
            />
          </div>
        </div>
      )}
    </Card>
  );
}
