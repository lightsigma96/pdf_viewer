import { useEffect, useState } from 'react';
import { Document, Page, pdfjs } from 'react-pdf';
import { BookOpen, ChevronLeft, ChevronRight, Cloud, CloudUpload, FileUp, FolderOpen, Highlighter, MessageSquare, Moon, Sun, X } from 'lucide-react';
import {
  connectGoogle,
  listSavedDocuments,
  loadDocumentAnnotations,
  loadDocumentFromDrive,
  saveDocumentToDrive,
  type SavedDriveDocument,
} from './lib/googleDrive';
import type { Annotation, AnchorRect } from './types';
import 'react-pdf/dist/Page/TextLayer.css';

pdfjs.GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url).toString();

type OpenDocument = { id: string; name: string; file: File; source: 'local' | 'drive' };
type Selection = { page: number; text: string; rects: AnchorRect[]; x: number; y: number };

const id = () => crypto.randomUUID();
const clamp = (n: number) => Math.min(1, Math.max(0, n));

export default function App() {
  const [doc, setDoc] = useState<OpenDocument | null>(null);
  const [pageCount, setPageCount] = useState(0);
  const [page, setPage] = useState(1);
  const [zoom, setZoom] = useState(760);
  const [zoomTouched, setZoomTouched] = useState(false);
  const [token, setToken] = useState<string | null>(null);
  const [driveDocuments, setDriveDocuments] = useState<SavedDriveDocument[]>([]);
  const [showDriveLibrary, setShowDriveLibrary] = useState(false);
  const [annotations, setAnnotations] = useState<Annotation[]>([]);
  const [selection, setSelection] = useState<Selection | null>(null);
  const [noteText, setNoteText] = useState('');
  const [noteOpen, setNoteOpen] = useState(false);
  const [activeNote, setActiveNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('Ready');
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [isTouchDevice, setIsTouchDevice] = useState(false);
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    try {
      return window.localStorage.getItem('margin-theme') === 'dark' ? 'dark' : 'light';
    } catch {
      return 'light';
    }
  });

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    const themeColor = document.querySelector('meta[name="theme-color"]') as HTMLMetaElement | null;
    if (themeColor) {
      themeColor.content = theme === 'dark' ? '#151a16' : '#f7f7f5';
    }
    try {
      window.localStorage.setItem('margin-theme', theme);
    } catch {
      // Theme still works for this session when browser storage is unavailable.
    }
  }, [theme]);

  useEffect(() => {
    // Prefer input capabilities over user-agent sniffing: this detects Android
    // touch browsers and also works on iOS tablets and touchscreen laptops.
    const pointerQuery = window.matchMedia('(hover: none), (pointer: coarse)');
    const updateInputMode = () => {
      setIsTouchDevice(pointerQuery.matches || navigator.maxTouchPoints > 0);
    };

    updateInputMode();
    pointerQuery.addEventListener?.('change', updateInputMode);
    return () => pointerQuery.removeEventListener?.('change', updateInputMode);
  }, []);

  useEffect(() => {
    if (!doc || zoomTouched) return;

    const scrollContainer = document.querySelector('.pdf-scroll') as HTMLElement | null;
    if (!scrollContainer) return;

    const fitPageToWidth = () => {
      const styles = window.getComputedStyle(scrollContainer);
      const horizontalPadding =
        (Number.parseFloat(styles.paddingLeft) || 0) +
        (Number.parseFloat(styles.paddingRight) || 0);
      const availableWidth = Math.floor(scrollContainer.clientWidth - horizontalPadding);
      if (availableWidth <= 0) return;

      // Fit the whole page on screen by default; keep the previous desktop
      // reading width as an upper bound rather than enlarging small documents.
      const fittedWidth = Math.max(280, Math.min(760, availableWidth));
      setZoom(currentWidth => currentWidth === fittedWidth ? currentWidth : fittedWidth);
    };

    const observer = new ResizeObserver(fitPageToWidth);
    observer.observe(scrollContainer);
    fitPageToWidth();

    return () => observer.disconnect();
  }, [doc?.id, zoomTouched]);

  useEffect(() => {
    // Keep the PDF toolbar directly below the app header, including when
    // the header wraps to two rows on narrow mobile screens.
    const header = document.querySelector('.topbar');
    if (!header) return;

    const updateHeaderHeight = () => {
      document.documentElement.style.setProperty(
        '--topbar-height',
        header.getBoundingClientRect().height + 'px',
      );
    };

    const observer = new ResizeObserver(updateHeaderHeight);
    observer.observe(header);
    updateHeaderHeight();

    return () => {
      observer.disconnect();
      document.documentElement.style.removeProperty('--topbar-height');
    };
  }, []);

  const openLocal = async (file?: File) => {
    if (!file) return;
    if (file.type !== 'application/pdf' && !file.name.toLowerCase().endsWith('.pdf')) {
      setError('This version currently supports PDF files.');
      return;
    }

    setDoc({ id: 'local-' + id(), name: file.name, file, source: 'local' });
    setZoomTouched(false);
    setAnnotations([]);
    setSelection(null);
    setActiveNote(null);
    setPage(1);
    setStatus(token ? 'Checking Drive for saved annotations…' : 'Local PDF — ready to save to Drive');

    // When already connected, restore annotations from the folder associated
    // with this local PDF. The PDF itself is always opened from the device.
    if (token) {
      try {
        const saved = await loadDocumentAnnotations(token, file.name);
        setAnnotations(saved);
        setStatus(saved.length ? 'Restored saved annotations' : 'Local PDF — no saved annotations yet');
      } catch (e) {
        setStatus('Local PDF — could not check Drive');
        setError(e instanceof Error ? e.message : 'Could not load saved annotations.');
      }
    }
  };

  const connect = async () => {
    setBusy(true);
    setError('');
    try {
      const value = await connectGoogle();
      setToken(value);
      setStatus('Google Drive connected');

      // If a local PDF is already open, check whether it has a Drive backup.
      if (doc) {
        const saved = await loadDocumentAnnotations(value, doc.name);
        setAnnotations(current => {
          const merged = new Map<string, Annotation>();
          saved.forEach(annotation => merged.set(annotation.id, annotation));
          current.forEach(annotation => merged.set(annotation.id, annotation));
          return Array.from(merged.values());
        });
        setStatus(saved.length ? 'Drive connected — restored saved annotations' : 'Drive connected');
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not connect to Google Drive.');
    } finally {
      setBusy(false);
    }
  };

  const openDriveLibrary = async () => {
    setBusy(true);
    setError('');
    try {
      const accessToken = token || await connectGoogle();
      if (!token) setToken(accessToken);
      const documents = await listSavedDocuments(accessToken);
      setDriveDocuments(documents);
      setShowDriveLibrary(true);
      setStatus('Drive library: ' + documents.length + ' PDF(s)');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load the Google Drive library.');
    } finally {
      setBusy(false);
    }
  };

  const openSavedDriveDocument = async (savedDocument: SavedDriveDocument) => {
    if (!token) {
      setError('Connect to Google Drive first.');
      return;
    }

    setBusy(true);
    setError('');
    try {
      const restored = await loadDocumentFromDrive(token, savedDocument);
      setDoc({ id: savedDocument.fileId, name: restored.file.name, file: restored.file, source: 'drive' });
      setAnnotations(restored.annotations);
      setZoomTouched(false);
      setSelection(null);
      setActiveNote(null);
      setNoteOpen(false);
      setPage(1);
      setShowDriveLibrary(false);
      setStatus('Opened from My Drive / research_papers_pdfs');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not open this PDF from Drive.');
    } finally {
      setBusy(false);
    }
  };



  const persist = async (next: Annotation[]) => {
    setAnnotations(next);
    setStatus('Unsaved changes — save PDF and annotations to Drive');
  };

  const saveToDrive = async () => {
    if (!doc) return;

    setBusy(true);
    setError('');
    try {
      // Connecting here as well makes Save to Drive a one-step operation
      // for users who have not authorized Google yet.
      const accessToken = token || await connectGoogle();
      if (!token) {
        setToken(accessToken);

        // If authorization happens only when Save is pressed, preserve any
        // annotations that were already backed up for this PDF.
        const saved = await loadDocumentAnnotations(accessToken, doc.name);
        const merged = new Map<string, Annotation>();
        saved.forEach(annotation => merged.set(annotation.id, annotation));
        annotations.forEach(annotation => merged.set(annotation.id, annotation));
        const annotationsToSave = Array.from(merged.values());
        setAnnotations(annotationsToSave);

        const folderName = await saveDocumentToDrive(accessToken, doc.file, annotationsToSave);
        setStatus('Saved PDF and annotations to Drive / ' + folderName);
      } else {
        const folderName = await saveDocumentToDrive(accessToken, doc.file, annotations);
        setStatus('Saved PDF and annotations to Drive / ' + folderName);
      }
    } catch (e) {
      setStatus('Save to Drive failed');
      setError(e instanceof Error ? e.message : 'Could not save the PDF and annotations to Drive.');
    } finally {
      setBusy(false);
    }
  };

  // Read the browser's selection directly. Android Chrome fires selectionchange
  // for native long-press/drag selection, which does not reliably produce mouseup.
  const captureSelection = () => {
    const selected = window.getSelection();
    if (!selected || selected.isCollapsed || !selected.toString().trim() || selected.rangeCount === 0) return;

    const range = selected.getRangeAt(0);
    const findPageShell = (node: Node): HTMLDivElement | null => {
      const element = node.nodeType === Node.ELEMENT_NODE
        ? node as Element
        : node.parentElement;
      return element?.closest('.page-shell') as HTMLDivElement | null;
    };

    const startShell = findPageShell(range.startContainer);
    const endShell = findPageShell(range.endContainer);
    // A selection crossing pages cannot be represented by this page-local anchor.
    if (!startShell || startShell !== endShell) return;

    const textLayer = startShell.querySelector('.textLayer');
    if (!textLayer?.contains(range.startContainer) || !textLayer.contains(range.endContainer)) return;

    const pageNumber = Number(startShell.id.replace('page-', ''));
    const pageNode = startShell.querySelector('.react-pdf__Page') as HTMLElement | null;
    if (!pageNumber || !pageNode) return;

    const bounds = pageNode.getBoundingClientRect();
    if (!bounds.width || !bounds.height) return;

    const rects = Array.from(range.getClientRects())
      .filter(rect => rect.width > 0 && rect.height > 0)
      .map(rect => ({
        x: clamp((rect.left - bounds.left) / bounds.width),
        y: clamp((rect.top - bounds.top) / bounds.height),
        width: clamp(rect.width / bounds.width),
        height: clamp(rect.height / bounds.height),
      }));
    if (!rects.length) return;

    const box = range.getBoundingClientRect();
    setSelection({
      page: pageNumber,
      text: selected.toString().replace(/\\s+/g, ' ').trim(),
      rects,
      x: Math.max(8, Math.min(window.innerWidth - 200, box.left)),
      y: Math.max(8, box.top - 48),
    });
    setNoteOpen(false);
  };

  useEffect(() => {
    if (!doc) return;

    let selectionTimer: number | undefined;
    const scheduleSelectionCapture = () => {
      if (selectionTimer !== undefined) window.clearTimeout(selectionTimer);
      // Wait for Android's native selection handles/menu to finish updating.
      selectionTimer = window.setTimeout(captureSelection, 140);
    };

    document.addEventListener('selectionchange', scheduleSelectionCapture);
    document.addEventListener('pointerup', scheduleSelectionCapture);
    document.addEventListener('touchend', scheduleSelectionCapture, { passive: true });

    return () => {
      if (selectionTimer !== undefined) window.clearTimeout(selectionTimer);
      document.removeEventListener('selectionchange', scheduleSelectionCapture);
      document.removeEventListener('pointerup', scheduleSelectionCapture);
      document.removeEventListener('touchend', scheduleSelectionCapture);
    };
  }, [doc?.id]);

  const openAnnotationAtPoint = (
    pageNumber: number,
    shell: HTMLDivElement,
    clientX: number,
    clientY: number,
  ) => {
    // Do not steal a text-selection gesture; this handler is for a tap/click
    // on an existing highlight after the selection has been collapsed.
    const selected = window.getSelection();
    if (selected && !selected.isCollapsed && selected.toString().trim()) return;

    const pageNode = shell.querySelector('.react-pdf__Page') as HTMLElement | null;
    if (!pageNode) return;
    const bounds = pageNode.getBoundingClientRect();
    if (!bounds.width || !bounds.height) return;

    const x = (clientX - bounds.left) / bounds.width;
    const y = (clientY - bounds.top) / bounds.height;
    const tolerance = isTouchDevice ? 0.012 : 0.003;

    // Search newest annotations first so the most recently-created overlapping
    // highlight is the one that opens.
    const hit = [...annotations].reverse().find(annotation =>
      annotation.pageNumber === pageNumber &&
      annotation.rects.some(rect =>
        x >= rect.x - tolerance &&
        x <= rect.x + rect.width + tolerance &&
        y >= rect.y - tolerance &&
        y <= rect.y + rect.height + tolerance
      )
    );

    if (hit) {
      setActiveNote(hit.id);
      setSelection(null);
      setNoteOpen(false);
    }
  };

  const addAnnotation = async (withNote: boolean) => {
    if (!selection) return;
    const now = new Date().toISOString();
    const annotation: Annotation = {
      id: id(),
      type: withNote ? 'note' : 'highlight',
      pageNumber: selection.page,
      selectedText: selection.text,
      prefix: '',
      suffix: '',
      rects: selection.rects,
      note: withNote ? noteText.trim() : '',
      color: withNote ? 'blue' : 'yellow',
      createdAt: now,
      updatedAt: now,
    };
    await persist([...annotations, annotation]);
    setSelection(null);
    setNoteOpen(false);
    setNoteText('');
    window.getSelection()?.removeAllRanges();
  };

  const updateNote = async (annotationId: string, value: string) => {
    const now = new Date().toISOString();
    await persist(annotations.map(a => a.id === annotationId ? { ...a, note: value, updatedAt: now } : a));
    setActiveNote(null);
  };

  const removeAnnotation = async (annotationId: string) => {
    await persist(annotations.filter(a => a.id !== annotationId));
    setActiveNote(null);
  };

  const visibleAnnotations = annotations.filter(a =>
    (a.selectedText + ' ' + a.note).toLowerCase().includes(query.toLowerCase()),
  );

  return (
    <div className={(isTouchDevice ? "app touch-device" : "app") + (theme === "dark" ? " theme-dark" : "")} data-theme={theme}>
      <header className="topbar">
        <div className="brand"><span className="brand-icon"><BookOpen size={19} /></span><span>margin<span className="brand-dot">.</span><small>PERSONAL RESEARCH LIBRARY</small></span></div>
        <div className="top-actions">
          <button
            className="button secondary theme-toggle"
            onClick={() => setTheme(current => current === 'dark' ? 'light' : 'dark')}
            title={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
            aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
          >
            {theme === 'dark' ? <Sun size={15} /> : <Moon size={15} />}
            <span>{theme === 'dark' ? 'Light' : 'Dark'}</span>
          </button>
          {token ? <span className="connected"><Cloud size={15} /> Drive connected</span> :
            <button className="button secondary" onClick={connect} disabled={busy}><Cloud size={15} /> Connect Drive</button>}
          <button className="button secondary" onClick={() => void openDriveLibrary()} disabled={busy}><FolderOpen size={15} /> Load from Drive</button>
          <label className="button secondary"><FileUp size={15} /> Open PDF<input type="file" accept="application/pdf,.pdf" onChange={e => { void openLocal(e.target.files?.[0]); e.currentTarget.value = ''; }} hidden /></label>
        </div>
      </header>

      <div className="workspace">
        <main className="reader">
          {!doc ? <div className="welcome"><BookOpen size={38} /><p className="eyebrow">A QUIETER PLACE TO THINK</p><h1>Read closely.<br /><em>Keep what matters.</em></h1><p>Open a PDF from your device. Save it to Google Drive to back up the original PDF and all its annotations together.</p></div> :
            <>
              <div className="reader-bar">
                <strong>{doc.name}</strong><span className="doc-source">{doc.source === 'drive' ? 'GOOGLE DRIVE' : 'LOCAL FILE'}</span>
                <div className="reader-controls">
                  <button className="icon-button" disabled={page <= 1} onClick={() => { const p = Math.max(1, page - 1); setPage(p); document.getElementById('page-' + p)?.scrollIntoView({ behavior: 'smooth' }); }}><ChevronLeft size={16} /></button>
                  <span>{page} / {pageCount || '—'}</span>
                  <button className="icon-button" disabled={page >= pageCount} onClick={() => { const p = Math.min(pageCount, page + 1); setPage(p); document.getElementById('page-' + p)?.scrollIntoView({ behavior: 'smooth' }); }}><ChevronRight size={16} /></button>
                  <button className="icon-button" onClick={() => { setZoomTouched(true); setZoom(z => Math.max(300, z - 60)); }}>−</button>
                  <button className="icon-button" onClick={() => { setZoomTouched(true); setZoom(z => Math.min(1100, z + 60)); }}>＋</button>
                  <button className="icon-button fit-button" onClick={() => setZoomTouched(false)} title="Fit page to screen width">Fit</button>
                  <button className="icon-button save-drive-button" onClick={() => void saveToDrive()} disabled={busy} title="Save PDF and annotations to Google Drive"><CloudUpload size={15} /><span>Save</span></button>
                </div>
              </div>
              <div className="pdf-scroll">
                <Document file={doc.file} onLoadSuccess={({ numPages }) => { setPageCount(numPages); setPage(1); }} onLoadError={e => setError(e.message)}>
                  {Array.from({ length: pageCount }, (_, i) => {
                    const pageNumber = i + 1;
                    const pageAnnotations = annotations.filter(a => a.pageNumber === pageNumber);
                    return <div
                      className="page-shell"
                      id={'page-' + pageNumber}
                      key={pageNumber}
                      onClick={event => openAnnotationAtPoint(pageNumber, event.currentTarget, event.clientX, event.clientY)}
                    >
                      <div className="page-inner">
                        <Page pageNumber={pageNumber} width={zoom} renderTextLayer renderAnnotationLayer={false} />
                        <div className="highlights">{pageAnnotations.flatMap(a => a.rects.map((r, index) => <div key={a.id + index} className={'highlight ' + a.color} style={{ left: (r.x * 100) + '%', top: (r.y * 100) + '%', width: (r.width * 100) + '%', height: Math.max(r.height, .009) * 100 + '%' }} />))}</div>
                        {activeNote && pageAnnotations.some(a => a.id === activeNote) && (() => {
                          const a = pageAnnotations.find(a => a.id === activeNote)!;
                          const r = a.rects[0];
                          return <div className="note-popup" style={{ left: Math.min(65, r.x * 100) + '%', top: Math.min(80, r.y * 100 + 3) + '%' }}>
                            <div className="popup-title"><MessageSquare size={14} /> Note <button onClick={() => setActiveNote(null)}><X size={14} /></button></div>
                            <p className="quoted">{a.selectedText}</p>
                            <textarea defaultValue={a.note} id="active-note-text" rows={3} />
                            <div className="popup-actions"><button className="danger" onClick={() => void removeAnnotation(a.id)}>Delete</button><button className="button primary" onClick={() => void updateNote(a.id, (document.getElementById('active-note-text') as HTMLTextAreaElement).value)}>Save note</button></div>
                          </div>;
                        })()}
                      </div>
                      <span className="page-number">{pageNumber}</span>
                    </div>;
                  })}
                </Document>
              </div>
              {selection && <div className="selection-tools" style={{ left: selection.x, top: selection.y }}>
                <button onClick={() => void addAnnotation(false)}><Highlighter size={14} /> Highlight</button>
                <button onClick={() => setNoteOpen(true)}><MessageSquare size={14} /> Note</button>
                <button className="close-selection" onClick={() => setSelection(null)}><X size={13} /></button>
              </div>}
              {selection && noteOpen && <div className="composer" style={{ left: selection.x, top: selection.y + 42 }}>
                <p className="quoted">{selection.text}</p><textarea rows={3} placeholder="Add a note…" value={noteText} onChange={e => setNoteText(e.target.value)} />
                <button className="button primary" disabled={!noteText.trim()} onClick={() => void addAnnotation(true)}>Save note</button>
              </div>}
            </>}
        </main>

        <aside className="notes-panel">
          <div className="panel-heading"><div><small>YOUR MARGINS</small><h2>Annotations <span>{annotations.length}</span></h2></div></div>
          <input className="search" placeholder="Search highlights and notes…" value={query} onChange={e => setQuery(e.target.value)} />
          <div className="annotation-list">
            {visibleAnnotations.map(a => <button className="annotation-card" key={a.id} onClick={() => { setPage(a.pageNumber); setActiveNote(a.id); document.getElementById('page-' + a.pageNumber)?.scrollIntoView({ behavior: 'smooth', block: 'center' }); }}>
              <small>{a.type.toUpperCase()} · PAGE {a.pageNumber}</small><p>{a.selectedText}</p>{a.note && <div>{a.note}</div>}
            </button>)}
            {doc && visibleAnnotations.length === 0 && <p className="empty">Select text in the PDF to create your first annotation.</p>}
            {!doc && <p className="empty">Your highlights and notes will appear here.</p>}
          </div>
          <div className="panel-footer"><span>{status}</span></div>
        </aside>
      </div>
      {showDriveLibrary && <div className="drive-library-backdrop" onClick={() => setShowDriveLibrary(false)}>
        <section className="drive-library-dialog" role="dialog" aria-modal="true" aria-labelledby="drive-library-title" onClick={event => event.stopPropagation()}>
          <div className="drive-library-heading">
            <div><small>MY DRIVE / RESEARCH_PAPERS_PDFS</small><h2 id="drive-library-title">Saved PDFs</h2></div>
            <button className="icon-button" onClick={() => setShowDriveLibrary(false)} aria-label="Close Drive library"><X size={18} /></button>
          </div>
          <div className="drive-library-list">
            {driveDocuments.map(savedDocument => <button className="drive-document-row" key={savedDocument.fileId} onClick={() => void openSavedDriveDocument(savedDocument)} disabled={busy}>
              <span className="drive-document-icon"><BookOpen size={18} /></span>
              <span className="drive-document-details"><strong>{savedDocument.name}</strong><small>{savedDocument.legacyLocation ? 'Older Drive folder · next save moves it' : savedDocument.modifiedTime ? 'Updated ' + new Date(savedDocument.modifiedTime).toLocaleDateString() : 'Saved in Drive'}</small></span>
              <Cloud size={16} />
            </button>)}
            {driveDocuments.length === 0 && <div className="drive-library-empty"><FolderOpen size={28} /><strong>No saved PDFs yet</strong><span>Open a PDF from your device and press Save. It will appear here.</span></div>}
          </div>
          <div className="drive-library-footer"><span>My Drive / research_papers_pdfs</span><button className="button secondary" onClick={() => void openDriveLibrary()} disabled={busy}>Refresh</button></div>
        </section>
      </div>}
      {error && <div className="error" role="alert">{error}<button onClick={() => setError('')}><X size={14} /></button></div>}
      {busy && <div className="busy">Working…</div>}
      <footer className="statusbar"><span>PDF research workspace</span><span>{doc ? annotations.length + ' annotations' : 'Ready'}</span></footer>
    </div>
  );
}
