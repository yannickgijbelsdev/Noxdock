import { useState } from 'react';
import { toast } from 'sonner';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from './ui/dialog';
import { field, primary } from './bits';
import { api, errText } from '../lib/api';

export default function PasswordDialog({ open, onOpenChange }) {
  const [cur, setCur] = useState('');
  const [nw, setNw] = useState('');
  const submit = async (e) => {
    e.preventDefault();
    try { await api.post('/auth/password', { current: cur, new: nw }); toast.success('Password changed — other sessions are signed out'); setCur(''); setNw(''); onOpenChange(false); }
    catch (err) { toast.error(errText(err)); }
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="bg-white border-0 clara-soft text-zinc-900 max-w-md rounded-[28px] p-6">
        <DialogHeader><DialogTitle className="font-display text-xl">Change password</DialogTitle><DialogDescription className="text-zinc-500">At least 12 characters, upper and lower case and a digit.</DialogDescription></DialogHeader>
        <form onSubmit={submit} className="space-y-3 mt-2">
          <input type="password" className={field} value={cur} onChange={(e) => setCur(e.target.value)} placeholder="Current password" required autoComplete="current-password" />
          <input type="password" className={field} value={nw} onChange={(e) => setNw(e.target.value)} placeholder="New password" required autoComplete="new-password" />
          <div className="flex justify-end"><button type="submit" className={primary}>Save</button></div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
