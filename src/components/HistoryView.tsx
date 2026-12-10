import React, { useMemo, useState } from 'react';
import {
  ArrowUpRight,
  Check,
  Copy,
  Download,
  Search,
  Trash2,
} from 'lucide-react';
import { LanguageCode, TranscriptEntry } from '../types/voice';
import { downloadTextFile } from '../services/localStore';
import { formatDuration } from './FloatingVoiceBar';

interface HistoryViewProps {
  entries: TranscriptEntry[];
  onLoadIntoEditor: (entry: TranscriptEntry) => void;
  onDeleteEntry: (id: string) => void;
  onClearAll: () => void;
  onStartDictating: () => void;
}

const FILTER_TABS: Array<{ id: 'all' | LanguageCode; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'auto', label: 'Auto' },
  { id: 'en', label: 'English' },
  { id: 'hi', label: 'हिन्दी' },
  { id: 'hinglish', label: 'Hinglish' },
];

function formatRelativeDate(iso: string): string {
  const date = new Date(iso);
  const diffMs = Date.now() - date.getTime();
  const diffMins = Math.floor(diffMs / 60000);
  if (diffMins < 1) return 'Just now';
  if (diffMins < 60) return `${diffMins}m ago`;
  const diffHours = Math.floor(diffMins / 60);
  if (diffHours < 24) return `${diffHours}h ago`;
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

function getLanguageDisplay(lang: LanguageCode): string {
  if (lang === 'auto') return 'Auto Detect';
  if (lang === 'hi') return 'हिन्दी';
  if (lang === 'hinglish') return 'Hinglish';
  return 'English';
}

export const HistoryView: React.FC<HistoryViewProps> = ({
  entries,
  onLoadIntoEditor,
  onDeleteEntry,
  onClearAll,
  onStartDictating,
}) => {
  const [query, setQuery] = useState('');
  const [langFilter, setLangFilter] = useState<'all' | LanguageCode>('all');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [confirmClearAll, setConfirmClearAll] = useState(false);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return entries.filter((item) => {
      if (langFilter !== 'all' && item.language !== langFilter) return false;
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) || item.text.toLowerCase().includes(q)
      );
    });
  }, [entries, query, langFilter]);

  const handleCopy = async (entry: TranscriptEntry) => {
    try {
      await navigator.clipboard.writeText(entry.text);
      setCopiedId(entry.id);
      window.setTimeout(() => setCopiedId(null), 1400);
    } catch {
      // ignore
    }
  };

  const handleExportAll = () => {
    const markdown = entries
      .map(
        (e) =>
          `# ${e.title}\n\n- Language: ${getLanguageDisplay(e.language)}\n- Words: ${e.wordCount}\n- Duration: ${formatDuration(e.durationSec)}\n- Created: ${new Date(e.createdAt).toLocaleString()}\n\n${e.text}\n`
      )
      .join('\n---\n\n');
    downloadTextFile('whisk-flow-history.md', markdown, 'text/markdown');
  };

  return (
    <section className="w-full max-w-4xl mx-auto flex flex-col gap-6 pb-24">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-[26px] font-semibold tracking-tight text-[#181A1F] dark:text-[#F5F5F7]">
            Local Transcription History
          </h1>
          <p className="mt-1 text-[14px] text-[#555B66] dark:text-[#9BA1AE]">
            Saved privately on this device · {entries.length}{' '}
            {entries.length === 1 ? 'note' : 'notes'} stored locally
          </p>
        </div>

        {entries.length > 0 && (
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleExportAll}
              className="glass-button inline-flex items-center gap-1.5 h-9 px-3.5 rounded-xl text-[13px] font-medium text-[#181A1F] dark:text-[#F5F5F7] whitespace-nowrap cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export Markdown</span>
            </button>

            {confirmClearAll ? (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    onClearAll();
                    setConfirmClearAll(false);
                  }}
                  className="h-9 px-3 rounded-xl bg-[#DC2626]/90 hover:bg-[#DC2626] text-white text-[13px] font-medium transition-colors cursor-pointer"
                >
                  Confirm Clear
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmClearAll(false)}
                  className="glass-button h-9 px-3 rounded-xl text-[13px] font-medium text-[#555B66] dark:text-[#9BA1AE] cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmClearAll(true)}
                className="glass-button h-9 px-3.5 rounded-xl text-[13px] font-medium text-[#DC2626] dark:text-[#F87171] whitespace-nowrap cursor-pointer"
              >
                Clear All
              </button>
            )}
          </div>
        )}
      </div>

      {/* Translucent Search + Language Filter Row */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-[#6B7280] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none z-10" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search transcripts…"
            aria-label="Search local transcripts"
            className="glass-subtle w-full h-10 pl-10 pr-4 rounded-2xl text-[14px] text-[#181A1F] dark:text-[#F5F5F7] placeholder:text-[#787E8B] focus:outline-none focus:ring-2 focus:ring-[#3B82F6]"
          />
        </div>

        <div
          className="glass-subtle inline-flex items-center p-1 rounded-2xl self-start sm:self-auto"
          role="group"
          aria-label="Filter history by language"
        >
          {FILTER_TABS.map((tab) => {
            const active = langFilter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setLangFilter(tab.id)}
                className={`px-3 py-1.5 rounded-xl text-[13px] font-medium transition-all duration-150 whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'bg-white/80 dark:bg-white/[0.16] text-[#181A1F] dark:text-[#F5F5F7] shadow-xs'
                    : 'text-[#555B66] dark:text-[#9BA1AE] hover:text-[#181A1F] dark:hover:text-[#F5F5F7]'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Glass History Panel or Empty State */}
      {filtered.length === 0 ? (
        <div className="glass-panel rounded-[28px] p-12 text-center flex flex-col items-center gap-3">
          <h2 className="text-[17px] font-semibold text-[#181A1F] dark:text-[#F5F5F7]">
            {entries.length === 0 ? 'No saved voice notes yet' : 'No matching transcripts'}
          </h2>
          <p className="text-[14px] text-[#555B66] dark:text-[#9BA1AE] max-w-md">
            {entries.length === 0
              ? 'Your dictated notes in Auto, English, Hindi, or Hinglish are saved strictly in local browser storage.'
              : 'Try adjusting your search query or language filter.'}
          </p>
          {entries.length === 0 && (
            <button
              type="button"
              onClick={onStartDictating}
              className="glass-button-accent mt-2 px-4 py-2 rounded-xl text-white text-[13px] font-medium cursor-pointer"
            >
              Start Recording
            </button>
          )}
        </div>
      ) : (
        <div className="glass-panel rounded-[28px] divide-y divide-black/[0.06] dark:divide-white/[0.08] overflow-hidden">
          {filtered.map((entry) => (
            <article
              key={entry.id}
              className="p-5 sm:px-6 flex flex-col gap-2.5 hover:bg-white/35 dark:hover:bg-white/[0.04] transition-colors"
            >
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="min-w-0">
                  <h3 className="text-[16px] font-semibold text-[#181A1F] dark:text-[#F5F5F7] truncate">
                    {entry.title}
                  </h3>
                  <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[12px] text-[#555B66] dark:text-[#9BA1AE]">
                    <span>{getLanguageDisplay(entry.language)}</span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">{entry.wordCount} words</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">
                      {formatDuration(entry.durationSec)}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{formatRelativeDate(entry.createdAt)}</span>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => void handleCopy(entry)}
                    className="glass-button inline-flex items-center gap-1.5 h-8 px-3 rounded-xl text-[12px] font-medium text-[#181A1F] dark:text-[#F5F5F7] cursor-pointer"
                  >
                    {copiedId === entry.id ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-[#16A34A]" />
                        <span>Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        <span>Copy</span>
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => onLoadIntoEditor(entry)}
                    className="glass-button inline-flex items-center gap-1 h-8 px-3 rounded-xl text-[12px] font-medium text-[#2563EB] dark:text-[#818CF8] cursor-pointer"
                  >
                    <span>Open</span>
                    <ArrowUpRight className="w-3.5 h-3.5" />
                  </button>

                  <button
                    type="button"
                    onClick={() => onDeleteEntry(entry.id)}
                    aria-label={`Delete ${entry.title}`}
                    className="glass-button flex items-center justify-center w-8 h-8 rounded-xl text-[#6B7280] hover:text-[#DC2626] dark:hover:text-[#F87171] cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              <p className="text-[14px] leading-relaxed text-[#2C303A] dark:text-[#D1D5DB] line-clamp-3">
                {entry.text}
              </p>
            </article>
          ))}
        </div>
      )}
    </section>
  );
};
