import React, { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { 
  ArrowLeft, BookOpen, Image, Video, FileText, Link2,
  Download, CheckCircle2, Edit3, Trash2,
  Layers, Sparkles, Copy, Check, ExternalLink, Play, Share2,
  MoreVertical, X, LoaderCircle, ChevronDown, CircleCheck
} from 'lucide-react';
import { ReadingMaterial, FileAttachment, VideoLink, ReadingStatus } from '../types';
import { formatBytes, getEmbedVideoUrl } from '../utils/storage';
import { isPdfDocument } from '../utils/pdfHelper';
import { getAttachmentFormat, isTextAttachment } from '../utils/documentFiles';
import { formatAiError, getApiAuthHeaders, getApiUrl } from '../utils/api';
import { buildStudySummaryRequestFields } from '../utils/studySummary';
import { supabase } from '../lib/supabase';
import { downloadPersonalMaterialAttachment } from '../utils/personalMaterialFiles';
import confetti from 'canvas-confetti';
import { DeleteMaterialDialog } from './DeleteMaterialDialog';
import { FilterDropdown } from './FilterDropdown';

const DocumentReader = lazy(() => import('./DocumentReader').then((module) => ({ default: module.DocumentReader })));

const readingStatusOptions: { value: ReadingStatus; label: string }[] = [
  { value: 'to_read', label: '📌 To Read' },
  { value: 'reading', label: '📖 Reading' },
  { value: 'under_review', label: '🔍 Under Review' },
  { value: 'completed', label: '✅ Completed' },
];

interface MaterialDetailViewProps {
  material: ReadingMaterial;
  onBack: () => void;
  onEdit: (material: ReadingMaterial) => void;
  onDelete: (id: string) => string | null;
  onShare: (material: ReadingMaterial) => void;
  onStartStudy: (material: ReadingMaterial) => void;
  onOpenQuiz?: (material: ReadingMaterial) => void;
  onUpdateMaterial: (updated: ReadingMaterial) => void;
}

interface MaterialSummary {
  summary: string;
  keyTakeaways: string[];
  source: 'ai' | 'fallback';
  hasDocumentText: boolean;
  includesDocumentText: boolean;
  truncated: boolean;
}

interface SummaryRequest {
  file: FileAttachment;
  fields: ReturnType<typeof buildStudySummaryRequestFields>;
}

export const MaterialDetailView: React.FC<MaterialDetailViewProps> = ({
  material,
  onBack,
  onEdit,
  onDelete,
  onShare,
  onStartStudy,
  onOpenQuiz,
  onUpdateMaterial,
}) => {
  const [activeTab, setActiveTab] = useState<'docs' | 'photos' | 'videos' | 'notes'>('docs');
  const [isDescriptionExpanded, setIsDescriptionExpanded] = useState(false);
  const [selectedPhoto, setSelectedPhoto] = useState<FileAttachment | null>(null);
  const [selectedDocPreview, setSelectedDocPreview] = useState<FileAttachment | null>(null);
  const [activeVideoLink, setActiveVideoLink] = useState<VideoLink | null>(
    material.videoLinks.length > 0 ? material.videoLinks[0] : null
  );
  const [activeShortVideo, setActiveShortVideo] = useState<FileAttachment | null>(
    material.shortVideos.length > 0 ? material.shortVideos[0] : null
  );

  useEffect(() => {
    setSelectedPhoto((current) => current
      ? material.photos.find((photo) => photo.id === current.id) ?? null
      : null);
    setSelectedDocPreview((current) =>
      (current ? material.documents.find((document) => document.id === current.id) : undefined)
      ?? null
    );
    setActiveVideoLink((current) =>
      (current ? material.videoLinks.find((link) => link.id === current.id) : undefined)
      ?? material.videoLinks[0]
      ?? null
    );
    setActiveShortVideo((current) =>
      (current ? material.shortVideos.find((video) => video.id === current.id) : undefined)
      ?? material.shortVideos[0]
      ?? null
    );
  }, [material.id, material.documents, material.photos, material.shortVideos, material.videoLinks]);

  // Quiz state for this material
  const [quizIndex, setQuizIndex] = useState(0);
  const [isFlipped, setIsFlipped] = useState(false);
  const [masteredTakeaways, setMasteredTakeaways] = useState<number[]>([]);
  const [copiedCode, setCopiedCode] = useState(false);
  const [downloadError, setDownloadError] = useState('');
  const [downloadingAttachmentId, setDownloadingAttachmentId] = useState<string | null>(null);
  const [isDeleteDialogOpen, setIsDeleteDialogOpen] = useState(false);
  const [deleteError, setDeleteError] = useState('');
  const [isOverflowMenuOpen, setIsOverflowMenuOpen] = useState(false);
  const [showRecallCards, setShowRecallCards] = useState(false);
  const [isSummaryOpen, setIsSummaryOpen] = useState(false);
  const [isSummarizing, setIsSummarizing] = useState(false);
  const [summaryError, setSummaryError] = useState('');
  const [materialSummary, setMaterialSummary] = useState<MaterialSummary | null>(null);
  const [summaryRequest, setSummaryRequest] = useState<SummaryRequest | null>(null);
  const overflowMenuRef = useRef<HTMLDivElement>(null);
  const documentReaderRef = useRef<HTMLDivElement>(null);
  const photoDialogRef = useRef<HTMLDialogElement>(null);
  const summaryDialogRef = useRef<HTMLDialogElement>(null);
  const summaryTouchStartYRef = useRef<number | null>(null);
  const summaryRequestIdRef = useRef(0);
  const summaryAbortControllerRef = useRef<AbortController | null>(null);

  const invalidateSummaryRequest = () => {
    summaryRequestIdRef.current += 1;
    summaryAbortControllerRef.current?.abort();
    summaryAbortControllerRef.current = null;
  };

  useEffect(() => {
    setQuizIndex((index) => Math.min(index, Math.max(0, material.keyTakeaways.length - 1)));
    setIsFlipped(false);
  }, [material.id, material.keyTakeaways.length]);

  useEffect(() => {
    if (!isOverflowMenuOpen && !isSummaryOpen && !selectedPhoto) return;
    const closeOnPointerDown = (event: PointerEvent) => {
      if (event.target instanceof Node && !overflowMenuRef.current?.contains(event.target)) {
        setIsOverflowMenuOpen(false);
      }
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setIsOverflowMenuOpen(false);
    };
    const closeOnNativeBack = (event: Event) => {
      if (photoDialogRef.current?.open) {
        photoDialogRef.current.close();
        event.preventDefault();
      } else if (summaryDialogRef.current?.open) {
        summaryDialogRef.current.close();
        event.preventDefault();
      } else if (isOverflowMenuOpen) {
        setIsOverflowMenuOpen(false);
        event.preventDefault();
      }
    };
    document.addEventListener('pointerdown', closeOnPointerDown);
    document.addEventListener('keydown', closeOnEscape);
    window.addEventListener('facheebook:android-back', closeOnNativeBack);
    return () => {
      document.removeEventListener('pointerdown', closeOnPointerDown);
      document.removeEventListener('keydown', closeOnEscape);
      window.removeEventListener('facheebook:android-back', closeOnNativeBack);
    };
  }, [isOverflowMenuOpen, isSummaryOpen, selectedPhoto]);

  useEffect(() => {
    const dialog = photoDialogRef.current;
    if (selectedPhoto && dialog && !dialog.open) dialog.showModal();
    if (!selectedPhoto && dialog?.open) dialog.close();
  }, [selectedPhoto]);

  useEffect(() => {
    const dialog = summaryDialogRef.current;
    if (isSummaryOpen && dialog && !dialog.open) dialog.showModal();
    if (!isSummaryOpen && dialog?.open) dialog.close();
  }, [isSummaryOpen]);

  useEffect(() => () => invalidateSummaryRequest(), []);

  // Toggle mastered takeaway
  const toggleMastered = (idx: number) => {
    if (masteredTakeaways.includes(idx)) {
      setMasteredTakeaways(masteredTakeaways.filter((i) => i !== idx));
    } else {
      setMasteredTakeaways([...masteredTakeaways, idx]);
      confetti({ particleCount: 35, spread: 50, origin: { y: 0.8 } });
    }
  };

  const cacheDownloadedAttachment = (file: FileAttachment, downloaded: FileAttachment): FileAttachment => {
    const updateFiles = (files: FileAttachment[]) =>
      files.map((candidate) => candidate.id === file.id ? downloaded : candidate);
    onUpdateMaterial({
      ...material,
      photos: updateFiles(material.photos),
      shortVideos: updateFiles(material.shortVideos),
      documents: updateFiles(material.documents),
    });
    return downloaded;
  };

  const ensureAttachmentAvailable = async (file: FileAttachment): Promise<FileAttachment | null> => {
    if (file.dataUrl || (file.textContent && isTextAttachment(file))) return file;
    if (!file.storage_path || !supabase) {
      setDownloadError('The original file ' + file.name + ' has no downloadable cloud copy.');
      return null;
    }
    if (downloadingAttachmentId) return null;
    setDownloadError('');
    setDownloadingAttachmentId(file.id);
    try {
      const downloaded = await downloadPersonalMaterialAttachment(supabase, file);
      return cacheDownloadedAttachment(file, downloaded);
    } catch (error) {
      setDownloadError(error instanceof Error ? error.message : 'The file could not be downloaded.');
      return null;
    } finally {
      setDownloadingAttachmentId(null);
    }
  };

  // Download attachment, fetching and caching its private cloud copy when needed.
  const handleDownload = async (file: FileAttachment) => {
    setDownloadError('');
    let objectUrl: string | null = null;
    try {
      const availableFile = await ensureAttachmentAvailable(file);
      if (!availableFile) return;
      let downloadUrl = availableFile.dataUrl;
      if (downloadUrl?.startsWith('data:')) {
        const response = await fetch(downloadUrl);
        if (!response.ok) throw new Error('The original file could not be prepared for download.');
        objectUrl = URL.createObjectURL(await response.blob());
        downloadUrl = objectUrl;
      } else if (!downloadUrl && availableFile.textContent && isTextAttachment(availableFile)) {
        objectUrl = URL.createObjectURL(new Blob([availableFile.textContent], { type: 'text/plain' }));
        downloadUrl = objectUrl;
      }

      if (!downloadUrl) throw new Error('The original file ' + file.name + ' is not available on this device.');
      const link = document.createElement('a');
      link.href = downloadUrl;
      link.download = file.name;
      link.rel = 'noopener';
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      if (objectUrl) window.setTimeout(() => URL.revokeObjectURL(objectUrl), 60_000);
    } catch (error) {
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      setDownloadError(error instanceof Error ? error.message : 'The file could not be downloaded.');
    }
  };
  // Quick progress update
  const handleStatusChange = (newStatus: ReadingStatus) => {
    const updated = {
      ...material,
      status: newStatus,
      pagesRead: newStatus === 'completed' ? material.totalPages : material.pagesRead,
      updatedAt: new Date().toISOString(),
    };
    onUpdateMaterial(updated);
    if (newStatus === 'completed') {
      confetti({ particleCount: 80, spread: 70, origin: { y: 0.6 } });
    }
  };

  const handleLogPages = (amount: number) => {
    if (material.totalPages <= 0) return;
    const pagesRead = Math.min(material.totalPages, material.pagesRead + amount);
    const status = pagesRead >= material.totalPages ? 'completed' : 'reading';
    onUpdateMaterial({ ...material, pagesRead, status });
    if (status === 'completed' && material.status !== 'completed') {
      confetti({ particleCount: 70, spread: 60 });
    }
  };

  const handleOpenDocument = async (file: FileAttachment) => {
    const availableFile = await ensureAttachmentAvailable(file);
    if (!availableFile) return;
    setActiveTab('docs');
    setSelectedDocPreview(availableFile);
    setTimeout(() => documentReaderRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 0);
  };

  const handleOpenPhoto = async (file: FileAttachment) => {
    const availableFile = await ensureAttachmentAvailable(file);
    if (availableFile) setSelectedPhoto(availableFile);
  };

  const handleSelectShortVideo = async (file: FileAttachment) => {
    const availableFile = await ensureAttachmentAvailable(file);
    if (availableFile) setActiveShortVideo(availableFile);
  };

  const handleAISummary = (file: FileAttachment) => {
    invalidateSummaryRequest();
    setSummaryError('');
    setMaterialSummary(null);
    setSummaryRequest({
      file,
      fields: buildStudySummaryRequestFields({
        title: material.title,
        subject: material.subject,
        description: material.description,
        notes: material.notesMarkdown,
        fileName: file.name,
        fileText: file.textContent,
      }),
    });
    setIsSummaryOpen(true);
    setIsSummarizing(false);
  };

  const handleGenerateSummary = async () => {
    if (!summaryRequest || !isSummaryOpen) return;
    invalidateSummaryRequest();
    const requestId = summaryRequestIdRef.current;
    const controller = new AbortController();
    summaryAbortControllerRef.current = controller;
    setSummaryError('');
    setMaterialSummary(null);
    setIsSummarizing(true);
    try {
      const response = await fetch(getApiUrl('/api/study-summary'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...await getApiAuthHeaders() },
        body: JSON.stringify(summaryRequest.fields),
        signal: controller.signal,
      });
      if (!response.ok) throw new Error(`Study summary request failed (${response.status}).`);
      const data: unknown = await response.json();
      if (
        !data
        || typeof data !== 'object'
        || !('summary' in data)
        || typeof data.summary !== 'string'
        || !('keyTakeaways' in data)
        || !Array.isArray(data.keyTakeaways)
        || !data.keyTakeaways.every((item): item is string => typeof item === 'string')
      ) {
        throw new Error('The study summary response was invalid.');
      }
      if (summaryRequestIdRef.current !== requestId) return;
      setMaterialSummary({
        summary: data.summary,
        keyTakeaways: data.keyTakeaways,
        source: 'source' in data && data.source === 'fallback' ? 'fallback' : 'ai',
        hasDocumentText: summaryRequest.fields.hasDocumentText,
        includesDocumentText: summaryRequest.fields.includesDocumentText,
        truncated: summaryRequest.fields.truncated,
      });
    } catch (error) {
      if (summaryRequestIdRef.current === requestId) {
        setSummaryError(formatAiError(error, 'The study summary could not be generated.'));
      }
    } finally {
      if (summaryRequestIdRef.current === requestId) {
        summaryAbortControllerRef.current = null;
        setIsSummarizing(false);
      }
    }
  };

  const closeSummaryDialog = () => {
    if (summaryDialogRef.current?.open) {
      summaryDialogRef.current.close();
      return;
    }
    invalidateSummaryRequest();
    setIsSummaryOpen(false);
    setIsSummarizing(false);
  };

  const handleSummaryDialogClose = () => {
    invalidateSummaryRequest();
    setIsSummaryOpen(false);
    setIsSummarizing(false);
  };

  const percent = material.totalPages > 0 
    ? Math.min(100, Math.round((material.pagesRead / material.totalPages) * 100)) 
    : 0;
  const progressCircumference = 2 * Math.PI * 29;
  const noteCount = material.keyTakeaways.length
    + (material.keyDefinitions?.length ?? 0)
    + (material.notesMarkdown ? 1 : 0);
  const linkCount = material.videoLinks.length + material.shortVideos.length;
  const offlineFilesCount = material.documents.filter((file) => file.dataUrl || file.textContent).length;
  const currentQuizIndex = Math.min(quizIndex, Math.max(0, material.keyTakeaways.length - 1));
  const handleSummaryTouchStart = (event: React.TouchEvent<HTMLDivElement>) => {
    summaryTouchStartYRef.current = event.touches[0]?.clientY ?? null;
  };
  const handleSummaryTouchEnd = (event: React.TouchEvent<HTMLDivElement>) => {
    const startY = summaryTouchStartYRef.current;
    summaryTouchStartYRef.current = null;
    const endY = event.changedTouches[0]?.clientY;
    if (startY !== null && endY !== undefined && endY - startY > 64) {
      summaryDialogRef.current?.close();
    }
  };

  return (
    <div className="fb-material-detail-content space-y-4 animate-in fade-in duration-200">
      <header className="fb-material-detail-toolbar">
        <button type="button" onClick={onBack} className="fb-detail-back">
          <ArrowLeft className="h-5 w-5" /><span>Library</span>
        </button>
        <div className="fb-detail-toolbar-actions">
          <span id="material-status-label" className="sr-only">Material status</span>
          <BookOpen className="h-4 w-4 shrink-0 text-amber-300" aria-hidden="true" />
          <FilterDropdown
            id="material-status"
            labelId="material-status-label"
            value={material.status}
            options={readingStatusOptions}
            onChange={handleStatusChange}
            className="fb-status-change-dropdown fb-detail-status-dropdown"
          />
          <div className="fb-detail-overflow" ref={overflowMenuRef}>
            <button
              type="button"
              onClick={() => setIsOverflowMenuOpen((open) => !open)}
              aria-label="Material actions"
              aria-expanded={isOverflowMenuOpen}
              aria-haspopup="menu"
              className="fb-detail-overflow-trigger"
            >
              <MoreVertical className="h-5 w-5" />
            </button>
            {isOverflowMenuOpen && (
              <div className="fb-detail-overflow-menu" role="menu">
                <button type="button" role="menuitem" onClick={() => { setIsOverflowMenuOpen(false); onShare(material); }}>
                  <Share2 className="h-4 w-4" /> Share
                </button>
                {onOpenQuiz && (
                  <button type="button" role="menuitem" onClick={() => { setIsOverflowMenuOpen(false); onOpenQuiz(material); }}>
                    <Sparkles className="h-4 w-4" /> Practice Quiz
                  </button>
                )}
                <button type="button" role="menuitem" onClick={() => { setIsOverflowMenuOpen(false); onEdit(material); }}>
                  <Edit3 className="h-4 w-4" /> Edit Material
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="is-destructive"
                  onClick={() => {
                    setIsOverflowMenuOpen(false);
                    setDeleteError('');
                    setIsDeleteDialogOpen(true);
                  }}
                >
                  <Trash2 className="h-4 w-4" /> Delete
                </button>
              </div>
            )}
          </div>
        </div>
      </header>

      {downloadError && <p role="alert" className="fb-detail-error">{downloadError}</p>}
      <section className="fb-detail-hero">
        <div className="fb-detail-hero-main">
          <div className="min-w-0">
            <span className="fb-detail-subject">{material.subject.trim() ? material.subject.toUpperCase() : 'ALL'}</span>
            <h1>{material.title}</h1>
            {material.author.trim() ? (
              <p className="fb-detail-byline">By <strong>{material.author}</strong></p>
            ) : (
              <p className="fb-detail-offline-line">
                <span aria-hidden="true" />
                {offlineFilesCount > 0 ? 'Local Material · Offline ready' : 'Saved in your library'}
              </p>
            )}
            {(material.semester || material.professor) && (
              <p className="fb-detail-course-meta">
                {[material.semester, material.professor ? `Instructor: ${material.professor}` : ''].filter(Boolean).join(' · ')}
              </p>
            )}
          </div>
          <div className="fb-detail-progress" aria-label={`${percent}% complete, ${material.pagesRead} of ${material.totalPages} pages read`}>
            <svg viewBox="0 0 68 68" aria-hidden="true">
              <circle className="fb-detail-progress-track" cx="34" cy="34" r="29" />
              <circle
                className="fb-detail-progress-value"
                cx="34"
                cy="34"
                r="29"
                strokeDasharray={progressCircumference}
                strokeDashoffset={progressCircumference * (1 - percent / 100)}
              />
            </svg>
            <div className="fb-detail-progress-label">
              <strong>{percent}%</strong><span>{material.pagesRead}/{material.totalPages}p</span>
            </div>
          </div>
        </div>

        <div className="fb-detail-quick-actions">
          <div className="fb-detail-page-log" aria-label="Log reading progress">
            {[1, 5, 10].map((amount) => (
              <button
                key={amount}
                type="button"
                onClick={() => handleLogPages(amount)}
                disabled={material.totalPages <= 0 || material.pagesRead >= material.totalPages}
                title={material.totalPages <= 0 ? 'Set total pages in Edit Material to log reading progress.' : undefined}
              >
                +{amount}p
              </button>
            ))}
          </div>
          <button type="button" className="fb-detail-study-button" onClick={() => onStartStudy(material)}>
            <Play className="h-4 w-4 fill-current" /> Study Now
          </button>
        </div>

        {(material.description || material.tags.length > 0) && (
          <details className="fb-detail-extra">
            <summary>About this material <ChevronDown className="h-4 w-4" /></summary>
            {material.description && (
              <p className={isDescriptionExpanded ? '' : 'is-clamped'}>{material.description}</p>
            )}
            {material.description.length > 280 && (
              <button type="button" onClick={() => setIsDescriptionExpanded((expanded) => !expanded)}>
                {isDescriptionExpanded ? 'Show less' : 'Show more'}
              </button>
            )}
            {material.tags.length > 0 && (
              <div className="fb-detail-tags">
                {material.tags.map((tag, idx) => <span key={`${tag}-${idx}`}>#{tag}</span>)}
              </div>
            )}
          </details>
        )}
      </section>

      {/* Interactive Tabs Navigation */}
      <nav aria-label="Material sections" className="fb-detail-tabs">
        <button type="button" onClick={() => setActiveTab('docs')} aria-label={`Files (${material.documents.length})`} aria-pressed={activeTab === 'docs'} className={activeTab === 'docs' ? 'is-active' : ''}>
          <FileText aria-hidden="true" /><span>Files</span><small>{material.documents.length}</small>
        </button>
        <button type="button" onClick={() => setActiveTab('photos')} aria-label={`Photos (${material.photos.length})`} aria-pressed={activeTab === 'photos'} className={activeTab === 'photos' ? 'is-active' : ''}>
          <Image aria-hidden="true" /><span>Photos</span><small>{material.photos.length}</small>
        </button>
        <button type="button" onClick={() => setActiveTab('videos')} aria-label={`Links (${linkCount})`} aria-pressed={activeTab === 'videos'} className={activeTab === 'videos' ? 'is-active' : ''}>
          <Link2 aria-hidden="true" /><span>Links</span><small>{linkCount}</small>
        </button>
        <button type="button" onClick={() => setActiveTab('notes')} aria-label={`Notes (${noteCount})`} aria-pressed={activeTab === 'notes'} className={activeTab === 'notes' ? 'is-active' : ''}>
          <BookOpen aria-hidden="true" /><span>Notes</span><small>{noteCount}</small>
        </button>
      </nav>

      {/* Tab 1: Files & Documents */}
      {activeTab === 'docs' && (
        <section className="fb-detail-panel fb-detail-files">
          <div className="fb-detail-panel-heading">
            <div>
              <h2>Files &amp; Documents ({material.documents.length})</h2>
              <p>{offlineFilesCount} available offline</p>
            </div>
          </div>

          {material.documents.length === 0 ? (
            <div className="fb-detail-empty">
              <FileText className="h-8 w-8" />
              <p>No files attached yet</p>
              <button
                type="button"
                onClick={() => onEdit(material)}
              >
                + Add files to this material
              </button>
            </div>
          ) : (
            <div className="fb-detail-file-list">
              {material.documents.map((doc) => {
                const isDocPdf = isPdfDocument(doc);
                const isAvailableOffline = Boolean(doc.dataUrl || doc.textContent);
                const canOpen = isAvailableOffline || Boolean(doc.storage_path);
                const isDownloading = downloadingAttachmentId === doc.id;
                const format = getAttachmentFormat(doc).toUpperCase();
                return (
                  <article key={doc.id} className="fb-detail-file-card">
                    <div className={`fb-detail-file-icon${isDocPdf ? ' is-pdf' : ''}`} aria-hidden="true">
                      <FileText className="h-5 w-5" /><span>{isDocPdf ? 'PDF' : format.slice(0, 4)}</span>
                    </div>
                    <div className="fb-detail-file-info">
                      <p title={doc.name}>{doc.name}</p>
                      <span>{formatBytes(doc.sizeBytes)} · {format}</span>
                      <span className={`fb-detail-offline${isAvailableOffline ? '' : ' is-unavailable'}`}>
                        {isAvailableOffline ? <CircleCheck className="h-3.5 w-3.5" /> : null}
                        {isAvailableOffline ? 'Offline' : doc.storage_path ? 'In private cloud; download to view' : 'Not available on this device'}
                      </span>
                    </div>
                    <div className="fb-detail-file-actions">
                      <button type="button" className="fb-detail-summary-button" onClick={() => void handleAISummary(doc)}>
                        <Sparkles className="h-3.5 w-3.5" /><span>AI Summary</span>
                      </button>
                      <button type="button" className="fb-detail-open-button" onClick={() => void handleOpenDocument(doc)} disabled={!canOpen || Boolean(downloadingAttachmentId)} aria-busy={isDownloading}>
                        {isDownloading ? 'Downloading...' : !isAvailableOffline && doc.storage_path ? 'Download & open' : 'Open'}
                      </button>
                      <button
                        type="button"
                        className="fb-detail-download-button"
                        onClick={() => void handleDownload(doc)}
                        disabled={Boolean(downloadingAttachmentId) || (!doc.dataUrl && !doc.storage_path && !(doc.textContent && isTextAttachment(doc)))}
                        title={`Download ${doc.name}`}
                        aria-label={`Download ${doc.name}`}
                      >
                        <Download className="h-4 w-4" />
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
          {downloadError && <p role="alert" className="fb-detail-error">{downloadError}</p>}

          {selectedDocPreview && (
            <div className="fb-detail-reader" ref={documentReaderRef}>
              <Suspense fallback={<div role="status" className="fb-detail-reader-loading">Loading document reader...</div>}>
                <DocumentReader
                  file={selectedDocPreview}
                  onRequestSummary={() => void handleAISummary(selectedDocPreview)}
                  onClose={() => setSelectedDocPreview(null)}
                />
              </Suspense>
            </div>
          )}
          {!selectedDocPreview && (
            <p className="fb-detail-reader-loading">Choose Open on a file to download it from your private cloud and view it here.</p>
          )}
        </section>
      )}

      {/* Tab 2: Photos & Textbook Diagrams */}
      {activeTab === 'photos' && (
        <div className="fb-detail-panel bg-white rounded-3xl border border-slate-200/90 shadow-xs p-6 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="font-black text-slate-900 text-base">
                Textbook Diagrams & Photos ({material.photos.length})
              </h3>
              <p className="text-xs text-slate-500">
                Click any image to enlarge in full-resolution lightbox
              </p>
            </div>
          </div>

          {material.photos.length === 0 ? (
            <div className="text-center py-12 border-2 border-dashed border-slate-200 rounded-2xl">
              <Image className="w-8 h-8 text-slate-300 mx-auto mb-2" />
              <p className="text-xs font-bold text-slate-600">No photos or diagrams stored yet</p>
              <button
                onClick={() => onEdit(material)}
                className="mt-2 text-xs font-bold text-indigo-600 hover:underline"
              >
                + Add Photos & Diagrams
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {material.photos.map((photo) => (
                <button
                  type="button"
                  key={photo.id}
                  onClick={() => void handleOpenPhoto(photo)}
                  aria-label={`View photo ${photo.name}`}
                  className="fb-detail-photo-card group relative aspect-video w-full cursor-pointer overflow-hidden rounded-2xl border border-slate-200 bg-slate-50 text-left transition-all hover:shadow-md"
                >
                  {photo.dataUrl ? (
                    <img src={photo.dataUrl} alt={photo.name} className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300" />
                  ) : (
                    <span className="flex h-full flex-col items-center justify-center gap-2 text-sm font-semibold text-slate-600">
                      {downloadingAttachmentId === photo.id ? <><LoaderCircle className="h-5 w-5 animate-spin" />Downloading photo...</> : <><Download className="h-5 w-5" />{photo.storage_path ? 'Download to view' : 'Photo unavailable'}</>}
                    </span>
                  )}
                  <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-transparent opacity-0 group-hover:opacity-100 transition-opacity flex flex-col justify-end p-3">
                    <p className="text-xs font-bold text-white truncate">{photo.name}</p>
                    <p className="text-[10px] text-slate-300 font-mono">{formatBytes(photo.sizeBytes)}</p>
                  </div>
                </button>
              ))}
            </div>
          )}

          {/* Photo Lightbox Modal */}
          {selectedPhoto && (
            <dialog
              ref={photoDialogRef}
              className="fb-detail-photo-dialog"
              aria-labelledby="material-photo-title"
              onClose={() => setSelectedPhoto(null)}
              onClick={(event) => {
                if (event.target === event.currentTarget) event.currentTarget.close();
              }}
            >
              <div className="fb-detail-photo-dialog-content">
                <div className="fb-detail-photo-dialog-header">
                  <span id="material-photo-title" title={selectedPhoto.name}>{selectedPhoto.name}</span>
                  <div>
                    <button type="button" onClick={() => void handleDownload(selectedPhoto)}>
                      <Download className="h-4 w-4" /><span>Download</span>
                    </button>
                    <button type="button" onClick={() => photoDialogRef.current?.close()} aria-label="Close photo">
                      <X className="h-5 w-5" />
                    </button>
                  </div>
                </div>
                <div className="fb-detail-photo-dialog-image">
                  <img
                    src={selectedPhoto.dataUrl}
                    alt={selectedPhoto.name}
                    className="max-w-full max-h-full object-contain rounded-xl"
                  />
                </div>
              </div>
            </dialog>
          )}
        </div>
      )}

      {/* Tab 3: Video Links & Lectures */}
      {activeTab === 'videos' && (
        <div className="fb-detail-panel bg-white rounded-3xl border border-slate-200/90 shadow-xs p-6 space-y-6">
          <div>
            <h3 className="font-black text-slate-900 text-base">
              Lecture Videos & Web Links ({material.videoLinks.length})
            </h3>
            <p className="text-xs text-slate-500">
              Watch embedded video lectures and course references directly
            </p>
          </div>

          {material.videoLinks.length === 0 ? (
            <div className="text-center py-12 border-2 border-dashed border-slate-200 rounded-2xl">
              <Link2 className="w-8 h-8 text-slate-300 mx-auto mb-2" />
              <p className="text-xs font-bold text-slate-600">No video links attached yet</p>
              <button
                onClick={() => onEdit(material)}
                className="mt-2 text-xs font-bold text-indigo-600 hover:underline"
              >
                + Add YouTube / Vimeo Video Links
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              {/* Links Selector */}
              <div className="space-y-2 lg:col-span-1">
                {material.videoLinks.map((vl) => (
                  <div
                    key={vl.id}
                    className={`fb-detail-media-choice p-3 rounded-2xl border transition-all flex items-center justify-between ${
                      activeVideoLink?.id === vl.id
                        ? 'bg-blue-50 border-blue-300 shadow-xs'
                        : 'bg-white border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    <button
                      type="button"
                      className="fb-detail-media-choice-select"
                      aria-pressed={activeVideoLink?.id === vl.id}
                      onClick={() => setActiveVideoLink(vl)}
                    >
                      <span className="fb-detail-video-copy">
                        <span className="fb-detail-video-platform">{vl.platform}</span>
                        <span className="fb-detail-video-title">{vl.title}</span>
                        {vl.notes && <span className="fb-detail-video-notes">{vl.notes}</span>}
                      </span>
                    </button>
                    <a
                      href={vl.url}
                      target="_blank"
                      rel="noreferrer"
                      className="fb-detail-external-link"
                      title="Open in new tab"
                      aria-label={`Open ${vl.title} in a new tab`}
                    >
                      <ExternalLink className="w-4 h-4" />
                    </a>
                  </div>
                ))}
              </div>

              {/* Embedded Player */}
              <div className="lg:col-span-2 bg-slate-950 rounded-2xl overflow-hidden aspect-video flex items-center justify-center">
                {activeVideoLink ? (
                  (() => {
                    const { embedUrl, platform } = getEmbedVideoUrl(activeVideoLink.url);
                    if (embedUrl) {
                      return (
                        <iframe
                          src={embedUrl}
                          title={activeVideoLink.title}
                          className="w-full h-full"
                          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                          allowFullScreen
                        />
                      );
                    }
                    return (
                      <div className="text-center p-6 text-white">
                        <Play className="w-12 h-12 text-blue-400 mx-auto mb-2" />
                        <p className="text-sm font-bold">{activeVideoLink.title}</p>
                        <p className="text-xs text-slate-400 mb-4">{activeVideoLink.url}</p>
                        <a
                          href={activeVideoLink.url}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 px-4 py-2 rounded-xl bg-blue-600 text-white text-xs font-bold"
                        >
                          <ExternalLink className="w-4 h-4" />
                          <span>Open External Lecture</span>
                        </a>
                      </div>
                    );
                  })()
                ) : (
                  <p className="text-xs text-slate-400">Select a video link above</p>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Tab 4: Short Videos */}
      {activeTab === 'videos' && (
        <div className="fb-detail-panel bg-white rounded-3xl border border-slate-200/90 shadow-xs p-6 space-y-6">
          <div>
            <h3 className="font-black text-slate-900 text-base">
              Short Video Clips ({material.shortVideos.length})
            </h3>
            <p className="text-xs text-slate-500">
              Quick concept recaps, student explanation clips, and lab walkthroughs
            </p>
          </div>

          {material.shortVideos.length === 0 ? (
            <div className="text-center py-12 border-2 border-dashed border-slate-200 rounded-2xl">
              <Video className="w-8 h-8 text-slate-300 mx-auto mb-2" />
              <p className="text-xs font-bold text-slate-600">No short video clips stored yet</p>
              <button
                onClick={() => onEdit(material)}
                className="mt-2 text-xs font-bold text-indigo-600 hover:underline"
              >
                + Record or Upload Short Video
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              {/* Short video clips list */}
              <div className="space-y-2 lg:col-span-1">
                {material.shortVideos.map((sv) => (
                  <div
                    key={sv.id}
                    className={`fb-detail-media-choice p-3 rounded-2xl border transition-all flex items-center justify-between ${
                      activeShortVideo?.id === sv.id
                        ? 'bg-emerald-50 border-emerald-300 shadow-xs'
                        : 'bg-white border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    <button
                      type="button"
                      className="fb-detail-media-choice-select"
                      aria-pressed={activeShortVideo?.id === sv.id}
                      onClick={() => void handleSelectShortVideo(sv)}
                    >
                      <span className="fb-detail-video-icon"><Video className="h-4 w-4" /></span>
                      <span className="fb-detail-video-copy">
                        <span className="fb-detail-video-title">{sv.name}</span>
                        <span className="fb-detail-video-notes">{formatBytes(sv.sizeBytes)} · {sv.format.toUpperCase()}</span>
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDownload(sv)}
                      className="fb-detail-media-download"
                      aria-label={`Download ${sv.name}`}
                    >
                      <Download className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>

              {/* Short Video Player */}
              <div className="lg:col-span-2 bg-slate-950 rounded-3xl p-4 flex flex-col items-center justify-center">
                {activeShortVideo && activeShortVideo.dataUrl ? (
                  <div className="w-full max-w-md flex flex-col items-center space-y-3">
                    <div className="text-white text-xs font-bold truncate w-full text-center">
                      {activeShortVideo.name}
                    </div>
                    <video
                      src={activeShortVideo.dataUrl}
                      controls
                      autoPlay
                      loop
                      playsInline
                      className="w-full max-h-[500px] rounded-2xl bg-black object-contain shadow-xl"
                    />
                    <div className="flex items-center justify-between w-full text-slate-400 text-xs px-2">
                      <span>Format: {activeShortVideo.format.toUpperCase()}</span>
                      <button
                        onClick={() => handleDownload(activeShortVideo)}
                        className="text-emerald-400 hover:underline flex items-center gap-1"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>Download Video</span>
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                  {activeShortVideo?.storage_path ? <button type="button" className="fb-detail-open-button" onClick={() => void handleSelectShortVideo(activeShortVideo)} disabled={Boolean(downloadingAttachmentId)}>{downloadingAttachmentId === activeShortVideo.id ? 'Downloading...' : 'Download video to play'}</button> : <p className="text-xs text-slate-400">Select a short video to play</p>}
                  </>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Tab 5: Notes & Key Takeaways */}
      {activeTab === 'notes' && (
        <div className="fb-detail-panel bg-white rounded-3xl border border-slate-200/90 shadow-xs p-6 space-y-6">
          {noteCount === 0 ? (
            <div className="fb-detail-empty">
              <BookOpen className="h-8 w-8" />
              <p>No notes or takeaways yet</p>
              <button type="button" onClick={() => onEdit(material)}>Add study notes</button>
            </div>
          ) : (
            <>
              {material.keyDefinitions?.length ? (
                <section aria-labelledby="material-definitions-title">
                  <div className="mb-3 flex items-center gap-2">
                    <BookOpen className="h-4 w-4 text-amber-500" />
                    <h3 id="material-definitions-title" className="font-black text-base text-slate-900">
                      Key Definitions
                    </h3>
                  </div>
                  <dl className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {material.keyDefinitions.map(({ term, definition }, index) => (
                      <div key={`${term}-${index}`} className="rounded-xl border border-amber-200/70 bg-amber-50/40 p-3">
                        <dt className="text-xs font-extrabold text-slate-900">{term}</dt>
                        <dd className="mt-1 text-xs leading-relaxed text-slate-600">{definition}</dd>
                      </div>
                    ))}
                  </dl>
                </section>
              ) : null}

              {material.keyTakeaways.length > 0 && (
                <section>
                  <div className="mb-3 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2">
                      <Sparkles className="h-4 w-4 text-amber-500" />
                      <h3 className="font-black text-base text-slate-900">Key Takeaways</h3>
                    </div>
                    <span className="text-xs font-semibold text-slate-500">
                      {masteredTakeaways.length} of {material.keyTakeaways.length} mastered
                    </span>
                  </div>
                  <div className="space-y-2">
                    {material.keyTakeaways.map((takeaway, idx) => {
                      const isChecked = masteredTakeaways.includes(idx);
                      return (
                        <button
                          key={`${idx}-${takeaway}`}
                          type="button"
                          aria-pressed={isChecked}
                          onClick={() => toggleMastered(idx)}
                          className={`fb-detail-takeaway p-3.5 rounded-2xl border transition-all flex items-start gap-3 ${
                            isChecked
                              ? 'bg-emerald-50/70 border-emerald-200 text-emerald-900'
                              : 'bg-slate-50/80 border-slate-200 text-slate-800 hover:bg-slate-100'
                          }`}
                        >
                          <span className={`mt-0.5 w-5 h-5 shrink-0 rounded-lg flex items-center justify-center border transition-colors ${
                            isChecked ? 'bg-emerald-600 border-emerald-600 text-white' : 'border-slate-300 bg-white'
                          }`}>
                            {isChecked && <Check className="h-3.5 w-3.5 stroke-[3]" />}
                          </span>
                          <span className={`text-left text-xs sm:text-sm font-medium leading-relaxed ${isChecked ? 'line-through text-slate-500' : ''}`}>
                            {takeaway}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </section>
              )}

              {material.notesMarkdown && (
                <section>
                  <h3 className="mb-3 font-black text-base text-slate-900">Detailed Study Notes</h3>
                  <div className="rounded-2xl border border-slate-200 bg-slate-50 p-5 font-mono text-xs leading-relaxed text-slate-800 whitespace-pre-wrap">
                    {material.notesMarkdown}
                  </div>
                </section>
              )}

              {material.keyTakeaways.length > 0 && (
                <button
                  type="button"
                  className="fb-detail-recall-toggle"
                  onClick={() => setShowRecallCards((show) => !show)}
                  aria-expanded={showRecallCards}
                >
                  <Layers className="h-4 w-4" />
                  {showRecallCards ? 'Hide recall cards' : 'Practice recall cards'}
                </button>
              )}
            </>
          )}
        </div>
      )}

      {/* Active Recall Quiz Mode */}
      {activeTab === 'notes' && showRecallCards && (
        <div className="fb-detail-panel bg-white rounded-3xl border border-slate-200/90 shadow-xs p-6 space-y-6">
          <div>
            <h3 className="font-black text-slate-900 text-base">
              Active Recall Flashcards for {material.title}
            </h3>
            <p className="text-xs text-slate-500">
              Test your knowledge from key takeaways without looking at notes
            </p>
          </div>

          {material.keyTakeaways.length === 0 ? (
            <div className="fb-detail-empty">
              <Layers className="h-8 w-8" />
              <p>No quiz cards yet</p>
              <button type="button" onClick={() => onEdit(material)}>Add key takeaways</button>
            </div>
          ) : (
            <>
              <section>
                <div className="mb-3 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <Sparkles className="h-4 w-4 text-amber-500" />
                    <h3 className="font-black text-base text-slate-900">Key Takeaways</h3>
                  </div>
                  <span className="text-xs font-semibold text-slate-500">
                    {masteredTakeaways.length} of {material.keyTakeaways.length} mastered
                  </span>
                </div>
                <div className="space-y-2">
                  {material.keyTakeaways.map((takeaway, idx) => {
                    const isChecked = masteredTakeaways.includes(idx);
                    return (
                      <button
                        key={`${idx}-${takeaway}`}
                        type="button"
                        aria-pressed={isChecked}
                        onClick={() => toggleMastered(idx)}
                        className={`fb-detail-takeaway p-3.5 rounded-2xl border transition-all flex items-start gap-3 ${
                          isChecked
                            ? 'bg-emerald-50/70 border-emerald-200 text-emerald-900'
                            : 'bg-slate-50/80 border-slate-200 text-slate-800 hover:bg-slate-100'
                        }`}
                      >
                        <span className={`mt-0.5 w-5 h-5 shrink-0 rounded-lg flex items-center justify-center border transition-colors ${
                          isChecked ? 'bg-emerald-600 border-emerald-600 text-white' : 'border-slate-300 bg-white'
                        }`}>
                          {isChecked && <Check className="h-3.5 w-3.5 stroke-[3]" />}
                        </span>
                        <span className={`text-left text-xs sm:text-sm font-medium leading-relaxed ${isChecked ? 'line-through text-slate-500' : ''}`}>
                          {takeaway}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </section>

              <div className="max-w-xl mx-auto space-y-4">
                <button
                  type="button"
                  onClick={() => setIsFlipped(!isFlipped)}
                  aria-pressed={isFlipped}
                  className="w-full min-h-[220px] p-8 rounded-3xl border-2 border-indigo-200 bg-gradient-to-br from-[#111619] to-[#1B242A] shadow-sm flex flex-col justify-between items-center text-center cursor-pointer transition-all hover:border-indigo-400 group"
                >
                  <span className="text-[11px] font-black tracking-wider uppercase text-indigo-500">
                    {isFlipped ? 'Answer & Core Takeaway' : `Recall Question #${currentQuizIndex + 1}`}
                  </span>

                  <div className="my-auto py-4">
                    {isFlipped ? (
                      <p className="text-base sm:text-lg font-bold text-slate-900 leading-relaxed">
                        {material.keyTakeaways[currentQuizIndex]}
                      </p>
                    ) : (
                      <p className="text-base sm:text-lg font-bold text-indigo-950 leading-relaxed">
                        What is the core rule or takeaway regarding takeaway #{currentQuizIndex + 1}?
                      </p>
                    )}
                  </div>

                  <span className="text-[11px] font-semibold text-slate-400 group-hover:text-indigo-600">
                    (Click card to {isFlipped ? 'hide answer' : 'reveal answer'})
                  </span>
                </button>

                {/* Navigation Controls */}
                <div className="flex items-center justify-between">
                  <button
                    disabled={currentQuizIndex === 0}
                    onClick={() => {
                      setQuizIndex(currentQuizIndex - 1);
                      setIsFlipped(false);
                    }}
                    className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 disabled:opacity-40 text-xs font-bold text-slate-700"
                  >
                    Previous Card
                  </button>

                  <span className="text-xs font-mono font-bold text-slate-500">
                    {currentQuizIndex + 1} of {material.keyTakeaways.length}
                  </span>

                  <button
                    disabled={currentQuizIndex >= material.keyTakeaways.length - 1}
                    onClick={() => {
                      setQuizIndex(currentQuizIndex + 1);
                      setIsFlipped(false);
                    }}
                    className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-40 text-xs font-bold text-white shadow-xs"
                  >
                    Next Card
                  </button>
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {isSummaryOpen && (
        <dialog
          ref={summaryDialogRef}
          className="fb-detail-summary-dialog"
          aria-labelledby="material-summary-title"
          onClose={handleSummaryDialogClose}
        >
          <div className="fb-detail-summary-header">
            <div>
              <span><Sparkles className="h-4 w-4" /> STUDY ASSISTANT</span>
              <h2 id="material-summary-title">AI Summary</h2>
            </div>
            <button type="button" onClick={closeSummaryDialog} aria-label="Close summary">
              <X className="h-5 w-5" />
            </button>
          </div>
          <div
            className="fb-detail-summary-drag-handle"
            aria-hidden="true"
            onTouchStart={handleSummaryTouchStart}
            onTouchEnd={handleSummaryTouchEnd}
          >
            <span aria-hidden="true" />
          </div>
          <p className="fb-detail-summary-context">
            {summaryRequest
              ? `${summaryRequest.file.name} · Your place in the reader is saved`
              : 'Uses this material\'s saved details and notes, plus extracted text when available.'}
          </p>
          {summaryRequest && !materialSummary && (
            <section aria-label="Study summary data disclosure" className="mt-4 rounded-2xl border border-amber-300/20 bg-amber-300/5 p-4 text-sm text-stone-200">
              <h3 className="font-bold text-amber-200">Before sending</h3>
              <p className="mt-2 leading-6">
                The material title, subject, saved description and notes, selected filename, and any saved text extracted
                from this file (if it fits the service limits) will be sent to FacheeBook&apos;s study-summary service.
                When AI is configured, that text may be processed by Google Gemini. The original attachment bytes are not sent.
              </p>
              {!summaryRequest.fields.hasDocumentText && (
                <p className="mt-2 leading-6 text-amber-100">
                  Text from this file is not available. The summary will use saved material details and notes only; this
                  action cannot read the document bytes.
                </p>
              )}
              {summaryRequest.fields.hasDocumentText && !summaryRequest.fields.includesDocumentText && (
                <p className="mt-2 leading-6 text-amber-100">
                  Text from this file is available but will not fit alongside the saved notes within the service limit.
                  The summary will use saved material details and notes only.
                </p>
              )}
              {summaryRequest.fields.truncated && (
                <p className="mt-2 leading-6 text-amber-100">
                  Some text exceeds the service limits, so only an excerpt will be sent for the summary.
                </p>
              )}
              <div className="mt-4 flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={isSummarizing}
                  onClick={() => void handleGenerateSummary()}
                  className="min-h-10 rounded-xl bg-amber-300 px-4 py-2 text-sm font-bold text-stone-950 disabled:opacity-50"
                >
                  {isSummarizing ? 'Generating summary...' : 'Send text and generate summary'}
                </button>
                <button
                  type="button"
                  disabled={isSummarizing}
                  onClick={closeSummaryDialog}
                  className="min-h-10 rounded-xl border border-white/15 px-4 py-2 text-sm font-bold text-stone-200 disabled:opacity-50"
                >
                  Cancel
                </button>
              </div>
            </section>
          )}
          {isSummarizing && (
            <div role="status" className="fb-detail-summary-loading">
              <LoaderCircle className="h-5 w-5 animate-spin" /> Preparing your study summary…
            </div>
          )}
          {summaryError && <p role="alert" className="fb-detail-error">{summaryError}</p>}
          {materialSummary && (
            <div className="fb-detail-summary-content">
              <span className={`fb-detail-summary-source${materialSummary.source === 'fallback' ? ' is-fallback' : ''}`}>
                {materialSummary.source === 'fallback' ? 'Offline sample' : 'AI generated'}
              </span>
              <p className="text-sm text-stone-400">
                {materialSummary.includesDocumentText
                  ? 'This summary includes saved text from the selected file.'
                  : materialSummary.hasDocumentText
                    ? 'Saved text from the file did not fit within the service limit; this summary uses saved material details and notes.'
                    : 'The document content was not available; this summary uses saved material details and notes.'}
                {materialSummary.truncated ? ' Only an excerpt was sent due to service limits.' : ''}
              </p>
              <p>{materialSummary.summary}</p>
              {materialSummary.keyTakeaways.length > 0 && (
                <div>
                  <h3>Key takeaways</h3>
                  <ul>{materialSummary.keyTakeaways.map((takeaway, index) => <li key={`${index}-${takeaway}`}>{takeaway}</li>)}</ul>
                </div>
              )}
            </div>
          )}
        </dialog>
      )}

      {isDeleteDialogOpen && (
        <DeleteMaterialDialog
          materialTitle={material.title}
          errorMessage={deleteError}
          onCancel={() => {
            setIsDeleteDialogOpen(false);
            setDeleteError('');
          }}
          onConfirm={() => {
            const error = onDelete(material.id);
            if (error) {
              setDeleteError(error);
              return;
            }
            setIsDeleteDialogOpen(false);
            setDeleteError('');
            onBack();
          }}
        />
      )}
    </div>
  );
};
