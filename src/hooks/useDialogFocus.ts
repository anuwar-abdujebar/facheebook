import { useEffect, useRef, type RefObject } from 'react';

const FOCUSABLE_SELECTOR = 'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])';

type OpenDialog = { element: HTMLElement; priority: number; focusInitial: () => void };
const openDialogs: OpenDialog[] = [];

function getTopDialog() {
  return openDialogs.reduce<OpenDialog | undefined>(
    (top, entry) => !top || entry.priority >= top.priority ? entry : top,
    undefined,
  );
}

export function useDialogFocus<T extends HTMLElement>(
  isOpen: boolean,
  onClose: () => void,
  dialogRef: RefObject<T | null>,
  priority = 0,
): void {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!isOpen || !dialogRef.current) return;
    const dialog = dialogRef.current;
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const getFocusableElements = () => Array.from(
      dialog.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR),
    ).filter((element) => element.getClientRects().length > 0);

    const focusInitial = () => {
      (dialog.querySelector<HTMLElement>('[autofocus]') ?? getFocusableElements()[0] ?? dialog).focus();
    };
    const entry = { element: dialog, priority, focusInitial };
    openDialogs.push(entry);
    if (getTopDialog() === entry) focusInitial();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (getTopDialog() !== entry) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        onCloseRef.current();
        return;
      }
      if (event.key !== 'Tab') return;

      const focusableElements = getFocusableElements();
      const first = focusableElements[0];
      const last = focusableElements[focusableElements.length - 1];
      if (!first || !last) {
        event.preventDefault();
        dialog.focus();
      } else if (event.shiftKey && (document.activeElement === first || !dialog.contains(document.activeElement))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (document.activeElement === last || !dialog.contains(document.activeElement))) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      const wasTop = getTopDialog() === entry;
      openDialogs.splice(openDialogs.indexOf(entry), 1);
      if (!wasTop) return;

      const next = getTopDialog();
      if (previousFocus?.isConnected && (!next || next.element.contains(previousFocus))) {
        previousFocus.focus();
      } else {
        next?.focusInitial();
      }
    };
  }, [dialogRef, isOpen, priority]);
}
