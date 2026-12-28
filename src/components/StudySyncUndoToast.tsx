import { Undo2, X } from 'lucide-react';

interface StudySyncUndoToastProps {
  conflictCount: number;
  error: string;
  inline?: boolean;
  onDismiss: () => void;
  onUndo: () => void;
}

export function StudySyncUndoToast({
  conflictCount,
  error,
  inline = false,
  onDismiss,
  onUndo,
}: StudySyncUndoToastProps) {
  return (
    <aside className={inline ? undefined : 'fb-sync-undo-toast'} role="status" aria-live="polite" aria-atomic="true">
      <div className="flex items-center gap-3 rounded-2xl border border-emerald-300/25 bg-[#111619]/95 p-3 text-stone-100 shadow-2xl shadow-black/40 backdrop-blur-xl">
        <div className="min-w-0 flex-1">
          <p className="text-sm font-bold">Newer changes applied</p>
          <p className="mt-0.5 text-xs leading-5 text-stone-300">
            {conflictCount} account {conflictCount === 1 ? 'update is' : 'updates are'} active. Undo is available for 10 seconds.
          </p>
          {error && <p role="alert" className="mt-1 text-xs font-semibold text-rose-300">{error}</p>}
        </div>
        <button
          type="button"
          onClick={onUndo}
          className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-xl border border-amber-300/30 bg-amber-300/10 px-3 text-xs font-bold text-amber-200 transition-colors hover:bg-amber-300/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300"
        >
          <Undo2 className="h-4 w-4" />
          Undo
        </button>
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss sync update"
          className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-stone-400 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    </aside>
  );
}
