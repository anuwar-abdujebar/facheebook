import { Browser } from '@capacitor/browser';
import { Capacitor } from '@capacitor/core';
import { Download, X } from 'lucide-react';
import { useEffect, useState } from 'react';

interface ReleaseUpdate {
  tagName: string;
  downloadUrl: string;
}

interface GithubReleasePayload {
  tag_name: string;
  assets: unknown[];
}

interface GithubApkAsset {
  name: string;
  browser_download_url: string;
}

function isGithubReleasePayload(value: unknown): value is GithubReleasePayload {
  return typeof value === 'object'
    && value !== null
    && 'tag_name' in value
    && typeof value.tag_name === 'string'
    && 'assets' in value
    && Array.isArray(value.assets);
}

function isGithubApkAsset(value: unknown): value is GithubApkAsset {
  return typeof value === 'object'
    && value !== null
    && 'name' in value
    && typeof value.name === 'string'
    && /\.apk$/i.test(value.name)
    && 'browser_download_url' in value
    && typeof value.browser_download_url === 'string'
    && value.browser_download_url.startsWith('https://');
}

export function AppUpdateBanner() {
  const isNative = Capacitor.isNativePlatform();
  const buildNumberValue = import.meta.env.VITE_APP_BUILD_NUMBER?.trim();
  const repositorySlug = import.meta.env.VITE_GITHUB_REPOSITORY?.trim();
  const currentBuildNumber = Number(buildNumberValue);
  const [releaseUpdate, setReleaseUpdate] = useState<ReleaseUpdate | null>(null);
  const [isDismissed, setIsDismissed] = useState(false);
  const [browserError, setBrowserError] = useState('');

  useEffect(() => {
    if (
      !isNative
      || !buildNumberValue
      || !Number.isSafeInteger(currentBuildNumber)
      || currentBuildNumber < 1
      || !repositorySlug
    ) {
      return;
    }

    const repositoryParts = repositorySlug.split('/');
    if (
      repositoryParts.length !== 2
      || !repositoryParts.every((part) => /^[\w.-]+$/.test(part))
    ) {
      console.error('VITE_GITHUB_REPOSITORY must use the owner/repository format.');
      return;
    }

    const [owner, repository] = repositoryParts;
    const controller = new AbortController();
    let isCancelled = false;

    const checkForUpdate = async () => {
      if (!navigator.onLine) return;

      try {
        const response = await fetch(
          `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repository)}/releases/latest`,
          {
            headers: { Accept: 'application/vnd.github+json' },
            signal: controller.signal,
          },
        );

        if (isCancelled || response.status === 403 || response.status === 404 || response.status === 429) return;
        if (!response.ok) {
          console.error(`GitHub release check failed with HTTP ${response.status}.`);
          return;
        }

        const payload: unknown = await response.json();
        if (!isGithubReleasePayload(payload)) {
          console.error('GitHub returned an invalid release response.');
          return;
        }

        const releaseBuildNumber = Number(payload.tag_name.match(/(\d+)$/)?.[1]);
        if (!Number.isSafeInteger(releaseBuildNumber) || releaseBuildNumber <= currentBuildNumber) return;

        const apkAsset = payload.assets.find(isGithubApkAsset);
        if (!apkAsset || isCancelled) return;

        setReleaseUpdate({
          tagName: payload.tag_name,
          downloadUrl: apkAsset.browser_download_url,
        });
      } catch (error) {
        if (isCancelled || controller.signal.aborted || error instanceof TypeError) return;
        console.error('Could not check for Android app updates.', error);
      }
    };

    void checkForUpdate();
    return () => {
      isCancelled = true;
      controller.abort();
    };
  }, [buildNumberValue, currentBuildNumber, isNative, repositorySlug]);

  if (!isNative || !buildNumberValue || !releaseUpdate || isDismissed) return null;

  const openUpdate = async () => {
    setBrowserError('');
    try {
      await Browser.open({ url: releaseUpdate.downloadUrl });
    } catch (error) {
      console.error('Could not open the Android update link.', error);
      setBrowserError('Could not open the system browser. Please try again.');
    }
  };

  return (
    <aside
      role="status"
      aria-live="polite"
      className="fixed inset-x-3 z-[120] mx-auto max-w-xl overflow-hidden rounded-2xl border border-amber-300/30 bg-[#111619]/95 text-stone-100 shadow-2xl shadow-black/30 backdrop-blur-xl"
      style={{ top: 'calc(env(safe-area-inset-top) + 0.75rem)' }}
    >
      <div className="h-1 bg-gradient-to-r from-rose-400 via-orange-300 to-amber-300" />
      <div className="flex items-start gap-3 p-3 sm:p-4">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-300 text-slate-950">
          <Download className="h-5 w-5" aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <h2 className="text-sm font-extrabold tracking-tight text-white">Update Available</h2>
            <span className="rounded-full border border-amber-200/20 bg-amber-200/10 px-2 py-0.5 text-[10px] font-bold text-amber-200">
              {releaseUpdate.tagName}
            </span>
          </div>
          <p className="mt-1 text-xs leading-5 text-stone-300">
            A newer FacheeBook build is ready for your Android device.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setIsDismissed(true)}
          aria-label="Dismiss update notification"
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-stone-400 transition hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
      <div className="flex items-center justify-between gap-3 px-3 pb-3 sm:px-4 sm:pb-4">
        {browserError ? (
          <p role="alert" className="text-xs font-medium text-rose-300">{browserError}</p>
        ) : (
          <span className="text-[10px] font-bold uppercase tracking-[0.16em] text-stone-500">Android release</span>
        )}
        <button
          type="button"
          onClick={() => { void openUpdate(); }}
          className="inline-flex min-h-10 items-center justify-center gap-2 rounded-xl bg-amber-300 px-4 text-xs font-extrabold text-slate-950 shadow-lg shadow-amber-950/20 transition hover:bg-amber-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-200 focus-visible:ring-offset-2 focus-visible:ring-offset-[#111619]"
        >
          Update Now
          <Download className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </div>
    </aside>
  );
}
