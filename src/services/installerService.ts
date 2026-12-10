export const APP_VERSION = '1.0.0';
export const WINDOWS_INSTALLER_FILENAME = 'WhiskFlow-Setup.exe';
export const DEFAULT_WINDOWS_INSTALLER_PATH = `/downloads/${WINDOWS_INSTALLER_FILENAME}`;

export type InstallerAvailability =
  | { status: 'checking' }
  | {
      status: 'available';
      source: 'github-release' | 'configured-remote' | 'local-hosted';
      url: string;
      filename: string;
      version: string;
      sizeBytes: number | null;
      releasePageUrl?: string;
    }
  | {
      status: 'unavailable';
      checkedTarget: string;
      version: string;
      reason: string;
      setupHint: string;
    };

export interface InstallerDownloadProgress {
  percent: number | null;
  loadedBytes: number;
  totalBytes: number | null;
  statusText: string;
}

export type InstallerDownloadResult =
  | { ok: true; method: 'streamed' | 'browser-direct' }
  | { ok: false; errorMessage: string };

interface GitHubReleaseAsset {
  name: string;
  size: number;
  browser_download_url: string;
  content_type?: string;
}

interface GitHubLatestReleaseResponse {
  tag_name?: string;
  html_url?: string;
  draft?: boolean;
  assets?: GitHubReleaseAsset[];
}

function parseGitHubRepoFromUrl(url: string): string | null {
  const match = url.match(
    /^https:\/\/github\.com\/([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+)\/releases\//i
  );
  return match ? match[1] : null;
}

export function getInstallerConfiguration(): {
  githubRepo: string | null;
  configuredUrl: string | null;
  isConfiguredZip: boolean;
} {
  const rawRepo = (import.meta.env.VITE_GITHUB_REPO as string | undefined)?.trim() ?? '';
  const validRepo = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(rawRepo) ? rawRepo : null;

  const rawUrl = (import.meta.env.VITE_WINDOWS_INSTALLER_URL as string | undefined)?.trim() ?? '';
  const configuredUrl = /^https?:\/\/.+/i.test(rawUrl) ? rawUrl : null;
  const isConfiguredZip = Boolean(configuredUrl && /\.zip(\?.*)?$/i.test(configuredUrl));

  const derivedRepo = validRepo ?? (configuredUrl ? parseGitHubRepoFromUrl(configuredUrl) : null);

  return {
    githubRepo: derivedRepo,
    configuredUrl,
    isConfiguredZip,
  };
}

function isDisallowedContentType(contentType: string): boolean {
  const lower = contentType.toLowerCase();
  if (!lower) return false;
  return (
    lower.includes('text/html') ||
    lower.includes('text/plain') ||
    lower.includes('application/json') ||
    lower.includes('application/zip') ||
    lower.includes('application/x-zip-compressed')
  );
}

function parseTotalSizeFromHeaders(res: Response): number | null {
  const contentRange = res.headers.get('content-range');
  if (contentRange) {
    const match = contentRange.match(/\/(\d+)$/);
    if (match) {
      const total = Number(match[1]);
      if (Number.isFinite(total) && total > 0) return total;
    }
  }
  const contentLength = res.headers.get('content-length');
  if (contentLength) {
    const len = Number(contentLength);
    if (Number.isFinite(len) && len > 0) return len;
  }
  return null;
}

function pickExeAsset(assets: GitHubReleaseAsset[]): GitHubReleaseAsset | null {
  const exeAssets = assets.filter(
    (asset) =>
      /\.exe$/i.test(asset.name) &&
      !/\.zip$/i.test(asset.name) &&
      !isDisallowedContentType(asset.content_type ?? '')
  );
  if (exeAssets.length === 0) return null;

  return (
    exeAssets.find((a) => a.name.toLowerCase() === WINDOWS_INSTALLER_FILENAME.toLowerCase()) ??
    exeAssets.find((a) => /setup\.exe$/i.test(a.name)) ??
    exeAssets[0]
  );
}

async function probeGitHubLatestRelease(repo: string): Promise<InstallerAvailability> {
  const apiUrl = `https://api.github.com/repos/${repo}/releases/latest`;
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 6000);

  try {
    const res = await fetch(apiUrl, {
      method: 'GET',
      headers: {
        Accept: 'application/vnd.github+json',
      },
      cache: 'no-store',
      signal: controller.signal,
    });

    if (res.status === 404) {
      return {
        status: 'unavailable',
        checkedTarget: `github.com/${repo}/releases`,
        version: `v${APP_VERSION}`,
        reason: 'No published GitHub Release found yet.',
        setupHint:
          'Push your changes or trigger the "Build & Publish WHISK FLOW Windows Installer" GitHub Action to publish the initial WhiskFlow-Setup.exe release.',
      };
    }

    if (!res.ok) {
      return {
        status: 'unavailable',
        checkedTarget: `github.com/${repo}/releases`,
        version: `v${APP_VERSION}`,
        reason: `Unable to verify GitHub Release (HTTP ${res.status}).`,
        setupHint:
          'Verify the repository is public and has a published GitHub Release containing WhiskFlow-Setup.exe.',
      };
    }

    const release = (await res.json()) as GitHubLatestReleaseResponse;
    if (release.draft) {
      return {
        status: 'unavailable',
        checkedTarget: `github.com/${repo}/releases`,
        version: release.tag_name || `v${APP_VERSION}`,
        reason: 'Latest GitHub Release is still a draft.',
        setupHint: 'Publish the release on GitHub so WhiskFlow-Setup.exe is publicly downloadable.',
      };
    }

    const asset = pickExeAsset(release.assets ?? []);
    if (!asset) {
      return {
        status: 'unavailable',
        checkedTarget: `github.com/${repo}/releases`,
        version: release.tag_name || `v${APP_VERSION}`,
        reason: 'The latest GitHub Release does not contain a Windows .exe installer yet.',
        setupHint:
          'Wait for the Windows NSIS GitHub Action to finish attaching WhiskFlow-Setup.exe to the release.',
      };
    }

    return {
      status: 'available',
      source: 'github-release',
      url: asset.browser_download_url,
      filename: asset.name,
      version: release.tag_name || `v${APP_VERSION}`,
      sizeBytes: Number.isFinite(asset.size) && asset.size > 0 ? asset.size : null,
      releasePageUrl: release.html_url,
    };
  } catch {
    return {
      status: 'unavailable',
      checkedTarget: `github.com/${repo}/releases`,
      version: `v${APP_VERSION}`,
      reason: 'Could not reach GitHub Releases to check installer availability.',
      setupHint: 'Check your internet connection and click refresh to check again.',
    };
  } finally {
    window.clearTimeout(timeout);
  }
}

async function probeDirectExeUrl(
  url: string,
  source: 'configured-remote' | 'local-hosted'
): Promise<InstallerAvailability> {
  if (/\.zip(\?.*)?$/i.test(url)) {
    return {
      status: 'unavailable',
      checkedTarget: url,
      version: `v${APP_VERSION}`,
      reason: 'ZIP archives are not permitted; a direct .exe NSIS installer is required.',
      setupHint: 'Configure VITE_GITHUB_REPO or VITE_WINDOWS_INSTALLER_URL to point to WhiskFlow-Setup.exe.',
    };
  }

  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 5000);

  try {
    const res = await fetch(url, {
      method: 'GET',
      headers: { Range: 'bytes=0-1' },
      cache: 'no-store',
      signal: controller.signal,
    });

    if (!res.ok) {
      return {
        status: 'unavailable',
        checkedTarget: url,
        version: `v${APP_VERSION}`,
        reason: 'No compiled WhiskFlow-Setup.exe release asset was found.',
        setupHint:
          'Publish the initial release via GitHub Actions (VITE_GITHUB_REPO) or place WhiskFlow-Setup.exe in public/downloads/.',
      };
    }

    const contentType = res.headers.get('content-type') ?? '';
    if (isDisallowedContentType(contentType)) {
      return {
        status: 'unavailable',
        checkedTarget: url,
        version: `v${APP_VERSION}`,
        reason: 'No compiled WhiskFlow-Setup.exe release asset was found.',
        setupHint:
          'Publish the initial release via GitHub Actions (VITE_GITHUB_REPO) or place WhiskFlow-Setup.exe in public/downloads/.',
      };
    }

    const buf = await res.arrayBuffer();
    const bytes = new Uint8Array(buf);
    const hasPeHeader = bytes.length >= 2 && bytes[0] === 0x4d && bytes[1] === 0x5a; // 'MZ'
    const sizeBytes = parseTotalSizeFromHeaders(res);

    if (!hasPeHeader) {
      return {
        status: 'unavailable',
        checkedTarget: url,
        version: `v${APP_VERSION}`,
        reason: 'Target file is not a valid Windows .exe executable.',
        setupHint:
          'Replace the target with a real Tauri-built WhiskFlow-Setup.exe binary.',
      };
    }

    return {
      status: 'available',
      source,
      url,
      filename: WINDOWS_INSTALLER_FILENAME,
      version: `v${APP_VERSION}`,
      sizeBytes,
    };
  } catch {
    if (source === 'configured-remote' && /^https:\/\/.+\.exe(\?.*)?$/i.test(url)) {
      return {
        status: 'available',
        source: 'configured-remote',
        url,
        filename: WINDOWS_INSTALLER_FILENAME,
        version: `v${APP_VERSION}`,
        sizeBytes: null,
      };
    }
    return {
      status: 'unavailable',
      checkedTarget: url,
      version: `v${APP_VERSION}`,
      reason: 'No compiled WhiskFlow-Setup.exe release asset was found.',
      setupHint:
        'Configure VITE_GITHUB_REPO after pushing to GitHub so WHISK FLOW detects the published GitHub Release automatically.',
    };
  } finally {
    window.clearTimeout(timeout);
  }
}

/**
 * Automatically detects whether a real Windows .exe installer is available
 * from GitHub Releases (VITE_GITHUB_REPO), a configured HTTPS .exe URL
 * (VITE_WINDOWS_INSTALLER_URL), or local hosting (/downloads/WhiskFlow-Setup.exe).
 * Never fakes availability and strictly rejects HTML or ZIP files.
 */
export async function probeWindowsInstallerAvailability(): Promise<InstallerAvailability> {
  const { githubRepo, configuredUrl, isConfiguredZip } = getInstallerConfiguration();

  if (isConfiguredZip && configuredUrl) {
    return {
      status: 'unavailable',
      checkedTarget: configuredUrl,
      version: `v${APP_VERSION}`,
      reason: 'ZIP downloads are disabled; a direct Windows .exe installer is required.',
      setupHint: 'Point VITE_WINDOWS_INSTALLER_URL to WhiskFlow-Setup.exe or set VITE_GITHUB_REPO.',
    };
  }

  if (githubRepo) {
    return probeGitHubLatestRelease(githubRepo);
  }

  if (configuredUrl) {
    return probeDirectExeUrl(configuredUrl, 'configured-remote');
  }

  return probeDirectExeUrl(DEFAULT_WINDOWS_INSTALLER_PATH, 'local-hosted');
}

function triggerAnchorDownload(href: string, filename: string): void {
  const anchor = document.createElement('a');
  anchor.href = href;
  anchor.download = filename;
  anchor.rel = 'noopener noreferrer';
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
}

/**
 * Downloads WhiskFlow-Setup.exe with real-time progress reporting when the host
 * allows CORS streaming, verifying Windows PE ("MZ") bytes and rejecting HTML/ZIP.
 * Falls back to native browser download only for verified GitHub/configured HTTPS .exe releases
 * if cross-origin CDN headers block JS binary streaming.
 */
export async function downloadWindowsInstaller(
  availability: Extract<InstallerAvailability, { status: 'available' }>,
  onProgress: (progress: InstallerDownloadProgress) => void
): Promise<InstallerDownloadResult> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return {
      ok: false,
      errorMessage: 'No internet connection detected. Connect to the internet to download WhiskFlow-Setup.exe.',
    };
  }

  if (/\.zip(\?.*)?$/i.test(availability.url)) {
    return {
      ok: false,
      errorMessage: 'Blocked ZIP link: WHISK FLOW only downloads the direct WhiskFlow-Setup.exe installer.',
    };
  }

  onProgress({
    percent: 0,
    loadedBytes: 0,
    totalBytes: availability.sizeBytes,
    statusText: 'Connecting to release server…',
  });

  try {
    const res = await fetch(availability.url, {
      method: 'GET',
      mode: 'cors',
      cache: 'no-store',
    });

    if (!res.ok) {
      return {
        ok: false,
        errorMessage: `Installer download failed (HTTP ${res.status}). Please try again later or check the GitHub Release.`,
      };
    }

    const contentType = res.headers.get('content-type') ?? '';
    if (isDisallowedContentType(contentType)) {
      return {
        ok: false,
        errorMessage: `Download blocked: server returned "${contentType}" instead of WhiskFlow-Setup.exe.`,
      };
    }

    const headerTotal = parseTotalSizeFromHeaders(res);
    const totalBytes = headerTotal ?? availability.sizeBytes;

    if (!res.body) {
      const blob = await res.blob();
      const head = new Uint8Array(await blob.slice(0, 2).arrayBuffer());
      if (head.length < 2 || head[0] !== 0x4d || head[1] !== 0x5a) {
        return {
          ok: false,
          errorMessage: 'Downloaded file failed Windows executable verification.',
        };
      }
      const objectUrl = URL.createObjectURL(blob);
      triggerAnchorDownload(objectUrl, availability.filename);
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 15000);
      onProgress({
        percent: 100,
        loadedBytes: blob.size,
        totalBytes: blob.size,
        statusText: 'Download complete',
      });
      return { ok: true, method: 'streamed' };
    }

    const reader = res.body.getReader();
    const chunks: BlobPart[] = [];
    let loadedBytes = 0;
    let verifiedPeHeader = false;

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value || value.byteLength === 0) continue;

      if (!verifiedPeHeader) {
        if (value.byteLength >= 2) {
          if (value[0] !== 0x4d || value[1] !== 0x5a) {
            await reader.cancel();
            return {
              ok: false,
              errorMessage: 'Download aborted: response is not a valid Windows .exe installer.',
            };
          }
          verifiedPeHeader = true;
        }
      }

      chunks.push(value);
      loadedBytes += value.byteLength;

      const percent =
        totalBytes && totalBytes > 0
          ? Math.min(100, Math.round((loadedBytes / totalBytes) * 100))
          : null;

      onProgress({
        percent,
        loadedBytes,
        totalBytes,
        statusText:
          percent !== null
            ? `Downloading ${availability.filename} (${percent}%)…`
            : `Downloading ${availability.filename}…`,
      });
    }

    if (loadedBytes < 1024) {
      return {
        ok: false,
        errorMessage: 'Downloaded file was empty or incomplete.',
      };
    }

    const exeBlob = new Blob(chunks, {
      type: 'application/vnd.microsoft.portable-executable',
    });
    const objectUrl = URL.createObjectURL(exeBlob);
    triggerAnchorDownload(objectUrl, availability.filename);
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 15000);

    onProgress({
      percent: 100,
      loadedBytes,
      totalBytes: totalBytes ?? loadedBytes,
      statusText: 'Download complete — open WhiskFlow-Setup.exe to install',
    });

    return { ok: true, method: 'streamed' };
  } catch {
    // GitHub Release CDN redirects (objects.githubusercontent.com) often restrict browser
    // fetch() CORS on binary downloads even when the asset was verified via api.github.com.
    if (
      availability.source === 'github-release' ||
      availability.source === 'configured-remote'
    ) {
      triggerAnchorDownload(availability.url, availability.filename);
      return { ok: true, method: 'browser-direct' };
    }

    return {
      ok: false,
      errorMessage:
        'Unable to download WhiskFlow-Setup.exe. Please check your connection and try again.',
    };
  }
}
