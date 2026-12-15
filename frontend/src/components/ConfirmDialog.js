import React, { useState, useCallback, useRef, createContext, useContext } from 'react';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from './ui/alert-dialog';
import { AlertTriangle } from '../lib/icons';

/* Promise-based confirm dialog, styled to match the dark Clara Host UI.
 * Usage:
 *   const confirm = useConfirm();
 *   if (!(await confirm({ title: 'Remove server', description: '...', destructive: true }))) return;
 */

const ConfirmContext = createContext(null);

export function ConfirmProvider({ children }) {
  const [state, setState] = useState(null);
  const resolverRef = useRef(null);

  const confirm = useCallback((opts) => {
    return new Promise((resolve) => {
      resolverRef.current = resolve;
      setState({
        title: opts.title || 'Are you sure?',
        description: opts.description || '',
        confirmLabel: opts.confirmLabel || 'Confirm',
        cancelLabel: opts.cancelLabel || 'Cancel',
        destructive: !!opts.destructive,
      });
    });
  }, []);

  const handleClose = (value) => {
    if (resolverRef.current) {
      resolverRef.current(value);
      resolverRef.current = null;
    }
    setState(null);
  };

  return (
    <ConfirmContext.Provider value={confirm}>
      {children}
      <AlertDialog open={!!state} onOpenChange={(o) => { if (!o) handleClose(false); }}>
        <AlertDialogContent
          data-testid="confirm-dialog"
          className="bg-white border-0 text-slate-900 max-w-md rounded-3xl clara-soft">
          <AlertDialogHeader>
            <div className="flex items-start gap-3">
              {state?.destructive && (
                <div className="w-9 h-9 rounded-lg bg-red-500/15 border border-red-500/35 flex items-center justify-center shrink-0 mt-0.5">
                  <AlertTriangle className="w-4 h-4 text-red-600" />
                </div>
              )}
              <div className="flex-1 min-w-0">
                <AlertDialogTitle className="text-slate-900 text-base font-semibold">
                  {state?.title}
                </AlertDialogTitle>
                {state?.description && (
                  <AlertDialogDescription className="text-slate-500 text-sm mt-1.5 leading-relaxed whitespace-pre-line">
                    {state.description}
                  </AlertDialogDescription>
                )}
              </div>
            </div>
          </AlertDialogHeader>
          <AlertDialogFooter className="gap-2 sm:gap-2 mt-2">
            <AlertDialogCancel
              data-testid="confirm-dialog-cancel"
              onClick={() => handleClose(false)}
              className="bg-white border-slate-200 text-slate-700 hover:bg-slate-50 hover:text-slate-900 rounded-full">
              {state?.cancelLabel}
            </AlertDialogCancel>
            <AlertDialogAction
              data-testid="confirm-dialog-confirm"
              onClick={() => handleClose(true)}
              className={
                state?.destructive
                  ? 'bg-red-500 hover:bg-red-600 text-white border-0 rounded-full'
                  : 'bg-[#7380b6] hover:bg-[#5f6ca3] text-white border-0 rounded-full'
              }>
              {state?.confirmLabel}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </ConfirmContext.Provider>
  );
}

export function useConfirm() {
  const ctx = useContext(ConfirmContext);
  if (!ctx) throw new Error('useConfirm must be used within ConfirmProvider');
  return ctx;
}
