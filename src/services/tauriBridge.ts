import { ShortcutActionId, ShortcutBinding } from '../types/voice';
import { isTauriEnvironment } from './whisperBridge';

export interface TauriAppPaths {
  appDataDir: string;
  modelsDir: string;
  recordingsDir: string;
  binDir: string;
}

export interface NativeLocalModelInfo {
  id: string;
  existsOnDisk: boolean;
  path: string;
}

function toTauriAccelerator(keys: string[]): string | null {
  if (!keys.length) return null;
  const mapped = keys.map((key) => {
    if (key === 'Control') return 'Ctrl';
    if (key === 'Meta') return 'Super';
    if (key === 'Space') return 'Space';
    if (key === 'Backspace') return 'Backspace';
    return key.length === 1 ? key.toUpperCase() : key;
  });
  return mapped.join('+');
}

export async function fetchTauriAppPaths(): Promise<TauriAppPaths | null> {
  if (!isTauriEnvironment()) return null;
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    return await invoke<TauriAppPaths>('get_app_paths');
  } catch {
    return null;
  }
}

export async function listNativeLocalModels(
  modelsDir?: string
): Promise<NativeLocalModelInfo[]> {
  if (!isTauriEnvironment()) return [];
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    return await invoke<NativeLocalModelInfo[]>('list_local_models', {
      modelsDir: modelsDir || null,
    });
  } catch {
    return [];
  }
}

export async function saveLocalDataToTauriDisk(
  key: 'settings' | 'history' | 'shortcuts',
  payload: unknown
): Promise<void> {
  if (!isTauriEnvironment()) return;
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    await invoke('save_local_data', {
      key,
      jsonValue: JSON.stringify(payload, null, 2),
    });
  } catch {
    // ignore disk persistence failures if running outside Tauri
  }
}

export async function loadLocalDataFromTauriDisk<T>(
  key: 'settings' | 'history' | 'shortcuts'
): Promise<T | null> {
  if (!isTauriEnvironment()) return null;
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    const raw = await invoke<string | null>('load_local_data', { key });
    if (!raw) return null;
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export async function saveWavClipToTauriDisk(
  clipId: string,
  wavBlob: Blob
): Promise<string | null> {
  if (!isTauriEnvironment()) return null;
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    const buf = await wavBlob.arrayBuffer();
    const bytes = Array.from(new Uint8Array(buf));
    return await invoke<string>('save_recording_wav', {
      clipId,
      wavBytes: bytes,
    });
  } catch {
    return null;
  }
}

export async function syncTauriGlobalShortcuts(
  bindings: ShortcutBinding[],
  onAction: (actionId: ShortcutActionId) => void
): Promise<() => void> {
  if (!isTauriEnvironment()) {
    return () => {};
  }

  let cancelled = false;

  const setup = async () => {
    try {
      const { register, unregisterAll } = await import(
        '@tauri-apps/plugin-global-shortcut'
      );
      await unregisterAll();
      if (cancelled) return;

      const globalActions: ShortcutActionId[] = [
        'toggleDictation',
        'cycleLanguage',
        'toggleFloatingHud',
      ];

      for (const actionId of globalActions) {
        const binding = bindings.find((b) => b.id === actionId);
        if (!binding || !binding.globalInTauri) continue;
        const accel = toTauriAccelerator(binding.keys);
        if (!accel) continue;

        try {
          await register(accel, (event) => {
            if (event.state === 'Pressed') {
              onAction(actionId);
            }
          });
        } catch {
          // Ignore individual OS shortcut conflicts (e.g. if another app grabbed the chord)
        }
      }
    } catch {
      // Ignore if plugin unavailable in browser preview
    }
  };

  void setup();

  return () => {
    cancelled = true;
    void import('@tauri-apps/plugin-global-shortcut')
      .then(({ unregisterAll }) => unregisterAll())
      .catch(() => {});
  };
}
