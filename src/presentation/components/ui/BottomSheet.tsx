import React, { useEffect, useId, useRef, useState } from 'react';
import { X } from 'lucide-react';

export interface BottomSheetProps {
  open: boolean;
  onClose: () => void;
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  children: React.ReactNode;
  footer?: React.ReactNode;
  desktopVariant?: 'modal' | 'drawer';
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

/** Accessible BottomSheet (phone swipe-down drawer) + desktop modal/right-drawer using native <dialog>. */
export function BottomSheet({
  open,
  onClose,
  title,
  subtitle,
  children,
  footer,
  desktopVariant = 'modal',
  size = 'md',
  className = '',
}: BottomSheetProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const previousFocus = useRef<HTMLElement | null>(null);
  const titleId = useId();
  const [dragY, setDragY] = useState(0);
  const dragStartY = useRef<number | null>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;

    if (open) {
      previousFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      if (!dialog.open) dialog.showModal();
    } else if (dialog.open) {
      dialog.close();
      setDragY(0);
      previousFocus.current?.focus?.();
    }
  }, [open]);

  const handleTouchStart = (e: React.TouchEvent) => {
    if (window.innerWidth > 639) return;
    dragStartY.current = e.touches[0].clientY;
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (dragStartY.current == null) return;
    const delta = e.touches[0].clientY - dragStartY.current;
    if (delta > 0) setDragY(Math.min(delta, 180));
  };

  const handleTouchEnd = () => {
    if (dragY >= 72) {
      setDragY(0);
      dragStartY.current = null;
      onClose();
    } else {
      setDragY(0);
      dragStartY.current = null;
    }
  };

  const widthClass =
    desktopVariant === 'drawer'
      ? 'sm:mr-0 sm:ml-auto sm:h-dvh sm:max-h-dvh sm:w-[min(460px,100vw)] sm:rounded-none sm:rounded-l-[20px]'
      : size === 'sm'
      ? 'sm:max-w-md'
      : size === 'lg'
      ? 'sm:max-w-2xl'
      : 'sm:max-w-lg';

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === ref.current) onClose();
      }}
      style={dragY ? { transform: `translateY(${dragY}px)` } : undefined}
      className={`vz-dialog m-0 mt-auto sm:m-auto w-full max-w-full ${widthClass} max-h-[92dvh] rounded-t-[20px] sm:rounded-[20px] border border-slate-200 bg-white text-slate-900 p-0 shadow-2xl overflow-hidden flex flex-col ${desktopVariant === 'drawer' ? 'vz-drawer-panel' : ''} ${className}`}
    >
      <div
        className="px-5 pt-3 pb-4 border-b border-slate-100 shrink-0"
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
      >
        <div className="vz-sheet__handle sm:hidden" aria-hidden="true" />
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 id={titleId} className="text-lg font-semibold text-slate-900 leading-snug">
              {title}
            </h2>
            {subtitle && <p className="text-sm text-slate-600 mt-1">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dialog"
            data-tooltip="Close"
            className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-xl text-slate-500 hover:text-slate-800 hover:bg-slate-100 shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      </div>

      <div className="px-5 py-4 overflow-y-auto flex-1 min-h-0">{children}</div>

      {footer && (
        <footer className="px-5 py-3.5 pb-[max(14px,env(safe-area-inset-bottom))] border-t border-slate-100 bg-slate-50/70 flex flex-wrap items-center justify-end gap-2.5 shrink-0">
          {footer}
        </footer>
      )}
    </dialog>
  );
}

export interface ConfirmDialogProps {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void | Promise<void>;
  title: string;
  description: React.ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: 'danger' | 'primary';
  loading?: boolean;
}

export function ConfirmDialog({
  open,
  onClose,
  onConfirm,
  title,
  description,
  confirmLabel = 'Confirm',
  cancelLabel = 'Keep',
  tone = 'danger',
  loading = false,
}: ConfirmDialogProps) {
  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title={title}
      size="sm"
      footer={
        <>
          <button type="button" onClick={onClose} disabled={loading} className="vz-btn vz-btn--secondary">
            {cancelLabel}
          </button>
          <button
            type="button"
            onClick={() => void onConfirm()}
            disabled={loading}
            className={`vz-btn ${tone === 'danger' ? 'vz-btn--danger' : 'vz-btn--primary'}`}
          >
            {loading && <span className="vz-btn__spinner" aria-hidden="true" />}
            <span>{confirmLabel}</span>
          </button>
        </>
      }
    >
      <div className="text-[15px] leading-relaxed text-slate-700">{description}</div>
    </BottomSheet>
  );
}
