import {
  AlertTriangle,
  Download,
  FileCode2,
  FileJson,
  History,
  RotateCcw,
  Trash2,
  Upload,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import {
  buildExportPayload,
  countExportNodes,
  exportToNetscapeHtml,
  parseExportPayload,
  parseNetscapeHtml,
} from '../../domain/transfer';
import type {
  CanonicalUrl,
  ExportPayloadV1,
  Preferences,
  RootTreeMap,
  TrashSnapshot,
  UrlStats,
} from '../../domain/types';
import { getDict } from '../../i18n';
import {
  applyOverwriteImport,
  applySmartMergeImport,
  restoreTrashSnapshot,
  type ImportSummary,
} from '../../infra/bookmarks-bridge';
import { clearAllTrashSnapshots, listTrashSnapshots } from '../../infra/db';
import { Collapse, getStaggerStyle, usePresence, useRetainedValue } from '../motion/Presence';

interface TransferViewProps {
  readonly roots: RootTreeMap;
  readonly stats: Record<CanonicalUrl, UrlStats>;
  readonly preferences: Preferences;
  readonly siteBlocklist: readonly string[];
  readonly onRefresh: () => Promise<void>;
}

function triggerDownload(filename: string, content: string, mime: string): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function TransferView({
  roots,
  stats,
  preferences,
  siteBlocklist,
  onRefresh,
}: TransferViewProps) {
  const dict = getDict(preferences.locale);
  const [includePrefs, setIncludePrefs] = useState(false);
  const [importMode, setImportMode] = useState<'merge' | 'overwrite'>('merge');
  const [confirmOverwrite, setConfirmOverwrite] = useState(false);
  const [confirmEmptyClear, setConfirmEmptyClear] = useState(false);
  const [parsedImport, setParsedImport] = useState<{
    fileName: string;
    payload: ExportPayloadV1;
    bookmarkCount: number;
    folderCount: number;
    statsCount: number;
  } | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const [importSummary, setImportSummary] = useState<ImportSummary | null>(null);
  const [importing, setImporting] = useState(false);
  const [snapshots, setSnapshots] = useState<TrashSnapshot[]>([]);
  const [restoringSnapshotId, setRestoringSnapshotId] = useState<string | null>(null);
  const [clearingSnapshots, setClearingSnapshots] = useState(false);

  const errorPresence = usePresence(Boolean(importError), 150);
  const retainedError = useRetainedValue(importError, errorPresence.mounted);
  const summaryPresence = usePresence(Boolean(importSummary), 150);
  const retainedSummary = useRetainedValue(importSummary, summaryPresence.mounted);
  const importPresence = usePresence(Boolean(parsedImport), 240);
  const retainedImport = useRetainedValue(parsedImport, importPresence.mounted);

  const reloadSnapshots = async () => {
    setSnapshots(await listTrashSnapshots());
  };

  useEffect(() => {
    reloadSnapshots().catch(() => undefined);
  }, []);

  const handleExportJson = () => {
    const payload = buildExportPayload(roots, stats, {
      includePreferences: includePrefs,
      preferences,
      siteBlocklist,
    });
    const stamp = new Date().toISOString().slice(0, 10);
    triggerDownload(
      `browser-smart-bookmark-${stamp}.json`,
      JSON.stringify(payload, null, 2),
      'application/json;charset=utf-8',
    );
  };

  const handleExportHtml = () => {
    const html = exportToNetscapeHtml(roots);
    const stamp = new Date().toISOString().slice(0, 10);
    triggerDownload(`bookmarks-${stamp}.html`, html, 'text/html;charset=utf-8');
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) {
      return;
    }
    setImportError(null);
    setImportSummary(null);
    setConfirmOverwrite(false);
    setConfirmEmptyClear(false);

    try {
      const text = await file.text();
      const trimmed = text.trim();
      const isHtml =
        file.name.toLowerCase().endsWith('.html') ||
        file.name.toLowerCase().endsWith('.htm') ||
        trimmed.startsWith('<');
      const payload = isHtml ? parseNetscapeHtml(text) : parseExportPayload(text);
      const counts = countExportNodes(payload);
      setParsedImport({
        fileName: file.name,
        payload,
        bookmarkCount: counts.bookmarks,
        folderCount: counts.folders,
        statsCount: Object.keys(payload.urlStats).length,
      });
    } catch (err) {
      setParsedImport(null);
      setImportError(err instanceof Error ? err.message : String(err));
    }
  };

  const isEmptyBackup = parsedImport !== null && parsedImport.bookmarkCount === 0;
  const overwriteReady =
    importMode !== 'overwrite' || (confirmOverwrite && (!isEmptyBackup || confirmEmptyClear));

  const handleApplyImport = async () => {
    if (!parsedImport || !overwriteReady) {
      return;
    }
    setImporting(true);
    setImportError(null);
    try {
      const result =
        importMode === 'overwrite'
          ? await applyOverwriteImport(parsedImport.payload, preferences.locale, true, {
              allowEmptyClear: confirmEmptyClear,
            })
          : await applySmartMergeImport(parsedImport.payload, preferences.locale, true);
      setImportSummary(result);
      setParsedImport(null);
      setConfirmOverwrite(false);
      setConfirmEmptyClear(false);
      await onRefresh();
      await reloadSnapshots();
    } catch (err) {
      setImportError(err instanceof Error ? err.message : String(err));
    } finally {
      setImporting(false);
    }
  };

  const handleRestoreSnapshot = async (snapshot: TrashSnapshot) => {
    if (restoringSnapshotId === snapshot.id) {
      return;
    }
    setRestoringSnapshotId(snapshot.id);
    try {
      await restoreTrashSnapshot(snapshot, preferences.locale);
      await onRefresh();
      await reloadSnapshots();
    } finally {
      setRestoringSnapshotId((curr) => (curr === snapshot.id ? null : curr));
    }
  };

  const handleClearSnapshots = async () => {
    setClearingSnapshots(true);
    await new Promise((resolve) => window.setTimeout(resolve, 200));
    try {
      await clearAllTrashSnapshots();
      await reloadSnapshots();
    } finally {
      setClearingSnapshots(false);
    }
  };

  const getReasonLabel = (reason: TrashSnapshot['reason']): string => {
    if (reason === 'delete') return dict.trashReasonDelete;
    if (reason === 'dedup') return dict.trashReasonDedup;
    if (reason === 'dead-link') return dict.trashReasonDeadLink;
    if (reason === 'overwrite') return dict.trashReasonOverwrite;
    return dict.trashReasonRedirectReplace;
  };

  return (
    <div className="bsb-scroll h-full overflow-y-auto p-6 space-y-6 max-w-[960px]">
      {/* Export Card */}
      <section
        style={{ backgroundColor: 'var(--bsb-surface-solid)', borderColor: 'var(--bsb-border)' }}
        className="rounded-2xl border p-5 space-y-4"
      >
        <div className="flex items-center gap-2 font-semibold text-[14px]">
          <Download size={16} className="text-[var(--bsb-accent)]" />
          <span>{dict.navTransfer}</span>
        </div>

        <label className="flex items-center gap-2 text-[12.5px] text-[var(--bsb-muted)] cursor-pointer select-none">
          <input
            type="checkbox"
            checked={includePrefs}
            onChange={(e) => setIncludePrefs(e.target.checked)}
            className="accent-[var(--bsb-accent)]"
          />
          <span>{dict.transferIncludePrefs}</span>
        </label>

        <div className="flex flex-wrap gap-2.5">
          <button
            type="button"
            onClick={handleExportJson}
            style={{ backgroundColor: 'var(--bsb-accent)', color: 'var(--bsb-accent-fg)' }}
            className="bsb-btn h-9 px-4 rounded-xl text-[12.5px] font-medium inline-flex items-center gap-2 cursor-pointer"
          >
            <FileJson size={15} />
            <span>{dict.transferExportJson}</span>
          </button>
          <button
            type="button"
            onClick={handleExportHtml}
            style={{ backgroundColor: 'var(--bsb-surface-subtle)', borderColor: 'var(--bsb-border-strong)' }}
            className="bsb-btn h-9 px-4 rounded-xl border text-[12.5px] font-medium inline-flex items-center gap-2 cursor-pointer hover:border-[var(--bsb-accent)]"
          >
            <FileCode2 size={15} />
            <span>{dict.transferExportHtml}</span>
          </button>
        </div>
      </section>

      {/* Import Card */}
      <section
        style={{ backgroundColor: 'var(--bsb-surface-solid)', borderColor: 'var(--bsb-border)' }}
        className="rounded-2xl border p-5 space-y-4"
      >
        <div className="flex items-center gap-2 font-semibold text-[14px]">
          <Upload size={16} className="text-[var(--bsb-accent)]" />
          <span>{dict.transferImportTitle}</span>
        </div>

        <input
          type="file"
          accept=".json,.html,.htm"
          onChange={handleFileChange}
          className="block w-full text-[12.5px] text-[var(--bsb-muted)] file:mr-3 file:py-2 file:px-3.5 file:rounded-xl file:border-0 file:text-[12px] file:font-medium file:bg-[var(--bsb-surface-subtle)] file:text-[var(--bsb-fg)] file:cursor-pointer file:transition-colors hover:file:bg-[var(--bsb-surface-hover)]"
        />

        {errorPresence.mounted && retainedError ? (
          <div
            data-bsb-motion="banner"
            data-bsb-state={errorPresence.state}
            style={{
              backgroundColor: 'var(--bsb-danger-soft)',
              borderColor: 'var(--bsb-danger)',
              color: 'var(--bsb-danger)',
            }}
            className="bsb-motion rounded-xl border p-3 text-[12px]"
          >
            {retainedError}
          </div>
        ) : null}

        {summaryPresence.mounted && retainedSummary ? (
          <div
            data-bsb-motion="banner"
            data-bsb-state={summaryPresence.state}
            style={{
              backgroundColor: 'var(--bsb-success-soft)',
              borderColor: 'var(--bsb-success)',
              color: 'var(--bsb-success)',
            }}
            className="bsb-motion rounded-xl border p-3 text-[12px] tabular-nums"
          >
            +{retainedSummary.addedBookmarks} / {retainedSummary.skippedDuplicates} skipped / {retainedSummary.mergedStatsCount} stats merged
          </div>
        ) : null}

        <Collapse open={Boolean(parsedImport)}>
          {retainedImport ? (
            <div
              style={{ backgroundColor: 'var(--bsb-surface-subtle)', borderColor: 'var(--bsb-border-strong)' }}
              className="rounded-xl border p-4 space-y-3.5 text-[12.5px]"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium truncate">{retainedImport.fileName}</span>
                <span className="text-[var(--bsb-muted)] tabular-nums shrink-0">
                  {retainedImport.bookmarkCount} bookmarks · {retainedImport.statsCount} stats
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setImportMode('merge')}
                  style={{
                    backgroundColor: importMode === 'merge' ? 'var(--bsb-accent-soft)' : 'var(--bsb-surface-solid)',
                    borderColor: importMode === 'merge' ? 'var(--bsb-accent)' : 'var(--bsb-border)',
                    color: importMode === 'merge' ? 'var(--bsb-accent)' : 'var(--bsb-fg)',
                  }}
                  className="bsb-btn p-2.5 rounded-xl border text-left font-medium cursor-pointer"
                >
                  {dict.transferModeMerge}
                </button>
                <button
                  type="button"
                  onClick={() => setImportMode('overwrite')}
                  style={{
                    backgroundColor: importMode === 'overwrite' ? 'var(--bsb-danger-soft)' : 'var(--bsb-surface-solid)',
                    borderColor: importMode === 'overwrite' ? 'var(--bsb-danger)' : 'var(--bsb-border)',
                    color: importMode === 'overwrite' ? 'var(--bsb-danger)' : 'var(--bsb-fg)',
                  }}
                  className="bsb-btn p-2.5 rounded-xl border text-left font-medium cursor-pointer"
                >
                  {dict.transferModeOverwrite}
                </button>
              </div>

              <Collapse open={importMode === 'overwrite'}>
                <div
                  style={{ backgroundColor: 'var(--bsb-danger-soft)', borderColor: 'var(--bsb-danger)' }}
                  className="rounded-xl border p-3 space-y-2.5 text-[12px]"
                >
                  <div className="flex items-start gap-2 text-[var(--bsb-danger)]">
                    <AlertTriangle size={15} className="shrink-0 mt-0.5" />
                    <span>
                      {retainedImport.bookmarkCount === 0
                        ? dict.transferEmptyBackupWarn
                        : dict.transferOverwriteWarn}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <div className="space-y-1.5">
                      <label className="flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={confirmOverwrite}
                          onChange={(e) => setConfirmOverwrite(e.target.checked)}
                          className="accent-[var(--bsb-danger)]"
                        />
                        <span>{dict.confirm}</span>
                      </label>
                      {retainedImport.bookmarkCount === 0 ? (
                        <label className="flex items-center gap-2 cursor-pointer font-medium text-[var(--bsb-danger)]">
                          <input
                            type="checkbox"
                            checked={confirmEmptyClear}
                            onChange={(e) => setConfirmEmptyClear(e.target.checked)}
                            className="accent-[var(--bsb-danger)]"
                          />
                          <span>{dict.transferEmptyClearConfirm}</span>
                        </label>
                      ) : null}
                    </div>
                    <button
                      type="button"
                      onClick={handleExportJson}
                      style={{ borderColor: 'var(--bsb-border-strong)', backgroundColor: 'var(--bsb-surface-solid)' }}
                      className="bsb-btn px-2.5 py-1 rounded-lg border text-[11.5px] cursor-pointer"
                    >
                      {dict.transferExportJson}
                    </button>
                  </div>
                </div>
              </Collapse>

              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={importing || !overwriteReady}
                  onClick={handleApplyImport}
                  style={{
                    backgroundColor: importMode === 'overwrite' ? 'var(--bsb-danger)' : 'var(--bsb-accent)',
                    color: importMode === 'overwrite' ? '#fff' : 'var(--bsb-accent-fg)',
                  }}
                  className="bsb-btn h-9 px-4 rounded-xl text-[12.5px] font-medium cursor-pointer disabled:opacity-40"
                >
                  {dict.transferImportApply}
                </button>
              </div>
            </div>
          ) : null}
        </Collapse>
      </section>

      {/* TrashSnapshot History */}
      <section
        style={{ backgroundColor: 'var(--bsb-surface-solid)', borderColor: 'var(--bsb-border)' }}
        className="rounded-2xl border p-5 space-y-4"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 font-semibold text-[14px]">
            <History size={16} className="text-[var(--bsb-accent)]" />
            <span>{dict.trashTitle}</span>
          </div>
          {snapshots.length > 0 ? (
            <button
              type="button"
              disabled={clearingSnapshots}
              onClick={handleClearSnapshots}
              style={{ color: 'var(--bsb-danger)' }}
              className="bsb-btn text-[12px] inline-flex items-center gap-1 cursor-pointer hover:underline disabled:opacity-40"
            >
              <Trash2 size={13} />
              <span>{dict.trashClearAll}</span>
            </button>
          ) : null}
        </div>

        {snapshots.length === 0 ? (
          <div className="text-[12.5px] text-[var(--bsb-muted)] py-4">{dict.trashEmpty}</div>
        ) : (
          <div className="space-y-2">
            {snapshots.map((snap, idx) => (
              <div
                key={snap.id}
                data-collapsed={clearingSnapshots ? 'true' : 'false'}
                className="bsb-collapse"
              >
                <div className="bsb-collapse-inner">
                  <div
                    style={{
                      backgroundColor: 'var(--bsb-surface-subtle)',
                      borderColor: 'var(--bsb-border)',
                      ...getStaggerStyle(idx),
                    }}
                    className="bsb-animate-card bsb-card-interactive rounded-xl border px-3.5 py-2.5 flex items-center justify-between gap-3 text-[12.5px]"
                  >
                    <div className="space-y-0.5">
                      <div className="font-medium flex items-center gap-2">
                        <span className="text-[10.5px] px-1.5 py-0.5 rounded bg-[var(--bsb-accent-soft)] text-[var(--bsb-accent)]">
                          {getReasonLabel(snap.reason)}
                        </span>
                        <span className="tabular-nums">
                          {dict.itemsCount(
                            snap.items.length + (snap.replacements?.length ?? 0) ||
                              (snap.treeBackup?.reduce((acc, b) => acc + b.nodes.length, 0) ?? 0),
                          )}
                        </span>
                      </div>
                      <div className="text-[11px] text-[var(--bsb-muted)] tabular-nums">
                        {new Date(snap.createdAt).toLocaleString()}
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={restoringSnapshotId === snap.id}
                      onClick={() => handleRestoreSnapshot(snap)}
                      style={{ borderColor: 'var(--bsb-border-strong)', backgroundColor: 'var(--bsb-surface-solid)' }}
                      className="bsb-btn h-8 px-3 rounded-lg border text-[12px] font-medium inline-flex items-center gap-1.5 cursor-pointer hover:border-[var(--bsb-accent)] hover:text-[var(--bsb-accent)] disabled:opacity-45"
                    >
                      <RotateCcw size={13} />
                      <span>{dict.restore}</span>
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
