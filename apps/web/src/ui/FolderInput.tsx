import { InputHTMLAttributes, useRef, useState } from 'react';
import { errorText, request } from '../lib/api';
import { Button } from './controls';

/** A folder path that can be typed, or chosen in a Windows folder window. */
export function FolderInput(props: InputHTMLAttributes<HTMLInputElement>) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  return (
    <>
      <div className="with-button">
        <input ref={input} className="mono" maxLength={1024} spellCheck={false} {...props} />
        <Button busy={busy} onClick={async () => {
          setBusy(true);
          setProblem('');
          try {
            const { path } = await request<{ path: string | null }>('POST', '/desktop/select-folder', { initialDir: input.current!.value });
            if (path) input.current!.value = path;
          } catch (err) {
            setProblem(errorText(err));
          } finally {
            setBusy(false);
          }
        }}>Choose</Button>
      </div>
      {problem && <p className="form-error" role="alert">{problem}</p>}
    </>
  );
}
