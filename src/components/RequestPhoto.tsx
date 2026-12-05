import { useEffect, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import type { Language } from '../domain/types';
import { deletePrivateMedia, readPrivateMedia, stripExifAndCompressImage, type StrippedImageResult } from '../offline/offlineStore';

export function RequestPhoto({ requestId, user, canUpload, lang }: {
  requestId: string; user: User; canUpload: boolean; lang: Language;
}) {
  const hi = lang === 'hi';
  const [selected, setSelected] = useState<StrippedImageResult | null>(null);
  const [preview, setPreview] = useState('');
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [message, setMessage] = useState('');
  const [cameraOpen, setCameraOpen] = useState(false);
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const xhr = useRef<XMLHttpRequest | null>(null);
  const abort = useRef<AbortController | null>(null);
  const endpoint = `/api/v1/requests/${encodeURIComponent(requestId)}/photo`;

  const stopCamera = () => {
    stream.current?.getTracks().forEach((track) => track.stop());
    stream.current = null;
    setCameraOpen(false);
  };
  useEffect(() => () => {
    stream.current?.getTracks().forEach((track) => track.stop());
    xhr.current?.abort();
    abort.current?.abort();
  }, []);
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);
  useEffect(() => () => {
    if (selected) {
      URL.revokeObjectURL(selected.previewUrl);
      void deletePrivateMedia(selected.blobId, user.uid).catch(() => undefined);
    }
  }, [selected, user.uid]);
  useEffect(() => {
    if (cameraOpen && video.current) video.current.srcObject = stream.current;
  }, [cameraOpen]);

  const load = async (remove = false) => {
    setBusy(true);
    setMessage('');
    const controller = new AbortController();
    abort.current = controller;
    try {
      const token = await user.getIdToken();
      const reply = await fetch(endpoint, { method: remove ? 'DELETE' : 'GET', headers: { Authorization: `Bearer ${token}` }, signal: controller.signal });
      if (!remove && reply.status === 404) {
        setPreview('');
        setMessage(hi ? 'कोई सेव की गई फ़ोटो नहीं है।' : 'There is no saved photo.');
      } else {
        if (!reply.ok) throw new Error();
        setPreview(remove ? '' : URL.createObjectURL(await reply.blob()));
        if (remove) setMessage(hi ? 'फ़ोटो हटा दी गई।' : 'Photo deleted.');
      }
    } catch {
      if (!controller.signal.aborted) setMessage(hi ? 'फ़ोटो की कार्रवाई पूरी नहीं हुई।' : 'The photo action could not be completed.');
    } finally {
      setBusy(false);
    }
  };

  const select = async (file: File) => {
    setMessage('');
    setBusy(true);
    try {
      if (file.size > 10 * 1024 * 1024) throw new Error();
      setSelected(await stripExifAndCompressImage(file, user.uid));
    } catch {
      setMessage(hi ? 'फ़ोटो तैयार नहीं हो सकी।' : 'The photo could not be prepared.');
    } finally {
      setBusy(false);
    }
  };

  const upload = async () => {
    if (!selected || busy) return;
    setBusy(true);
    setMessage('');
    try {
      const [token, blob] = await Promise.all([user.getIdToken(), readPrivateMedia(selected.blobId, user.uid)]);
      if (!blob) throw new Error();
      await new Promise<void>((resolve, reject) => {
        const request = new XMLHttpRequest();
        xhr.current = request;
        setProgress(0);
        request.open('PUT', endpoint);
        request.setRequestHeader('Authorization', `Bearer ${token}`);
        request.setRequestHeader('Content-Type', 'image/jpeg');
        request.upload.onprogress = (event) => {
          if (event.lengthComputable) setProgress(Math.round(event.loaded * 100 / event.total));
        };
        request.onload = () => request.status === 200 || request.status === 201 ? resolve() : reject(new Error());
        request.onerror = () => reject(new Error());
        request.onabort = () => reject(new Error());
        request.send(blob);
      });
      setPreview(URL.createObjectURL(blob));
      setSelected(null);
      setMessage(hi ? 'फ़ोटो निजी संग्रह में सेव हो गई।' : 'Photo saved to private storage.');
    } catch {
      setMessage(hi ? 'फ़ोटो सेव नहीं हुई। फिर कोशिश करें।' : 'The photo was not saved. Try again.');
    } finally {
      xhr.current = null;
      setProgress(null);
      setBusy(false);
    }
  };

  const startCamera = async () => {
    try {
      stream.current = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false });
      setCameraOpen(true);
    } catch {
      setMessage(hi ? 'कैमरा उपलब्ध नहीं है। फ़ाइल चुनें।' : 'The camera is unavailable. Choose a file.');
    }
  };

  const capture = () => {
    const frame = video.current;
    if (!frame?.videoWidth) return;
    const canvas = document.createElement('canvas');
    canvas.width = frame.videoWidth;
    canvas.height = frame.videoHeight;
    canvas.getContext('2d')?.drawImage(frame, 0, 0);
    stopCamera();
    canvas.toBlob((blob) => { if (blob) void select(new File([blob], 'photo.jpg', { type: 'image/jpeg' })); }, 'image/jpeg');
  };

  return <div className="grid gap-2">
    <h3 className="font-semibold">{hi ? 'निजी फ़ोटो' : 'Private photo'}</h3>
    {(selected?.previewUrl || preview) && <img className="max-w-full max-h-44 object-contain" src={selected?.previewUrl ?? preview} alt={hi ? 'अनुरोध की फ़ोटो' : 'Request photo'} />}
    <div className="flex flex-wrap gap-2">
      <button type="button" className="field-button" disabled={busy} onClick={() => void load()}>{hi ? 'सेव फ़ोटो देखें' : 'View saved photo'}</button>
      {preview && <button type="button" className="field-button" disabled={busy} onClick={() => void load(true)}>{hi ? 'सेव फ़ोटो हटाएँ' : 'Delete saved photo'}</button>}
    </div>
    {canUpload && <>
      <input type="file" accept="image/*" aria-label={hi ? 'फ़ोटो चुनें' : 'Choose photo'} disabled={busy}
        onChange={(event) => { const file = event.currentTarget.files?.[0]; if (file) void select(file); event.currentTarget.value = ''; }} />
      {cameraOpen ? <>
        <video ref={video} autoPlay muted playsInline aria-label={hi ? 'कैमरे का पूर्वावलोकन' : 'Camera preview'} />
        <button type="button" className="field-button" onClick={capture}>{hi ? 'फ़ोटो लें' : 'Capture photo'}</button>
        <button type="button" className="field-button" onClick={stopCamera}>{hi ? 'कैमरा बंद करें' : 'Close camera'}</button>
      </> : <button type="button" className="field-button" disabled={busy} onClick={() => void startCamera()}>{hi ? 'कैमरा खोलें' : 'Open camera'}</button>}
      {selected && <button type="button" className="field-button field-primary" disabled={busy} onClick={() => void upload()}>{hi ? 'फ़ोटो अपलोड करें' : 'Upload photo'}</button>}
      {progress !== null && <><progress max={100} value={progress} aria-label={hi ? 'अपलोड प्रगति' : 'Upload progress'} />
        <button type="button" className="field-button" onClick={() => xhr.current?.abort()}>{hi ? 'अपलोड रद्द करें' : 'Cancel upload'}</button></>}
    </>}
    {message && <p role="status">{message}</p>}
  </div>;
}
