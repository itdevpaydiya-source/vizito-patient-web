import * as React from 'react';
import * as SheetPrimitive from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import { cn } from '../../lib/utils';

// shadcn/ui Sheet: a bottom sheet on phones, a right-hand panel from 640px up.
// Content renders in a portal outside .hc2, so it carries .hc-ui to get the Home Care tokens.
const Sheet = SheetPrimitive.Root;
const SheetClose = SheetPrimitive.Close;

const SheetContent = React.forwardRef<
  React.ElementRef<typeof SheetPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof SheetPrimitive.Content> & { title: string; description?: string; wide?: boolean; footer?: React.ReactNode }
>(({ className, children, title, description, wide = false, footer, onInteractOutside, ...props }, ref) => (
  <SheetPrimitive.Portal>
    <SheetPrimitive.Overlay className="hc-ui fixed inset-0 z-[1000] bg-slate-900/40" />
    <SheetPrimitive.Content
      ref={ref}
      className={cn(
        'hc-ui fixed z-[1001] flex flex-col bg-[#f6f9f8] shadow-2xl outline-none',
        'inset-x-0 bottom-0 max-h-[90dvh] rounded-t-2xl',
        'sm:inset-y-0 sm:left-auto sm:right-0 sm:max-h-none sm:rounded-none sm:rounded-l-2xl',
        wide ? 'sm:w-[min(640px,100vw)]' : 'sm:w-[min(520px,100vw)]',
        className,
      )}
      // A native <dialog> opened from inside the sheet (e.g. the home-pin map) sits in the top layer;
      // clicks there are not "outside" the sheet.
      onInteractOutside={(e) => {
        if ((e.target as Element | null)?.closest?.('dialog[open]')) e.preventDefault();
        onInteractOutside?.(e);
      }}
      {...props}
    >
      <div className="flex items-start gap-3 border-b border-[var(--hc-line)] bg-white px-5 py-4 max-sm:rounded-t-2xl sm:rounded-tl-2xl">
        <div className="min-w-0 flex-1">
          <SheetPrimitive.Title className="text-lg font-extrabold text-[var(--hc-ink)]">{title}</SheetPrimitive.Title>
          <SheetPrimitive.Description className={description ? 'mt-0.5 text-[13px] text-slate-500' : 'sr-only'}>{description || title}</SheetPrimitive.Description>
        </div>
        <SheetPrimitive.Close className="grid size-9 shrink-0 place-items-center rounded-full bg-slate-100 text-slate-600 hover:bg-slate-200 focus-visible:outline-2 focus-visible:outline-[var(--hc-orange)]" aria-label="Close">
          <X className="size-4" />
        </SheetPrimitive.Close>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">{children}</div>
      {footer && <div className="border-t border-[var(--hc-line)] bg-white px-5 py-3 pb-[calc(12px+env(safe-area-inset-bottom))]">{footer}</div>}
    </SheetPrimitive.Content>
  </SheetPrimitive.Portal>
));
SheetContent.displayName = 'SheetContent';

export { Sheet, SheetClose, SheetContent };
