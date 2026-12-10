import React, { useEffect, useState } from 'react';
import { Keyboard, RotateCcw } from 'lucide-react';
import { ShortcutActionId, ShortcutBinding } from '../types/voice';

interface ShortcutsViewProps {
  bindings: ShortcutBinding[];
  onUpdateBinding: (id: ShortcutActionId, keys: string[]) => void;
  onResetDefaults: () => void;
}

export function formatKeyCap(key: string): string {
  switch (key) {
    case 'Alt':
      return '⌥ Option';
    case 'Meta':
      return '⌘ Cmd';
    case 'Control':
      return '⌃ Ctrl';
    case 'Shift':
      return '⇧ Shift';
    case 'Space':
      return 'Space';
    case 'Backspace':
      return '⌫';
    default:
      return key.length === 1 ? key.toUpperCase() : key;
  }
}

export function formatShortcutInline(keys: string[]): string {
  return keys
    .map((k) => {
      if (k === 'Alt') return '⌥';
      if (k === 'Meta') return '⌘';
      if (k === 'Control') return '⌃';
      if (k === 'Shift') return '⇧';
      return k.length === 1 ? k.toUpperCase() : k;
    })
    .join(' ');
}

function normalizeEventKey(e: KeyboardEvent): string | null {
  if (['Alt', 'Shift', 'Control', 'Meta'].includes(e.key)) return null;
  if (e.code === 'Space' || e.key === ' ') return 'Space';
  if (e.key === 'Escape') return 'Escape';
  if (e.key === 'Backspace') return 'Backspace';
  if (e.code.startsWith('Key')) return e.code.slice(3).toUpperCase();
  if (e.code.startsWith('Digit')) return e.code.slice(5);
  return e.key.length === 1 ? e.key.toUpperCase() : e.key;
}

export const ShortcutsView: React.FC<ShortcutsViewProps> = ({
  bindings,
  onUpdateBinding,
  onResetDefaults,
}) => {
  const [capturingId, setCapturingId] = useState<ShortcutActionId | null>(null);

  useEffect(() => {
    if (!capturingId) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();

      if (e.key === 'Escape') {
        setCapturingId(null);
        return;
      }

      const mainKey = normalizeEventKey(e);
      if (!mainKey) return;

      const nextKeys: string[] = [];
      if (e.ctrlKey) nextKeys.push('Control');
      if (e.altKey) nextKeys.push('Alt');
      if (e.shiftKey) nextKeys.push('Shift');
      if (e.metaKey) nextKeys.push('Meta');
      nextKeys.push(mainKey);

      onUpdateBinding(capturingId, nextKeys);
      setCapturingId(null);
    };

    window.addEventListener('keydown', handleKeyDown, { capture: true });
    return () => {
      window.removeEventListener('keydown', handleKeyDown, { capture: true });
    };
  }, [capturingId, onUpdateBinding]);

  return (
    <section className="w-full max-w-4xl mx-auto flex flex-col gap-6 pb-24">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-[26px] font-semibold tracking-tight text-[#181A1F] dark:text-[#F5F5F7]">
            Keyboard Shortcuts
          </h1>
          <p className="mt-1 text-[14px] text-[#555B66] dark:text-[#9BA1AE]">
            Click any shortcut to rebind. Active immediately in this window and exported to Tauri global hotkeys.
          </p>
        </div>

        <button
          type="button"
          onClick={onResetDefaults}
          className="glass-button inline-flex items-center gap-1.5 h-9 px-3.5 rounded-xl text-[13px] font-medium text-[#181A1F] dark:text-[#F5F5F7] whitespace-nowrap shrink-0 self-start sm:self-auto cursor-pointer"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          <span>Reset Defaults</span>
        </button>
      </div>

      <div className="glass-panel rounded-[28px] divide-y divide-black/[0.06] dark:divide-white/[0.08] overflow-hidden">
        {bindings.map((binding) => {
          const isCapturing = capturingId === binding.id;
          return (
            <div
              key={binding.id}
              className="px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:bg-white/30 dark:hover:bg-white/[0.03] transition-colors"
            >
              <div className="min-w-0">
                <div className="flex items-center gap-2.5">
                  <h2 className="text-[15px] font-semibold text-[#181A1F] dark:text-[#F5F5F7]">
                    {binding.label}
                  </h2>
                  <span className="text-[12px] text-[#555B66] dark:text-[#9BA1AE]">
                    {binding.globalInTauri ? 'Global OS Hotkey' : 'In-App Shortcut'}
                  </span>
                </div>
                <p className="mt-0.5 text-[13px] text-[#555B66] dark:text-[#9BA1AE]">
                  {binding.description}
                </p>
              </div>

              <button
                type="button"
                onClick={() =>
                  setCapturingId((prev) => (prev === binding.id ? null : binding.id))
                }
                className={`inline-flex items-center gap-2 h-10 px-3.5 rounded-xl transition-all whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3B82F6] ${
                  isCapturing
                    ? 'glass-button-accent text-white'
                    : 'glass-button text-[#181A1F] dark:text-[#F5F5F7]'
                }`}
              >
                {isCapturing ? (
                  <>
                    <Keyboard className="w-4 h-4" />
                    <span className="text-[13px] font-medium">Press keys… (Esc to cancel)</span>
                  </>
                ) : (
                  <span className="flex items-center gap-1.5">
                    {binding.keys.map((k, idx) => (
                      <React.Fragment key={`${binding.id}-${k}-${idx}`}>
                        <kbd className="glass-subtle px-2 py-0.5 rounded-lg font-mono text-[12px] font-medium">
                          {formatKeyCap(k)}
                        </kbd>
                        {idx < binding.keys.length - 1 && (
                          <span className="text-[11px] text-[#6B7280]">+</span>
                        )}
                      </React.Fragment>
                    ))}
                  </span>
                )}
              </button>
            </div>
          );
        })}
      </div>
    </section>
  );
};
