import { useCallback, useState } from 'react';
import { toast } from 'sonner';

export const notifySuccess = (message: string, description?: string) => {
  toast.success(message, description ? { description } : undefined);
};

export const notifyError = (message: string, description?: string) => {
  toast.error(message, description ? { description } : undefined);
};

export const notifyInfo = (message: string, description?: string) => {
  toast.info(message, description ? { description } : undefined);
};

export const notifyUndo = (message: string, onUndo: () => void | Promise<void>) => {
  toast(message, {
    duration: 5000,
    action: {
      label: 'Undo',
      onClick: () => {
        void onUndo();
      },
    },
  });
};

/** Copy text cleanly with live tick state + toast feedback. */
export function useCopyFeedback(resetMs = 2000) {
  const [copied, setCopied] = useState(false);

  const copy = useCallback(
    async (text: string, label = 'Copied to clipboard') => {
      try {
        await navigator.clipboard.writeText(text);
        setCopied(true);
        notifySuccess(label);
        window.setTimeout(() => setCopied(false), resetMs);
        return true;
      } catch {
        notifyError('Could not copy automatically. Please select and copy manually.');
        return false;
      }
    },
    [resetMs],
  );

  return { copied, copy };
}
