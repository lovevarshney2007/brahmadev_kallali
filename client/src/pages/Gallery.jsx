import { useNotice } from '../components/NoticeProvider.jsx';
import { fitImageToLimit } from '../utils/image.js';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useSite } from '../SiteContext.jsx';
import { api, fmtDate } from '../api.js';

const EVENT_OPTIONS = [
  'All',
  'Temple Photos',
  'Yatra Mahotsav',
  'Religious Ceremonies',
  'Devotee Visits',
  'General',
  'Brahmadev Yatra',
  'Kartik Utsav',
  'Diwali',
];

/** Returns a cheap "fingerprint" to catch same-file re-uploads within a session */
function fileFingerprint(file) {
  return `${file.name}_${file.size}_${file.lastModified}`;
}

/** Generate a unique idempotency key for safe retry of uploads */
function generateIdempotencyKey(file, form) {
  const fp = fileFingerprint(file);
  // Include form data to differentiate different submissions of same file with different metadata
  const formStr = `${form.uploaderName}_${form.event}_${form.caption}`;
  // Simple hash of fingerprint + form data
  let hash = 0;
  const str = fp + '_' + formStr;
  for (let i = 0; i < str.length; i++) {
    hash = ((hash << 5) - hash) + str.charCodeAt(i);
    hash |= 0; // Convert to 32bit integer
  }
  return `idem_${Math.abs(hash).toString(36)}_${Date.now().toString(36)}`;
}

export default function Gallery() {
  const { settings, refresh, lang } = useSite();
  const isMr = lang === 'mr';

  // ── URL-synchronized Tab state: 'photos' | 'videos' | 'upload' ──────────────
  const [searchParams, setSearchParams] = useSearchParams();
  const rawTab = searchParams.get('tab');
  const tab = (rawTab === 'videos' || rawTab === 'upload') ? rawTab : 'photos';

  const setTab = (newTab) => {
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      if (newTab === 'photos') {
        next.delete('tab');
      } else {
        next.set('tab', newTab);
      }
      return next;
    }, { replace: true });
  };

  const [uploadType, setUploadType] = useState('photo'); // 'photo' | 'video'

  // ── Photos ──────────────────────────────────────────────────
  const [photos, setPhotos] = useState(null);
  const [photoPage, setPhotoPage] = useState(1);
  const [photoLoading, setPhotoLoading] = useState(false);
  const [photoError, setPhotoError] = useState('');
  const [selectedEvent, setSelectedEvent] = useState('All');

  // ── Videos ──────────────────────────────────────────────────
  const [videos, setVideos] = useState(null);
  const [videoPage, setVideoPage] = useState(1);
  const [videoLoading, setVideoLoading] = useState(false);
  const [videoError, setVideoError] = useState('');
  const [videoEvent, setVideoEvent] = useState('All');

  // ── Lightbox (photos) ───────────────────────────────────────
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [lightboxIndex, setLightboxIndex] = useState(0);

  // ── Video player lightbox ────────────────────────────────────
  const [videoLightboxOpen, setVideoLightboxOpen] = useState(false);
  const [videoLightboxIndex, setVideoLightboxIndex] = useState(0);

  // ── Upload shared state ──────────────────────────────────────
  const [busy, setBusy] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [file, setFile] = useState(null);
  const [preview, setPreview] = useState(null);
  const [form, setForm] = useState({ caption: '', uploaderName: '', uploaderPhone: '', event: 'General' });
  const [uploadSuccessData, setUploadSuccessData] = useState(null);
  const [uploadError, setUploadError] = useState('');
  const { notify } = useNotice();
  // Real limits from the server (conservative defaults until it answers)
  const [limits, setLimits] = useState({ photoMaxMB: 10, photoTargetMB: 3.5, videoMaxMB: 4, directVideoUpload: false });
  // Photos up to photoMaxMB are accepted; bigger-than-target ones are shrunk in the browser before upload.

  useEffect(() => {
    api('/gallery/upload-limits').then(setLimits).catch(() => {});
  }, []);

  // Upload problems appear as a pop-up, not an inline banner
  useEffect(() => {
    if (uploadError) notify({ kind: 'error', message: uploadError, onClose: () => setUploadError('') });
  }, [uploadError, notify]);

  // Track fingerprints of files submitted this session to prevent exact same re-upload
  const submittedFingerprints = useRef(new Set());

  const galleryInputRef = useRef(null);
  const cameraInputRef = useRef(null);
  const videoInputRef = useRef(null);

  // Revoke preview URL on unmount / change
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);

  // ── Photo keyboard lightbox ──────────────────────────────────
  useEffect(() => {
    if (!lightboxOpen) return;
    function handleKeyDown(e) {
      if (e.key === 'Escape') setLightboxOpen(false);
      else if (e.key === 'ArrowLeft') setLightboxIndex((i) => (i - 1 + (photos?.items?.length || 1)) % (photos?.items?.length || 1));
      else if (e.key === 'ArrowRight') setLightboxIndex((i) => (i + 1) % (photos?.items?.length || 1));
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [lightboxOpen, photos]);

  // ── Video keyboard lightbox ──────────────────────────────────
  useEffect(() => {
    if (!videoLightboxOpen) return;
    function handleKeyDown(e) {
      if (e.key === 'Escape') setVideoLightboxOpen(false);
      else if (e.key === 'ArrowLeft') setVideoLightboxIndex((i) => (i - 1 + (videos?.items?.length || 1)) % (videos?.items?.length || 1));
      else if (e.key === 'ArrowRight') setVideoLightboxIndex((i) => (i + 1) % (videos?.items?.length || 1));
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [videoLightboxOpen, videos]);

  // ── Fetch photos ─────────────────────────────────────────────
  const fetchPhotos = async (pageNum = 1) => {
    setPhotoLoading(true); setPhotoError('');
    try {
      const params = new URLSearchParams({ page: String(pageNum), limit: '24' });
      if (selectedEvent !== 'All') params.set('event', selectedEvent);
      const data = await api(`/gallery/public/photos?${params.toString()}`);
      setPhotos(data);
    } catch (e) {
      setPhotoError(e.message || 'Could not load photos.');
    } finally {
      setPhotoLoading(false);
    }
  };

  // ── Fetch videos ─────────────────────────────────────────────
  const fetchVideos = async (pageNum = 1) => {
    setVideoLoading(true); setVideoError('');
    try {
      const params = new URLSearchParams({ page: String(pageNum), limit: '12' });
      if (videoEvent !== 'All') params.set('event', videoEvent);
      const data = await api(`/gallery/public/videos?${params.toString()}`);
      setVideos(data);
    } catch (e) {
      setVideoError(e.message || 'Could not load videos.');
    } finally {
      setVideoLoading(false);
    }
  };

  useEffect(() => { fetchPhotos(1); setPhotoPage(1); }, [selectedEvent]);
  useEffect(() => { fetchVideos(1); setVideoPage(1); }, [videoEvent]);

  // ── File selection / drag-drop ───────────────────────────────
  async function handleFileChange(e) {
    let f = e.target.files?.[0];
    if (!f) return;
    setUploadError('');

    if (uploadType === 'photo') {
      if (!f.type.startsWith('image/')) {
        setUploadError(isMr ? 'कृपया योग्य फोटो फाईल निवडा (JPEG, PNG, WebP).' : 'Please select a valid image file (JPEG, PNG, WebP).');
        return;
      }
      if (f.size > limits.photoMaxMB * 1024 * 1024) {
        setUploadError(isMr ? `फोटोचा आकार ${limits.photoMaxMB} MB पेक्षा लहान असावा.` : `Photo must be smaller than ${limits.photoMaxMB} MB.`);
        return;
      }
      try {
        f = await fitImageToLimit(f, limits.photoTargetMB * 1024 * 1024);
      } catch (err) {
        setUploadError(err.message === 'TOO_BIG'
          ? (isMr ? 'हा फोटो खूप मोठा आहे. कृपया लहान फोटो निवडा.' : 'This photo is too large even after resizing. Please choose a smaller one.')
          : (isMr ? 'हा फोटो उघडता आला नाही. कृपया JPEG, PNG किंवा WebP निवडा.' : 'This photo could not be read. Please choose a JPEG, PNG or WebP image.'));
        return;
      }
    } else {
      if (!f.type.startsWith('video/')) {
        setUploadError(isMr ? 'कृपया योग्य व्हिडिओ फाईल निवडा (MP4, MOV, WebM).' : 'Please select a valid video file (MP4, MOV, WebM).');
        return;
      }
      if (f.size > limits.videoMaxMB * 1024 * 1024) {
        setUploadError(isMr
          ? `व्हिडिओचा आकार ${limits.videoMaxMB} MB पेक्षा लहान असावा. (आपला व्हिडिओ ${(f.size / 1048576).toFixed(1)} MB आहे.)`
          : `Video must be smaller than ${limits.videoMaxMB} MB. Yours is ${(f.size / 1048576).toFixed(1)} MB.`);
        return;
      }
    }

    if (preview) URL.revokeObjectURL(preview);
    setFile(f);
    setPreview(URL.createObjectURL(f));
  }

  function handleDrop(e) {
    e.preventDefault(); setDragOver(false);
    const f = e.dataTransfer.files?.[0];
    if (f) handleFileChange({ target: { files: [f] } });
  }

  function removeFile() {
    if (preview) URL.revokeObjectURL(preview);
    setFile(null);
    setPreview(null);
    setUploadError('');
    if (galleryInputRef.current) galleryInputRef.current.value = '';
    if (cameraInputRef.current) cameraInputRef.current.value = '';
    if (videoInputRef.current) videoInputRef.current.value = '';
  }

  function resetUpload() {
    removeFile();
    setUploadSuccessData(null);
    setForm({ caption: '', uploaderName: '', uploaderPhone: '', event: 'General' });
  }

  // Switch upload type — also clear selected file
  function switchUploadType(type) {
    resetUpload();
    setUploadType(type);
  }

  // ── Upload handler (In-page success & error, NO green toast popup) ──
  async function handleUpload(e) {
    e.preventDefault();
    setUploadError('');
    if (!file) {
      setUploadError(isMr ? `कृपया आधी ${uploadType === 'video' ? 'व्हिडिओ' : 'फोटो'} निवडा.` : `Please select a ${uploadType} first.`);
      return;
    }
    if (!form.uploaderName.trim()) {
      setUploadError(isMr ? 'कृपया आपले नाव प्रविष्ट करा.' : 'Please enter your name.');
      return;
    }

    // Client-side duplicate guard (same session)
    const fp = fileFingerprint(file);
    if (submittedFingerprints.current.has(fp)) {
      setUploadError(isMr ? 'आपण ही फाईल आधीच पाठवली आहे. कृपया दुसरी फाईल निवडा.' : 'You already uploaded this file. Please choose a different one.');
      return;
    }

    // Generate idempotency key for safe retry
    const idempotencyKey = generateIdempotencyKey(file, form);

    setBusy(true);
    try {
      let res;

      // ── DIRECT CLOUDINARY UPLOAD FLOW FOR VIDEOS (Bypasses Vercel 4.5 MB limit) ──
      if (uploadType === 'video') {
        let sigData = null;
        try {
          sigData = await api('/gallery/upload-signature?folder=brahmadev_videos');
        } catch {
          // If signature endpoint fails, sigData remains null and we fallback
        }

        if (sigData && sigData.directUpload && sigData.signature) {
          const cldFormData = new FormData();
          cldFormData.append('file', file);
          cldFormData.append('api_key', sigData.apiKey);
          cldFormData.append('timestamp', String(sigData.timestamp));
          cldFormData.append('signature', sigData.signature);
          cldFormData.append('folder', sigData.folder);

          const cldRes = await fetch(
            `https://api.cloudinary.com/v1_1/${sigData.cloudName}/video/upload`,
            { method: 'POST', body: cldFormData }
          );

          if (!cldRes.ok) {
            const cldErr = await cldRes.json().catch(() => ({}));
            throw new Error(cldErr?.error?.message || 'Failed to upload video to cloud storage.');
          }

          const cldResult = await cldRes.json();

          // Send lightweight JSON payload with Cloudinary video URL to backend
          res = await api('/gallery/public/videos/upload', {
            method: 'POST',
            body: {
              videoUrl: cldResult.secure_url,
              publicId: cldResult.public_id,
              caption: form.caption,
              uploaderName: form.uploaderName,
              uploaderPhone: form.uploaderPhone,
              event: form.event,
              idempotencyKey,
            },
            timeout: 30000,
          });
        }
      }

      // If res was not set (e.g. photo upload, or dev fallback without Cloudinary signature)
      if (!res) {
        const formData = new FormData();
        formData.append(uploadType === 'photo' ? 'photo' : 'video', file);
        formData.append('caption', form.caption);
        formData.append('uploaderName', form.uploaderName);
        formData.append('uploaderPhone', form.uploaderPhone);
        formData.append('event', form.event);
        formData.append('idempotencyKey', idempotencyKey);

        const endpoint = uploadType === 'photo'
          ? '/gallery/public/photos/upload'
          : '/gallery/public/videos/upload';

        res = await api(endpoint, { method: 'POST', body: formData, timeout: 180000 });
      }

      // Remember this file so user can't re-submit the same one
      submittedFingerprints.current.add(fp);

      // INSTEAD OF GREEN TOAST POPUP, SHOW DEDICATED IN-PAGE SUCCESS SCREEN
      setUploadSuccessData({
        type: uploadType,
        uploaderName: form.uploaderName,
        event: form.event,
        caption: form.caption,
        fileName: file.name,
        fileSize: (file.size / (1024 * 1024)).toFixed(1),
        message: res.message || (isMr ? 'आपला व्हिडिओ यशस्वीरीत्या प्राप्त झाला!' : 'Dhanyawad! Media received successfully.'),
      });

      refresh();
    } catch (err) {
      // 409 = duplicate detected server-side (now returns existing media data)
      if (err.status === 409) {
        // Check if server returned the existing media (idempotent retry success)
        if (err.duplicate && (err.photo || err.video)) {
          const existingMedia = err.photo || err.video;
          // Show success screen with existing media info
          setUploadSuccessData({
            type: uploadType,
            uploaderName: existingMedia.uploaderName,
            event: existingMedia.event,
            caption: existingMedia.caption || '',
            fileName: existingMedia.imageUrl || existingMedia.videoUrl || 'Existing file',
            fileSize: '—',
            message: isMr ? 'ही फाईल आधीच अपलोड झाली आहे.' : 'This file was already uploaded.',
          });
        } else {
          setUploadError(err.message || (isMr ? 'ही फाईल आधीच अपलोड झाली आहे. कृपया दुसरी फाईल निवडा.' : 'This file was already uploaded. Please choose a different one.'));
        }
      } else if (err.status === 408 || err.status === 0) {
        // Timeout or network error - the upload might have succeeded on server
        // User can retry safely with idempotency key
        setUploadError(isMr
          ? 'संपर्क अटकेल आहे. कृपया इंटरनेट तपासा आणि पुन्हा प्रयत्न करा — आपली फाईल सुरक्षित आहे.'
          : 'Connection timed out. Please check your internet and try again — your file is safe to retry.');
      } else {
        setUploadError(err.message || (isMr ? 'अपलोड अयशस्वी झाले. कृपया पुन्हा प्रयत्न करा.' : 'Upload failed. Please try again.'));
      }
    } finally {
      setBusy(false);
    }
  }

  // ── Likes ─────────────────────────────────────────────────────
  async function likePhoto(id, idx) {
    try {
      const res = await api(`/gallery/public/photos/${id}/like`, { method: 'POST' });
      setPhotos((prev) => prev ? { ...prev, items: prev.items.map((p, i) => i === idx ? { ...p, likes: res.likes } : p) } : prev);
    } catch {}
  }

  async function likeVideo(id, idx) {
    try {
      const res = await api(`/gallery/public/videos/${id}/like`, { method: 'POST' });
      setVideos((prev) => prev ? { ...prev, items: prev.items.map((v, i) => i === idx ? { ...v, likes: res.likes } : v) } : prev);
    } catch {}
  }

  const allEvents = useMemo(() => {
    if (!settings?.festivals?.length) return EVENT_OPTIONS;
    const festEvents = settings.festivals.map((f) => f.name);
    return [...new Set([...EVENT_OPTIONS, ...festEvents])];
  }, [settings?.festivals]);

  const currentPhoto = photos?.items?.[lightboxIndex];
  const currentVideo = videos?.items?.[videoLightboxIndex];

  return (
    <>
      {/* Page Hero */}
      <div className="gal-hero">
        <div className="wrap">
          <span className="eyebrow">{isMr ? 'मंदिराच्या आठवणी' : 'Temple Memories'}</span>
          <h1>{isMr ? 'छायाचित्र व व्हिडिओ दालन' : 'Photo & Video Gallery'}</h1>
          <p>{isMr ? 'दर्शनाचे व उत्सवाचे पावन क्षण सामायिक करा. ट्रस्टच्या पडताळणीनंतर प्रसिद्ध केले जातात.' : 'Share your darshan moments with the community. Media is reviewed by the temple trust before appearing here.'}</p>
        </div>
      </div>

      {/* Tab Bar */}
      <div className="gal-tabs-bar">
        <div className="wrap">
          <div className="gal-tabs" role="tablist">
            <button role="tab" aria-selected={tab === 'photos'} onClick={() => setTab('photos')}>
              <span>🖼️</span> {isMr ? 'सर्व छायाचित्रे' : 'Photos'}
              {photos?.total > 0 && <span className="gal-count">{photos.total}</span>}
            </button>
            <button role="tab" aria-selected={tab === 'videos'} onClick={() => setTab('videos')}>
              <span>🎬</span> {isMr ? 'व्हिडिओ' : 'Videos'}
              {videos?.total > 0 && <span className="gal-count">{videos.total}</span>}
            </button>
            <button role="tab" aria-selected={tab === 'upload'} onClick={() => setTab('upload')}>
              <span>📤</span> {isMr ? 'अपलोड करा' : 'Share Media'}
            </button>
          </div>
        </div>
      </div>

      {/* ── PHOTOS TAB ─────────────────────────────────────── */}
      {tab === 'photos' && (
        <section className="sec" style={{ paddingTop: '2rem' }}>
          <div className="wrap">
            {/* Filter */}
            {/* Filter */}
            <div className="gal-filter-bar">
              <label htmlFor="evtFilter" className="sr-only">Filter by event</label>
              <select id="evtFilter" value={selectedEvent} onChange={(e) => setSelectedEvent(e.target.value)} className="event-select">
                {allEvents.map((evt) => <option key={evt} value={evt}>{evt === 'All' ? (isMr ? 'सर्व' : 'All') : evt}</option>)}
              </select>
              {selectedEvent !== 'All' && (
                <button className="btn small" onClick={() => setSelectedEvent('All')}>
                  {isMr ? '✕ फिल्टर काढा' : '✕ Clear filter'}
                </button>
              )}
            </div>

            {/* Grid */}
            {photoLoading ? (
              <div className="photo-grid loading">
                {[...Array(12)].map((_, i) => <div key={i} className="photo-skeleton" />)}
              </div>
            ) : photoError ? (
              <div className="gal-empty">
                <div className="gal-empty-icon">⚠️</div>
                <p>{photoError}</p>
                <button className="btn small" onClick={() => fetchPhotos(photoPage)}>
                  {isMr ? 'पुन्हा प्रयत्न करा' : 'Try again'}
                </button>
              </div>
            ) : !photos?.items?.length ? (
              <div className="gal-empty">
                <div className="gal-empty-icon">🙏</div>
                <p>
                  {isMr ? 'अद्याप कोणतेही फोटो उपलब्ध नाहीत' : 'No photos yet'}
                  {selectedEvent !== 'All' ? (isMr ? ` ("${selectedEvent}" साठी)` : ` for "${selectedEvent}"`) : ''}.
                </p>
                <p className="small muted">
                  {isMr ? 'आपल्या दर्शनाचे छायाचित्र सर्वांसोबत शेअर करणारे पहिले भाविक व्हा!' : 'Be the first to share a moment from your darshan!'}
                </p>
                <div className="btns" style={{ justifyContent: 'center', marginTop: '.5rem' }}>
                  {selectedEvent !== 'All' && (
                    <button className="btn small" onClick={() => setSelectedEvent('All')}>
                      {isMr ? 'सर्व दाखवा' : 'Show all'}
                    </button>
                  )}
                  <button className="btn primary small" onClick={() => setTab('upload')}>
                    {isMr ? 'फोटो शेअर करा' : 'Share a Photo'}
                  </button>
                </div>
              </div>
            ) : (
              <div className="photo-grid" role="list">
                {photos.items.map((photo, idx) => (
                  <figure key={photo.id} className="photo-card" role="listitem" onClick={() => { setLightboxIndex(idx); setLightboxOpen(true); }}>
                    <img src={photo.imageUrl} alt={photo.caption || `Darshan photo by ${photo.uploaderName}`} loading="lazy" className="photo-img" />
                    <figcaption className="photo-caption">
                      {photo.caption && <span className="cap-text">{photo.caption}</span>}
                      <div className="photo-meta">
                        <span>🙏 {photo.uploaderName}</span>
                        {photo.event !== 'General' && <span className="event-tag">{photo.event}</span>}
                        <button className="like-btn" onClick={(e) => { e.stopPropagation(); likePhoto(photo.id, idx); }} aria-label="Like photo">♡ {photo.likes}</button>
                      </div>
                    </figcaption>
                  </figure>
                ))}
              </div>
            )}

            {/* Pagination */}
            {photos?.pages > 1 && (
              <div className="pager" style={{ marginTop: '2rem' }}>
                <button className="btn small" disabled={photoPage <= 1} onClick={() => { setPhotoPage((p) => p - 1); fetchPhotos(photoPage - 1); }}>
                  {isMr ? '← मागे' : '← Prev'}
                </button>
                <span className="small muted">
                  {isMr ? `पृष्ठ ${photoPage} पैकी ${photos.pages}` : `Page ${photoPage} of ${photos.pages}`}
                </span>
                <button className="btn small" disabled={photoPage >= photos.pages} onClick={() => { setPhotoPage((p) => p + 1); fetchPhotos(photoPage + 1); }}>
                  {isMr ? 'पुढे →' : 'Next →'}
                </button>
              </div>
            )}
          </div>
        </section>
      )}

      {/* ── VIDEOS TAB ─────────────────────────────────────── */}
      {tab === 'videos' && (
        <section className="sec" style={{ paddingTop: '2rem' }}>
          <div className="wrap">
            {/* Filter */}
            <div className="gal-filter-bar">
              <label htmlFor="vidEvtFilter" className="sr-only">Filter by event</label>
              <select id="vidEvtFilter" value={videoEvent} onChange={(e) => setVideoEvent(e.target.value)} className="event-select">
                {allEvents.map((evt) => <option key={evt} value={evt}>{evt === 'All' ? (isMr ? 'सर्व' : 'All') : evt}</option>)}
              </select>
              {videoEvent !== 'All' && (
                <button className="btn small" onClick={() => setVideoEvent('All')}>
                  {isMr ? '✕ फिल्टर काढा' : '✕ Clear filter'}
                </button>
              )}
            </div>

            {videoLoading ? (
              <div className="photo-grid loading">
                {[...Array(6)].map((_, i) => <div key={i} className="photo-skeleton" style={{ aspectRatio: '16/9' }} />)}
              </div>
            ) : videoError ? (
              <div className="gal-empty">
                <div className="gal-empty-icon">⚠️</div>
                <p>{videoError}</p>
                <button className="btn small" onClick={() => fetchVideos(videoPage)}>
                  {isMr ? 'पुन्हा प्रयत्न करा' : 'Try again'}
                </button>
              </div>
            ) : !videos?.items?.length ? (
              <div className="gal-empty">
                <div className="gal-empty-icon">🎬</div>
                <p>
                  {isMr ? 'अद्याप कोणतेही व्हिडिओ उपलब्ध नाहीत' : 'No videos yet'}
                  {videoEvent !== 'All' ? (isMr ? ` ("${videoEvent}" साठी)` : ` for "${videoEvent}"`) : ''}.
                </p>
                <p className="small muted">
                  {isMr ? 'आपल्या दर्शनाचा व्हिडिओ सर्वांसोबत शेअर करणारे पहिले भाविक व्हा!' : 'Be the first to share a video from your darshan!'}
                </p>
                <div className="btns" style={{ justifyContent: 'center', marginTop: '.5rem' }}>
                  {videoEvent !== 'All' && (
                    <button className="btn small" onClick={() => setVideoEvent('All')}>
                      {isMr ? 'सर्व दाखवा' : 'Show all'}
                    </button>
                  )}
                  <button className="btn primary small" onClick={() => { setTab('upload'); setUploadType('video'); }}>
                    {isMr ? 'व्हिडिओ शेअर करा' : 'Share a Video'}
                  </button>
                </div>
              </div>
            ) : (
              <div className="video-grid" role="list">
                {videos.items.map((video, idx) => (
                  <figure
                    key={video.id}
                    className="video-card"
                    role="listitem"
                    onClick={() => { setVideoLightboxIndex(idx); setVideoLightboxOpen(true); }}
                  >
                    <div className="video-thumb-wrap">
                      {video.thumbnailUrl
                        ? <img src={video.thumbnailUrl} alt={video.caption || `Video by ${video.uploaderName}`} loading="lazy" className="video-thumb" />
                        : <div className="video-thumb-placeholder">🎬</div>
                      }
                      <div className="video-play-btn" aria-hidden="true">▶</div>
                    </div>
                    <figcaption className="photo-caption">
                      {video.caption && <span className="cap-text">{video.caption}</span>}
                      <div className="photo-meta">
                        <span>🙏 {video.uploaderName}</span>
                        {video.event !== 'General' && <span className="event-tag">{video.event}</span>}
                        <button className="like-btn" onClick={(e) => { e.stopPropagation(); likeVideo(video.id, idx); }} aria-label="Like video">♡ {video.likes}</button>
                      </div>
                    </figcaption>
                  </figure>
                ))}
              </div>
            )}

            {/* Pagination */}
            {videos?.pages > 1 && (
              <div className="pager" style={{ marginTop: '2rem' }}>
                <button className="btn small" disabled={videoPage <= 1} onClick={() => { setVideoPage((p) => p - 1); fetchVideos(videoPage - 1); }}>
                  {isMr ? '← मागे' : '← Prev'}
                </button>
                <span className="small muted">
                  {isMr ? `पृष्ठ ${videoPage} पैकी ${videos.pages}` : `Page ${videoPage} of ${videos.pages}`}
                </span>
                <button className="btn small" disabled={videoPage >= videos.pages} onClick={() => { setVideoPage((p) => p + 1); fetchVideos(videoPage + 1); }}>
                  {isMr ? 'पुढे →' : 'Next →'}
                </button>
              </div>
            )}
          </div>
        </section>
      )}

      {/* ── UPLOAD TAB ─────────────────────────────────────── */}
      {tab === 'upload' && (
        <section className="sec" style={{ paddingTop: '2rem' }}>
          <div className="wrap">
            {/* Hidden native file inputs */}
            <input ref={galleryInputRef} type="file" accept="image/*" id="galleryUpload" onChange={handleFileChange} hidden />
            <input ref={cameraInputRef} type="file" accept="image/*" capture="environment" id="cameraUpload" onChange={handleFileChange} hidden />
            <input ref={videoInputRef} type="file" accept="video/*" id="videoUpload" onChange={handleFileChange} hidden />

            {/* 1. IN-PAGE SUCCESS SCREEN (NO POPUP) */}
            {uploadSuccessData ? (
              <div className="upload-success-card">
                <div className="upload-success-icon-wrap" aria-hidden="true">
                  🙏
                </div>
                <div className="upload-success-headings">
                  <span className="eyebrow" style={{ color: 'var(--saffron)' }}>
                    {isMr ? 'धन्यवाद · पावन क्षण प्राप्त झाले' : 'Dhanyawad · Media Received'}
                  </span>
                  <h2>
                    {uploadSuccessData.type === 'video'
                      ? (isMr ? 'आपला व्हिडिओ यशस्वीरीत्या सादर झाला आहे!' : 'Video Submitted Successfully!')
                      : (isMr ? 'आपले छायाचित्र यशस्वीरीत्या सादर झाले आहे!' : 'Photo Submitted Successfully!')
                    }
                  </h2>
                  <p>
                    {isMr
                      ? 'आपला व्हिडिओ/फोटो मंदिर ट्रस्टकडे पडताळणीसाठी पाठवण्यात आला आहे. ट्रस्टच्या मान्यतेनंतर तो वेबसाइटवर प्रसिद्ध केला जाईल.'
                      : 'Your media has been received and sent to the temple trust for review. It will appear on the website once approved.'}
                  </p>
                </div>

                {/* Summary Box */}
                <div className="upload-summary-box">
                  <div className="upload-summary-row">
                    <span className="upload-summary-label">{isMr ? 'माध्यम' : 'Media'}</span>
                    <span className="upload-summary-val">{uploadSuccessData.type === 'video' ? '🎬 Video' : '🖼️ Photo'}</span>
                  </div>
                  <div className="upload-summary-row">
                    <span className="upload-summary-label">{isMr ? 'नाव' : 'Devotee'}</span>
                    <span className="upload-summary-val">🙏 {uploadSuccessData.uploaderName}</span>
                  </div>
                  <div className="upload-summary-row">
                    <span className="upload-summary-label">{isMr ? 'प्रसंग / उत्सव' : 'Occasion'}</span>
                    <span className="upload-summary-val">{uploadSuccessData.event}</span>
                  </div>
                  {uploadSuccessData.caption && (
                    <div className="upload-summary-row">
                      <span className="upload-summary-label">{isMr ? 'कॅप्शन' : 'Caption'}</span>
                      <span className="upload-summary-val" style={{ maxWidth: '65%' }}>{uploadSuccessData.caption}</span>
                    </div>
                  )}
                  <div className="upload-summary-row">
                    <span className="upload-summary-label">{isMr ? 'स्थिती' : 'Status'}</span>
                    <span className="upload-summary-val" style={{ color: 'var(--warn)' }}>⏳ {isMr ? 'पडताळणी प्रलंबित' : 'Pending Trust Moderation'}</span>
                  </div>
                </div>

                {/* Action Buttons */}
                <div className="btns" style={{ justifyContent: 'center', marginTop: '.5rem', flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="btn primary"
                    onClick={() => {
                      resetUpload();
                    }}
                  >
                    {uploadSuccessData.type === 'video'
                      ? (isMr ? '🎬 आणखी एक व्हिडिओ पाठवा' : '🎬 Upload Another Video')
                      : (isMr ? '🖼️ आणखी एक फोटो पाठवा' : '🖼️ Upload Another Photo')
                    }
                  </button>
                  <button
                    type="button"
                    className="btn"
                    onClick={() => {
                      const targetTab = uploadSuccessData.type === 'video' ? 'videos' : 'photos';
                      resetUpload();
                      setTab(targetTab);
                    }}
                  >
                    {isMr ? 'दालन पहा' : 'View Gallery'}
                  </button>
                  <Link to="/" className="btn light" style={{ borderColor: 'var(--line)', color: 'var(--fg)' }}>
                    {isMr ? 'मुख्यपृष्ठ' : 'Go to Home'}
                  </Link>
                </div>
              </div>
            ) : file ? (
              /* 2. DEDICATED EDIT & REVIEW SCREEN (AFTER FILE SELECTION) */
              <div className="gal-upload-layout">
                <div className="upload-edit-card">
                  <div className="upload-edit-header">
                    <div className="upload-edit-title">
                      <span>{uploadType === 'video' ? '🎬' : '🖼️'}</span>
                      <span>
                        {uploadType === 'video'
                          ? (isMr ? 'व्हिडिओ माहिती व सबमिशन' : 'Review & Submit Video')
                          : (isMr ? 'छायाचित्र माहिती व सबमिशन' : 'Review & Submit Photo')
                        }
                      </span>
                    </div>
                    <button
                      type="button"
                      className="btn small"
                      onClick={removeFile}
                      style={{ borderColor: 'var(--line)', color: 'var(--muted)' }}
                    >
                      ← {isMr ? 'दुसरी फाईल निवडा' : 'Choose different file'}
                    </button>
                  </div>

                  {/* Clean Media Player (No overlapping buttons over video controls!) */}
                  <div className="upload-media-box">
                    {uploadType === 'video' ? (
                      <video
                        src={preview}
                        controls
                        playsInline
                        className="upload-media-video"
                      />
                    ) : (
                      <img
                        src={preview}
                        alt="Selected preview"
                        className="upload-media-img"
                      />
                    )}
                  </div>

                  {/* Dedicated Toolbar directly below player */}
                  <div className="upload-media-toolbar">
                    <div className="upload-file-info" title={file.name}>
                      <span>{uploadType === 'video' ? '📹' : '📷'}</span>
                      <span style={{ maxWidth: 220, overflow: 'hidden', textOverflow: 'ellipsis' }}>{file.name}</span>
                      <span className="muted">({(file.size / (1024 * 1024)).toFixed(1)} MB)</span>
                    </div>
                    <div className="upload-toolbar-actions">
                      {uploadType === 'photo' && (
                        <button
                          type="button"
                          className="btn small"
                          onClick={() => cameraInputRef.current?.click()}
                        >
                          📸 Retake
                        </button>
                      )}
                      <button
                        type="button"
                        className="btn small"
                        onClick={() => (uploadType === 'video' ? videoInputRef : galleryInputRef).current?.click()}
                      >
                        🔄 {isMr ? 'बदला' : 'Change'}
                      </button>
                      <button
                        type="button"
                        className="btn small danger"
                        onClick={removeFile}
                      >
                        🗑️ {isMr ? 'काढून टाका' : 'Remove'}
                      </button>
                    </div>
                  </div>

                  {/* In-page Error Banner */}

                  {/* Form Inputs */}
                  <form noValidate onSubmit={handleUpload} className="gal-fields" style={{ padding: 0, border: 'none', background: 'none' }}>
                    <div className="field">
                      <label htmlFor="uploaderName">
                        {isMr ? 'आपले नाव' : 'Your Name'} <span style={{ color: 'var(--danger)' }}>*</span>
                      </label>
                      <input
                        id="uploaderName"
                        type="text"
                        value={form.uploaderName}
                        onChange={(e) => setForm({ ...form, uploaderName: e.target.value })}
                        placeholder={isMr ? 'उदा. पाटील परिवार' : 'e.g. Patil Family'}
                        maxLength={120}
                        required
                      />
                    </div>

                    <div className="field">
                      <label htmlFor="uploaderPhone">
                        {isMr ? 'फोन / व्हॉट्सॲप' : 'Phone / WhatsApp'}{' '}
                        <span className="muted small">({isMr ? 'केवळ मंदिर कार्यालयासाठी खाजगी' : 'private, for temple office only'})</span>
                      </label>
                      <input
                        id="uploaderPhone"
                        type="tel"
                        value={form.uploaderPhone}
                        onChange={(e) => setForm({ ...form, uploaderPhone: e.target.value })}
                        placeholder="e.g. 9876543210"
                        maxLength={20}
                        inputMode="tel"
                      />
                    </div>

                    <div className="field">
                      <label htmlFor="uploadEvent">
                        {isMr ? 'प्रसंग / उत्सव' : 'Event / Occasion'}
                      </label>
                      <select
                        id="uploadEvent"
                        value={form.event}
                        onChange={(e) => setForm({ ...form, event: e.target.value })}
                      >
                        {allEvents.filter((e) => e !== 'All').map((evt) => (
                          <option key={evt} value={evt}>{evt === 'All' ? (isMr ? 'सर्व' : 'All') : evt}</option>
                        ))}
                      </select>
                    </div>

                    <div className="field">
                      <label htmlFor="caption">
                        {isMr ? 'कॅप्शन किंवा प्रार्थना' : 'Caption / Devotional Note'}{' '}
                        <span className="muted small">({isMr ? 'ऐच्छिक' : 'optional'})</span>
                      </label>
                      <textarea
                        id="caption"
                        value={form.caption}
                        onChange={(e) => setForm({ ...form, caption: e.target.value })}
                        placeholder={isMr ? 'उदा. श्री क्षेत्र ब्रह्मदेव देवस्थान येथील सुंदर आरती...' : 'e.g. Beautiful aarti at Brahmadev Devasthan…'}
                        maxLength={300}
                        rows={3}
                      />
                    </div>

                    <div style={{ display: 'grid', gap: '.65rem', marginTop: '.5rem' }}>
                      <button
                        className="btn primary"
                        type="submit"
                        disabled={busy}
                        style={{ width: '100%', justifyContent: 'center', fontSize: '1.05rem', padding: '.8rem' }}
                      >
                        {busy
                          ? (isMr ? '⏳ अपलोड होत आहे...' : '⏳ Uploading…')
                          : (isMr ? '🙏 मंदिर ट्रस्टकडे पाठवा' : '🙏 Submit for Trust Approval')
                        }
                      </button>
                      <button
                        type="button"
                        className="btn"
                        disabled={busy}
                        onClick={removeFile}
                        style={{ width: '100%', justifyContent: 'center', borderColor: 'var(--line)', color: 'var(--muted)' }}
                      >
                        {isMr ? 'रद्द करा' : 'Cancel'}
                      </button>
                    </div>
                  </form>
                </div>

                {/* Right: Info panel */}
                <div className="gal-upload-info-col">
                  <div className="gal-info-card">
                    <h3>📋 {isMr ? 'मार्गदर्शक तत्त्वे' : 'Guidelines'}</h3>
                    <ul className="gal-guidelines">
                      <li><span className="gal-gl-icon">🔍</span><span>{isMr ? 'सर्व फोटो व व्हिडिओ ट्रस्टच्या पडताळणीनंतरच प्रदर्शित केले जातात.' : 'All media is reviewed by the temple trust before appearing publicly.'}</span></li>
                      <li><span className="gal-gl-icon">🙏</span><span>{isMr ? 'केवळ आदरयुक्त व दर्शन-संबंधित क्षण सामायिक करा.' : 'Only share respectful, darshan-related photos and videos.'}</span></li>
                      <li><span className="gal-gl-icon">🔒</span><span>{isMr ? 'आपला फोन नंबर खाजगी ठेवला जातो.' : 'Your phone number is kept strictly private.'}</span></li>
                      <li><span className="gal-gl-icon">⛔</span><span>{isMr ? 'ड्युप्लिकेट फाईल अपलोड करता येत नाही.' : 'Duplicate files are automatically rejected.'}</span></li>
                    </ul>
                  </div>
                </div>
              </div>
            ) : (
              /* 3. INITIAL FILE SELECTION SCREEN */
              <div className="gal-upload-layout">
                <div className="gal-upload-form-col">
                  {/* Media type toggle */}
                  <div className="media-type-toggle">
                    <button
                      type="button"
                      className={`media-toggle-btn${uploadType === 'photo' ? ' active' : ''}`}
                      onClick={() => switchUploadType('photo')}
                    >
                      🖼️ {isMr ? 'फोटो अपलोड' : 'Upload Photo'}
                    </button>
                    <button
                      type="button"
                      className={`media-toggle-btn${uploadType === 'video' ? ' active' : ''}`}
                      onClick={() => switchUploadType('video')}
                    >
                      🎬 {isMr ? 'व्हिडिओ अपलोड' : 'Upload Video'}
                    </button>
                  </div>

                  {/* Dropzone */}
                  <div
                    className={`upload-dropzone${dragOver ? ' drag-over' : ''}`}
                    onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
                    onDragLeave={() => setDragOver(false)}
                    onDrop={handleDrop}
                    onClick={() => uploadType === 'video' ? videoInputRef.current?.click() : galleryInputRef.current?.click()}
                    style={{ cursor: 'pointer' }}
                  >
                    <div className="gal-dropzone-inner">
                      <div className="gal-upload-svg">
                        {uploadType === 'photo' ? (
                          <svg viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg">
                            <rect x="4" y="12" width="56" height="40" rx="6" stroke="currentColor" strokeWidth="3"/>
                            <circle cx="32" cy="32" r="10" stroke="currentColor" strokeWidth="3"/>
                            <circle cx="32" cy="32" r="4" fill="currentColor"/>
                            <rect x="22" y="8" width="20" height="6" rx="3" stroke="currentColor" strokeWidth="2.5"/>
                          </svg>
                        ) : (
                          <svg viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg">
                            <rect x="4" y="12" width="44" height="40" rx="6" stroke="currentColor" strokeWidth="3"/>
                            <path d="M48 24l12-8v32l-12-8V24z" stroke="currentColor" strokeWidth="3" strokeLinejoin="round"/>
                            <circle cx="22" cy="32" r="8" stroke="currentColor" strokeWidth="2.5"/>
                            <path d="M19 29l9 3-9 3V29z" fill="currentColor"/>
                          </svg>
                        )}
                      </div>
                      <p className="gal-dz-title">
                        {uploadType === 'photo'
                          ? (isMr ? 'फोटो निवडा किंवा ड्रॅग करा' : 'Choose or drag a photo')
                          : (isMr ? 'व्हिडिओ निवडा किंवा ड्रॅग करा' : 'Choose or drag a video')
                        }
                      </p>
                      <p className="small muted">
                        {uploadType === 'photo'
                          ? (isMr ? 'दर्शन, आरती व उत्सवाचे क्षण अपलोड करा' : 'Upload darshan, aarti or temple moments')
                          : (isMr ? 'मंदिरातील विधी, आरती व उत्सवाचे व्हिडिओ पाठवा' : 'Share temple ceremonies and festivals')
                        }
                      </p>
                      <div className="gal-action-btns" style={{ display: 'flex', gap: '.65rem', flexWrap: 'wrap', justifyContent: 'center', marginTop: '.85rem' }}>
                        {uploadType === 'photo' ? (
                          <>
                            <button type="button" className="btn primary" onClick={(e) => { e.stopPropagation(); cameraInputRef.current?.click(); }}>
                              📸 {isMr ? 'कॅमेराने फोटो काढा' : 'Take with Camera'}
                            </button>
                            <button type="button" className="btn" style={{ borderColor: 'var(--gold)', color: 'var(--fg)', background: 'var(--band)' }} onClick={(e) => { e.stopPropagation(); galleryInputRef.current?.click(); }}>
                              🖼️ {isMr ? 'गॅलरीतून निवडा' : 'Choose from Gallery'}
                            </button>
                          </>
                        ) : (
                          <button type="button" className="btn primary" onClick={(e) => { e.stopPropagation(); videoInputRef.current?.click(); }}>
                            🎬 {isMr ? 'व्हिडिओ फाईल निवडा' : 'Choose Video File'}
                          </button>
                        )}
                      </div>
                      <p className="small muted" style={{ marginTop: '.65rem' }}>
                        {uploadType === 'photo'
                          ? (isMr ? `${limits.photoMaxMB} MB पर्यंत · मोठे फोटो आपोआप लहान केले जातात · JPEG, PNG, WebP` : `Up to ${limits.photoMaxMB} MB · large photos are resized automatically · JPEG, PNG, WebP`)
                          : (isMr ? `कमाल ${limits.videoMaxMB} MB · MP4, MOV, WebM` : `Max ${limits.videoMaxMB} MB · MP4, MOV, WebM`)}
                      </p>
                    </div>
                  </div>

                  {/* In-page Error Banner if any */}
                </div>

                {/* Right: Info panel */}
                <div className="gal-upload-info-col">
                  <div className="gal-info-card">
                    <h3>📋 {isMr ? 'मार्गदर्शक तत्त्वे' : 'Guidelines'}</h3>
                    <ul className="gal-guidelines">
                      <li><span className="gal-gl-icon">🔍</span><span>{isMr ? 'सर्व फोटो व व्हिडिओ ट्रस्टच्या पडताळणीनंतरच प्रदर्शित केले जातात.' : 'All media is reviewed by the temple trust before appearing publicly.'}</span></li>
                      <li><span className="gal-gl-icon">🙏</span><span>{isMr ? 'केवळ आदरयुक्त व दर्शन-संबंधित क्षण सामायिक करा.' : 'Only share respectful, darshan-related photos and videos.'}</span></li>
                      <li><span className="gal-gl-icon">🔒</span><span>{isMr ? 'आपला फोन नंबर खाजगी ठेवला जातो — केवळ कार्यालयासाठी.' : 'Your phone number is kept private — used only if the office needs to contact you.'}</span></li>
                      <li><span className="gal-gl-icon">📸</span><span>{isMr ? 'चांगल्या रिझोल्यूशनचे फोटो व व्हिडिओ सर्वोत्तम दिसतात.' : 'High-resolution photos and clear videos look best in the gallery.'}</span></li>
                      <li><span className="gal-gl-icon">⛔</span><span>{isMr ? 'ड्युप्लिकेट फाईल आपोआप नाकारली जाते.' : 'Duplicate files are automatically rejected.'}</span></li>
                    </ul>
                  </div>
                  <div className="gal-info-card" style={{ background: 'linear-gradient(135deg, var(--maroon-2), var(--maroon))', color: 'var(--on-dark)', border: 'none' }}>
                    <h3 style={{ color: 'var(--gold-bright)' }}>✨ {isMr ? 'प्रक्रिया कशी चालते' : 'How it works'}</h3>
                    <div className="gal-steps">
                      <div className="gal-step"><span>1</span><p>{isMr ? 'आपल्या फोनमधून फोटो किंवा व्हिडिओ निवडा' : `Choose a ${uploadType} from your phone or camera`}</p></div>
                      <div className="gal-step"><span>2</span><p>{isMr ? 'माहिती व कॅप्शन भरा' : 'Fill in your name and a brief caption'}</p></div>
                      <div className="gal-step"><span>3</span><p>{isMr ? 'सबमिट करा — ट्रस्ट २४ तासांत पडताळणी करेल' : 'Submit — temple trust reviews within 24 hours'}</p></div>
                      <div className="gal-step"><span>4</span><p>{isMr ? 'आपले माध्यम सर्व भाविकांसाठी दालनात दिसेल!' : `Your ${uploadType} appears in the gallery for all devotees!`}</p></div>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        </section>
      )}

      {/* ── PHOTO LIGHTBOX ─────────────────────────────────── */}
      {lightboxOpen && currentPhoto && (
        <div className="lightbox" onClick={() => setLightboxOpen(false)} role="dialog" aria-modal="true" aria-label={isMr ? 'छायाचित्र पहा' : 'View photo'}>
          <button className="lightbox-close" onClick={() => setLightboxOpen(false)} aria-label={isMr ? 'बंद करा' : 'Close'}>✕</button>
          <button className="lightbox-nav prev" onClick={(e) => { e.stopPropagation(); setLightboxIndex((i) => (i - 1 + photos.items.length) % photos.items.length); }} aria-label={isMr ? 'मागील छायाचित्र' : 'Previous photo'}>‹</button>
          <button className="lightbox-nav next" onClick={(e) => { e.stopPropagation(); setLightboxIndex((i) => (i + 1) % photos.items.length); }} aria-label={isMr ? 'पुढील छायाचित्र' : 'Next photo'}>›</button>
          <div className="lightbox-content" onClick={(e) => e.stopPropagation()}>
            <img key={currentPhoto.id} className="lightbox-media" src={currentPhoto.imageUrl} alt={currentPhoto.caption || `Photo by ${currentPhoto.uploaderName}`} />
            <div className="lightbox-info">
              <span className="lightbox-count" aria-live="polite">{lightboxIndex + 1} / {photos.items.length}</span>
              <p>{currentPhoto.caption || <span className="muted">{isMr ? 'वर्णन नाही' : 'No caption'}</span>}</p>
              <div className="lightbox-meta">
                <span>🙏 {currentPhoto.uploaderName}</span>
                {currentPhoto.event !== 'General' && <span className="event-tag">{currentPhoto.event}</span>}
                <span className="muted">{fmtDate(currentPhoto.createdAt)}</span>
              </div>
              <button className="like-btn" style={{ marginTop: '.5rem', fontSize: '1.1rem' }} onClick={() => likePhoto(currentPhoto.id, lightboxIndex)} aria-label={isMr ? 'आवडले' : 'Like photo'}>♡ {currentPhoto.likes} {isMr ? 'आवडले' : 'likes'}</button>
            </div>
          </div>
        </div>
      )}

      {/* ── VIDEO LIGHTBOX ─────────────────────────────────── */}
      {videoLightboxOpen && currentVideo && (
        <div className="lightbox" onClick={() => setVideoLightboxOpen(false)} role="dialog" aria-modal="true" aria-label={isMr ? 'व्हिडिओ पहा' : 'View video'}>
          <button className="lightbox-close" onClick={() => setVideoLightboxOpen(false)} aria-label={isMr ? 'बंद करा' : 'Close'}>✕</button>
          <button className="lightbox-nav prev" onClick={(e) => { e.stopPropagation(); setVideoLightboxIndex((i) => (i - 1 + videos.items.length) % videos.items.length); }} aria-label={isMr ? 'मागील व्हिडिओ' : 'Previous video'}>‹</button>
          <button className="lightbox-nav next" onClick={(e) => { e.stopPropagation(); setVideoLightboxIndex((i) => (i + 1) % videos.items.length); }} aria-label={isMr ? 'पुढील व्हिडिओ' : 'Next video'}>›</button>
          <div className="lightbox-content lightbox-video-content" onClick={(e) => e.stopPropagation()}>
            <video key={currentVideo.id} src={currentVideo.videoUrl} controls autoPlay playsInline className="lightbox-video lightbox-media" />
            <div className="lightbox-info">
              <span className="lightbox-count" aria-live="polite">{videoLightboxIndex + 1} / {videos.items.length}</span>
              <p>{currentVideo.caption || <span className="muted">{isMr ? 'वर्णन नाही' : 'No caption'}</span>}</p>
              <div className="lightbox-meta">
                <span>🙏 {currentVideo.uploaderName}</span>
                {currentVideo.event !== 'General' && <span className="event-tag">{currentVideo.event}</span>}
                <span className="muted">{fmtDate(currentVideo.createdAt)}</span>
              </div>
              <button className="like-btn" style={{ marginTop: '.5rem', fontSize: '1.1rem' }} onClick={() => likeVideo(currentVideo.id, videoLightboxIndex)} aria-label={isMr ? 'आवडले' : 'Like video'}>♡ {currentVideo.likes} {isMr ? 'आवडले' : 'likes'}</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
