import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';

/** A "new" dialog that a link can open with ?new=1. The address is cleaned as soon as it opens. */
export function useOpenFromLink(): [boolean, (open: boolean) => void] {
  const [params, setParams] = useSearchParams();
  const [open, setOpen] = useState(params.has('new'));
  useEffect(() => {
    if (!params.has('new')) return;
    setParams((old) => { old.delete('new'); return old; }, { replace: true });
  }, [params, setParams]);
  return [open, setOpen];
}
