import { useEffect, useState } from 'react';

/** URL temporal para mostrar un Blob (foto) en un <img>; se libera sola. */
export function useUrlBlob(blob: Blob | undefined): string | undefined {
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    if (!blob) {
      setUrl(undefined);
      return;
    }
    const u = URL.createObjectURL(blob);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [blob]);
  return url;
}
