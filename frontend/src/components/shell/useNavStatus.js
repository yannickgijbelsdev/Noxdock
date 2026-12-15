import { useEffect, useState } from 'react';
import { api } from '../../lib/api';

/* Numbers for the side menu; refreshed every few seconds while the tab is visible. */
export default function useNavStatus() {
  const [st, setSt] = useState({});
  useEffect(() => {
    let dead = false;
    const load = () => document.visibilityState === 'visible' && api.get('/nav').then(({ data }) => !dead && setSt(data || {})).catch(() => {});
    load();
    const t = setInterval(load, 5000);
    document.addEventListener('visibilitychange', load);
    return () => { dead = true; clearInterval(t); document.removeEventListener('visibilitychange', load); };
  }, []);
  return st;
}
