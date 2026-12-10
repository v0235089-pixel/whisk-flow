import React, { useState } from 'react';
import {
  AlertCircle,
  Check,
  ChevronDown,
  ChevronUp,
  Download,
  ExternalLink,
  Loader2,
  Monitor,
  RefreshCw,
} from 'lucide-react';
import {
  APP_VERSION,
  InstallerAvailability,
  InstallerDownloadProgress,
  downloadWindowsInstaller,
} from '../services/installerService';

interface InstallWindowsBannerProps {
  availability: InstallerAvailability;
  onRefresh: () => Promise<InstallerAvailability> | void;
  compact?: boolean;
}

function formatInstallerSize(bytes: number | null): string | null {
  if (!bytes || bytes <= 0) return null;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export const InstallWindowsBanner: React.FC<InstallWindowsBannerProps> = ({
  availability,
  onRefresh,
  compact = false,
}) => {
  const [isDownloading, setIsDownloading] = useState(false);
  const [downloadProgress, setDownloadProgress] =
    useState<InstallerDownloadProgress | null>(null);
  const [downloadNotice, setDownloadNotice] = useState<string | null>(null);
  const [downloadError, setDownloadError] = useState<string | null>(null);
  const [showPublishGuide, setShowPublishGuide] = useState(false);

  const isChecking = availability.status === 'checking';
  const isAvailable = availability.status === 'available';
  const versionLabel =
    availability.status === 'checking'
      ? `v${APP_VERSION}`
      : availability.version || `v${APP_VERSION}`;
  const sizeText = isAvailable ? formatInstallerSize(availability.sizeBytes) : null;

  const handleDownloadClick = async () => {
    if (isChecking || isDownloading) return;
    setDownloadError(null);
    setDownloadNotice(null);

    let target = availability;
    if (target.status !== 'available') {
      const rechecked = await onRefresh();
      if (rechecked && rechecked.status === 'available') {
        target = rechecked;
      } else {
        setDownloadError(
          target.status === 'unavailable'
            ? target.reason
            : 'No published WhiskFlow-Setup.exe release was found yet.'
        );
        setShowPublishGuide(true);
        return;
      }
    }

    setIsDownloading(true);
    setDownloadProgress({
      percent: 0,
      loadedBytes: 0,
      totalBytes: target.sizeBytes,
      statusText: `Preparing ${target.filename}…`,
    });

    const result = await downloadWindowsInstaller(target, (progress) => {
      setDownloadProgress(progress);
    });

    setIsDownloading(false);

    if (!result.ok) {
      setDownloadProgress(null);
      setDownloadError(result.errorMessage);
      return;
    }

    if (result.method === 'browser-direct') {
      setDownloadProgress(null);
      setDownloadNotice(
        `Downloading ${target.filename} via your browser — run it once finished to install WHISK FLOW.`
      );
    } else {
      setDownloadNotice(
        `Saved ${target.filename}. Run the installer to create your Whisk Flow Desktop & Start Menu shortcuts.`
      );
      window.setTimeout(() => {
        setDownloadProgress(null);
      }, 2500);
    }
  };

  return (
    <div
      className={`glass-panel ${
        compact ? 'rounded-[28px] p-6' : 'rounded-[26px] p-4 sm:px-6 sm:py-5'
      } flex flex-col gap-3`}
    >
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-start sm:items-center gap-3.5 min-w-0">
          {/* Custom Glass Windows App Icon Badge */}
          <div className="w-11 h-11 rounded-2xl glass-subtle flex items-center justify-center shrink-0">
            <Monitor className="w-5 h-5 text-[#2563EB] dark:text-[#818CF8]" />
          </div>

          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-[15px] font-semibold text-[#181A1F] dark:text-[#F5F5F7]">
                WHISK FLOW for Windows
              </h2>
              <span className="font-mono text-[12px] font-medium text-[#2563EB] dark:text-[#818CF8]">
                {versionLabel}
              </span>
            </div>

            <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[12.5px] text-[#555B66] dark:text-[#9BA1AE]">
              <span>Windows 10 / 11 (64-bit)</span>
              <span aria-hidden="true">·</span>
              <span>WhiskFlow-Setup.exe</span>
              {sizeText && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">{sizeText}</span>
                </>
              )}
              <span aria-hidden="true">·</span>
              <span
                className={
                  isChecking
                    ? 'text-[#555B66] dark:text-[#9BA1AE]'
                    : isAvailable
                      ? 'font-medium text-[#16A34A]'
                      : 'font-medium text-[#D97706] dark:text-[#FBBF24]'
                }
              >
                {isChecking
                  ? 'Checking latest release…'
                  : isAvailable
                    ? 'Release ready'
                    : 'Not published yet'}
              </span>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={isChecking || isDownloading}
            onClick={() => void handleDownloadClick()}
            className={`${
              isAvailable ? 'glass-button-accent text-white' : 'glass-button text-[#181A1F] dark:text-[#F5F5F7]'
            } inline-flex items-center gap-2 h-10 px-5 rounded-2xl text-[13.5px] font-semibold shadow-sm whitespace-nowrap cursor-pointer disabled:opacity-65 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3B82F6]`}
          >
            {isChecking ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Checking Release…</span>
              </>
            ) : isDownloading ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span className="tabular-nums">
                  {downloadProgress?.percent !== null &&
                  downloadProgress?.percent !== undefined
                    ? `Downloading ${downloadProgress.percent}%`
                    : 'Downloading…'}
                </span>
              </>
            ) : (
              <>
                <Download className="w-4 h-4" />
                <span>Download WHISK FLOW</span>
              </>
            )}
          </button>

          <button
            type="button"
            disabled={isChecking || isDownloading}
            onClick={() => {
              setDownloadError(null);
              void onRefresh();
            }}
            aria-label="Check latest Windows installer release"
            title="Check latest release"
            className="glass-button flex items-center justify-center w-10 h-10 rounded-2xl text-[#555B66] dark:text-[#9BA1AE] hover:text-[#181A1F] dark:hover:text-[#F5F5F7] disabled:opacity-50 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3B82F6]"
          >
            <RefreshCw className={`w-4 h-4 ${isChecking ? 'animate-spin' : ''}`} />
          </button>

          {isAvailable && availability.releasePageUrl ? (
            <a
              href={availability.releasePageUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="glass-button inline-flex items-center gap-1.5 h-10 px-3.5 rounded-2xl text-[12.5px] font-medium text-[#181A1F] dark:text-[#F5F5F7] whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3B82F6]"
            >
              <span>Release Notes</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          ) : !isAvailable && !isChecking ? (
            <button
              type="button"
              onClick={() => setShowPublishGuide((prev) => !prev)}
              aria-expanded={showPublishGuide}
              className="glass-button inline-flex items-center gap-1 h-10 px-3.5 rounded-2xl text-[12.5px] font-medium text-[#181A1F] dark:text-[#F5F5F7] whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3B82F6]"
            >
              <span>Release Setup</span>
              {showPublishGuide ? (
                <ChevronUp className="w-3.5 h-3.5" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5" />
              )}
            </button>
          ) : null}
        </div>
      </div>

      {/* Live Streamed Installer Download Progress Bar */}
      {downloadProgress && (
        <div className="flex flex-col gap-1.5 pt-1">
          <div
            className="w-full h-2 rounded-full bg-black/[0.06] dark:bg-white/[0.08] overflow-hidden"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={downloadProgress.percent ?? 0}
            aria-label="WhiskFlow-Setup.exe download progress"
          >
            <div
              className="h-full rounded-full bg-gradient-to-r from-[#3B82F6] to-[#7C3AED] transition-all duration-200 ease-out"
              style={{
                width: `${Math.max(4, downloadProgress.percent ?? 35)}%`,
              }}
            />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11.5px] text-[#555B66] dark:text-[#9BA1AE]">
            <span>{downloadProgress.statusText}</span>
            {downloadProgress.loadedBytes > 0 && (
              <span className="font-mono tabular-nums">
                {formatInstallerSize(downloadProgress.loadedBytes)}
                {downloadProgress.totalBytes
                  ? ` / ${formatInstallerSize(downloadProgress.totalBytes)}`
                  : ''}
              </span>
            )}
          </div>
        </div>
      )}

      {/* Download Confirmation Notice */}
      {downloadNotice && !downloadError && (
        <div className="glass-subtle rounded-2xl px-4 py-2.5 flex items-center gap-2 text-[12.5px] text-[#15803D] dark:text-[#4ADE80]">
          <Check className="w-4 h-4 shrink-0" />
          <span>{downloadNotice}</span>
        </div>
      )}

      {/* Honest Download / Release Error Banner */}
      {downloadError && (
        <div
          role="alert"
          className="glass-subtle rounded-2xl px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-[12.5px] text-[#B91C1C] dark:text-[#FCA5A5]"
        >
          <div className="flex items-start sm:items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 sm:mt-0" />
            <span>{downloadError}</span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void handleDownloadClick()}
              className="glass-button px-3 py-1 rounded-xl text-[12px] font-medium text-[#181A1F] dark:text-[#F5F5F7] cursor-pointer"
            >
              Retry
            </button>
            <button
              type="button"
              onClick={() => setDownloadError(null)}
              className="px-2 py-1 rounded-xl text-[12px] font-medium hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {/* Initial Publishing Guidance (shown when no compiled GitHub Release is detected yet) */}
      {availability.status === 'unavailable' && showPublishGuide && (
        <div className="glass-subtle rounded-2xl p-4 text-[12.5px] leading-relaxed text-[#555B66] dark:text-[#9BA1AE] flex flex-col gap-2">
          <p className="font-medium text-[#181A1F] dark:text-[#F5F5F7]">
            Initial Release Required · Checked{' '}
            <code className="font-mono">{availability.checkedTarget}</code>
          </p>
          <p>{availability.setupHint}</p>
          <p>
            Once pushed to GitHub, <code className="font-mono">.github/workflows/windows-release.yml</code> builds the Windows x64 NSIS installer (<code className="font-mono">WhiskFlow-Setup.exe</code>) on <code className="font-mono">windows-latest</code> and publishes it to GitHub Releases. Set <code className="font-mono">VITE_GITHUB_REPO=&quot;owner/repo&quot;</code> (or <code className="font-mono">VITE_WINDOWS_INSTALLER_URL</code>) in your deployment environment so WHISK FLOW detects and downloads the latest release automatically.
          </p>
        </div>
      )}
    </div>
  );
};
